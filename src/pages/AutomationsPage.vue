<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from '@tanstack/vue-router'
import {
  CalendarClock,
  Inbox,
  Loader2,
  Play,
  Plus,
  Power,
  Trash2,
} from '@lucide/vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import AppBadge from '@/components/ui/AppBadge.vue'
import AppButton from '@/components/ui/AppButton.vue'
import AppModal from '@/components/ui/AppModal.vue'
import MarkdownText from '@/components/ui/MarkdownText.vue'
import { apiFetch } from '@/lib/api/client'
import {
  createRoutine,
  deleteRoutine,
  getAutomations,
  getRoutineRun,
  markAllNotificationsRead,
  markNotificationRead,
  runRoutine,
  updateRoutine,
  type AutomationsOverview,
} from '@/lib/automations'
import { useToast } from '@/lib/toast'
import { markdownToPlainText } from '@/lib/markdown'
import type { AgentProfile, Routine, RoutineRun, WorkspaceNotification } from '@/types'

type Tab = 'routines' | 'inbox'

const toast = useToast()
const router = useRouter()
const tab = ref<Tab>('routines')
const loading = ref(true)
const saving = ref(false)
const runningId = ref<string | null>(null)
const overview = ref<AutomationsOverview | null>(null)
const agents = ref<AgentProfile[]>([])
const createOpen = ref(false)
const selectedNotification = ref<WorkspaceNotification | null>(null)
const resultOpen = ref(false)
const resultLoading = ref(false)
const resultRun = ref<RoutineRun | null>(null)
const form = ref({
  name: '',
  prompt: '',
  agentId: '',
  schedule: 'daily' as 'manual' | 'daily' | 'weekly',
  timeOfDay: '09:00',
  weekday: 1,
})

const routines = computed(() => overview.value?.routines ?? [])
const notifications = computed(() => overview.value?.notifications ?? [])
const unread = computed(() => notifications.value.filter((item) => !item.readAt).length)
const resultOutput = computed(() => resultRun.value?.output ?? selectedNotification.value?.body ?? '')

function setTab(next: Tab) {
  tab.value = next
}

function scheduleLabel(routine: Routine) {
  if (routine.schedule === 'manual') return 'รันเอง'
  const time = routine.timeOfDay
  if (routine.schedule === 'weekly') {
    const days = ['', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.']
    return `ทุก${days[routine.weekday ?? 1]} ${time}`
  }
  return `ทุกวัน ${time}`
}

function formatDate(value?: string | null) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  }).format(new Date(value))
}

function agentName(id?: string | null) {
  if (!id) return 'ไม่ระบุ Agent'
  return agents.value.find((agent) => agent.id === id)?.name ?? 'Agent'
}

async function load() {
  loading.value = true
  try {
    const [data, agentData] = await Promise.all([
      getAutomations(),
      apiFetch<{ agents: AgentProfile[] | null }>('/agents').catch(() => ({ agents: null })),
    ])
    overview.value = data
    agents.value = agentData.agents ?? []
    if (new URLSearchParams(window.location.search).get('tab') === 'inbox') tab.value = 'inbox'
  } catch (error) {
    toast.error('โหลดงานอัตโนมัติไม่สำเร็จ', error instanceof Error ? error.message : undefined)
  } finally {
    loading.value = false
  }
}

async function addRoutine() {
  if (form.value.name.trim().length < 2 || form.value.prompt.trim().length < 3) {
    toast.error('ข้อมูลไม่ครบ', 'ต้องมีชื่อและคำสั่งให้ Agent')
    return
  }
  saving.value = true
  try {
    await createRoutine({
      name: form.value.name.trim(),
      prompt: form.value.prompt.trim(),
      agentId: form.value.agentId || null,
      schedule: form.value.schedule,
      timeOfDay: form.value.timeOfDay,
      weekday: form.value.weekday,
    })
    createOpen.value = false
    form.value = {
      name: '',
      prompt: '',
      agentId: '',
      schedule: 'daily',
      timeOfDay: '09:00',
      weekday: 1,
    }
    await load()
    toast.success('สร้าง Routine แล้ว')
  } catch (error) {
    toast.error('สร้าง Routine ไม่สำเร็จ', error instanceof Error ? error.message : undefined)
  } finally {
    saving.value = false
  }
}

async function toggleRoutine(routine: Routine) {
  try {
    await updateRoutine(routine.id, { enabled: !routine.enabled })
    await load()
  } catch (error) {
    toast.error('อัปเดตสถานะไม่สำเร็จ', error instanceof Error ? error.message : undefined)
  }
}

