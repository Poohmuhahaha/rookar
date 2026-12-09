import { reactive, toRaw } from 'vue'
import { createMessage, saveConversations, streamAiReply } from './mockApi'
import { cancelChatRun, getChatRun, startChatRun } from './chatRuns'
import { industryFocus } from './industryFocus'
import { locale } from './i18n'
import { pushToast } from './toast'
import { markdownToPlainText } from './markdown'
import type {
  AgentProfile,
  ChatHandoff,
  ChatMessage,
  Conversation,
  SpecialistType,
} from '@/types'

type RuntimeAgent = {
  agent: AgentProfile
  specialist: SpecialistType
}

type StartRunOptions = {
  history: Conversation[]
  conversation: Conversation
  agents: RuntimeAgent[]
  question: string
  userContent?: string
  userMessage?: ChatMessage
  attachment: { name: string; content: string } | null
  mediaIds?: string[]
  teamMode?: boolean
  teamAgentIds?: string[]
  handoff?: ChatHandoff | null
  onUpdate?: () => void
  onDone?: () => void
}

type ActiveRun = {
  controller: AbortController
  stopRequested: boolean
  runId?: string
  server?: boolean
  detached?: boolean
  lastActivityAt: number
}

const activeRuns = reactive(new Map<string, ActiveRun>())
const ACTIVE_RUN_IDLE_MS = 20_000

export function isConversationStreaming(conversationId?: string | null): boolean {
  if (!conversationId) return false
  const run = activeRuns.get(conversationId)
  return Boolean(run && Date.now() - run.lastActivityAt <= ACTIVE_RUN_IDLE_MS)
}

export function releaseStaleConversationRun(
  conversationId?: string | null,
  maxIdleMs = ACTIVE_RUN_IDLE_MS,
): boolean {
  if (!conversationId) return false
  const run = activeRuns.get(conversationId)
  if (!run || Date.now() - run.lastActivityAt <= maxIdleMs) return false
  run.stopRequested = true
  run.controller.abort()
  if (run.runId) void cancelChatRun(run.runId).catch(() => undefined)
  activeRuns.delete(conversationId)
  return true
}

if (typeof window !== 'undefined') {
  window.setInterval(() => {
    for (const conversationId of [...activeRuns.keys()]) {
      releaseStaleConversationRun(conversationId)
    }
  }, 5_000)
}

export function stopConversationStream(conversationId?: string | null): void {
  if (!conversationId) return
  const run = activeRuns.get(conversationId)
  if (!run) return
  run.stopRequested = true
  run.controller.abort()
  if (run.runId) void cancelChatRun(run.runId).catch(() => undefined)
}

export function detachAllConversationRuns(): void {
  for (const [conversationId, run] of activeRuns) {
    run.stopRequested = true
    run.detached = true
    if (!run.server) run.controller.abort()
    activeRuns.delete(conversationId)
  }
}

function messageHistory(conversation: Conversation, excludeId?: string) {
  return conversation.messages
    .filter((message) => message.id !== excludeId && message.content.trim() && !message.error && !message.streaming)
    .slice(-12)
    .map((message) => ({ role: message.role, content: message.content }))
}

function updateConversationPreview(conversation: Conversation) {
  const lastAnswer = [...conversation.messages]
    .reverse()
    .find((message) => message.role === 'assistant' && message.content.trim())
  if (lastAnswer) conversation.preview = markdownToPlainText(lastAnswer.content).slice(0, 120)
  conversation.updatedAt = new Date().toISOString()
}

function assistantFor(agent: AgentProfile, specialist: SpecialistType): ChatMessage {
  const message = createMessage('assistant')
  message.specialistRole = specialist
  message.agentId = agent.id
  message.agentColor = agent.color
  message.agentNames = [agent.name]
  message.answeredBy = agent.name
  return message
}

