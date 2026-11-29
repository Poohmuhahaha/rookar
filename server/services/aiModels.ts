import { db } from '../db'
import { env } from '../env'
import { newId, nowIso } from '../auth'
import type { AiModel, AiModelTestResult } from '../../src/types'

type AiModelRow = {
  id: string
  provider: string
  model_id: string
  label: string
  base_url: string
  capabilities_json: string
  context_window: number | null
  input_cost_per_million: number | null
  output_cost_per_million: number | null
  is_active: number
  is_default: number
  fallback_model_id: string | null
  created_at: string
  updated_at: string
}

export type AiModelInput = {
  provider: string
  modelId: string
  label: string
  baseUrl: string
  capabilities?: string[]
  contextWindow?: number | null
  inputCostPerMillion?: number | null
  outputCostPerMillion?: number | null
  isActive?: boolean
  isDefault?: boolean
  fallbackModelId?: string | null
}

export type AiRuntimeConfig = {
  provider: string
  model: string
  baseUrl: string
  apiKey: string
  userAgent: string
  source: 'database' | 'env'
  recordId?: string
  fallbackModelId?: string | null
}

const COMPATIBLE_PROVIDERS = new Set(['openai', 'opencode', 'opencode-go', 'deepseek'])
const CACHE_TTL_MS = 30_000
const CAPABILITIES = new Set(['text', 'vision', 'tools', 'streaming'])
let cache: { expiresAt: number; config: AiRuntimeConfig } | null = null
let seedChecked = false

function parseCapabilities(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is string => typeof item === 'string' && CAPABILITIES.has(item))
  } catch {
    return []
  }
}

