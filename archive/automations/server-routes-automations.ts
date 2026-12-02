import { Hono } from 'hono'
import {
  AutomationError,
  automationOverview,
  createRoutine,
  getRoutineRun,
  deleteRoutine,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  runDueRoutines,
  runRoutine,
  updateRoutine,
} from '../services/automations'
import type { AppEnv } from '../types'

export const automationRoutes = new Hono<AppEnv>()

let lastRoutineSweep = 0

function errorResponse(c: { json: (body: unknown, status?: number) => Response }, error: unknown) {
  if (error instanceof AutomationError) return c.json({ error: error.message }, error.status as 400 | 404 | 409 | 429 | 500)
  throw error
}

automationRoutes.get('/', async (c) => {
  if (Date.now() - lastRoutineSweep > 60_000) {
    lastRoutineSweep = Date.now()
    const sweep = runDueRoutines(new Date(), c.get('user').id).catch((error) => console.error('[automations] catch-up failed', error))
    try {
      c.executionCtx.waitUntil(sweep)
    } catch {
      void sweep
    }
  }
  return c.json(await automationOverview(c.get('user').id))
})

automationRoutes.post('/routines', async (c) => {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return c.json({ error: 'ข้อมูลไม่ถูกต้อง' }, 400)
  try {
    return c.json({ routine: await createRoutine(c.get('user').id, body) }, 201)
  } catch (error) {
    return errorResponse(c, error)
  }
})

automationRoutes.patch('/routines/:id', async (c) => {
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null
  if (!body) return c.json({ error: 'ข้อมูลไม่ถูกต้อง' }, 400)
  try {
    return c.json({ routine: await updateRoutine(c.get('user').id, c.req.param('id'), body) })
  } catch (error) {
    return errorResponse(c, error)
  }
})

automationRoutes.delete('/routines/:id', async (c) => {
  try {
    await deleteRoutine(c.get('user').id, c.req.param('id'))
    return c.json({ ok: true })
  } catch (error) {
    return errorResponse(c, error)
  }
})

automationRoutes.post('/routines/:id/run', async (c) => {
  try {
    return c.json({ run: await runRoutine(c.get('user').id, c.req.param('id')) }, 201)
  } catch (error) {
    return errorResponse(c, error)
  }
})

automationRoutes.get('/runs/:id', async (c) => {
  const run = await getRoutineRun(c.get('user').id, c.req.param('id'))
  if (!run) return c.json({ error: 'ไม่พบผลลัพธ์' }, 404)
  return c.json({ run })
})

automationRoutes.get('/notifications', async (c) => {
  return c.json({ notifications: await listNotifications(c.get('user').id) })
})

automationRoutes.post('/notifications/read-all', async (c) => {
  await markAllNotificationsRead(c.get('user').id)
  return c.json({ ok: true })
})

automationRoutes.post('/notifications/:id/read', async (c) => {
  await markNotificationRead(c.get('user').id, c.req.param('id'))
  return c.json({ ok: true })
})