function startLegacyConversationRun(options: StartRunOptions): boolean {
  const { conversation, history, agents, question } = options
  if (activeRuns.has(conversation.id) && !releaseStaleConversationRun(conversation.id)) return false

  const run: ActiveRun = {
    controller: new AbortController(),
    stopRequested: false,
    lastActivityAt: Date.now(),
  }
  activeRuns.set(conversation.id, run)

  const userMessage = options.userMessage ?? reactive(createMessage('user', options.userContent ?? question))
  userMessage.specialistRole = userMessage.specialistRole ?? agents[0]?.specialist ?? 'general'
  userMessage.mediaIds = options.mediaIds ?? userMessage.mediaIds
  if (!options.userMessage) conversation.messages.push(userMessage)
  options.onUpdate?.()

  void (async () => {
    try {
      for (const { agent, specialist } of agents) {
        if (run.stopRequested) break
        const assistant = reactive(assistantFor(agent, specialist))
        conversation.messages.push(assistant)
        options.onUpdate?.()

        try {
          for await (const event of streamAiReply(question, {
            industryId: industryFocus.value,
            language: locale.value,
            specialistRole: specialist,
            agentId: agent.id,
            teamMode: options.teamMode ?? false,
            teamAgentIds: options.teamAgentIds ?? [],
            handoff: options.handoff ?? null,
            history: messageHistory(conversation, assistant.id),
            attachment: options.attachment,
            conversationId: conversation.id,
            mediaIds: options.mediaIds,
            messageId: userMessage.id,
            signal: run.controller.signal,
          })) {
            if (run.stopRequested) break
            run.lastActivityAt = Date.now()
            if (event.type === 'token') {
              assistant.content += event.value ?? ''
              options.onUpdate?.()
            } else if (event.type === 'citation' && event.citation) {
              assistant.citations?.push(event.citation)
              options.onUpdate?.()
            } else if (event.type === 'tool_start' || event.type === 'tool_result') {
              if (event.tool) {
                assistant.toolEvents ??= []
                const key = event.tool.id || event.tool.name || String(assistant.toolEvents.length)
                const existing = assistant.toolEvents.findIndex((tool) => (tool.id || tool.name) === key)
                if (existing >= 0) assistant.toolEvents[existing] = { ...event.tool }
                else assistant.toolEvents.push({ ...event.tool })
                options.onUpdate?.()
              }
            } else if (event.type === 'error') {
              throw new Error(event.message ?? 'AI ไม่สามารถตอบได้ในขณะนี้')
            }
          }
        } catch (error) {
          if (!run.stopRequested) {
            assistant.error = true
            assistant.errorMessage = error instanceof Error ? error.message : 'กรุณาลองใหม่'
            if (!assistant.content.trim()) {
              assistant.content = 'ขออภัยครับ ระบบไม่สามารถสร้างคำตอบได้ในขณะนี้ กรุณาลองถามอีกครั้ง'
            }
            pushToast('AI ตอบไม่สำเร็จ', {
              description: assistant.errorMessage,
              tone: 'error',
            })
          }
        } finally {
          if (run.stopRequested && !assistant.content.trim()) {
            assistant.content = 'หยุดการตอบแล้ว'
          }
          assistant.streaming = false
        }
      }
    } finally {
      if (run.stopRequested) {
        const pending = conversation.messages.filter((message) => message.streaming)
        for (const message of pending) {
          if (!message.content.trim()) message.content = 'หยุดการตอบแล้ว'
          message.streaming = false
        }
      }
      updateConversationPreview(conversation)
      saveConversations(history)
      if (toRaw(activeRuns.get(conversation.id)) === run) activeRuns.delete(conversation.id)
      options.onDone?.()
    }
  })()

  return true
}


function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function applyServerMessages(localMessages: ChatMessage[], remoteMessages: ChatMessage[]) {
  const byId = new Map(remoteMessages.map((message) => [message.id, message]))
  for (const local of localMessages) {
    const remote = byId.get(local.id)
    if (!remote) continue
    local.content = remote.content
    local.citations = remote.citations ?? []
    local.toolEvents = remote.toolEvents ?? []
    local.streaming = remote.streaming
    local.error = remote.error
    local.errorMessage = remote.errorMessage
  }
}