async function runNow(routine: Routine) {
  runningId.value = routine.id
  try {
    const run = await runRoutine(routine.id)
    await load()
    if (run.status === 'failed') {
      toast.error('Routine ล้มเหลว', run.error ?? undefined)
    } else {
      toast.success('Routine ทำงานเสร็จแล้ว', 'ผลลัพธ์อยู่ใน Inbox')
      tab.value = 'inbox'
    }
  } catch (error) {
    toast.error('รัน Routine ไม่สำเร็จ', error instanceof Error ? error.message : undefined)
  } finally {
    runningId.value = null
  }
}

async function removeRoutine(routine: Routine) {
  if (!window.confirm(`ลบ "${routine.name}"?`)) return
  try {
    await deleteRoutine(routine.id)
    await load()
    toast.success('ลบ Routine แล้ว')
  } catch (error) {
    toast.error('ลบไม่สำเร็จ', error instanceof Error ? error.message : undefined)
  }
}


async function openNotification(notification: WorkspaceNotification) {
  selectedNotification.value = notification
  resultRun.value = null
  resultOpen.value = true
  try {
    await markNotificationRead(notification.id)
    notification.readAt = new Date().toISOString()
  } catch {
    // keep the result view open even if read receipt fails
  }
  const runId = (() => {
    try {
      return notification.href ? new URL(notification.href, window.location.origin).searchParams.get('run') : null
    } catch {
      return null
    }
  })()
  if (!runId) return
  resultLoading.value = true
  try {
    resultRun.value = await getRoutineRun(runId)
  } catch (error) {
    toast.error('โหลดผลลัพธ์ไม่สำเร็จ', error instanceof Error ? error.message : undefined)
  } finally {
    resultLoading.value = false
  }
}

async function readAll() {
  await markAllNotificationsRead()
  await load()
}

function continueInChat() {
  const output = resultOutput.value.trim()
  if (!output) return
  const routine = overview.value?.routines.find((item) => item.id === resultRun.value?.routineId)
  const prompt = [
    `ต่อจากผลลัพธ์ Routine "${selectedNotification.value?.title ?? 'งานอัตโนมัติ'}"`,
    '',
    output.slice(0, 3000),
    '',
    'ช่วยวิเคราะห์ผลลัพธ์นี้ต่อและแนะนำขั้นตอนถัดไป',
  ].join('\n')
  resultOpen.value = false
  void router.navigate({
    to: '/app/assistant',
    search: {
      chat: 'new',
      prompt,
      agent: routine?.agentId ?? undefined,
    },
  })
}

onMounted(load)
</script>

