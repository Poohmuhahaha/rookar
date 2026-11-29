import { db } from '../db'
import { newId, nowIso } from '../auth'
import { streamAnswer } from './ai'
import { checkAiQuota, recordAiUsage } from './aiUsage'
import { profileForUser } from './sources'
import type { Approval, Routine, RoutineRun, RoutineSchedule, WorkspaceNotification } from '../../src/types'

type RoutineRow = {
  id: string
  user_id: string
  agent_id: string | null
  name: string
  prompt: string
  schedule: RoutineSchedule
  time_of_day: string
  weekday: number | null
  enabled: number
  requires_approval: number
  next_run_at: string | null
  last_run_at: string | null
  created_at: string
  updated_at: string
}

type RunRow = {
  id: string
  routine_id: string
  user_id: string
  status: string
  output: string | null
  error: string | null
  input_tokens: number
  output_tokens: number
  started_at: string
  finished_at: string | null
  created_at: string
}

type ApprovalRow = {
  id: string
  user_id: string
  routine_id: string | null
  routine_run_id: string | null
  title: string
  content: string
  status: Approval['status']
  created_at: string
  decided_at: string | null
}

type NotificationRow = {
  id: string
  user_id: string
  kind: string
  title: string
  body: string
  href: string | null
  read_at: string | null
  created_at: string
}

export class AutomationError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.name = 'AutomationError'
    this.status = status
  }
}

interface RoutineInput {
  name?: unknown
  prompt?: unknown
  agentId?: unknown
  schedule?: unknown
  timeOfDay?: unknown
  weekday?: unknown
  enabled?: unknown
  requiresApproval?: unknown
}

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000
const MAX_ROUTINES = 20
const MAX_PROMPT = 4000