export function startConversationRun(options: StartRunOptions): boolean {
  const { conversation, history, agents, question } = options
  if (activeRuns.has(conversation.id) && !releaseStaleConversationRun(conversation.id)) return false

  const run: ActiveRun = {
    controller: new AbortController(),
    stopRequested: false,
    server: true,
    lastActivityAt: Date.now(),
  }
  activeRuns.set(conversation.id, run)

  const userMessage = options.userMessage ?? reactive(createMessage('user', options.userContent ?? question))
  userMessage.specialistRole = userMessage.specialistRole ?? agents[0]?.specialist ?? 'general'
  userMessage.mediaIds = options.mediaIds ?? userMessage.mediaIds
  if (!options.userMessage) conversation.messages.push(userMessage)

  const assistants = agents.map(({ agent, specialist }) => {
    const message = reactive(assistantFor(agent, specialist))
    conversation.messages.push(message)
    return message
  })
  options.onUpdate?.()

  void (async () => {
    try {
      await saveConversations(history)
      const serverRun = await startChatRun({
        question,
        userContent: options.userContent,
        industry: industryFocus.value,
        language: locale.value,
        specialistRole: agents[0]?.specialist ?? 'general',
        agents: agents.map(({ agent, specialist }) => ({
          id: agent.id,
          name: agent.name,
          color: agent.color,
          specialist,
        })),
        assistantMessageIds: assistants.map((message) => message.id),
        teamMode: options.teamMode ?? false,
        teamAgentIds: options.teamAgentIds ?? [],
        handoff: options.handoff ?? null,
        history: messageHistory(conversation).slice(-12),
        attachment: options.attachment,
        mediaIds: options.mediaIds ?? [],
        messageId: userMessage.id,
        conversationId: conversation.id,
      })
      run.runId = serverRun.id
      run.lastActivityAt = Date.now()
      if (run.stopRequested && !run.detached) await cancelChatRun(serverRun.id).catch(() => undefined)
      const queuedAt = Date.now()
      let lastUpdated = ''
      let lastChangeAt = Date.now()
      let lastSignature = ''
      let lastContentChangeAt = Date.now()
      while (!run.stopRequested) {
        const state = await getChatRun(serverRun.id)
        const signature = state.messages
          .map((message) => `${message.id}:${message.content.length}:${message.toolEvents?.length ?? 0}`)
          .join('|')
        if (signature !== lastSignature) {
          lastSignature = signature
          lastContentChangeAt = Date.now()
          run.lastActivityAt = Date.now()
        }
        applyServerMessages(assistants, state.messages)
        if (Date.now() - lastContentChangeAt > 15_000) {
          for (const assistant of assistants) assistant.streaming = false
        }
        options.onUpdate?.()
        if (state.updatedAt !== lastUpdated) {
          lastUpdated = state.updatedAt
          lastChangeAt = Date.now()
          run.lastActivityAt = Date.now()
        }
        const allMessagesDone = state.messages.length > 0 && state.messages.every((m) => !m.streaming && (m.content.trim().length > 0 || Boolean(m.error)))
        if (allMessagesDone || state.status === 'completed' || state.status === 'failed' || state.status === 'cancelled') break
        if (state.status === 'queued' && Date.now() - queuedAt > 15_000) {
          throw new Error('Background worker ยังไม่เริ่มทำงาน — กรุณาตรวจสอบ CHAT_RUNS binding')
        }
        if (Date.now() - lastChangeAt > 3 * 60 * 1000) {
          throw new Error('งานเบื้องหลังใช้เวลานานเกินไปหรือหยุดกลางทาง กรุณาลองถามอีกครั้ง')
        }
        await wait(250)
      }
      if (run.stopRequested && !run.detached) {
        for (const message of assistants) {
          if (!message.content.trim()) message.content = 'หยุดการตอบแล้ว'
          message.streaming = false
        }
      }
    } catch (error) {
      if (!run.detached) {
        for (const assistant of assistants) {
          assistant.streaming = false
          assistant.error = true
          assistant.errorMessage = error instanceof Error ? error.message : 'ไม่สามารถเริ่มงาน background ได้'
          if (!assistant.content.trim()) assistant.content = 'ขออภัยครับ ระบบไม่สามารถสร้างคำตอบได้ในขณะนี้ กรุณาลองถามอีกครั้ง'
        }
        pushToast('AI ตอบไม่สำเร็จ', {
          description: error instanceof Error ? error.message : 'ไม่สามารถเริ่มงาน background ได้',
          tone: 'error',
        })
      }
    } finally {
      if (toRaw(activeRuns.get(conversation.id)) === run) activeRuns.delete(conversation.id)
      if (!run.detached) {
        for (const assistant of assistants) assistant.streaming = false
        updateConversationPreview(conversation)
        await saveConversations(history)
      }
      options.onDone?.()
    }
  })()

  return true
}


