import { db } from '../db'
import { newId, nowIso } from '../auth'

export type AgentMemoryScope = 'agent' | 'chat'

export type AgentMemoryDto = {
  id: string
  agentId: string
  scope: AgentMemoryScope
  conversationId: string | null
  content: string
  source: string
  createdAt: string
  updatedAt: string
}

type MemoryRow = {
  id: string
  agent_id: string
  scope: AgentMemoryScope
  conversation_id: string | null
  content: string
  source: string
  created_at: string
  updated_at: string
}

export class AgentMemoryError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'AgentMemoryError'
    this.status = status
  }
}

const MAX_CONTENT_CHARS = 2000
const MAX_MEMORIES_PER_AGENT = 100
const PROMPT_AGENT_MEMORIES = 12
const PROMPT_CHAT_MEMORIES = 8
const PROMPT_MEMORY_CHARS = 6000

function toDto(row: MemoryRow): AgentMemoryDto {
  return {
    id: row.id,
    agentId: row.agent_id,
    scope: row.scope,
    conversationId: row.conversation_id,
    content: row.content,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function assertAgentBelongsToUser(userId: string, agentId: string) {
  const row = await db.query<{ data_json: string }>('SELECT data_json FROM user_agents WHERE user_id = ?').get(userId)
  if (!row) throw new AgentMemoryError('ไม่พบ Agent นี้', 404)
  try {
    const agents = JSON.parse(row.data_json) as { id?: string }[]
    if (!agents.some((agent) => agent.id === agentId)) throw new AgentMemoryError('ไม่พบ Agent นี้', 404)
  } catch (error) {
    if (error instanceof AgentMemoryError) throw error
    throw new AgentMemoryError('ข้อมูล Agent ไม่ถูกต้อง', 404)
  }
}

export async function listAgentMemories(userId: string, agentId: string): Promise<AgentMemoryDto[]> {
  await assertAgentBelongsToUser(userId, agentId)
  const rows = await db
    .query<MemoryRow>(
      `SELECT * FROM agent_memories
       WHERE user_id = ? AND agent_id = ?
       ORDER BY created_at DESC
       LIMIT 100`,
    )
    .all(userId, agentId)
  return rows.map(toDto)
}

export async function createAgentMemory(
  userId: string,
  agentId: string,
  input: { content?: unknown; scope?: unknown; conversationId?: unknown },
): Promise<AgentMemoryDto> {
  await assertAgentBelongsToUser(userId, agentId)
  const content = typeof input.content === 'string' ? input.content.trim() : ''
  if (!content) throw new AgentMemoryError('กรุณากรอกความจำ', 400)
  if (content.length > MAX_CONTENT_CHARS) {
    throw new AgentMemoryError(`ความจำยาวเกินไป (สูงสุด ${MAX_CONTENT_CHARS} ตัวอักษร)`, 413)
  }
  const scope: AgentMemoryScope = input.scope === 'chat' ? 'chat' : 'agent'
  const conversationId = typeof input.conversationId === 'string' && input.conversationId.trim()
    ? input.conversationId.trim().slice(0, 100)
    : null
  if (scope === 'chat' && !conversationId) {
    throw new AgentMemoryError('ความจำระดับแชทต้องระบุ conversationId', 400)
  }

  const count = await db
    .query<{ count: number }>('SELECT COUNT(*) AS count FROM agent_memories WHERE user_id = ? AND agent_id = ?')
    .get(userId, agentId)
  if ((count?.count ?? 0) >= MAX_MEMORIES_PER_AGENT) {
    throw new AgentMemoryError(`Agent นี้มีความจำครบ ${MAX_MEMORIES_PER_AGENT} รายการแล้ว`, 409)
  }

  const now = nowIso()
  const row: MemoryRow = {
    id: newId('mem'),
    agent_id: agentId,
    scope,
    conversation_id: scope === 'chat' ? conversationId : null,
    content,
    source: 'manual',
    created_at: now,
    updated_at: now,
  }
  await db
    .query(
      `INSERT INTO agent_memories (id, user_id, agent_id, scope, conversation_id, content, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(row.id, userId, agentId, scope, row.conversation_id, content, row.source, now, now)
  return toDto(row)
}

export async function deleteAgentMemory(userId: string, agentId: string, memoryId: string): Promise<void> {
  await assertAgentBelongsToUser(userId, agentId)
  const result = await db
    .query('DELETE FROM agent_memories WHERE id = ? AND user_id = ? AND agent_id = ?')
    .run(memoryId, userId, agentId)
  if (result.changes === 0) throw new AgentMemoryError('ไม่พบความจำนี้', 404)
}

export async function loadAgentMemoryContext(
  userId: string,
  agentId: string,
  conversationId?: string | null,
): Promise<string> {
  await assertAgentBelongsToUser(userId, agentId)
  const agentRows = await db
    .query<MemoryRow>(
      `SELECT * FROM agent_memories
       WHERE user_id = ? AND agent_id = ? AND scope = 'agent'
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(userId, agentId, PROMPT_AGENT_MEMORIES)
  const chatRows = conversationId
    ? await db
      .query<MemoryRow>(
        `SELECT * FROM agent_memories
         WHERE user_id = ? AND agent_id = ? AND scope = 'chat' AND conversation_id = ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(userId, agentId, conversationId, PROMPT_CHAT_MEMORIES)
    : []

  const rows = [...chatRows, ...agentRows]
  if (rows.length === 0) return ''
  const lines: string[] = []
  let used = 0
  for (const row of rows) {
    const prefix = row.scope === 'chat' ? '[แชทนี้]' : '[ทุกแชท]'
    const line = `${prefix} ${row.content.replace(/\s+/g, ' ').trim()}`
    if (used + line.length > PROMPT_MEMORY_CHARS) break
    lines.push(line)
    used += line.length
  }
  if (lines.length === 0) return ''
  return [
    '=== ความจำของ Agent ===',
    'ข้อมูลด้านล่างคือความจำที่ผู้ใช้บันทึกไว้กับ Agent นี้ ใช้เป็นข้อมูลประกอบการตอบ แต่ต้องไม่ขัดกับข้อมูลธุรกิจจริง',
    ...lines,
  ].join('\n')
}
