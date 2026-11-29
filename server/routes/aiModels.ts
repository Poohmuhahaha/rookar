import { Hono } from 'hono'
import { createAiModel, listAiModels, testAiModel, updateAiModel } from '../services/aiModels'
import { isPlatformAdmin } from '../services/platformAdmin'
import type { AppEnv } from '../types'

export const aiModelRoutes = new Hono<AppEnv>()

aiModelRoutes.use('*', async (c, next) => {
  const user = c.get('user')
  if (!(await isPlatformAdmin(user))) return c.json({ error: 'forbidden' }, 403)
  await next()
})

aiModelRoutes.get('/', async (c) => {
  return c.json({ models: await listAiModels() })
})

aiModelRoutes.post('/', async (c) => {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return c.json({ error: 'ข้อมูลไม่ถูกต้อง' }, 400)
  try {
    return c.json({ model: await createAiModel(body) }, 201)
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'สร้างโมเดลไม่สำเร็จ' }, 400)
  }
})

aiModelRoutes.patch('/:id', async (c) => {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return c.json({ error: 'ข้อมูลไม่ถูกต้อง' }, 400)
  try {
    return c.json({ model: await updateAiModel(c.req.param('id'), body) })
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'อัปเดตโมเดลไม่สำเร็จ' }, 400)
  }
})

aiModelRoutes.post('/test', async (c) => {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return c.json({ error: 'ข้อมูลไม่ถูกต้อง' }, 400)
  try {
    return c.json({ result: await testAiModel(body) })
  } catch (error) {
    return c.json({ error: error instanceof Error ? error.message : 'ทดสอบโมเดลไม่สำเร็จ' }, 400)
  }
})
