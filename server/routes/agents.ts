import { Hono } from 'hono'
import { db } from '../db'
import { nowIso } from '../auth'
import type { AppEnv } from '../types'
import type { AgentProfile } from '../../src/types'
import {
  AgentMemoryError,
  createAgentMemory,
  deleteAgentMemory,
  listAgentMemories,
} from '../services/agentMemories'
import {
  AgentFileError,
  createAgentFile,
  deleteAgentFile,
  listAgentFiles,
} from '../services/agentFiles'

export const agentRoutes = new Hono<AppEnv>()

agentRoutes.get('/', async (c) => {
  const row = await db.query<{ data_json: string }>('SELECT data_json FROM user_agents WHERE user_id = ?').get(c.get('user').id)
  if (!row) return c.json({ agents: null })
  try {
    return c.json({ agents: JSON.parse(row.data_json) as AgentProfile[] })
  } catch {
    return c.json({ agents: null })
  }
})

agentRoutes.put('/', async (c) => {
  const body = await c.req.json().catch(() => null) as { agents?: AgentProfile[] } | null
  if (!Array.isArray(body?.agents) || body.agents.length > 50) return c.json({ error: 'ข้อมูล Agent ไม่ถูกต้อง' }, 400)
  await db.query(
    `INSERT INTO user_agents (user_id, data_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`,
  ).run(c.get('user').id, JSON.stringify(body.agents), nowIso())
  return c.json({ ok: true })
})


agentRoutes.get('/:agentId/memories', async (c) => {
  const agentId = c.req.param('agentId')
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(agentId)) return c.json({ error: 'Agent ID ไม่ถูกต้อง' }, 400)
  try {
    return c.json({ memories: await listAgentMemories(c.get('user').id, agentId) })
  } catch (error) {
    if (error instanceof AgentMemoryError) return c.json({ error: error.message }, error.status as 400 | 404 | 409 | 413)
    throw error
  }
})

agentRoutes.post('/:agentId/memories', async (c) => {
  const agentId = c.req.param('agentId')
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(agentId)) return c.json({ error: 'Agent ID ไม่ถูกต้อง' }, 400)
  const body = await c.req.json().catch(() => null) as {
    content?: unknown
    scope?: unknown
    conversationId?: unknown
  } | null
  if (!body) return c.json({ error: 'ข้อมูลความจำไม่ถูกต้อง' }, 400)
  try {
    const memory = await createAgentMemory(c.get('user').id, agentId, body)
    return c.json({ memory }, 201)
  } catch (error) {
    if (error instanceof AgentMemoryError) return c.json({ error: error.message }, error.status as 400 | 404 | 409 | 413)
    throw error
  }
})

agentRoutes.delete('/:agentId/memories/:memoryId', async (c) => {
  const agentId = c.req.param('agentId')
  const memoryId = c.req.param('memoryId')
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(agentId) || !/^[A-Za-z0-9_-]{1,100}$/.test(memoryId)) {
    return c.json({ error: 'Memory ID ไม่ถูกต้อง' }, 400)
  }
  try {
    await deleteAgentMemory(c.get('user').id, agentId, memoryId)
    return c.json({ ok: true })
  } catch (error) {
    if (error instanceof AgentMemoryError) return c.json({ error: error.message }, error.status as 400 | 404 | 409 | 413)
    throw error
  }
})


agentRoutes.get('/:agentId/files', async (c) => {
  const agentId = c.req.param('agentId')
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(agentId)) return c.json({ error: 'Agent ID ไม่ถูกต้อง' }, 400)
  try {
    return c.json({ files: await listAgentFiles(c.get('user').id, agentId) })
  } catch (error) {
    if (error instanceof AgentFileError) return c.json({ error: error.message }, error.status as 400 | 404 | 409 | 413 | 415)
    throw error
  }
})

agentRoutes.post('/:agentId/files', async (c) => {
  const agentId = c.req.param('agentId')
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(agentId)) return c.json({ error: 'Agent ID ไม่ถูกต้อง' }, 400)
  try {
    const body = await c.req.parseBody()
    const file = body.file
    if (!(file instanceof File)) return c.json({ error: 'ไม่พบไฟล์ที่อัปโหลด' }, 400)
    const created = await createAgentFile(c.get('user').id, agentId, file)
    return c.json({ file: created }, 201)
  } catch (error) {
    if (error instanceof AgentFileError) return c.json({ error: error.message }, error.status as 400 | 404 | 409 | 413 | 415)
    throw error
  }
})

agentRoutes.delete('/:agentId/files/:fileId', async (c) => {
  const agentId = c.req.param('agentId')
  const fileId = c.req.param('fileId')
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(agentId) || !/^[A-Za-z0-9_-]{1,100}$/.test(fileId)) {
    return c.json({ error: 'File ID ไม่ถูกต้อง' }, 400)
  }
  try {
    await deleteAgentFile(c.get('user').id, agentId, fileId)
    return c.json({ ok: true })
  } catch (error) {
    if (error instanceof AgentFileError) return c.json({ error: error.message }, error.status as 400 | 404 | 409 | 413 | 415)
    throw error
  }
})
