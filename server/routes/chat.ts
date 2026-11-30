import { Hono } from 'hono'
import { streamAnswer, type ChatContext } from '../services/ai'
import { checkAiQuota, recordAiUsage } from '../services/aiUsage'
import { planChatResponse } from '../services/chatPlanner'
import { cancelChatRun, ChatRunError, createChatRun, executeChatRun, getChatRun, listActiveChatRuns, type ChatRunAgent, type ChatRunPayload } from '../services/chatRuns'
import { linkMessageMedia, loadChatImages, MediaError, type ChatImage } from '../services/media'
import { profileForUser } from '../services/sources'
import { clientIp, enforceRateLimit } from '../security'
import type { AppEnv } from '../types'
import type { SpecialistType } from '../../src/types'

export const chatRoutes = new Hono<AppEnv>()

const specialistRoles: SpecialistType[] = ['general', 'finance', 'market', 'strategy', 'planning']

type ChatBody = {
  question?: string
  industry?: string
  language?: string
  specialistRole?: string
  agentId?: string
  agentIds?: string[]
  teamMode?: boolean
  teamAgentIds?: string[]
  handoff?: { fromAgentId?: string; fromAgentName?: string; messageCount?: number } | null
  history?: { role?: string; content?: string }[]
  attachment?: { name?: string; content?: string } | null
  conversationId?: string
  mediaIds?: string[]
  messageId?: string
}

chatRoutes.post('/plan', async (c) => {
  const user = c.get('user')
  const body = await c.req.json().catch(() => null) as {
    question?: string
    agentIds?: string[]
    language?: string
  } | null
  const question = body?.question?.trim() ?? ''
  if (!question) return c.json({ error: 'กรุณาพิมพ์คำถาม' }, 400)
  if (question.length > 4000) return c.json({ error: 'คำถามยาวเกินไป' }, 413)
  const agentIds = Array.isArray(body?.agentIds)
    ? [...new Set(body.agentIds.filter((id): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id)))].slice(0, 8)
    : []
  const plan = await planChatResponse(
    user.id,
    question,
    agentIds,
    body?.language === 'en' ? 'en' : 'th',
  )
  return c.json({ plan })
})

type DurableObjectNamespaceLike = {
  idFromName(name: string): unknown
  get(id: unknown): { fetch(input: string, init?: RequestInit): Promise<Response> }
}

type ChatRunBody = ChatBody & {
  agents?: { id?: string; name?: string; color?: string; specialist?: string }[]
  assistantMessageIds?: string[]
  userContent?: string
}

async function dispatchChatRun(env: unknown, runId: string) {
  const bindings = env as { DB?: unknown; CHAT_RUNS?: DurableObjectNamespaceLike } | undefined
  if (bindings?.CHAT_RUNS) {
    const stub = bindings.CHAT_RUNS.get(bindings.CHAT_RUNS.idFromName(runId))
    const response = await stub.fetch('https://chat-run/start', {
      method: 'POST',
      body: JSON.stringify({ runId }),
    })
    if (!response.ok) throw new Error(`Background runner returned ${response.status}`)
    return
  }
  if (bindings?.DB) throw new Error('CHAT_RUNS binding is missing')
  void executeChatRun(runId)
}

