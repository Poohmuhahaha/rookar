import { apiFetch } from './api/client'
import type { Approval, Routine, RoutineRun, WorkspaceNotification } from '@/types'

export type AutomationsOverview = {
  routines: Routine[]
  runs: RoutineRun[]
  approvals: Approval[]
  notifications: WorkspaceNotification[]
  counts: {
    routines: number
    pendingApprovals: number
    unreadNotifications: number
  }
}

export async function getAutomations(): Promise<AutomationsOverview> {
  return apiFetch<AutomationsOverview>('/automations')
}

export async function createRoutine(input: {
  name: string
  prompt: string
  agentId?: string | null
  schedule: string
  timeOfDay: string
  weekday?: number | null
  requiresApproval: boolean
}): Promise<Routine> {
  const data = await apiFetch<{ routine: Routine }>('/automations/routines', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return data.routine
}

export async function updateRoutine(id: string, input: Record<string, unknown>): Promise<Routine> {
  const data = await apiFetch<{ routine: Routine }>(`/automations/routines/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
  return data.routine
}

export async function deleteRoutine(id: string): Promise<void> {
  await apiFetch(`/automations/routines/${id}`, { method: 'DELETE' })
}

export async function runRoutine(id: string): Promise<RoutineRun> {
  const data = await apiFetch<{ run: RoutineRun }>(`/automations/routines/${id}/run`, { method: 'POST' })
  return data.run
}

export async function decideApproval(id: string, status: 'approved' | 'rejected'): Promise<Approval> {
  const data = await apiFetch<{ approval: Approval }>(`/automations/approvals/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
  return data.approval
}

export async function markNotificationRead(id: string): Promise<void> {
  await apiFetch(`/automations/notifications/${id}/read`, { method: 'POST' })
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiFetch('/automations/notifications/read-all', { method: 'POST' })
}
