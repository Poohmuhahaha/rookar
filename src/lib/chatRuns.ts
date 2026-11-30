import { apiFetch } from './api/client'
import type { ChatHandoff, ChatRun, SpecialistType } from '@/types'

export type StartChatRunInput = {
  question: string
  userContent?: string
  industry?: string | null
  language: 'th' | 'en'
  specialistRole: SpecialistType
  agents: { id: string; name: string; color: string; specialist: SpecialistType }[]
  assistantMessageIds: string[]
  teamMode: boolean
  teamAgentIds: string[]
  handoff: ChatHandoff | null
  history: { role: 'user' | 'assistant'; content: string }[]
  attachment: { name: string; content: string } | null
  mediaIds: string[]
  messageId: string
  conversationId: string
}

export async function startChatRun(input: StartChatRunInput): Promise<ChatRun> {
  const data = await apiFetch<{ run: ChatRun }>('/chat/runs', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return data.run
}

export async function getChatRun(id: string): Promise<ChatRun> {
  const data = await apiFetch<{ run: ChatRun }>(`/chat/runs/${encodeURIComponent(id)}`)
  return data.run
}

export async function cancelChatRun(id: string): Promise<ChatRun> {
  const data = await apiFetch<{ run: ChatRun }>(`/chat/runs/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
  })
  return data.run
}

export async function listActiveChatRuns(): Promise<ChatRun[]> {
  const data = await apiFetch<{ runs: ChatRun[] }>('/chat/runs/active')
  return data.runs
}
