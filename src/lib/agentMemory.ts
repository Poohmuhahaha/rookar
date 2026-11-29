import { apiFetch } from './api/client'
import type { AgentMemory, AgentMemoryScope } from '@/types'

export async function listAgentMemories(agentId: string): Promise<AgentMemory[]> {
  const data = await apiFetch<{ memories: AgentMemory[] }>(`/agents/${encodeURIComponent(agentId)}/memories`)
  return data.memories
}

export async function createAgentMemory(
  agentId: string,
  input: { content: string; scope: AgentMemoryScope; conversationId?: string | null },
): Promise<AgentMemory> {
  const data = await apiFetch<{ memory: AgentMemory }>(`/agents/${encodeURIComponent(agentId)}/memories`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return data.memory
}

export async function deleteAgentMemory(agentId: string, memoryId: string): Promise<void> {
  await apiFetch<{ ok: true }>(
    `/agents/${encodeURIComponent(agentId)}/memories/${encodeURIComponent(memoryId)}`,
    { method: 'DELETE' },
  )
}
