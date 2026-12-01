import { beforeAll, describe, expect, it } from 'bun:test'

process.env.DATABASE_URL = ':memory:'
process.env.NODE_ENV = 'test'
process.env.AI_PROVIDER = 'mock'
process.env.AI_API_KEY = ''
process.env.OPENAI_API_KEY = ''
process.env.MEDIA_DIR = `/tmp/rookar-media-test-${process.pid}`

const { initBunRuntime } = await import('./bunDb')
initBunRuntime({ databaseUrl: ':memory:', nodeEnv: 'test', aiProvider: 'mock', openaiApiKey: '', allowDevReset: true })
const { app } = await import('./app')
const { normalizeIndustryId } = await import('../src/lib/industries')
const { parseCsv } = await import('./services/imports')

let cookie = ''
let userId = ''

function jsonRequest(path: string, body: unknown, method = 'POST') {
  return app.request(path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://localhost:5173',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  })
}

async function importCsv(
  importCookie: string,
  fileName: string,
  csv: string,
  type: string,
  mapping: Record<string, string>,
  industryId?: string,
) {
  const form = new FormData()
  form.set('file', new File([csv], fileName, { type: 'text/csv' }))
  form.set('type', type)
  const previewResponse = await app.request('/api/imports/preview', {
    method: 'POST',
    headers: { Cookie: importCookie, Origin: 'http://localhost:5173' },
    body: form,
  })
  const preview = (await previewResponse.json() as { preview: { previewId: string } }).preview
  const validate = await app.request(`/api/imports/${preview.previewId}/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: importCookie, Origin: 'http://localhost:5173' },
    body: JSON.stringify({ mapping }),
  })
  expect(validate.status).toBe(200)
  const commit = await app.request(`/api/imports/${preview.previewId}/commit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: importCookie, Origin: 'http://localhost:5173' },
    body: JSON.stringify({ mapping, industryId }),
  })
  expect(commit.status).toBe(200)
  return commit
}

const TEST_EMAIL = 'test@rookar.co'
const TEST_PASSWORD = 'testpassword123'

beforeAll(async () => {
  const signup = await app.request('/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
    body: JSON.stringify({ name: 'Test User', username: 'testuser', email: TEST_EMAIL, password: TEST_PASSWORD }),
  })
  const setCookie = signup.headers.get('set-cookie') ?? ''
  cookie = setCookie.split(';')[0] ?? ''
  const data = await signup.json() as { session: { user: { id: string } } }
  userId = data.session.user.id
})

