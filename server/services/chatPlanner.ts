import type { AgentProfile, ChatPlan, ChatPlanMode } from '../../src/types'
import { db } from '../db'
import { getAiRuntimeConfig } from './aiModels'

type PlannerRow = {
  data_json: string
}

async function candidateAgents(userId: string, ids: string[]): Promise<AgentProfile[]> {
  const row = await db.query<PlannerRow>('SELECT data_json FROM user_agents WHERE user_id = ?').get(userId)
  if (!row) return []
  let agents: AgentProfile[] = []
  try {
    agents = JSON.parse(row.data_json) as AgentProfile[]
  } catch {
    return []
  }
  const allowed = new Set(ids)
  return agents
    .filter((agent) => agent.enabled !== false && (allowed.size === 0 || allowed.has(agent.id)))
    .slice(0, 6)
}

function fallbackPlan(question: string, agents: AgentProfile[]): ChatPlan {
  const agentIds = agents.map((agent) => agent.id)
  if (agents.length <= 1) {
    return { mode: 'single', agentIds, leadAgentId: agents[0]?.id, source: 'fallback' }
  }
  const individual = /(แต่ละคน|แยกคน|แยกความเห็น|ขอความเห็น|ความเห็นของแต่ละ|หลายมุม|individual|each agent|separate opinion)/i.test(question)
  if (individual) {
    return { mode: 'individual', agentIds: agentIds.slice(0, 4), leadAgentId: agentIds[0], source: 'fallback' }
  }
  return { mode: 'combined', agentIds, leadAgentId: agentIds[0], source: 'fallback' }
}

function extractJson(text: string): Record<string, unknown> | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]
  const raw = fenced ?? text
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>
  } catch {
    return null
  }
}

async function askPlanner(question: string, agents: AgentProfile[], language: 'th' | 'en'): Promise<ChatPlan | null> {
  const config = await getAiRuntimeConfig()
  if (!config.apiKey || config.provider === 'mock') return null
  const agentLines = agents.map((agent) => `- id: ${agent.id} | ${agent.name} | ${agent.role} | ${agent.category}`)
  const prompt = [
    'You route a request inside a group chat of business AI agents.',
    'Decide the best response mode and which agents should participate.',
    'Modes:',
    '- combined: one coherent answer that synthesizes multiple experts (lead may consult teammates). Use for analysis, strategy, planning, or tasks that need one deliverable.',
    '- individual: each relevant agent answers separately in their own bubble. Use when the user asks for each person’s opinion, separate answers, introductions, or independent deliverables.',
    '- single: only one agent is relevant.',
    'Return JSON only, with this shape:',
    '{"mode":"combined|individual|single","agentIds":["..."],"leadAgentId":"..."}',
    language === 'en' ? 'Answer language is English.' : 'คำถามเป็นภาษาไทย แต่ผลลัพธ์ JSON ต้องเป็นภาษาอังกฤษ',
    'Available agents:',
    ...agentLines,
    'Question:',
    question.slice(0, 4000),
  ].join('\n')

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await fetch(`${config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': config.userAgent,
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: 'system', content: 'You are a strict JSON router for multi-agent chats.' },
          { role: 'user', content: prompt },
        ],
        stream: false,
        temperature: 0.1,
        max_tokens: 300,
      }),
      signal: controller.signal,
    })
    if (!response.ok) return null
    const data = await response.json() as {
      choices?: { message?: { content?: string } }[]
    }
    const content = data.choices?.[0]?.message?.content ?? ''
    const parsed = extractJson(content)
    if (!parsed) return null
    const rawMode = typeof parsed.mode === 'string' ? parsed.mode : ''
    const mode: ChatPlanMode | null = rawMode === 'combined' || rawMode === 'individual' || rawMode === 'single'
      ? rawMode
      : null
    if (!mode) return null
    const allowed = new Map(agents.map((agent) => [agent.id, agent]))
    const agentIds = Array.isArray(parsed.agentIds)
      ? [...new Set(parsed.agentIds.filter((id): id is string => typeof id === 'string' && allowed.has(id)))].slice(0, 4)
      : []
    const leadAgentId = typeof parsed.leadAgentId === 'string' && allowed.has(parsed.leadAgentId)
      ? parsed.leadAgentId
      : agentIds[0]
    if (agentIds.length === 0) return null
    if (mode === 'individual' && agentIds.length < 2) {
      return { mode: 'single', agentIds: [agentIds[0]], leadAgentId: agentIds[0], source: 'ai' }
    }
    return { mode, agentIds, leadAgentId, source: 'ai' }
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

export async function planChatResponse(
  userId: string,
  question: string,
  requestedAgentIds: string[],
  language: 'th' | 'en',
): Promise<ChatPlan> {
  const agents = await candidateAgents(userId, requestedAgentIds)
  if (agents.length <= 1) return fallbackPlan(question, agents)
  const aiPlan = await askPlanner(question, agents, language)
  if (aiPlan) return aiPlan
  return fallbackPlan(question, agents)
}