<template>
  <PageHeader
    title="งานอัตโนมัติ"
    description="ตั้ง Routine ให้ Agent ทำงานตามเวลา แล้วส่งผลลัพธ์เข้า Inbox อัตโนมัติ"
  >
    <template #actions>
      <AppButton size="sm" @click="createOpen = true">
        <template #left>
          <Plus class="h-3.5 w-3.5" aria-hidden="true" />
        </template>
        สร้าง Routine
      </AppButton>
    </template>
  </PageHeader>

  <div class="grid gap-4 sm:grid-cols-2">
    <div class="rounded-2xl bg-surface p-4">
      <p class="text-[11px] text-muted">Routines</p>
      <p class="mt-1 text-2xl font-bold text-ink">{{ overview?.counts.routines ?? 0 }}</p>
    </div>
    <button type="button" class="rounded-2xl bg-surface p-4 text-left" @click="setTab('inbox')">
      <p class="text-[11px] text-muted">ยังไม่อ่าน</p>
      <p class="mt-1 text-2xl font-bold text-ink">{{ unread }}</p>
    </button>
  </div>

  <div class="mt-5 flex gap-1 overflow-x-auto rounded-2xl bg-surface p-1">
    <button
      type="button"
      class="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-[12px] font-semibold transition"
      :class="tab === 'routines' ? 'bg-black text-white' : 'text-muted hover:text-ink'"
      @click="setTab('routines')"
    >
      <CalendarClock class="h-3.5 w-3.5" aria-hidden="true" />
      Routines
    </button>
    <button
      type="button"
      class="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-[12px] font-semibold transition"
      :class="tab === 'inbox' ? 'bg-black text-white' : 'text-muted hover:text-ink'"
      @click="setTab('inbox')"
    >
      <Inbox class="h-3.5 w-3.5" aria-hidden="true" />
      Inbox
      <span v-if="unread" class="rounded-full bg-white/15 px-1.5 text-[10px]">{{ unread }}</span>
    </button>
  </div>

  <div v-if="loading" class="mt-4 space-y-2">
    <div class="skeleton h-24 rounded-2xl" />
    <div class="skeleton h-24 rounded-2xl" />
  </div>

  <section v-else-if="tab === 'routines'" class="mt-4 space-y-3">
    <article
      v-for="routine in routines"
      :key="routine.id"
      class="rounded-2xl bg-surface p-4 sm:p-5"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-[14px] font-semibold text-ink">{{ routine.name }}</h2>
            <AppBadge :tone="routine.enabled ? 'success' : 'neutral'">{{ routine.enabled ? 'เปิด' : 'ปิด' }}</AppBadge>
          </div>
          <p class="mt-1 line-clamp-2 text-[12px] leading-relaxed text-muted">{{ routine.prompt }}</p>
          <p class="mt-2 text-[10.5px] text-faint">
            {{ agentName(routine.agentId) }} · {{ scheduleLabel(routine) }} · ครั้งถัดไป {{ formatDate(routine.nextRunAt) }}
          </p>
        </div>
        <div class="flex shrink-0 flex-wrap items-center gap-1">
          <button
            type="button"
            class="inline-flex h-9 items-center gap-1.5 rounded-full bg-black px-3 text-[11px] font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50"
            :disabled="runningId === routine.id"
            @click="runNow(routine)"
          >
            <Loader2 v-if="runningId === routine.id" class="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <Play v-else class="h-3.5 w-3.5" aria-hidden="true" />
            รันเลย
          </button>
          <button
            type="button"
            class="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:bg-white hover:text-ink"
            :aria-label="routine.enabled ? 'ปิด routine' : 'เปิด routine'"
            @click="toggleRoutine(routine)"
          >
            <Power class="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:bg-danger-soft hover:text-danger"
            aria-label="ลบ routine"
            @click="removeRoutine(routine)"
          >
            <Trash2 class="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
    <div v-if="routines.length === 0" class="rounded-2xl bg-surface px-5 py-12 text-center">
      <CalendarClock class="mx-auto h-7 w-7 text-faint" aria-hidden="true" />
      <h2 class="mt-3 text-[14px] font-semibold text-ink">ยังไม่มี Routine</h2>
      <p class="mx-auto mt-1 max-w-sm text-[12px] leading-relaxed text-muted">
        สร้าง Routine ให้ Agent ทำงานประจำ เช่น สรุปยอดขายทุกเช้า หรือตรวจต้นทุนทุกสัปดาห์
      </p>
      <AppButton size="sm" class="mt-4" @click="createOpen = true">สร้าง Routine</AppButton>
    </div>
  </section>

  <section v-else class="mt-4 space-y-2">
    <div class="flex justify-end">
      <AppButton size="sm" variant="secondary" :disabled="unread === 0" @click="readAll">อ่านทั้งหมด</AppButton>
    </div>
    <button
      v-for="notification in notifications"
      :key="notification.id"
      type="button"
      class="flex w-full items-start gap-3 rounded-2xl p-4 text-left transition"
      :class="notification.readAt ? 'bg-surface' : 'bg-white ring-1 ring-black/5'"
      @click="openNotification(notification)"
    >
      <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full" :class="notification.kind === 'error' ? 'bg-danger-soft text-danger' : notification.kind === 'approval' ? 'bg-amber-100 text-amber-800' : 'bg-neutral-100 text-ink'">
        <Inbox class="h-4 w-4" aria-hidden="true" />
      </span>
      <span class="min-w-0 flex-1">
        <span class="flex items-center gap-2">
          <span class="truncate text-[12.5px] font-semibold text-ink">{{ markdownToPlainText(notification.title) }}</span>
          <span v-if="!notification.readAt" class="h-1.5 w-1.5 shrink-0 rounded-full bg-black" />
        </span>
        <span class="mt-1 block line-clamp-2 text-[11.5px] leading-relaxed text-muted">{{ markdownToPlainText(notification.body) }}</span>
        <span class="mt-1 block text-[10px] text-faint">{{ formatDate(notification.createdAt) }}</span>
      </span>
    </button>
    <div v-if="notifications.length === 0" class="rounded-2xl bg-surface px-5 py-12 text-center">
      <Inbox class="mx-auto h-7 w-7 text-faint" aria-hidden="true" />
      <h2 class="mt-3 text-[14px] font-semibold text-ink">Inbox ว่าง</h2>
      <p class="mt-1 text-[12px] text-muted">ผลการทำงานของ Routine จะมาแสดงที่นี่</p>
    </div>
  </section>

  <AppModal
    :open="createOpen"
    title="สร้าง Routine"
    description="ให้ Agent ทำงานตามเวลา แล้วเก็บผลไว้ใน Inbox"
    size="lg"
    @update:open="createOpen = $event"
  >
    <div class="space-y-3">
      <label class="block text-[11.5px] font-medium text-ink">
        ชื่อ Routine
        <input v-model="form.name" class="mt-1 h-10 w-full rounded-xl bg-neutral-50 px-3 text-[12.5px] text-ink outline-none placeholder:text-faint focus:bg-white focus:ring-1 focus:ring-black" placeholder="สรุปยอดขายทุกเช้า" />
      </label>
      <label class="block text-[11.5px] font-medium text-ink">
        คำสั่งให้ Agent
        <textarea v-model="form.prompt" rows="4" class="mt-1 w-full resize-none rounded-xl bg-neutral-50 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink outline-none placeholder:text-faint focus:bg-white focus:ring-1 focus:ring-black" placeholder="สรุปยอดขาย ต้นทุน และกำไรเมื่อวาน พร้อมระบุจุดที่ควรจับตา" />
      </label>
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="block text-[11.5px] font-medium text-ink">
          Agent
          <select v-model="form.agentId" class="mt-1 h-10 w-full rounded-xl bg-neutral-50 px-3 text-[12.5px] text-ink outline-none focus:bg-white focus:ring-1 focus:ring-black">
            <option value="">ไม่ระบุ Agent</option>
            <option v-for="agent in agents" :key="agent.id" :value="agent.id">{{ agent.name }}</option>
          </select>
        </label>
        <label class="block text-[11.5px] font-medium text-ink">
          ตาราง
          <select v-model="form.schedule" class="mt-1 h-10 w-full rounded-xl bg-neutral-50 px-3 text-[12.5px] text-ink outline-none focus:bg-white focus:ring-1 focus:ring-black">
            <option value="manual">รันเอง</option>
            <option value="daily">ทุกวัน</option>
            <option value="weekly">ทุกสัปดาห์</option>
          </select>
        </label>
      </div>
      <div v-if="form.schedule !== 'manual'" class="grid gap-3 sm:grid-cols-2">
        <label class="block text-[11.5px] font-medium text-ink">
          เวลา (เวลาไทย)
          <input v-model="form.timeOfDay" type="time" class="mt-1 h-10 w-full rounded-xl bg-neutral-50 px-3 text-[12.5px] text-ink outline-none focus:bg-white focus:ring-1 focus:ring-black" />
        </label>
        <label v-if="form.schedule === 'weekly'" class="block text-[11.5px] font-medium text-ink">
          วัน
          <select v-model="form.weekday" class="mt-1 h-10 w-full rounded-xl bg-neutral-50 px-3 text-[12.5px] text-ink outline-none focus:bg-white focus:ring-1 focus:ring-black">
            <option :value="1">จันทร์</option>
            <option :value="2">อังคาร</option>
            <option :value="3">พุธ</option>
            <option :value="4">พฤหัสบดี</option>
            <option :value="5">ศุกร์</option>
            <option :value="6">เสาร์</option>
            <option :value="7">อาทิตย์</option>
          </select>
        </label>
      </div>
    </div>
    <template #footer>
      <AppButton variant="secondary" @click="createOpen = false">ยกเลิก</AppButton>
      <AppButton :loading="saving" @click="addRoutine">สร้าง Routine</AppButton>
    </template>
  </AppModal>

  <AppModal
    :open="resultOpen"
    title="ผลลัพธ์จาก Routine"
    :description="selectedNotification?.title"
    size="xl"
    @update:open="resultOpen = $event"
  >
    <div v-if="selectedNotification" class="space-y-3">
      <div class="flex flex-wrap items-center gap-2 text-[10.5px] text-muted">
        <AppBadge tone="success">{{ resultRun?.status === 'failed' ? 'ล้มเหลว' : 'เสร็จแล้ว' }}</AppBadge>
        <span>{{ formatDate(selectedNotification.createdAt) }}</span>
        <span v-if="resultRun">· {{ resultRun.inputTokens + resultRun.outputTokens }} tokens</span>
      </div>
      <div v-if="resultLoading" class="skeleton h-32 rounded-xl" />
      <div v-else data-i18n-skip class="max-h-[55vh] overflow-y-auto rounded-xl bg-white/70 p-4 text-[12.5px] leading-relaxed text-ink-soft">
        <MarkdownText :content="resultOutput" />
      </div>
      <p v-if="!resultRun" class="text-[10.5px] leading-relaxed text-muted">
        รายการเก่ายังไม่มีรหัสผลลัพธ์แบบเต็ม ให้รัน Routine ใหม่เพื่อดูผลลัพธ์ทั้งหมด
      </p>
    </div>
    <template #footer>
      <AppButton variant="secondary" @click="resultOpen = false">ปิด</AppButton>
      <AppButton @click="continueInChat">คุยต่อใน AI</AppButton>
    </template>
  </AppModal>
</template>