chatRoutes.post('/runs', async (c) => {
  const user = c.get('user')
  const perMinute = await enforceRateLimit(c, `chat:min:${user.id}`, 5, 60 * 1000)
  if (perMinute) return perMinute
  const body = await c.req.json().catch(() => null) as ChatRunBody | null
  const question = body?.question?.trim() ?? ''
  if (!question) return c.json({ error: 'กรุณาพิมพ์คำถาม' }, 400)
  if (question.length > 4000) return c.json({ error: 'คำถามยาวเกินไป (สูงสุด 4,000 ตัวอักษร)' }, 413)
  const conversationId = typeof body?.conversationId === 'string' ? body.conversationId.trim() : ''
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(conversationId)) return c.json({ error: 'Conversation ID ไม่ถูกต้อง' }, 400)
  const rawMessageId = typeof body?.messageId === 'string' ? body.messageId.trim() : ''
  const messageId = /^[A-Za-z0-9_-]{1,100}$/.test(rawMessageId) ? rawMessageId : ''
  const rawMediaIds = Array.isArray(body?.mediaIds)
    ? body.mediaIds.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 100)
    : []
  const mediaIds = [...new Set(rawMediaIds)].slice(0, 4)
  if (rawMediaIds.length > 4) return c.json({ error: 'แนบรูปได้สูงสุด 4 รูปต่อข้อความ' }, 400)
  if (mediaIds.length > 0 && !messageId) return c.json({ error: 'ไม่พบรหัสข้อความสำหรับรูปแนบ' }, 400)
  const agents: ChatRunAgent[] = Array.isArray(body?.agents)
    ? body.agents
      .filter((agent): agent is { id: string; name: string; color: string; specialist?: string } =>
        typeof agent?.id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(agent.id) &&
        typeof agent?.name === 'string' && !!agent.name.trim() &&
        typeof agent?.color === 'string')
      .slice(0, 8)
      .map((agent) => ({
        id: agent.id,
        name: agent.name.trim().slice(0, 120),
        color: /^#[0-9a-f]{6}$/i.test(agent.color) ? agent.color : '#111827',
        specialist: specialistRoles.includes(agent.specialist as SpecialistType)
          ? agent.specialist as SpecialistType
          : 'general',
      }))
    : []
  if (agents.length === 0) return c.json({ error: 'ไม่พบ Agent สำหรับแชทนี้' }, 400)
  const assistantMessageIds = Array.isArray(body?.assistantMessageIds)
    ? body.assistantMessageIds.filter((id): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id)).slice(0, 8)
    : []
  if (assistantMessageIds.length !== agents.length) return c.json({ error: 'ข้อมูลข้อความตอบกลับไม่ถูกต้อง' }, 400)
  const quota = await checkAiQuota(user.id, user.plan, body?.language === 'en' ? 'en' : 'th')
  if (!quota.allowed) return c.json({ error: quota.message ?? 'โควตา AI เต็มแล้ว', code: 'AI_QUOTA_EXCEEDED', usage: quota.usage }, 429)
  if (mediaIds.length > 0) {
    try {
      await linkMessageMedia(user.id, messageId, mediaIds)
    } catch (error) {
      if (error instanceof MediaError) return c.json({ error: error.message }, error.status as 400 | 404 | 413)
      throw error
    }
  }
  let industry = body?.industry
  if (!industry) {
    try {
      industry = (await profileForUser(user.id)).id
    } catch {
      industry = undefined
    }
  }
  const history = Array.isArray(body?.history)
    ? body.history
      .filter((entry) => (entry?.role === 'user' || entry?.role === 'assistant') && typeof entry.content === 'string')
      .slice(-12)
      .map((entry) => ({ role: entry.role as 'user' | 'assistant', content: entry.content!.slice(0, 4000) }))
    : []
  const rawHandoff = body?.handoff
  const handoff = rawHandoff && typeof rawHandoff.fromAgentName === 'string' && rawHandoff.fromAgentName.trim()
    ? {
      fromAgentId: typeof rawHandoff.fromAgentId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(rawHandoff.fromAgentId) ? rawHandoff.fromAgentId : undefined,
      fromAgentName: rawHandoff.fromAgentName.trim().slice(0, 120),
      messageCount: typeof rawHandoff.messageCount === 'number' ? Math.max(0, Math.min(200, Math.round(rawHandoff.messageCount))) : undefined,
    }
    : null
  const attachment = body?.attachment && typeof body.attachment.name === 'string' && typeof body.attachment.content === 'string'
    ? { name: body.attachment.name.slice(0, 200), content: body.attachment.content.slice(0, 20000) }
    : null
  const payload: ChatRunPayload = {
    question,
    userContent: typeof body?.userContent === 'string' ? body.userContent.slice(0, 8000) : undefined,
    industry,
    language: body?.language === 'en' ? 'en' : 'th',
    specialistRole: specialistRoles.includes(body?.specialistRole as SpecialistType) ? body?.specialistRole as SpecialistType : 'general',
    agents,
    teamMode: body?.teamMode === true,
    teamAgentIds: Array.isArray(body?.teamAgentIds)
      ? [...new Set(body.teamAgentIds.filter((id): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id)))].slice(0, 8)
      : [],
    handoff,
    history,
    attachment,
    mediaIds,
    messageId,
    conversationId,
    assistantMessageIds,
    plan: user.plan,
  }
  try {
    const run = await createChatRun(user.id, payload)
    try {
      await dispatchChatRun(c.env, run.id)
    } catch (error) {
      await cancelChatRun(user.id, run.id).catch(() => undefined)
      return c.json({ error: error instanceof Error ? error.message : 'Background runner ไม่พร้อมใช้งาน' }, 503)
    }
    return c.json({ run }, 202)
  } catch (error) {
    if (error instanceof ChatRunError) return c.json({ error: error.message }, error.status as 400 | 409 | 500)
    throw error
  }
})

