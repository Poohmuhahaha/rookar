import { db } from '../db'
import { newId, nowIso } from '../auth'
import { streamAnswer, type ChatContext } from './ai'
import { recordAiUsage } from './aiUsage'
import { loadChatImages } from './media'
import type { ChatMessage, ChatRun, ChatRunStatus, SpecialistType } from '../../src/types'

export type ChatRunAgent = {
  id: string
  name: string
  color: string
  specialist: SpecialistType
}

export type ChatRunPayload = {
  question: string
  userContent?: string
  industry?: string
  language: 'th' | 'en'
  specialistRole: SpecialistType
  agents: ChatRunAgent[]
  teamMode: boolean
  teamAgentIds: string[]
  handoff: ChatContext['handoff']
  history: ChatContext['history']
  attachment: ChatContext['attachment']
  mediaIds: string[]
  messageId: string
  conversationId: string
  assistantMessageIds: string[]
  plan: string
}

type ChatRunRow = {
  id: string
  user_id: string
  conversation_id: string
  status: ChatRunStatus
  payload_json: string
  messages_json: string
  error: string | null
  created_at: string
  updated_at: string
  finished_at: string | null
}

export class ChatRunError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'ChatRunError'
    this.status = status
  }
}

const activeControllers = new Map<string, AbortController>()
const activeRuns = new Set<string>()
const STALE_RUN_MS = 3 * 60 * 1000

function mapRun(row: ChatRunRow): ChatRun {
  let messages: ChatMessage[] = []
  try {
    messages = JSON.parse(row.messages_json) as ChatMessage[]
  } catch {
    messages = []
  }
  return {
    id: row.id,
    conversationId: row.conversation_id,
    status: row.status,
    messages,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finishedAt: row.finished_at,
  }
}

function isTerminal(status: ChatRunStatus) {
  return status === 'completed' || status === 'failed' || status === 'cancelled'
}

async function updateRun(
  runId: string,
  status: ChatRunStatus,
  messages: ChatMessage[],
  error: string | null = null,
  finished = false,
) {
  const now = nowIso()
  await db.query(
    `UPDATE chat_runs SET status = ?, messages_json = ?, error = ?, updated_at = ?, finished_at = ?
     WHERE id = ?`,
  ).run(status, JSON.stringify(messages), error, now, finished ? now : null, runId)
}

async function appendMessagesToConversation(userId: string, conversationId: string, messages: ChatMessage[]) {
  const row = await db
    .query<{ data_json: string }>('SELECT data_json FROM conversations WHERE user_id = ? AND id = ?')
    .get(userId, conversationId)
  if (!row) return
  let conversation: import('../../src/types').Conversation
  try {
    conversation = JSON.parse(row.data_json) as import('../../src/types').Conversation
  } catch {
    return
  }
  if (!Array.isArray(conversation.messages)) conversation.messages = []
  for (const message of messages) {
    const index = conversation.messages.findIndex((item) => item.id === message.id)
    const clean = { ...message, streaming: false }
    if (index >= 0) conversation.messages[index] = clean
    else conversation.messages.push(clean)
  }
  const lastAssistant = [...conversation.messages].reverse().find((message) => message.role === 'assistant' && message.content.trim())
  if (lastAssistant) conversation.preview = lastAssistant.content.replace(/\s+/g, ' ').slice(0, 120)
  conversation.updatedAt = nowIso()
  await db
    .query('UPDATE conversations SET data_json = ?, updated_at = ? WHERE user_id = ? AND id = ?')
    .run(JSON.stringify(conversation), conversation.updatedAt, userId, conversationId)
}

function isStaleRun(row: ChatRunRow) {
  if (row.status !== 'queued' && row.status !== 'running') return false
  const updated = Date.parse(row.updated_at)
  return Number.isFinite(updated) && Date.now() - updated > STALE_RUN_MS
}

async function expireStaleRun(row: ChatRunRow): Promise<ChatRun> {
  let messages: ChatMessage[] = []
  try {
    messages = JSON.parse(row.messages_json) as ChatMessage[]
  } catch {
    messages = []
  }
  for (const message of messages) {
    if (message.role !== 'assistant') continue
    message.streaming = false
    if (!message.content.trim()) message.content = 'การตอบถูกหยุดก่อนเสร็จ'
  }
  const now = nowIso()
  await updateRun(row.id, 'failed', messages, 'Background run timed out', true)
  await appendMessagesToConversation(row.user_id, row.conversation_id, messages).catch(() => undefined)
  return {
    ...mapRun(row),
    status: 'failed',
    messages,
    error: 'Background run timed out',
    updatedAt: now,
    finishedAt: now,
  }
}