function mapRoutine(row: RoutineRow): Routine {
  return {
    id: row.id,
    agentId: row.agent_id,
    name: row.name,
    prompt: row.prompt,
    schedule: row.schedule,
    timeOfDay: row.time_of_day,
    weekday: row.weekday,
    enabled: Boolean(row.enabled),
    requiresApproval: Boolean(row.requires_approval),
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapRun(row: RunRow): RoutineRun {
  return {
    id: row.id,
    routineId: row.routine_id,
    status: row.status,
    output: row.output,
    error: row.error,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
  }
}

function mapApproval(row: ApprovalRow): Approval {
  return {
    id: row.id,
    routineId: row.routine_id,
    routineRunId: row.routine_run_id,
    title: row.title,
    content: row.content,
    status: row.status,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  }
}

function mapNotification(row: NotificationRow): WorkspaceNotification {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    href: row.href,
    readAt: row.read_at,
    createdAt: row.created_at,
  }
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function parseTime(value: unknown): string {
  const text = cleanText(value, 5)
  if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(text)) throw new AutomationError('เวลาไม่ถูกต้อง')
  return text
}

function scheduleFrom(value: unknown): RoutineSchedule {
  return value === 'daily' || value === 'weekly' || value === 'manual' ? value : 'manual'
}

export function nextRunAt(schedule: RoutineSchedule, timeOfDay: string, weekday?: number | null, from = new Date()): string | null {
  if (schedule === 'manual') return null
  const [hour, minute] = timeOfDay.split(':').map(Number)
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null
  const localNow = new Date(from.getTime() + BANGKOK_OFFSET_MS)
  const dayOffset = schedule === 'weekly'
    ? ((Math.max(1, Math.min(7, weekday ?? 1)) - (localNow.getUTCDay() || 7) + 7) % 7)
    : 0
  let candidate = new Date(Date.UTC(
    localNow.getUTCFullYear(),
    localNow.getUTCMonth(),
    localNow.getUTCDate() + dayOffset,
    hour,
    minute,
  ) - BANGKOK_OFFSET_MS)
  if (candidate.getTime() <= from.getTime()) {
    candidate = new Date(candidate.getTime() + (schedule === 'weekly' ? 7 : 1) * 86_400_000)
  }
  return candidate.toISOString()
}

async function agentNameFor(userId: string, agentId: string | null): Promise<string | null> {
  if (!agentId) return null
  const row = await db.query<{ data_json: string }>('SELECT data_json FROM user_agents WHERE user_id = ?').get(userId)
  if (!row) throw new AutomationError('ไม่พบ Agent นี้', 404)
  try {
    const agents = JSON.parse(row.data_json) as { id?: string; name?: string }[]
    const agent = agents.find((item) => item.id === agentId)
    if (!agent) throw new AutomationError('ไม่พบ Agent นี้', 404)
    return agent.name ?? 'Agent'
  } catch (error) {
    if (error instanceof AutomationError) throw error
    throw new AutomationError('ข้อมูล Agent ไม่ถูกต้อง', 404)
  }
}

export async function listRoutines(userId: string): Promise<Routine[]> {
  const rows = await db
    .query<RoutineRow>('SELECT * FROM routines WHERE user_id = ? ORDER BY enabled DESC, created_at DESC')
    .all(userId)
  return rows.map(mapRoutine)
}

export async function createRoutine(userId: string, input: RoutineInput): Promise<Routine> {
  const name = cleanText(input.name, 120)
  const prompt = cleanText(input.prompt, MAX_PROMPT)
  if (name.length < 2) throw new AutomationError('ชื่อ routine ต้องมีอย่างน้อย 2 ตัวอักษร')
  if (prompt.length < 3) throw new AutomationError('กรุณาระบุคำสั่งให้ Agent')
  const schedule = scheduleFrom(input.schedule)
  const timeOfDay = parseTime(input.timeOfDay ?? '09:00')
  const weekday = schedule === 'weekly' ? Math.max(1, Math.min(7, Number(input.weekday) || 1)) : null
  const agentId = cleanText(input.agentId, 100) || null
  if (agentId) await agentNameFor(userId, agentId)
  const count = await db.query<{ count: number }>('SELECT COUNT(*) AS count FROM routines WHERE user_id = ?').get(userId)
  if ((count?.count ?? 0) >= MAX_ROUTINES) throw new AutomationError(`สร้าง routine ได้สูงสุด ${MAX_ROUTINES} รายการ`)
  const id = newId('routine')
  const now = nowIso()
  const enabled = input.enabled === undefined ? true : input.enabled !== false
  const requiresApproval = input.requiresApproval === undefined ? true : input.requiresApproval !== false
  await db.query(
    `INSERT INTO routines
     (id, user_id, agent_id, name, prompt, schedule, time_of_day, weekday, enabled,
      requires_approval, next_run_at, last_run_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  ).run(
    id, userId, agentId, name, prompt, schedule, timeOfDay, weekday,
    enabled ? 1 : 0, requiresApproval ? 1 : 0,
    enabled ? nextRunAt(schedule, timeOfDay, weekday) : null,
    now, now,
  )
  const row = await db.query<RoutineRow>('SELECT * FROM routines WHERE id = ? AND user_id = ?').get(id, userId)
  if (!row) throw new AutomationError('สร้าง routine ไม่สำเร็จ', 500)
  return mapRoutine(row)
}

export async function updateRoutine(userId: string, id: string, input: RoutineInput): Promise<Routine> {
  const existing = await db.query<RoutineRow>('SELECT * FROM routines WHERE id = ? AND user_id = ?').get(id, userId)
  if (!existing) throw new AutomationError('ไม่พบ routine', 404)
  const name = input.name === undefined ? existing.name : cleanText(input.name, 120)
  const prompt = input.prompt === undefined ? existing.prompt : cleanText(input.prompt, MAX_PROMPT)
  const schedule = input.schedule === undefined ? existing.schedule : scheduleFrom(input.schedule)
  const timeOfDay = input.timeOfDay === undefined ? existing.time_of_day : parseTime(input.timeOfDay)
  const weekday = schedule === 'weekly'
    ? Math.max(1, Math.min(7, Number(input.weekday ?? existing.weekday ?? 1)))
    : null
  const agentId = input.agentId === undefined ? existing.agent_id : cleanText(input.agentId, 100) || null
  if (agentId) await agentNameFor(userId, agentId)
  const enabled = input.enabled === undefined ? Boolean(existing.enabled) : input.enabled !== false
  const requiresApproval = input.requiresApproval === undefined ? Boolean(existing.requires_approval) : input.requiresApproval !== false
  const now = nowIso()
  await db.query(
    `UPDATE routines SET agent_id = ?, name = ?, prompt = ?, schedule = ?, time_of_day = ?,
      weekday = ?, enabled = ?, requires_approval = ?, next_run_at = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  ).run(
    agentId, name, prompt, schedule, timeOfDay, weekday, enabled ? 1 : 0, requiresApproval ? 1 : 0,
    enabled ? nextRunAt(schedule, timeOfDay, weekday, new Date()) : null,
    now, id, userId,
  )
  const row = await db.query<RoutineRow>('SELECT * FROM routines WHERE id = ? AND user_id = ?').get(id, userId)
  if (!row) throw new AutomationError('อัปเดต routine ไม่สำเร็จ', 500)
  return mapRoutine(row)
}

export async function deleteRoutine(userId: string, id: string): Promise<void> {
  const result = await db.query('DELETE FROM routines WHERE id = ? AND user_id = ?').run(id, userId)
  if (result.changes === 0) throw new AutomationError('ไม่พบ routine', 404)
}

async function notify(userId: string, kind: string, title: string, body: string, href?: string) {
  const now = nowIso()
  await db.query(
    'INSERT INTO notifications (id, user_id, kind, title, body, href, read_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)',
  ).run(newId('note'), userId, kind, title.slice(0, 200), body.slice(0, 2000), href ?? null, now)
}

async function runRoutineInternal(routine: RoutineRow, trigger: 'manual' | 'schedule'): Promise<RoutineRun> {
  const planRow = await db.query<{ plan: string }>('SELECT plan FROM users WHERE id = ?').get(routine.user_id)
  const plan = planRow?.plan ?? 'Free'
  const quota = await checkAiQuota(routine.user_id, plan)
  if (!quota.allowed) throw new AutomationError(quota.message ?? 'โควตา AI ไม่เพียงพอ', 429)
  await agentNameFor(routine.user_id, routine.agent_id)
  const profile = await profileForUser(routine.user_id).catch(() => null)
  const startedAt = nowIso()
  const runId = newId('run')
  await db.query(
    `INSERT INTO routine_runs
     (id, routine_id, user_id, status, output, error, input_tokens, output_tokens, started_at, finished_at, created_at)
     VALUES (?, ?, ?, 'running', NULL, NULL, 0, 0, ?, NULL, ?)`,
  ).run(runId, routine.id, routine.user_id, startedAt, startedAt)

  try {
    let output = ''
    let inputTokens = 0
    let outputTokens = 0
    for await (const event of streamAnswer(routine.user_id, {
      question: routine.prompt,
      industry: profile?.id,
      plan,
      agentId: routine.agent_id ?? undefined,
      allowConsultation: false,
      conversationId: `routine_${routine.id}`,
      language: 'th',
    })) {
      if (event.type === 'token') output += event.value ?? ''
      if (event.type === 'usage') {
        inputTokens = event.usage?.inputTokens ?? inputTokens
        outputTokens = event.usage?.outputTokens ?? outputTokens
      }
    }
    if (!output.trim()) throw new Error('Agent ไม่ได้ส่งผลลัพธ์กลับมา')
    const finishedAt = nowIso()
    if (routine.requires_approval) {
      await db.query(
        `UPDATE routine_runs SET status = 'pending_approval', output = ?, input_tokens = ?,
         output_tokens = ?, finished_at = ? WHERE id = ?`,
      ).run(output, inputTokens, outputTokens, finishedAt, runId)
      const approvalId = newId('approval')
      await db.query(
        `INSERT INTO approvals
         (id, user_id, routine_id, routine_run_id, title, content, status, created_at, decided_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, NULL)`,
      ).run(approvalId, routine.user_id, routine.id, runId, routine.name, output.slice(0, 12000), finishedAt)
      await notify(
        routine.user_id,
        'approval',
        `รออนุมัติ: ${routine.name}`,
        output.slice(0, 500),
        '/app/automations?tab=approvals',
      )
    } else {
      await db.query(
        `UPDATE routine_runs SET status = 'completed', output = ?, input_tokens = ?,
         output_tokens = ?, finished_at = ? WHERE id = ?`,
      ).run(output, inputTokens, outputTokens, finishedAt, runId)
      await notify(
        routine.user_id,
        'routine',
        routine.name,
        output.slice(0, 500),
        '/app/automations?tab=inbox',
      )
    }
    await recordAiUsage(routine.user_id, inputTokens, outputTokens)
    const now = nowIso()
    await db.query(
      'UPDATE routines SET last_run_at = ?, next_run_at = ?, updated_at = ? WHERE id = ?',
    ).run(now, routine.enabled ? nextRunAt(routine.schedule, routine.time_of_day, routine.weekday) : null, now, routine.id)
    const row = await db.query<RunRow>('SELECT * FROM routine_runs WHERE id = ?').get(runId)
    if (!row) throw new Error('บันทึกผลไม่สำเร็จ')
    return mapRun(row)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'รัน routine ไม่สำเร็จ'
    const finishedAt = nowIso()
    await db.query(
      `UPDATE routine_runs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?`,
    ).run(message.slice(0, 2000), finishedAt, runId)
    await notify(routine.user_id, 'error', `Routine ล้มเหลว: ${routine.name}`, message.slice(0, 500), '/app/automations?tab=inbox')
    const now = nowIso()
    await db.query(
      'UPDATE routines SET last_run_at = ?, next_run_at = ?, updated_at = ? WHERE id = ?',
    ).run(now, routine.enabled ? nextRunAt(routine.schedule, routine.time_of_day, routine.weekday) : null, now, routine.id)
    const row = await db.query<RunRow>('SELECT * FROM routine_runs WHERE id = ?').get(runId)
    if (!row) throw error
    return mapRun(row)
  }
}

export async function runRoutine(userId: string, routineId: string): Promise<RoutineRun> {
  const routine = await db.query<RoutineRow>('SELECT * FROM routines WHERE id = ? AND user_id = ?').get(routineId, userId)
  if (!routine) throw new AutomationError('ไม่พบ routine', 404)
  return runRoutineInternal(routine, 'manual')
}

export async function runDueRoutines(now = new Date()): Promise<number> {
  const rows = await db
    .query<RoutineRow>(
      `SELECT * FROM routines
       WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?
       ORDER BY next_run_at ASC LIMIT 20`,
    )
    .all(now.toISOString())
  let count = 0
  for (const routine of rows) {
    const claimedNext = routine.enabled ? nextRunAt(routine.schedule, routine.time_of_day, routine.weekday, now) : null
    const claimed = await db.query(
      'UPDATE routines SET next_run_at = ? WHERE id = ? AND next_run_at = ?',
    ).run(claimedNext, routine.id, routine.next_run_at)
    if (claimed.changes === 0) continue
    try {
      await runRoutineInternal({ ...routine, next_run_at: claimedNext }, 'schedule')
      count += 1
    } catch (error) {
      console.error('[routines] scheduled run failed', error)
      await notify(routine.user_id, 'error', `Routine ล้มเหลว: ${routine.name}`, error instanceof Error ? error.message : 'รันไม่สำเร็จ', '/app/automations')
    }
  }
  return count
}

export async function listRuns(userId: string, limit = 30): Promise<RoutineRun[]> {
  const rows = await db
    .query<RunRow>('SELECT * FROM routine_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(userId, Math.max(1, Math.min(100, limit)))
  return rows.map(mapRun)
}

export async function listApprovals(userId: string): Promise<Approval[]> {
  const rows = await db
    .query<ApprovalRow>('SELECT * FROM approvals WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(userId)
  return rows.map(mapApproval)
}

export async function decideApproval(userId: string, id: string, status: 'approved' | 'rejected'): Promise<Approval> {
  const row = await db.query<ApprovalRow>('SELECT * FROM approvals WHERE id = ? AND user_id = ?').get(id, userId)
  if (!row) throw new AutomationError('ไม่พบรายการอนุมัติ', 404)
  if (row.status !== 'pending') throw new AutomationError('รายการนี้ถูกตัดสินใจแล้ว', 409)
  const now = nowIso()
  await db.query('UPDATE approvals SET status = ?, decided_at = ? WHERE id = ? AND user_id = ?').run(status, now, id, userId)
  if (row.routine_run_id) {
    await db.query('UPDATE routine_runs SET status = ? WHERE id = ?').run(status, row.routine_run_id)
  }
  await notify(userId, 'approval', status === 'approved' ? `อนุมัติแล้ว: ${row.title}` : `ปฏิเสธ: ${row.title}`, row.content.slice(0, 300), '/app/automations?tab=inbox')
  const updated = await db.query<ApprovalRow>('SELECT * FROM approvals WHERE id = ?').get(id)
  if (!updated) throw new AutomationError('อัปเดตไม่สำเร็จ', 500)
  return mapApproval(updated)
}

export async function listNotifications(userId: string, limit = 50): Promise<WorkspaceNotification[]> {
  const rows = await db
    .query<NotificationRow>('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(userId, Math.max(1, Math.min(100, limit)))
  return rows.map(mapNotification)
}

export async function markNotificationRead(userId: string, id: string): Promise<void> {
  await db.query('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?').run(nowIso(), id, userId)
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  await db.query('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(nowIso(), userId)
}

export async function automationOverview(userId: string) {
  const [routines, runs, approvals, notifications] = await Promise.all([
    listRoutines(userId),
    listRuns(userId),
    listApprovals(userId),
    listNotifications(userId),
  ])
  return {
    routines,
    runs,
    approvals,
    notifications,
    counts: {
      routines: routines.length,
      pendingApprovals: approvals.filter((approval) => approval.status === 'pending').length,
      unreadNotifications: notifications.filter((notification) => !notification.readAt).length,
    },
  }
}
