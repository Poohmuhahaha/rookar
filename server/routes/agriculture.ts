import { Hono } from 'hono'
import {
  AGRICULTURE_CROPS,
  agriculturePlanInputSchema,
  createAgriculturePlan,
  getAgriculturePlan,
  listAgriculturePlans,
} from '../services/agriculturePlanner'
import { enforceRateLimit } from '../security'
import type { AppEnv } from '../types'

export const agricultureRoutes = new Hono<AppEnv>()

agricultureRoutes.get('/crops', (c) => c.json({ crops: AGRICULTURE_CROPS }))

agricultureRoutes.get('/plans', async (c) => {
  const plans = await listAgriculturePlans(c.get('user').id)
  return c.json({ plans })
})

agricultureRoutes.get('/plans/:id', async (c) => {
  const plan = await getAgriculturePlan(c.get('user').id, c.req.param('id'))
  if (!plan) return c.json({ error: 'ไม่พบแผนปลูก' }, 404)
  return c.json({ plan })
})

agricultureRoutes.post('/plans', async (c) => {
  const user = c.get('user')
  const limited = await enforceRateLimit(c, `agri:plan:${user.id}`, 20, 60 * 1000)
  if (limited) return limited
  const body = await c.req.json().catch(() => null)
  const parsed = agriculturePlanInputSchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'ข้อมูลแผนปลูกไม่ถูกต้อง', details: parsed.error.flatten() }, 400)
  }
  const plan = await createAgriculturePlan(user.id, parsed.data)
  return c.json({ plan }, 201)
})
