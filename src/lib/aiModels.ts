import { apiFetch } from './api/client'
import type { AiModel, AiModelTestResult } from '@/types'

export async function listAiModels(): Promise<AiModel[]> {
  const data = await apiFetch<{ models: AiModel[] }>('/admin/ai-models')
  return data.models
}

export async function createAiModel(input: {
  provider: string
  modelId: string
  label: string
  baseUrl: string
  isDefault?: boolean
}): Promise<AiModel> {
  const data = await apiFetch<{ model: AiModel }>('/admin/ai-models', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return data.model
}

export async function updateAiModel(id: string, input: {
  isActive?: boolean
  isDefault?: boolean
}): Promise<AiModel> {
  const data = await apiFetch<{ model: AiModel }>(`/admin/ai-models/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
  return data.model
}

export async function testAiModel(id: string): Promise<AiModelTestResult> {
  const data = await apiFetch<{ result: AiModelTestResult }>('/admin/ai-models/test', {
    method: 'POST',
    body: JSON.stringify({ id }),
  })
  return data.result
}