export async function createChatRun(userId: string, payload: ChatRunPayload): Promise<ChatRun> {
  if (!payload.conversationId || !/^[A-Za-z0-9_-]{1,100}$/.test(payload.conversationId)) {
    throw new ChatRunError('Conversation ID ไม่ถูกต้อง')
  }
  if (payload.agents.length === 0) throw new ChatRunError('ไม่พบ Agent สำหรับแชทนี้')
  if (payload.assistantMessageIds.length !== payload.agents.length) {
    throw new ChatRunError('ข้อมูลข้อความตอบกลับไม่ถูกต้อง')
  }
  const conversation = await db
    .query<{ id: string }>('SELECT id FROM conversations WHERE user_id = ? AND id = ?')
    .get(userId, payload.conversationId)
  if (!conversation) throw new ChatRunError('ยังไม่ได้บันทึกบทสนทนา', 409)
  const id = newId('run')
  const now = nowIso()
  const messages: ChatMessage[] = payload.agents.map((agent, index) => ({
    id: payload.assistantMessageIds[index],
    role: 'assistant',
    content: '',
    streaming: true,
    citations: [],
    toolEvents: [],
    feedback: null,
    createdAt: now,
    agentId: agent.id,
    agentColor: agent.color,
    agentNames: [agent.name],
    answeredBy: agent.name,
    specialistRole: agent.specialist,
  }))
  await db.query(
    `INSERT INTO chat_runs
     (id, user_id, conversation_id, status, payload_json, messages_json, error, created_at, updated_at, finished_at)
     VALUES (?, ?, ?, 'queued', ?, ?, NULL, ?, ?, NULL)`,
  ).run(id, userId, payload.conversationId, JSON.stringify(payload), JSON.stringify(messages), now, now)
  const row = await db.query<ChatRunRow>('SELECT * FROM chat_runs WHERE id = ?').get(id)
  if (!row) throw new ChatRunError('สร้างงานไม่สำเร็จ', 500)
  return mapRun(row)
}

export async function getChatRun(userId: string, id: string): Promise<ChatRun | null> {
  const row = await db.query<ChatRunRow>('SELECT * FROM chat_runs WHERE id = ? AND user_id = ?').get(id, userId)
  if (!row) return null
  if (isStaleRun(row)) return expireStaleRun(row)
  return mapRun(row)
}

export async function listActiveChatRuns(userId: string): Promise<ChatRun[]> {
  const staleBefore = new Date(Date.now() - STALE_RUN_MS).toISOString()
  const now = nowIso()
  await db
    .query(
      `UPDATE chat_runs SET status = 'failed', error = 'Background run timed out', updated_at = ?, finished_at = ?
       WHERE user_id = ? AND status IN ('queued','running') AND updated_at < ?`,
    )
    .run(now, now, userId, staleBefore)
  const rows = await db
    .query<ChatRunRow>(
      `SELECT * FROM chat_runs WHERE user_id = ? AND status IN ('queued','running')
       ORDER BY created_at DESC LIMIT 20`,
    )
    .all(userId)
  return rows.map(mapRun)
}

export async function cancelChatRun(userId: string, id: string): Promise<ChatRun | null> {
  const row = await db.query<ChatRunRow>('SELECT * FROM chat_runs WHERE id = ? AND user_id = ?').get(id, userId)
  if (!row) return null
  if (!isTerminal(row.status)) {
    activeControllers.get(id)?.abort()
    if (!activeControllers.has(id)) {
      const messages = JSON.parse(row.messages_json) as ChatMessage[]
      await updateRun(id, 'cancelled', messages, null, true)
    }
  }
  return getChatRun(userId, id)
}

