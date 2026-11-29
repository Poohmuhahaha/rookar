import { db, type DbUser } from '../db'
import { env } from '../env'

export async function isPlatformAdmin(user: Pick<DbUser, 'id' | 'email' | 'role'>): Promise<boolean> {
  if (user.role === 'admin') return true
  const configured = env.adminEmails
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
  if (configured.length > 0) return configured.includes(user.email.toLowerCase())
  const first = await db
    .query<{ id: string }>('SELECT id FROM users ORDER BY created_at ASC, id ASC LIMIT 1')
    .get()
  return first?.id === user.id
}