chatRoutes.get('/runs/active', async (c) => {
  return c.json({ runs: await listActiveChatRuns(c.get('user').id) })
})

chatRoutes.get('/runs/:id', async (c) => {
  const run = await getChatRun(c.get('user').id, c.req.param('id'))
  if (!run) return c.json({ error: 'ไม่พบงานนี้' }, 404)
  return c.json({ run })
})

chatRoutes.post('/runs/:id/cancel', async (c) => {
  const run = await cancelChatRun(c.get('user').id, c.req.param('id'))
  if (!run) return c.json({ error: 'ไม่พบงานนี้' }, 404)
  return c.json({ run })
})

chatRoutes.post('/stream', async (c) => {
  const user = c.get('user')
  const perMinute = await enforceRateLimit(c, `chat:min:${user.id}`, 5, 60 * 1000)
  if (perMinute) return perMinute
  const ip = clientIp(c)
  const perHour = await enforceRateLimit(c, `chat:hour:${user.id}:${ip}`, 30, 60 * 60 * 1000)
  if (perHour) return perHour
  const perIp = await enforceRateLimit(c, `chat:ip:${ip}`, 60, 60 * 60 * 1000)
  if (perIp) return perIp
  const perDay = await enforceRateLimit(c, `chat:day:${user.id}`, 200, 24 * 60 * 60 * 1000)
  if (perDay) return perDay
  const body = await c.req.json().catch(() => null) as ChatBody | null
  const rawMediaIds = Array.isArray(body?.mediaIds)
    ? body.mediaIds.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 100)
    : []
  const mediaIds = [...new Set(rawMediaIds)].slice(0, 4)
  if (rawMediaIds.length > 4) return c.json({ error: 'แนบรูปได้สูงสุด 4 รูปต่อข้อความ' }, 400)
  const rawMessageId = typeof body?.messageId === 'string' ? body.messageId.trim() : ''
  const messageId = /^[A-Za-z0-9_-]{1,100}$/.test(rawMessageId) ? rawMessageId : ''
  if (mediaIds.length > 0 && !messageId) {
    return c.json({ error: 'ไม่พบรหัสข้อความสำหรับรูปแนบ' }, 400)
  }
  const question = body?.question?.trim() || (mediaIds.length > 0 ? 'ช่วยวิเคราะห์รูปที่แนบให้หน่อย' : '')
  if (!question) return c.json({ error: 'กรุณาพิมพ์คำถาม' }, 400)
  if (question.length > 4000) return c.json({ error: 'คำถามยาวเกินไป (สูงสุด 4,000 ตัวอักษร)' }, 413)
  let industry = body?.industry
  if (!industry) {
    try {
      industry = (await profileForUser(user.id)).id
    } catch {
      industry = undefined
    }
  }

  const specialistRole = specialistRoles.includes(body?.specialistRole as SpecialistType)
    ? body?.specialistRole as SpecialistType
    : 'general'
  const agentIds = Array.isArray(body?.agentIds)
    ? body.agentIds.filter((id): id is string => typeof id === 'string').slice(0, 8)
    : []
  const rawAgentId = typeof body?.agentId === 'string' ? body.agentId.trim() : ''
  const agentId = /^[A-Za-z0-9_-]{1,100}$/.test(rawAgentId) ? rawAgentId : undefined
  const teamMode = body?.teamMode === true
  const teamAgentIds = Array.isArray(body?.teamAgentIds)
    ? [...new Set(body.teamAgentIds.filter((id): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id)))].slice(0, 8)
    : []
  const rawHandoff = body?.handoff
  const handoff = rawHandoff && typeof rawHandoff.fromAgentName === 'string' && rawHandoff.fromAgentName.trim()
    ? {
      fromAgentId: typeof rawHandoff.fromAgentId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(rawHandoff.fromAgentId)
        ? rawHandoff.fromAgentId
        : undefined,
      fromAgentName: rawHandoff.fromAgentName.trim().slice(0, 120),
      messageCount: typeof rawHandoff.messageCount === 'number'
        ? Math.max(0, Math.min(200, Math.round(rawHandoff.messageCount)))
        : undefined,
    }
    : null
  const history = Array.isArray(body?.history)
    ? body.history
      .filter((entry) => (entry?.role === 'user' || entry?.role === 'assistant') && typeof entry.content === 'string')
      .slice(-20)
      .map((entry) => ({ role: entry.role as 'user' | 'assistant', content: entry.content!.slice(0, 4000) }))
    : []
  const attachment = body?.attachment && typeof body.attachment.name === 'string' && typeof body.attachment.content === 'string'
    ? { name: body.attachment.name.slice(0, 200), content: body.attachment.content.slice(0, 20000) }
    : null

  const rawConversationId = typeof body?.conversationId === 'string' ? body.conversationId.trim() : ''
  const conversationId = /^[A-Za-z0-9_-]{1,100}$/.test(rawConversationId) ? rawConversationId : ''

  if (mediaIds.length > 0) {
    try {
      await linkMessageMedia(user.id, messageId, mediaIds)
    } catch (error) {
      if (error instanceof MediaError) {
        return c.json({ error: error.message }, error.status as 400 | 413 | 404)
      }
      throw error
    }
  }

  const quota = await checkAiQuota(
    user.id,
    user.plan,
    body?.language === 'en' ? 'en' : 'th',
  )
  if (!quota.allowed) {
    return c.json(
      { error: quota.message ?? 'โควตา AI เต็มแล้ว', code: 'AI_QUOTA_EXCEEDED', usage: quota.usage },
      429,
    )
  }

  let images: ChatImage[] = []
  if (mediaIds.length > 0) {
    try {
      images = await loadChatImages(user.id, mediaIds)
    } catch (error) {
      if (error instanceof MediaError) {
        return c.json({ error: error.message }, error.status as 400 | 413 | 404)
      }
      throw error
    }
  }

  const context: ChatContext = {
    question,
    industry,
    language: body?.language === 'en' ? 'en' : 'th',
    specialistRole,
    agentId,
    agentIds,
    teamMode,
    teamAgentIds,
    handoff,
    history,
    attachment,
    images,
    conversationId: conversationId || undefined,
    plan: user.plan,
    signal: c.req.raw.signal,
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false
      let usage: { inputTokens: number; outputTokens: number } | null = null
      const send = (event: unknown) => {
        if (closed || c.req.raw.signal.aborted) return
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
        } catch {
          closed = true
        }
      }
      try {
        for await (const event of streamAnswer(user.id, context)) {
          if (event.type === 'usage' && event.usage) {
            usage = event.usage
            continue
          }
          send(event)
        }
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return
        console.error('[chat] stream failed', error)
        send({ type: 'error', message: 'AI ตอบไม่สำเร็จ กรุณาลองใหม่' })
      } finally {
        if (usage) {
          await recordAiUsage(user.id, usage.inputTokens, usage.outputTokens).catch((error) => {
            console.error('[chat] failed to record AI usage', error)
          })
        }
        if (!closed) {
          try {
            controller.close()
          } catch {
            // The client may have disconnected mid-stream.
          }
        }
      }
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
})