describe('ROOKAR API', () => {
  it('health and session', async () => {
    expect((await app.request('/api/health')).status).toBe(200)
    const response = await app.request('/api/auth/session', { headers: { Cookie: cookie } })
    const data = await response.json() as { session: { user: { email: string } } }
    expect(data.session.user.email).toBe(TEST_EMAIL)
  })

  it('starts with an empty workspace', async () => {
    const sourcesResponse = await app.request('/api/sources', { headers: { Cookie: cookie } })
    const sources = await sourcesResponse.json() as { sources: unknown[] }
    expect(sources.sources).toHaveLength(0)

    const dashboardResponse = await app.request('/api/dashboard?range=6m&industry=fnb', { headers: { Cookie: cookie } })
    const dashboard = await dashboardResponse.json() as { dashboard: unknown }
    expect(dashboard.dashboard).toBeNull()
  })

  it('creates agriculture plans and handles insufficient budgets', async () => {
    const response = await jsonRequest('/api/agriculture/plans', {
      areaRai: 20,
      budgetThb: 500_000,
      laborWorkers: 5,
      water: 'sufficient',
      season: 'now',
      province: 'สระแก้ว',
    })
    expect(response.status).toBe(201)
    const data = await response.json() as {
      plan: {
        id: string
        allocations: { cropId: string; areaRai: number; profit: number }[]
        totals: { areaUsed: number; cost: number; profit: number }
        warnings: string[]
      }
    }
    expect(data.plan.id).toBeTruthy()
    expect(data.plan.allocations.length).toBeGreaterThan(0)
    expect(data.plan.totals.areaUsed).toBeLessThanOrEqual(20)
    expect(data.plan.totals.cost).toBeLessThanOrEqual(500_000)

    const lowBudget = await jsonRequest('/api/agriculture/plans', {
      areaRai: 20,
      budgetThb: 1_000,
      laborWorkers: 5,
      water: 'sufficient',
      season: 'now',
    })
    expect(lowBudget.status).toBe(201)
    const lowData = await lowBudget.json() as { plan: { allocations: unknown[]; warnings: string[] } }
    expect(lowData.plan.allocations).toHaveLength(0)
    expect(lowData.plan.warnings.length).toBeGreaterThan(0)

    const list = await app.request('/api/agriculture/plans', { headers: { Cookie: cookie } })
    const listData = await list.json() as { plans: { id: string }[] }
    expect(listData.plans.some((plan) => plan.id === data.plan.id)).toBe(true)
  })

  it('uploads an avatar to the media store and sets it on the session', async () => {
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2Z8AAAAASUVORK5CYII='
    const png = Uint8Array.from(atob(pngBase64), (char) => char.charCodeAt(0))
    const form = new FormData()
    form.set('file', new File([png], 'avatar.png', { type: 'image/png' }))
    form.set('kind', 'avatar')

    const upload = await app.request('/api/media', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
      body: form,
    })
    expect(upload.status).toBe(201)
    const uploaded = await upload.json() as { media: { id: string; url: string } }
    expect(uploaded.media.url).toBe(`/api/media/${uploaded.media.id}`)

    const update = await jsonRequest('/api/me', { avatarMediaId: uploaded.media.id }, 'PATCH')
    expect(update.status).toBe(200)
    const session = await update.json() as { session: { user: { avatarUrl: string } } }
    expect(session.session.user.avatarUrl).toBe(`/api/media/${uploaded.media.id}`)

    const served = await app.request(`/api/media/${uploaded.media.id}`, {
      headers: { Cookie: cookie },
    })
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/png')
    expect(served.headers.get('cache-control')).toContain('private')
  })

  it('returns media usage and limits', async () => {
    const usageResponse = await app.request('/api/media/usage', {
      headers: { Cookie: cookie },
    })
    expect(usageResponse.status).toBe(200)
    const usage = await usageResponse.json() as {
      usage: { fileCount: number; bytesUsed: number; maxBytes: number; maxFiles: number; maxFileBytes: number }
    }
    expect(usage.usage.fileCount).toBeGreaterThanOrEqual(1)
    expect(usage.usage.bytesUsed).toBeGreaterThan(0)
    expect(usage.usage.maxBytes).toBe(250 * 1024 * 1024)
    expect(usage.usage.maxFiles).toBe(500)
    expect(usage.usage.maxFileBytes).toBe(10 * 1024 * 1024)
  })

  it('serves a thumbnail variant when one is uploaded', async () => {    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2Z8AAAAASUVORK5CYII='
    const png = Uint8Array.from(atob(pngBase64), (char) => char.charCodeAt(0))
    const form = new FormData()
    form.set('file', new File([png], 'photo.png', { type: 'image/png' }))
    form.set('thumb', new File([png], 'thumb.png', { type: 'image/png' }))
    form.set('kind', 'chat_image')

    const upload = await app.request('/api/media', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
      body: form,
    })
    expect(upload.status).toBe(201)
    const uploaded = await upload.json() as { media: { id: string; thumbUrl: string } }

    const thumb = await app.request(`/api/media/${uploaded.media.id}?variant=thumb`, {
      headers: { Cookie: cookie },
    })
    expect(thumb.status).toBe(200)
    expect(thumb.headers.get('content-type')).toBe('image/png')
  })

  it('cleans up unlinked media older than the grace period', async () => {
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2Z8AAAAASUVORK5CYII='
    const png = Uint8Array.from(atob(pngBase64), (char) => char.charCodeAt(0))
    const form = new FormData()
    form.set('file', new File([png], 'orphan.png', { type: 'image/png' }))
    form.set('kind', 'chat_image')

    const upload = await app.request('/api/media', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
      body: form,
    })
    expect(upload.status).toBe(201)
    const uploaded = await upload.json() as { media: { id: string } }

    await new Promise((resolve) => setTimeout(resolve, 25))
    const { cleanupMedia } = await import('./services/media')
    const removed = await cleanupMedia({ olderThanMs: 0 })
    expect(removed).toBeGreaterThan(0)

    const served = await app.request(`/api/media/${uploaded.media.id}`, {
      headers: { Cookie: cookie },
    })
    expect(served.status).toBe(404)
  })

  it('removes linked chat images after the 30-day retention window', async () => {
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2Z8AAAAASUVORK5CYII='
    const png = Uint8Array.from(atob(pngBase64), (char) => char.charCodeAt(0))
    const form = new FormData()
    form.set('file', new File([png], 'old-chat.png', { type: 'image/png' }))
    form.set('kind', 'chat_image')

    const upload = await app.request('/api/media', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
      body: form,
    })
    expect(upload.status).toBe(201)
    const uploaded = await upload.json() as { media: { id: string } }

    const { db } = await import('./db')
    await db.query(
      'INSERT INTO media_links (media_id, user_id, owner_type, owner_id, created_at) VALUES (?, ?, ?, ?, ?)',
    ).run(uploaded.media.id, userId, 'message', 'msg_retention_test', new Date().toISOString())

    await new Promise((resolve) => setTimeout(resolve, 25))
    const { cleanupMedia } = await import('./services/media')
    await cleanupMedia({ olderThanMs: 24 * 60 * 60 * 1000, chatRetentionMs: 0 })

    const served = await app.request(`/api/media/${uploaded.media.id}`, {
      headers: { Cookie: cookie },
    })
    expect(served.status).toBe(404)
  })

  it('imports real CSV data scoped by industry', async () => {
    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ name: 'Import User', username: 'importuser', email: 'import@example.com', password: 'rookar1234' }),
    })
    const importCookie = (signup.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const business = await app.request('/api/business', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: importCookie, Origin: 'http://localhost:5173' },
      body: JSON.stringify({
        name: 'Import Cafe',
        type: 'fnb',
        typeLabel: 'อาหารและเครื่องดื่ม',
        employees: '1-5',
        revenueRange: '1-3 ล้าน',
        goals: ['เพิ่มยอดขาย'],
      }),
    })
    expect(business.status).toBe(200)

    await importCsv(
      importCookie,
      'sales.csv',
      'วันที่,ยอดขาย,ช่องทางขาย\n2026-11-01,1000,Store\n2026-11-02,2000,Grab\n',
      'sales',
      { date: 'วันที่', amount: 'ยอดขาย', channel: 'ช่องทางขาย' },
    )
    await importCsv(
      importCookie,
      'expenses.csv',
      'วันที่,หมวดหมู่,จำนวนเงิน\n2026-11-02,ค่าวัตถุดิบกาแฟ,500\n',
      'expenses',
      { date: 'วันที่', category: 'หมวดหมู่', amount: 'จำนวนเงิน' },
    )

    const sources = await app.request('/api/sources', { headers: { Cookie: importCookie } })
    const list = await sources.json() as { sources: { fileName: string; industryId?: string }[] }
    expect(list.sources.some((source) => source.fileName === 'sales.csv')).toBe(true)
    expect(list.sources.every((source) => source.industryId === 'fnb')).toBe(true)

    const dashboard = await app.request('/api/dashboard?range=6m&industry=fnb', { headers: { Cookie: importCookie } })
    const data = await dashboard.json() as {
      dashboard: {
        revenue: number
        cost: number
        profit: number
        industry: { id: string; realSourceCount: number }
        segments: { label: string; share: number }[]
      }
    }
    expect(data.dashboard.revenue).toBe(3000)
    expect(data.dashboard.cost).toBe(500)
    expect(data.dashboard.profit).toBe(2500)
    expect(data.dashboard.industry.id).toBe('fnb')
    expect(data.dashboard.industry.realSourceCount).toBe(2)
    expect(data.dashboard.segments.length).toBeGreaterThan(0)

    const otherIndustry = await app.request('/api/dashboard?range=6m&industry=healthcare', { headers: { Cookie: importCookie } })
    const other = await otherIndustry.json() as { dashboard: unknown }
    expect(other.dashboard).toBeNull()

    const override = await importCsv(
      importCookie,
      'route_sales.csv',
      'วันที่,ยอดขาย\n2026-11-03,700\n',
      'sales',
      { date: 'วันที่', amount: 'ยอดขาย' },
      'logistics',
    )
    const overrideSource = (await override.json() as { source: { industryId?: string } }).source
    expect(overrideSource.industryId).toBe('logistics')

    const allResponse = await app.request('/api/dashboard?range=6m&industry=all', { headers: { Cookie: importCookie } })
    const all = await allResponse.json() as {
      dashboard: { revenue: number; cost: number; industry: { id: string }; costSegments: unknown[] }
    }
    expect(all.dashboard.industry.id).toBe('all')
    expect(all.dashboard.revenue).toBe(3700)
    expect(all.dashboard.cost).toBe(500)
    expect(all.dashboard.costSegments.length).toBeGreaterThan(0)
  })

  it('syncs conversations and agents', async () => {
    const conversation = {
      id: 'conv_test_sync',
      title: 'Test conversation',
      preview: '',
      updatedAt: new Date().toISOString(),
      group: 'วันนี้',
      messages: [],
    }
    const put = await jsonRequest('/api/conversations', { conversations: [conversation] }, 'PUT')
    expect(put.status).toBe(200)

    const conversations = await app.request('/api/conversations', { headers: { Cookie: cookie } })
    const synced = await conversations.json() as { conversations: { id: string }[] }
    expect(synced.conversations).toHaveLength(1)
    expect(synced.conversations[0]?.id).toBe(conversation.id)

    const agents = await jsonRequest('/api/agents', { agents: [{ id: 'a1', name: 'Test' }] }, 'PUT')
    expect(agents.status).toBe(200)
    const list = await app.request('/api/agents', { headers: { Cookie: cookie } })
    const data = await list.json() as { agents: { id: string }[] }
    expect(data.agents[0]?.id).toBe('a1')
  })

  it('lets the first platform user manage AI models', async () => {
    const list = await app.request('/api/admin/ai-models', { headers: { Cookie: cookie } })
    expect(list.status).toBe(200)
    const seeded = await list.json() as { models: { id: string; modelId: string; isDefault: boolean }[] }
    expect(seeded.models.length).toBeGreaterThan(0)
    expect(seeded.models.some((model) => model.isDefault)).toBe(true)

    const created = await jsonRequest('/api/admin/ai-models', {
      provider: 'opencode',
      modelId: 'test-model-2',
      label: 'Test Model 2',
      baseUrl: 'https://opencode.ai/inference/go/v1',
    })
    expect(created.status).toBe(201)
    const model = (await created.json() as { model: { id: string; modelId: string; isDefault: boolean } }).model
    expect(model.modelId).toBe('test-model-2')
    expect(model.isDefault).toBe(false)

    const activate = await jsonRequest(`/api/admin/ai-models/${model.id}`, { isDefault: true, isActive: true }, 'PATCH')
    expect(activate.status).toBe(200)
    const active = (await activate.json() as { model: { id: string; isDefault: boolean } }).model
    expect(active.isDefault).toBe(true)
    const { getAiRuntimeConfig } = await import('./services/aiModels')
    const activeConfig = await getAiRuntimeConfig()
    expect(activeConfig.model).toBe('test-model-2')
    expect(activeConfig.source).toBe('database')

    const otherSignup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({
        name: 'Not Admin',
        username: `notadmin${Date.now()}`.slice(0, 30),
        email: `not-admin-${Date.now()}@rookar.local`,
        password: 'testpassword123',
      }),
    })
    const otherCookie = (otherSignup.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const forbidden = await app.request('/api/admin/ai-models', { headers: { Cookie: otherCookie } })
    expect(forbidden.status).toBe(403)
  })

  it('creates a routine and runs it automatically', async () => {
    const created = await jsonRequest('/api/automations/routines', {
      name: 'Daily test routine',
      prompt: 'สรุปกำไรล่าสุดให้หน่อย',
      schedule: 'daily',
      timeOfDay: '09:00',
    })
    expect(created.status).toBe(201)
    const routine = (await created.json() as { routine: { id: string; nextRunAt: string | null; requiresApproval: boolean } }).routine
    expect(routine.nextRunAt).toBeTruthy()
    expect(routine.requiresApproval).toBe(false)

    const run = await app.request(`/api/automations/routines/${routine.id}/run`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
    })
    expect(run.status).toBe(201)
    const runData = (await run.json() as { run: { status: string; output: string | null } }).run
    expect(runData.status).toBe('completed')
    expect(runData.output).toBeTruthy()

    const overview = await app.request('/api/automations', { headers: { Cookie: cookie } })
    expect(overview.status).toBe(200)
    const data = await overview.json() as {
      notifications: { kind: string; readAt: string | null }[]
      counts: { pendingApprovals: number; unreadNotifications: number }
    }
    const routineNote = data.notifications.find((notification) => notification.kind === 'routine')
    expect(routineNote).toBeTruthy()
    expect(data.counts.unreadNotifications).toBeGreaterThan(0)
    const runId = routineNote && 'href' in routineNote
      ? new URL(routineNote.href as string, 'http://localhost').searchParams.get('run')
      : null
    expect(runId).toBeTruthy()
    const result = await app.request(`/api/automations/runs/${runId}`, { headers: { Cookie: cookie } })
    expect(result.status).toBe(200)
    const resultData = (await result.json() as { run: { status: string; output: string | null } }).run
    expect(resultData.status).toBe('completed')
    expect(resultData.output).toBeTruthy()
  })

  it('runs a chat job on the server and can be polled', async () => {
    const conversationId = 'conv_chat_run_test'
    const put = await jsonRequest('/api/conversations', {
      conversations: [{
        id: conversationId,
        title: 'Chat run test',
        preview: '',
        updatedAt: new Date().toISOString(),
        group: 'วันนี้',
        messages: [],
      }],
    }, 'PUT')
    expect(put.status).toBe(200)

    const start = await app.request('/api/chat/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'http://localhost:5173' },
      body: JSON.stringify({
        question: 'สรุปกำไรให้หน่อย',
        conversationId,
        agents: [{ id: 'agent_cfo', name: 'CFO Agent', color: '#000000', specialist: 'finance' }],
        assistantMessageIds: ['msg_background_reply'],
        history: [],
        teamMode: false,
        teamAgentIds: [],
        mediaIds: [],
        messageId: 'msg_background_user',
      }),
    })
    expect(start.status).toBe(202)
    const started = (await start.json() as { run: { id: string; status: string } }).run
    expect(started.id).toBeTruthy()

    let run: { status: string; messages: { id: string; content: string }[] } | null = null
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      const response = await app.request(`/api/chat/runs/${started.id}`, { headers: { Cookie: cookie } })
      expect(response.status).toBe(200)
      run = (await response.json() as { run: { status: string; messages: { id: string; content: string }[] } }).run
      if (run.status === 'completed' || run.status === 'failed') break
    }
    expect(run?.status).toBe('completed')
    expect(run?.messages[0]?.id).toBe('msg_background_reply')
    expect(run?.messages[0]?.content.trim().length).toBeGreaterThan(0)
  })

  it('streams a grounded AI answer', async () => {
    const response = await jsonRequest('/api/chat/stream', { question: 'สรุปกำไรให้หน่อย', industry: 'fnb' })
    expect(response.status).toBe(200)
    const text = await response.text()
    expect(text).toContain('"type":"token"')
    expect(text).toContain('"type":"done"')
  })

  it('accepts specialist, agent, history and attachment context in chat', async () => {
    const agents = [{
      id: 'agent_cfo',
      name: 'CFO Agent',
      role: 'การเงิน',
      systemPrompt: 'โฟกัสต้นทุนและกระแสเงินสด',
      enabled: true,
      color: '#000000',
      personality: 'analytical',
      personalityLabel: 'วิเคราะห์',
      description: 'test',
      category: 'finance',
      categoryLabel: 'การเงิน',
      creator: { name: 'Test' },
    }]
    expect((await jsonRequest('/api/agents', { agents }, 'PUT')).status).toBe(200)

    const response = await jsonRequest('/api/chat/stream', {
      question: 'ช่วยวิเคราะห์ไฟล์นี้ต่อจากบทสนทนาก่อนหน้า',
      industry: 'fnb',
      specialistRole: 'finance',
      agentId: 'agent_cfo',
      agentIds: ['agent_cfo'],
      handoff: { fromAgentId: 'cmo-official', fromAgentName: 'ลลิตา (CMO Agent)', messageCount: 3 },
      history: [
        { role: 'user', content: 'ต้นทุนหลักคืออะไร' },
        { role: 'assistant', content: 'ต้นทุนหลักคือวัตถุดิบ' },
      ],
      attachment: { name: 'costs.csv', content: 'วันที่,amount\n2026-11-01,1200' },
    })
    expect(response.status).toBe(200)
    const text = await response.text()
    expect(text).toContain('"type":"token"')
    expect(text).toContain('"type":"done"')
    const content = text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { type?: string; value?: string })
      .filter((event) => event.type === 'token')
      .map((event) => event.value ?? '')
      .join('')
    expect(content).toContain('Agent ประจำแชท:')
  })

  it('accepts chat images, links them to the message, and validates ownership', async () => {
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z2Z8AAAAASUVORK5CYII='
    const png = Uint8Array.from(atob(pngBase64), (char) => char.charCodeAt(0))
    const form = new FormData()
    form.set('file', new File([png], 'chat.png', { type: 'image/png' }))
    form.set('kind', 'chat_image')
    const upload = await app.request('/api/media', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
      body: form,
    })
    expect(upload.status).toBe(201)
    const uploaded = await upload.json() as { media: { id: string } }

    const response = await jsonRequest('/api/chat/stream', {
      industry: 'fnb',
      mediaIds: [uploaded.media.id],
      messageId: 'msg_chat_image_test',
    })
    expect(response.status).toBe(200)
    const text = await response.text()
    expect(text).toContain('"type":"token"')
    expect(text).toContain('"type":"done"')

    const { db } = await import('./db')
    const link = await db.query<{ count: number }>(
      `SELECT COUNT(*) AS count FROM media_links
       WHERE media_id = ? AND user_id = ? AND owner_type = 'message' AND owner_id = ?`,
    ).get(uploaded.media.id, userId, 'msg_chat_image_test')
    expect(link?.count).toBe(1)

    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({
        name: 'Other User',
        username: `other${Date.now()}`.slice(0, 30),
        email: `other-${Date.now()}@rookar.local`,
        password: 'testpassword123',
      }),
    })
    const otherCookie = (signup.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
    const blocked = await app.request('/api/chat/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
        Cookie: otherCookie,
      },
      body: JSON.stringify({
        question: 'รูปนี้คืออะไร',
        industry: 'fnb',
        mediaIds: [uploaded.media.id],
        messageId: 'msg_other_user',
      }),
    })
    expect(blocked.status).toBe(400)
  })

  it('stores, lists, and deletes agent memories', async () => {
    const create = await jsonRequest('/api/agents/agent_cfo/memories', {
      content: 'เป้าหมายหลักของร้านคือเพิ่มกำไร 10% ภายใน 6 เดือน',
      scope: 'agent',
    })
    expect(create.status).toBe(201)
    const created = await create.json() as { memory: { id: string; scope: string; content: string } }
    expect(created.memory.scope).toBe('agent')
    expect(created.memory.content).toContain('เพิ่มกำไร')

    const chatCreate = await jsonRequest('/api/agents/agent_cfo/memories', {
      content: 'ในแชทนี้ให้โฟกัสต้นทุนวัตถุดิบ',
      scope: 'chat',
      conversationId: 'conv_memory_test',
    })
    expect(chatCreate.status).toBe(201)
    const chatMemory = await chatCreate.json() as { memory: { id: string; scope: string; conversationId: string } }
    expect(chatMemory.memory.scope).toBe('chat')
    expect(chatMemory.memory.conversationId).toBe('conv_memory_test')

    const { loadAgentMemoryContext } = await import('./services/agentMemories')
    const promptMemory = await loadAgentMemoryContext(userId, 'agent_cfo', 'conv_memory_test')
    expect(promptMemory).toContain('เพิ่มกำไร')
    expect(promptMemory).toContain('[แชทนี้]')

    const list = await app.request('/api/agents/agent_cfo/memories', { headers: { Cookie: cookie } })
    expect(list.status).toBe(200)
    const listed = await list.json() as { memories: { id: string; scope: string }[] }
    expect(listed.memories.some((memory) => memory.id === created.memory.id)).toBe(true)
    expect(listed.memories.some((memory) => memory.id === chatMemory.memory.id)).toBe(true)

    const removeChat = await app.request(`/api/agents/agent_cfo/memories/${chatMemory.memory.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
    })
    expect(removeChat.status).toBe(200)
    const removeAgent = await app.request(`/api/agents/agent_cfo/memories/${created.memory.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
    })
    expect(removeAgent.status).toBe(200)

    const after = await app.request('/api/agents/agent_cfo/memories', { headers: { Cookie: cookie } })
    const afterList = await after.json() as { memories: { id: string }[] }
    expect(afterList.memories.some((memory) => memory.id === created.memory.id)).toBe(false)
  })

  it('uploads text knowledge files for an agent and loads them into context', async () => {
    const form = new FormData()
    form.set('file', new File([
      'เมนู,ราคา,ต้นทุน\nลาเต้,85,32\nอเมริกาโน่,70,24\n',
    ], 'menu-margin.csv', { type: 'text/csv' }))
    const upload = await app.request('/api/agents/agent_cfo/files', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
      body: form,
    })
    expect(upload.status).toBe(201)
    const created = await upload.json() as { file: { id: string; title: string; sizeBytes: number } }
    expect(created.file.title).toBe('menu-margin.csv')
    expect(created.file.sizeBytes).toBeGreaterThan(0)

    const list = await app.request('/api/agents/agent_cfo/files', { headers: { Cookie: cookie } })
    expect(list.status).toBe(200)
    const listed = await list.json() as { files: { id: string; title: string }[] }
    expect(listed.files.some((file) => file.id === created.file.id)).toBe(true)

    const { loadAgentFileContext } = await import('./services/agentFiles')
    const context = await loadAgentFileContext(userId, 'agent_cfo')
    expect(context).toContain('menu-margin.csv')
    expect(context).toContain('ลาเต้')

    const remove = await app.request(`/api/agents/agent_cfo/files/${created.file.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie, Origin: 'http://localhost:5173' },
    })
    expect(remove.status).toBe(200)
  })

  it('blocks cross-origin auth requests and non-JSON bodies', async () => {
    const crossOrigin = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
    })
    expect(crossOrigin.status).toBe(403)

    const plainText = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
    })
    expect(plainText.status).toBe(415)
  })

  it('tracks AI message and token usage against plan limits', async () => {
    const response = await app.request('/api/ai/usage', { headers: { Cookie: cookie } })
    expect(response.status).toBe(200)
    const data = await response.json() as {
      usage: {
        plan: string
        day: { messages: number; inputTokens: number; outputTokens: number }
        limits: { dailyMessages: number; dailyTotalTokens: number; monthlyTotalTokens: number }
      }
    }
    expect(data.usage.plan).toBe('Free')
    expect(data.usage.day.messages).toBeGreaterThan(0)
    expect(data.usage.day.inputTokens).toBeGreaterThan(0)
    expect(data.usage.day.outputTokens).toBeGreaterThan(0)
    expect(data.usage.limits.dailyMessages).toBe(30)
    expect(data.usage.limits.dailyTotalTokens).toBe(1_000_000)
    expect(data.usage.limits.monthlyTotalTokens).toBe(10_000_000)

    const { db } = await import('./db')
    await db.query('UPDATE ai_usage SET message_count = 30 WHERE user_id = ?').run(userId)
    const blocked = await jsonRequest('/api/chat/stream', { question: 'ทดสอบโควตา' })
    expect(blocked.status).toBe(429)
    const blockedData = await blocked.json() as { code?: string }
    expect(blockedData.code).toBe('AI_QUOTA_EXCEEDED')
  })

  it('updates profile name, email, and role', async () => {
    const suffix = Date.now()
    const email = `profile-${suffix}@rookar.local`
    const newEmail = `profile-new-${suffix}@rookar.local`
    const password = 'testpassword123'
    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ name: 'Profile User', username: `profile${suffix}`.slice(0, 30), email, password }),
    })
    expect(signup.status).toBe(200)
    const profileCookie = (signup.headers.get('set-cookie') ?? '').split(';')[0] ?? ''

    const update = await app.request('/api/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173', Cookie: profileCookie },
      body: JSON.stringify({ name: 'Updated Name', email: newEmail, role: 'manager' }),
    })
    expect(update.status).toBe(200)
    const session = await update.json() as {
      session: { user: { name: string; email: string; role: string } }
    }
    expect(session.session.user.name).toBe('Updated Name')
    expect(session.session.user.email).toBe(newEmail)
    expect(session.session.user.role).toBe('manager')

    const duplicate = await app.request('/api/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173', Cookie: profileCookie },
      body: JSON.stringify({ email: TEST_EMAIL }),
    })
    expect(duplicate.status).toBe(409)

    const invalidRole = await app.request('/api/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173', Cookie: profileCookie },
      body: JSON.stringify({ role: 'admin' }),
    })
    expect(invalidRole.status).toBe(400)

    const login = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ email: newEmail, password }),
    })
    expect(login.status).toBe(200)
  })

  it('rejects prototype-chain industry values and parses quoted CSV rows', () => {
    expect(normalizeIndustryId('toString')).toBe('fnb')
    expect(normalizeIndustryId('__proto__')).toBe('fnb')

    const parsed = parseCsv('date,note,amount\n2026-11-01,"hello, world",100\n2026-11-02,"line one\nline two",200\n')
    expect(parsed.rows[0].note).toBe('hello, world')
    expect(parsed.rows[1].note).toBe('line one\nline two')
  })

  it('resets a password through a one-time token', async () => {
    const email = 'reset@example.com'
    const signup = await app.request('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ name: 'Reset User', username: 'resetuser', email, password: 'oldpassword123' }),
    })
    expect(signup.status).toBe(200)

    const forgot = await app.request('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ email }),
    })
    expect(forgot.status).toBe(200)
    const forgotData = await forgot.json() as { devResetUrl?: string }
    expect(forgotData.devResetUrl).toBeTruthy()
    const resetToken = new URL(forgotData.devResetUrl!).searchParams.get('token')
    expect(resetToken).toBeTruthy()

    const reset = await app.request('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ token: resetToken, password: 'newpassword123' }),
    })
    expect(reset.status).toBe(200)

    const reused = await app.request('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ token: resetToken, password: 'anotherpassword123' }),
    })
    expect(reused.status).toBe(400)

    const login = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' },
      body: JSON.stringify({ email, password: 'newpassword123' }),
    })
    expect(login.status).toBe(200)
  })
})
