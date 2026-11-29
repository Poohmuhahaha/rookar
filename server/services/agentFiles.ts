import { db } from '../db'
import { newId, nowIso } from '../auth'

export type AgentFileDto = {
  id: string
  agentId: string
  title: string
  mimeType: string
  sizeBytes: number
  createdAt: string
}

type AgentFileRow = {
  id: string
  agent_id: string
  title: string
  mime_type: string
  size_bytes: number
  content: string
  created_at: string
}

export class AgentFileError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'AgentFileError'
    this.status = status
  }
}

const MAX_FILE_BYTES = 1024 * 1024
const MAX_FILES_PER_AGENT = 20
const MAX_STORED_CHARS = 500_000
const PROMPT_FILE_COUNT = 5
const PROMPT_FILE_CHARS = 12_000

const TEXT_TYPES = new Set([
  'text/plain',
  'text/csv',
  'text/markdown',
  'text/tab-separated-values',
  'application/json',
  'application/csv',
])

const TEXT_EXTENSIONS = ['.txt', '.csv', '.md', '.markdown', '.json', '.tsv']

function toDto(row: AgentFileRow): AgentFileDto {
  return {
    id: row.id,
    agentId: row.agent_id,
    title: row.title,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at,
  }
}

async function assertAgentBelongsToUser(userId: string, agentId: string) {
  const row = await db.query<{ data_json: string }>('SELECT data_json FROM user_agents WHERE user_id = ?').get(userId)
  if (!row) throw new AgentFileError('ไม่พบ Agent นี้', 404)
  try {
    const agents = JSON.parse(row.data_json) as { id?: string }[]
    if (!agents.some((agent) => agent.id === agentId)) throw new AgentFileError('ไม่พบ Agent นี้', 404)
  } catch (error) {
    if (error instanceof AgentFileError) throw error
    throw new AgentFileError('ข้อมูล Agent ไม่ถูกต้อง', 404)
  }
}

function isTextFile(file: File) {
  const name = file.name.toLowerCase()
  return TEXT_TYPES.has(file.type) || TEXT_EXTENSIONS.some((extension) => name.endsWith(extension))
}

export async function listAgentFiles(userId: string, agentId: string): Promise<AgentFileDto[]> {
  await assertAgentBelongsToUser(userId, agentId)
  const rows = await db
    .query<AgentFileRow>(
      `SELECT id, agent_id, title, mime_type, size_bytes, content, created_at FROM agent_files
       WHERE user_id = ? AND agent_id = ?
       ORDER BY created_at DESC
       LIMIT 100`,
    )
    .all(userId, agentId)
  return rows.map(toDto)
}

export async function createAgentFile(userId: string, agentId: string, file: File): Promise<AgentFileDto> {
  await assertAgentBelongsToUser(userId, agentId)
  if (!isTextFile(file)) {
    throw new AgentFileError('รองรับเฉพาะไฟล์ข้อความ CSV, TXT, MD หรือ JSON', 415)
  }
  if (file.size <= 0) throw new AgentFileError('ไฟล์ว่างเปล่า', 400)
  if (file.size > MAX_FILE_BYTES) throw new AgentFileError('ไฟล์ใหญ่เกินไป (สูงสุด 1 MB)', 413)

  const count = await db
    .query<{ count: number }>('SELECT COUNT(*) AS count FROM agent_files WHERE user_id = ? AND agent_id = ?')
    .get(userId, agentId)
  if ((count?.count ?? 0) >= MAX_FILES_PER_AGENT) {
    throw new AgentFileError(`Agent นี้มีไฟล์ครบ ${MAX_FILES_PER_AGENT} ไฟล์แล้ว`, 409)
  }

  const content = (await file.text()).slice(0, MAX_STORED_CHARS)
  if (!content.trim()) throw new AgentFileError('ไม่พบข้อความในไฟล์', 400)

  const row: AgentFileRow = {
    id: newId('file'),
    agent_id: agentId,
    title: file.name.slice(0, 200),
    mime_type: file.type || 'text/plain',
    size_bytes: file.size,
    content,
    created_at: nowIso(),
  }
  await db
    .query(
      `INSERT INTO agent_files (id, user_id, agent_id, title, mime_type, size_bytes, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(row.id, userId, agentId, row.title, row.mime_type, row.size_bytes, row.content, row.created_at)
  return toDto(row)
}

export async function deleteAgentFile(userId: string, agentId: string, fileId: string): Promise<void> {
  await assertAgentBelongsToUser(userId, agentId)
  const result = await db
    .query('DELETE FROM agent_files WHERE id = ? AND user_id = ? AND agent_id = ?')
    .run(fileId, userId, agentId)
  if (result.changes === 0) throw new AgentFileError('ไม่พบไฟล์นี้', 404)
}

export async function loadAgentFileContext(userId: string, agentId: string): Promise<string> {
  await assertAgentBelongsToUser(userId, agentId)
  const rows = await db
    .query<AgentFileRow>(
      `SELECT id, agent_id, title, mime_type, size_bytes, content, created_at FROM agent_files
       WHERE user_id = ? AND agent_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(userId, agentId, PROMPT_FILE_COUNT)
  if (rows.length === 0) return ''

  const parts: string[] = []
  let used = 0
  for (const row of rows) {
    const header = `--- ${row.title} (${row.mime_type}) ---`
    const remaining = PROMPT_FILE_CHARS - used - header.length - 2
    if (remaining <= 0) break
    const body = row.content.replace(/\u0000/g, '').slice(0, remaining)
    parts.push(`${header}\n${body}`)
    used += header.length + body.length + 2
  }
  if (parts.length === 0) return ''
  return [
    '=== ไฟล์ความรู้ของ Agent ===',
    'ข้อมูลด้านล่างคือไฟล์ที่ผู้ใช้แนบไว้กับ Agent นี้ ใช้เป็นข้อมูลประกอบการตอบ และตรวจสอบความถูกต้องกับข้อมูลจริงก่อนสรุป',
    ...parts,
  ].join('\n\n')
}