function toDto(row: AiModelRow): AiModel {
  return {
    id: row.id,
    provider: row.provider,
    modelId: row.model_id,
    label: row.label,
    baseUrl: row.base_url,
    capabilities: parseCapabilities(row.capabilities_json),
    contextWindow: row.context_window,
    inputCostPerMillion: row.input_cost_per_million,
    outputCostPerMillion: row.output_cost_per_million,
    isActive: Boolean(row.is_active),
    isDefault: Boolean(row.is_default),
    fallbackModelId: row.fallback_model_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function normalizeInput(input: Partial<AiModelInput>, existing?: AiModelRow): AiModelInput {
  const provider = (cleanText(input.provider, 40) || existing?.provider || 'opencode').toLowerCase()
  const modelId = cleanText(input.modelId, 160) || existing?.model_id || ''
  const label = cleanText(input.label, 160) || existing?.label || modelId
  const baseUrl = cleanText(input.baseUrl, 500) || existing?.base_url || env.openaiBaseUrl
  if (!/^https?:\/\/[^\s]+$/i.test(baseUrl)) throw new Error('Base URL ไม่ถูกต้อง')
  if (!modelId) throw new Error('กรุณาระบุ Model ID')
  if (!label) throw new Error('กรุณาระบุชื่อโมเดล')
  const capabilities = Array.isArray(input.capabilities)
    ? [...new Set(input.capabilities.filter((item): item is string => typeof item === 'string' && CAPABILITIES.has(item)))]
    : existing
      ? parseCapabilities(existing.capabilities_json)
      : ['text', 'tools', 'streaming']
  const contextWindow = input.contextWindow === undefined
    ? existing?.context_window ?? null
    : input.contextWindow === null ? null : Math.max(0, Math.round(Number(input.contextWindow) || 0))
  const inputCostPerMillion = input.inputCostPerMillion === undefined
    ? existing?.input_cost_per_million ?? null
    : input.inputCostPerMillion === null ? null : Math.max(0, Number(input.inputCostPerMillion) || 0)
  const outputCostPerMillion = input.outputCostPerMillion === undefined
    ? existing?.output_cost_per_million ?? null
    : input.outputCostPerMillion === null ? null : Math.max(0, Number(input.outputCostPerMillion) || 0)
  return {
    provider,
    modelId,
    label,
    baseUrl,
    capabilities,
    contextWindow,
    inputCostPerMillion,
    outputCostPerMillion,
    isActive: input.isActive ?? (existing ? Boolean(existing.is_active) : true),
    isDefault: input.isDefault ?? (existing ? Boolean(existing.is_default) : false),
    fallbackModelId: input.fallbackModelId === undefined ? existing?.fallback_model_id ?? null : input.fallbackModelId,
  }
}

function envRuntimeConfig(): AiRuntimeConfig {
  const provider = (env.aiProvider || 'mock').toLowerCase()
  return {
    provider,
    model: env.openaiModel,
    baseUrl: env.openaiBaseUrl,
    apiKey: COMPATIBLE_PROVIDERS.has(provider) ? env.openaiApiKey : '',
    userAgent: env.openaiUserAgent,
    source: 'env',
    fallbackModelId: null,
  }
}

async function ensureSeed() {
  if (seedChecked) return
  seedChecked = true
  try {
    const count = await db.query<{ count: number }>('SELECT COUNT(*) AS count FROM ai_models').get()
    if ((count?.count ?? 0) > 0) return
    const now = nowIso()
    await db.query(
      `INSERT INTO ai_models
       (id, provider, model_id, label, base_url, capabilities_json, context_window,
        input_cost_per_million, output_cost_per_million, is_active, is_default,
        fallback_model_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, NULL, ?, ?)`,
    ).run(
      newId('model'),
      (env.aiProvider || 'opencode').toLowerCase(),
      env.openaiModel,
      env.openaiModel,
      env.openaiBaseUrl,
      JSON.stringify(['text', 'tools', 'streaming']),
      null,
      null,
      null,
      now,
      now,
    )
    invalidateAiConfigCache()
  } catch {
    // Before migration 0015 exists, runtime falls back to env values.
  }
}

export function invalidateAiConfigCache() {
  cache = null
}

export async function listAiModels(): Promise<AiModel[]> {
  await ensureSeed()
  try {
    const rows = await db
      .query<AiModelRow>('SELECT * FROM ai_models ORDER BY is_default DESC, is_active DESC, created_at ASC')
      .all()
    return rows.map(toDto)
  } catch {
    return []
  }
}

export async function getAiRuntimeConfig(): Promise<AiRuntimeConfig> {
  if (cache && cache.expiresAt > Date.now()) return cache.config
  await ensureSeed()
  let config = envRuntimeConfig()
  try {
    const row = await db
      .query<AiModelRow>('SELECT * FROM ai_models WHERE is_active = 1 ORDER BY is_default DESC, created_at ASC LIMIT 1')
      .get()
    if (row) {
      const provider = row.provider.toLowerCase()
      config = {
        provider,
        model: row.model_id,
        baseUrl: row.base_url,
        apiKey: COMPATIBLE_PROVIDERS.has(provider) ? env.openaiApiKey : '',
        userAgent: env.openaiUserAgent,
        source: 'database',
        recordId: row.id,
        fallbackModelId: row.fallback_model_id,
      }
    }
  } catch {
    // Keep env fallback.
  }
  cache = { expiresAt: Date.now() + CACHE_TTL_MS, config }
  return config
}

export async function createAiModel(input: Partial<AiModelInput>): Promise<AiModel> {
  await ensureSeed()
  const normalized = normalizeInput(input)
  const now = nowIso()
  const id = newId('model')
  const isDefault = normalized.isDefault === true
  if (isDefault) await db.query('UPDATE ai_models SET is_default = 0, updated_at = ? WHERE is_default = 1').run(now)
  await db.query(
    `INSERT INTO ai_models
     (id, provider, model_id, label, base_url, capabilities_json, context_window,
      input_cost_per_million, output_cost_per_million, is_active, is_default,
      fallback_model_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    normalized.provider,
    normalized.modelId,
    normalized.label,
    normalized.baseUrl,
    JSON.stringify(normalized.capabilities),
    normalized.contextWindow ?? null,
    normalized.inputCostPerMillion ?? null,
    normalized.outputCostPerMillion ?? null,
    normalized.isActive ? 1 : 0,
    isDefault ? 1 : 0,
    normalized.fallbackModelId ?? null,
    now,
    now,
  )
  invalidateAiConfigCache()
  const row = await db.query<AiModelRow>('SELECT * FROM ai_models WHERE id = ?').get(id)
  if (!row) throw new Error('สร้างโมเดลไม่สำเร็จ')
  return toDto(row)
}

export async function updateAiModel(id: string, input: Partial<AiModelInput>): Promise<AiModel> {
  const existing = await db.query<AiModelRow>('SELECT * FROM ai_models WHERE id = ?').get(id)
  if (!existing) throw new Error('ไม่พบโมเดล')
  const normalized = normalizeInput(input, existing)
  const now = nowIso()
  const isDefault = normalized.isDefault === true
  if (isDefault) await db.query('UPDATE ai_models SET is_default = 0, updated_at = ? WHERE is_default = 1').run(now)
  await db.query(
    `UPDATE ai_models SET provider = ?, model_id = ?, label = ?, base_url = ?,
      capabilities_json = ?, context_window = ?, input_cost_per_million = ?,
      output_cost_per_million = ?, is_active = ?, is_default = ?,
      fallback_model_id = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    normalized.provider,
    normalized.modelId,
    normalized.label,
    normalized.baseUrl,
    JSON.stringify(normalized.capabilities),
    normalized.contextWindow ?? null,
    normalized.inputCostPerMillion ?? null,
    normalized.outputCostPerMillion ?? null,
    normalized.isActive ? 1 : 0,
    isDefault ? 1 : 0,
    normalized.fallbackModelId ?? null,
    now,
    id,
  )
  invalidateAiConfigCache()
  const row = await db.query<AiModelRow>('SELECT * FROM ai_models WHERE id = ?').get(id)
  if (!row) throw new Error('อัปเดตโมเดลไม่สำเร็จ')
  return toDto(row)
}

export async function testAiModel(input: Partial<AiModelInput> & { id?: string }): Promise<AiModelTestResult> {
  let modelId = cleanText(input.modelId, 160)
  let baseUrl = cleanText(input.baseUrl, 500)
  let provider = cleanText(input.provider, 40)
  if (input.id) {
    const row = await db.query<AiModelRow>('SELECT * FROM ai_models WHERE id = ?').get(input.id)
    if (!row) throw new Error('ไม่พบโมเดล')
    modelId = modelId || row.model_id
    baseUrl = baseUrl || row.base_url
    provider = provider || row.provider
  }
  if (!modelId) throw new Error('กรุณาระบุ Model ID')
  if (!baseUrl) throw new Error('กรุณาระบุ Base URL')
  if (!COMPATIBLE_PROVIDERS.has(provider.toLowerCase())) throw new Error('Provider นี้ยังไม่รองรับการทดสอบ')
  if (!env.openaiApiKey) throw new Error('ยังไม่ได้ตั้งค่า OPENAI_API_KEY')
  const started = Date.now()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 20_000)
  try {
    const response = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.openaiApiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': env.openaiUserAgent,
      },
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: 'user', content: 'Reply with the single word OK.' }],
        max_tokens: 8,
        stream: false,
      }),
      signal: controller.signal,
    })
    const latencyMs = Date.now() - started
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      return { ok: false, modelId, latencyMs, status: response.status, message: detail.slice(0, 300) || `HTTP ${response.status}` }
    }
    return { ok: true, modelId, latencyMs }
  } catch (error) {
    return {
      ok: false,
      modelId,
      latencyMs: Date.now() - started,
      message: error instanceof Error ? error.message : 'เชื่อมต่อไม่สำเร็จ',
    }
  } finally {
    clearTimeout(timeout)
  }
}
