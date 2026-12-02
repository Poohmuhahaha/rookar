import type { Conversation } from '../../src/types'
import { db } from '../db'

type Row = { data_json: string; updated_at: string }

export async function getConversations(userId: string): Promise<Conversation[]> {
  const rows = await db
    .query<Row>('SELECT data_json FROM conversations WHERE user_id = ?')
    .all(userId)
  return rows
    .map((row) => {
      try {
        return JSON.parse(row.data_json) as Conversation
      } catch {
        return null
      }
    })
    .filter((conversation): conversation is Conversation => Boolean(conversation))
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
}

export async function saveConversations(userId: string, conversations: Conversation[]) {
  await db.batch([
    { sql: 'DELETE FROM conversations WHERE user_id = ?', params: [userId] },
    ...conversations.map((conversation) => ({
      sql: 'INSERT INTO conversations (id, user_id, data_json, updated_at) VALUES (?, ?, ?, ?)',
      params: [conversation.id, userId, JSON.stringify(conversation), conversation.updatedAt || new Date().toISOString()],
    })),
  ])
}
