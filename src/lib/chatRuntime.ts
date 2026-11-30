import { reactive } from 'vue'
import { createMessage, saveConversations, streamAiReply } from './mockApi'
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
}

const activeRuns = reactive(new Map<string, ActiveRun>())

export function isConversationStreaming(conversationId?: string | null): boolean {
  return conversationId ? activeRuns.has(conversationId) : false
}

export function stopConversationStream(conversationId?: string | null): void {
  if (!conversationId) return
  const run = activeRuns.get(conversationId)
  if (!run) return
  run.stopRequested = true
  run.controller.abort()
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

export function startConversationRun(options: StartRunOptions): boolean {
  const { conversation, history, agents, question } = options
  if (activeRuns.has(conversation.id)) return false

  const run: ActiveRun = {
    controller: new AbortController(),
    stopRequested: false,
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
      activeRuns.delete(conversation.id)
      options.onDone?.()
    }
  })()

  return true
}
