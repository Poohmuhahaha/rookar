import { app } from './app'
import { createD1SqlClient, type D1DatabaseLike } from './db'
import { setMediaStore } from './media'
import { R2MediaStore, type R2BucketLike } from './media/r2'
import { cleanupMedia } from './services/media'
import { runDueRoutines } from './services/automations'
import { executeChatRun } from './services/chatRuns'
import { setRuntime, type RuntimeConfig } from './runtime'

type AssetsBinding = {
  fetch(request: Request): Promise<Response>
}

export type WorkerEnv = {
  DB: D1DatabaseLike
  ASSETS: AssetsBinding
  MEDIA?: R2BucketLike
  APP_URL?: string
  AI_PROVIDER?: string
  AI_API_KEY?: string
  AI_MODEL?: string
  AI_BASE_URL?: string
  AI_USER_AGENT?: string
  OPENAI_API_KEY?: string
  OPENAI_MODEL?: string
  OPENAI_BASE_URL?: string
  OPENAI_USER_AGENT?: string
  ADMIN_EMAILS?: string
  CHAT_RUNS?: {
    idFromName(name: string): unknown
    get(id: unknown): { fetch(input: string, init?: RequestInit): Promise<Response> }
  }
  RESEND_API_KEY?: string
  MAIL_FROM?: string
}

function runtimeConfig(env: WorkerEnv, requestUrl: URL): RuntimeConfig {
  const openaiApiKey = env.AI_API_KEY ?? env.OPENAI_API_KEY ?? ''
  return {
    port: 8787,
    databaseUrl: 'd1',
    sessionCookie: 'rookar_session',
    sessionTtlMs: 1000 * 60 * 60 * 24 * 30,
    nodeEnv: 'production',
    appUrl: env.APP_URL ?? requestUrl.origin,
    aiProvider: (env.AI_PROVIDER ?? (openaiApiKey ? 'openai' : 'mock')).toLowerCase(),
    openaiApiKey,
    openaiModel: env.AI_MODEL ?? env.OPENAI_MODEL ?? 'gpt-4.1-mini',
    openaiBaseUrl: env.AI_BASE_URL ?? env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
    openaiUserAgent: env.AI_USER_AGENT ?? env.OPENAI_USER_AGENT ?? 'rookar-agent/1.0',
    adminEmails: env.ADMIN_EMAILS ?? '',
    resendApiKey: env.RESEND_API_KEY ?? '',
    mailFrom: env.MAIL_FROM ?? 'ROOKAR <no-reply@rookar.co>',
    resetTokenTtlMs: 1000 * 60 * 30,
    allowDevReset: false,
    trustCfConnectingIp: true,
    maxImportBytes: 4 * 1024 * 1024,
    maxImportRows: 2000,
  }
}

export class ChatRunDurableObject {
  private state: { waitUntil(promise: Promise<unknown>): void }
  private env: WorkerEnv

  constructor(state: { waitUntil(promise: Promise<unknown>): void }, env: WorkerEnv) {
    this.state = state
    this.env = env
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname !== '/start') return new Response('not found', { status: 404 })
    const body = await request.json().catch(() => null) as { runId?: string } | null
    if (!body?.runId) return new Response('missing runId', { status: 400 })
    if (!this.env.DB) return new Response('missing DB', { status: 500 })
    setRuntime(createD1SqlClient(this.env.DB), runtimeConfig(this.env, url))
    if (this.env.MEDIA) setMediaStore(new R2MediaStore(this.env.MEDIA))
    this.state.waitUntil(executeChatRun(body.runId))
    return new Response('started', { status: 202 })
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void; props: Record<string, unknown> }): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)

    if (!env.DB) return Response.json({ error: 'Database binding is not configured' }, { status: 500 })
    setRuntime(createD1SqlClient(env.DB), runtimeConfig(env, url))
    if (env.MEDIA) setMediaStore(new R2MediaStore(env.MEDIA))
    return app.fetch(request, env, ctx)
  },

  async scheduled(_controller: { scheduledTime: number; cron: string }, env: WorkerEnv): Promise<void> {
    if (!env.DB) return
    const url = new URL(env.APP_URL ?? 'https://rookar.local')
    setRuntime(createD1SqlClient(env.DB), runtimeConfig(env, url))
    if (env.MEDIA) setMediaStore(new R2MediaStore(env.MEDIA))
    await cleanupMedia()
    await runDueRoutines()
  },
}