function applyConversationMessages(conversation: Conversation, remoteMessages: ChatMessage[]) {
  const byId = new Map(remoteMessages.map((message) => [message.id, message]))
  for (const [id, remote] of byId) {
    const local = conversation.messages.find((message) => message.id === id)
    if (local) {
      local.content = remote.content
      local.citations = remote.citations ?? []
      local.toolEvents = remote.toolEvents ?? []
      local.streaming = remote.streaming
      local.error = remote.error
      local.errorMessage = remote.errorMessage
    } else {
      conversation.messages.push(reactive(remote))
    }
  }
}

export function resumeConversationRun(options: {
  history: Conversation[]
  conversation: Conversation
  runId: string
  onUpdate?: () => void
  onDone?: () => void
}): boolean {
  const { conversation, history, runId } = options
  if (activeRuns.has(conversation.id) && !releaseStaleConversationRun(conversation.id)) return false
  const run: ActiveRun = {
    controller: new AbortController(),
    stopRequested: false,
    runId,
    server: true,
    lastActivityAt: Date.now(),
  }
  activeRuns.set(conversation.id, run)

  void (async () => {
    try {
      let lastUpdated = ''
      let lastChangeAt = Date.now()
      let lastSignature = ''
      let lastContentChangeAt = Date.now()
      while (!run.stopRequested) {
        const state = await getChatRun(runId)
        const signature = state.messages
          .map((message) => `${message.id}:${message.content.length}:${message.toolEvents?.length ?? 0}`)
          .join('|')
        if (signature !== lastSignature) {
          lastSignature = signature
          lastContentChangeAt = Date.now()
          run.lastActivityAt = Date.now()
        }
        applyConversationMessages(conversation, state.messages)
        if (Date.now() - lastContentChangeAt > 15_000) {
          for (const message of conversation.messages) {
            if (message.role === 'assistant') message.streaming = false
          }
        }
        options.onUpdate?.()
        if (state.updatedAt !== lastUpdated) {
          lastUpdated = state.updatedAt
          lastChangeAt = Date.now()
          run.lastActivityAt = Date.now()
        }
        const allMessagesDone = state.messages.length > 0 && state.messages.every((m) => !m.streaming && (m.content.trim().length > 0 || Boolean(m.error)))
        if (allMessagesDone || state.status === 'completed' || state.status === 'failed' || state.status === 'cancelled') break
        if (Date.now() - lastChangeAt > 3 * 60 * 1000) {
          throw new Error('งานเบื้องหลังใช้เวลานานเกินไปหรือหยุดกลางทาง')
        }
        await wait(250)
      }
    } catch (error) {
      pushToast('ไม่สามารถติดตามงาน background', {
        description: error instanceof Error ? error.message : undefined,
        tone: 'error',
      })
    } finally {
      if (toRaw(activeRuns.get(conversation.id)) === run) activeRuns.delete(conversation.id)
      for (const message of conversation.messages) {
        if (message.streaming && message.role === 'assistant') {
          message.streaming = false
          if (!message.content.trim()) message.content = 'การตอบถูกหยุดก่อนเสร็จ'
        }
      }
      updateConversationPreview(conversation)
      await saveConversations(history)
      options.onDone?.()
    }
  })()
  return true
}

// Kept for fallback/reference while the server-side runtime is being adopted.
void startLegacyConversationRun