async function runOne(
  runId: string,
  userId: string,
  payload: ChatRunPayload,
  agent: ChatRunAgent,
  index: number,
  messages: ChatMessage[],
  controller: AbortController,
): Promise<{ inputTokens: number; outputTokens: number }> {
  const assistant = messages[index]
  let inputTokens = 0
  let outputTokens = 0
  let images: ChatContext['images'] = []
  if (payload.mediaIds.length > 0) {
    try {
      images = await loadChatImages(userId, payload.mediaIds)
    } catch {
      images = []
    }
  }
  const context: ChatContext = {
    question: payload.question,
    industry: payload.industry,
    language: payload.language,
    specialistRole: agent.specialist,
    agentId: agent.id,
    teamMode: payload.teamMode,
    teamAgentIds: payload.teamAgentIds,
    handoff: payload.handoff,
    history: payload.history,
    attachment: payload.attachment,
    images,
    conversationId: payload.conversationId,
    plan: payload.plan,
    signal: controller.signal,
  }
  let lastPersist = 0
  for await (const event of streamAnswer(userId, context)) {
    if (event.type === 'token') {
      assistant.content += event.value ?? ''
    } else if (event.type === 'citation' && event.citation) {
      assistant.citations ??= []
      assistant.citations.push(event.citation)
    } else if (event.type === 'tool_start' || event.type === 'tool_result') {
      if (event.tool) {
        assistant.toolEvents ??= []
        const key = event.tool.id || event.tool.name || String(assistant.toolEvents.length)
        const existing = assistant.toolEvents.findIndex((tool) => (tool.id || tool.name) === key)
        if (existing >= 0) assistant.toolEvents[existing] = { ...event.tool }
        else assistant.toolEvents.push({ ...event.tool })
      }
    } else if (event.type === 'usage') {
      inputTokens = event.usage?.inputTokens ?? inputTokens
      outputTokens = event.usage?.outputTokens ?? outputTokens
    } else if (event.type === 'error') {
      throw new Error(event.message ?? 'AI ไม่สามารถตอบได้')
    }
    if (Date.now() - lastPersist > 700) {
      lastPersist = Date.now()
      await updateRun(runId, 'running', messages).catch(() => undefined)
    }
  }
  assistant.streaming = false
  return { inputTokens, outputTokens }
}

export async function executeChatRun(runId: string): Promise<void> {
  if (activeRuns.has(runId)) return
  const row = await db.query<ChatRunRow>('SELECT * FROM chat_runs WHERE id = ?').get(runId)
  if (!row || isTerminal(row.status) || row.status === 'running') return
  const payload = JSON.parse(row.payload_json) as ChatRunPayload
  const messages = JSON.parse(row.messages_json) as ChatMessage[]
  const controller = new AbortController()
  activeRuns.add(runId)
  activeControllers.set(runId, controller)
  let inputTokens = 0
  let outputTokens = 0
  try {
    await updateRun(runId, 'running', messages)
    for (let index = 0; index < payload.agents.length; index += 1) {
      if (controller.signal.aborted) break
      const agent = payload.agents[index]
      const usage = await runOne(runId, row.user_id, payload, agent, index, messages, controller)
      inputTokens += usage.inputTokens
      outputTokens += usage.outputTokens
      if (index < payload.agents.length - 1) {
        await updateRun(runId, 'running', messages)
      }
    }
    for (const message of messages) message.streaming = false
    if (controller.signal.aborted) {
      await updateRun(runId, 'cancelled', messages, null, true)
    } else {
      await updateRun(runId, 'completed', messages, null, true)
      await appendMessagesToConversation(row.user_id, row.conversation_id, messages)
    }
    await recordAiUsage(row.user_id, inputTokens, outputTokens).catch((error) => {
      console.error('[chat-runs] failed to record usage', error)
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'AI ตอบไม่สำเร็จ'
    const cancelled = controller.signal.aborted || error instanceof Error && error.name === 'AbortError'
    for (const item of messages) {
      item.streaming = false
      if (!cancelled && !item.content.trim()) {
        item.error = true
        item.errorMessage = message
        item.content = `ขออภัยครับ ระบบไม่สามารถสร้างคำตอบได้ในขณะนี้\n${message}`
      }
    }
    await updateRun(runId, cancelled ? 'cancelled' : 'failed', messages, cancelled ? null : message, true)
    await appendMessagesToConversation(row.user_id, row.conversation_id, messages).catch(() => undefined)
  } finally {
    activeControllers.delete(runId)
    activeRuns.delete(runId)
  }
}
