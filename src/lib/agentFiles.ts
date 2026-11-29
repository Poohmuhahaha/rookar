import { apiFetch } from './api/client'
import type { AgentFile } from '@/types'

export async function listAgentFiles(agentId: string): Promise<AgentFile[]> {
  const data = await apiFetch<{ files: AgentFile[] }>(`/agents/${encodeURIComponent(agentId)}/files`)
  return data.files
}

export async function uploadAgentFile(agentId: string, file: File): Promise<AgentFile> {
  const form = new FormData()
  form.append('file', file)
  const data = await apiFetch<{ file: AgentFile }>(`/agents/${encodeURIComponent(agentId)}/files`, {
    method: 'POST',
    body: form,
  })
  return data.file
}

export async function deleteAgentFile(agentId: string, fileId: string): Promise<void> {
  await apiFetch<{ ok: true }>(
    `/agents/${encodeURIComponent(agentId)}/files/${encodeURIComponent(fileId)}`,
    { method: 'DELETE' },
  )
}
