<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  Check,
  Plus,
  Search,
  Trash2,
  Users,
  Lock,
  Globe,
  CheckSquare,
  Square,
  ArrowLeft,
  Brain,
  MessageSquare,
  Award,
  Database,
  Target,
  FileText,
  ChevronDown,
  ChevronUp,
  Edit3,
  Upload,
  Palette,
} from '@lucide/vue'
import AppModal from '@/components/ui/AppModal.vue'
import AppButton from '@/components/ui/AppButton.vue'
import AgentAvatar from '@/components/ui/AgentAvatar.vue'
import {
  agentsList,
  toggleAgentEnabled,
  createCustomAgent,
  deleteCustomAgent,
  updateAgentPermissions,
  isAgentAllowedInChat,
  generateCustomExpertiseLogic,
  updateAgent,
} from '@/lib/agentVault'
import { createAgentMemory, deleteAgentMemory, listAgentMemories } from '@/lib/agentMemory'
import { deleteAgentFile, listAgentFiles, uploadAgentFile } from '@/lib/agentFiles'
import type { AgentCategory, AgentFile, AgentMemory, AgentMemoryScope, AgentPersonality, AgentProfile } from '@/types'

const props = withDefaults(
  defineProps<{
    open: boolean
    currentChatId?: string | null
    conversations?: { id: string; title: string; updatedAt?: string; agentId?: string; agentName?: string }[]
    initialAgentId?: string | null
  }>(),
  {
    currentChatId: null,
    conversations: () => [],
    initialAgentId: null,
  },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  startChat: [agentId: string]
  assignChats: [agentId: string, chatIds: string[]]
  editAvatar: [agent: AgentProfile]
}>()

type ActiveTab = 'my-team' | 'vault' | 'create'
const currentTab = ref<ActiveTab>('my-team')

// Permission editor state
const editingAgent = ref<AgentProfile | null>(null)
const tempScope = ref<'all' | 'specific'>('all')
const tempAllowedChats = ref<string[]>([])

// Bulk assignment state
const assigningAgent = ref<AgentProfile | null>(null)
const tempAssignedChats = ref<string[]>([])

// Memory state
const memoryAgent = ref<AgentProfile | null>(null)
const memories = ref<AgentMemory[]>([])
const memoryDraft = ref('')
const memoryScope = ref<AgentMemoryScope>('agent')
const memoryLoading = ref(false)
const memorySaving = ref(false)
const memoryError = ref('')

// File knowledge state
const filesAgent = ref<AgentProfile | null>(null)
const agentFiles = ref<AgentFile[]>([])
const fileInput = ref<HTMLInputElement | null>(null)
const fileLoading = ref(false)
const fileUploading = ref(false)
const fileError = ref('')

// Logic Inspector state
const inspectingAgent = ref<AgentProfile | null>(null)
const showSystemPrompt = ref(false)

watch(
  () => [props.open, props.initialAgentId],
  ([isOpen, id]) => {
    if (isOpen && id) {
      const match = agentsList.value.find((a) => a.id === id)
      if (match) {
        inspectingAgent.value = match
      }
    } else if (!isOpen) {
      inspectingAgent.value = null
      editingAgent.value = null
      assigningAgent.value = null
      memoryAgent.value = null
      memories.value = []
      memoryDraft.value = ''
      memoryError.value = ''
      filesAgent.value = null
      agentFiles.value = []
      fileError.value = ''
      showSystemPrompt.value = false
    }
  },
  { immediate: true },
)

function openLogicInspector(agent: AgentProfile) {
  inspectingAgent.value = agent
  showSystemPrompt.value = false
}

function closeLogicInspector() {
  inspectingAgent.value = null
  showSystemPrompt.value = false
}

function openPermissionEditor(agent: AgentProfile) {
  inspectingAgent.value = null
  editingAgent.value = agent
  tempScope.value = agent.chatScope || 'all'
  tempAllowedChats.value = [...(agent.allowedChatIds || [])]
}

function closePermissionEditor() {
  editingAgent.value = null
}

function openAssignEditor(agent: AgentProfile) {
  inspectingAgent.value = null
  editingAgent.value = null
  assigningAgent.value = agent
  tempAssignedChats.value = props.conversations
    .filter((chat) => chat.agentId === agent.id || chat.agentName === agent.name)
    .map((chat) => chat.id)
}

async function openMemory(agent: AgentProfile) {
  inspectingAgent.value = null
  editingAgent.value = null
  assigningAgent.value = null
  memoryAgent.value = agent
  memoryDraft.value = ''
  memoryScope.value = 'agent'
  memoryError.value = ''
  memoryLoading.value = true
  try {
    memories.value = await listAgentMemories(agent.id)
  } catch (error) {
    memoryError.value = error instanceof Error ? error.message : 'โหลดความจำไม่สำเร็จ'
  } finally {
    memoryLoading.value = false
  }
}

async function openFiles(agent: AgentProfile) {
  inspectingAgent.value = null
  editingAgent.value = null
  assigningAgent.value = null
  memoryAgent.value = null
  filesAgent.value = agent
  fileError.value = ''
  fileLoading.value = true
  try {
    agentFiles.value = await listAgentFiles(agent.id)
  } catch (error) {
    fileError.value = error instanceof Error ? error.message : 'โหลดไฟล์ไม่สำเร็จ'
  } finally {
    fileLoading.value = false
  }
}

function closeFiles() {
  filesAgent.value = null
  agentFiles.value = []
  fileError.value = ''
}

function pickAgentFile() {
  if (fileUploading.value) return
  fileInput.value?.click()
}

async function handleAgentFileChange(event: Event) {
  if (!filesAgent.value) return
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  fileUploading.value = true
  fileError.value = ''
  try {
    const created = await uploadAgentFile(filesAgent.value.id, file)
    agentFiles.value.unshift(created)
  } catch (error) {
    fileError.value = error instanceof Error ? error.message : 'อัปโหลดไฟล์ไม่สำเร็จ'
  } finally {
    fileUploading.value = false
  }
}

async function removeAgentFile(file: AgentFile) {
  if (!filesAgent.value) return
  try {
    await deleteAgentFile(filesAgent.value.id, file.id)
    agentFiles.value = agentFiles.value.filter((item) => item.id !== file.id)
  } catch (error) {
    fileError.value = error instanceof Error ? error.message : 'ลบไฟล์ไม่สำเร็จ'
  }
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function closeMemory() {
  memoryAgent.value = null
  memories.value = []
  memoryDraft.value = ''
  memoryError.value = ''
}

async function saveMemory() {
  if (!memoryAgent.value) return
  const content = memoryDraft.value.trim()
  if (!content) {
    memoryError.value = 'กรุณากรอกความจำก่อนบันทึก'
    return
  }
  const scope: AgentMemoryScope = props.currentChatId && memoryScope.value === 'chat' ? 'chat' : 'agent'
  memorySaving.value = true
  memoryError.value = ''
  try {
    const memory = await createAgentMemory(memoryAgent.value.id, {
      content,
      scope,
      conversationId: scope === 'chat' ? props.currentChatId : null,
    })
    memories.value.unshift(memory)
    memoryDraft.value = ''
  } catch (error) {
    memoryError.value = error instanceof Error ? error.message : 'บันทึกความจำไม่สำเร็จ'
  } finally {
    memorySaving.value = false
  }
}

async function removeMemory(memory: AgentMemory) {
  if (!memoryAgent.value) return
  try {
    await deleteAgentMemory(memoryAgent.value.id, memory.id)
    memories.value = memories.value.filter((item) => item.id !== memory.id)
  } catch (error) {
    memoryError.value = error instanceof Error ? error.message : 'ลบความจำไม่สำเร็จ'
  }
}

function closeAssignEditor() {
  assigningAgent.value = null
  tempAssignedChats.value = []
}

function toggleAssignedChat(chatId: string) {
  if (tempAssignedChats.value.includes(chatId)) {
    tempAssignedChats.value = tempAssignedChats.value.filter((id) => id !== chatId)
  } else {
    tempAssignedChats.value.push(chatId)
  }
}

function saveAssignments() {
  if (!assigningAgent.value || tempAssignedChats.value.length === 0) return
  emit('assignChats', assigningAgent.value.id, [...tempAssignedChats.value])
  closeAssignEditor()
}

function savePermissions() {
  if (!editingAgent.value) return
  updateAgentPermissions(
    editingAgent.value.id,
    tempScope.value,
    tempAllowedChats.value,
  )
  editingAgent.value = null
}

function toggleChatPermission(chatId: string) {
  if (tempAllowedChats.value.includes(chatId)) {
    tempAllowedChats.value = tempAllowedChats.value.filter((id) => id !== chatId)
  } else {
    tempAllowedChats.value.push(chatId)
  }
}

function selectAllChats() {
  tempAllowedChats.value = props.conversations.map((c) => c.id)
}

function clearAllChats() {
  tempAllowedChats.value = []
}

// Vault filters
const searchQuery = ref('')
const selectedCategory = ref<string>('all')

const categories = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'finance', label: 'การเงิน' },
  { id: 'market', label: 'ตลาด' },
  { id: 'strategy', label: 'กลยุทธ์' },
  { id: 'operations', label: 'จัดการ' },
  { id: 'marketing', label: 'โซเชียล' },
  { id: 'agriculture', label: 'เกษตร' },
]

const activeAgents = computed(() => agentsList.value.filter((a) => a.enabled))

const filteredVaultAgents = computed(() => {
  return agentsList.value.filter((agent) => {
    const matchesCategory =
      selectedCategory.value === 'all' || agent.category === selectedCategory.value
    const q = searchQuery.value.trim().toLowerCase()
    const matchesQuery =
      !q ||
      agent.name.toLowerCase().includes(q) ||
      agent.role.toLowerCase().includes(q) ||
      agent.description.toLowerCase().includes(q) ||
      agent.specialtyTags?.some((t) => t.toLowerCase().includes(q)) ||
      agent.creator.name.toLowerCase().includes(q)
    return matchesCategory && matchesQuery
  })
})

// Create & Customize agent form
const editingCustomAgentId = ref<string | null>(null)
const newName = ref('')
const newRole = ref('')
const newCategory = ref<AgentCategory>('finance')
const newPersonality = ref<AgentPersonality>('analytical')
const newDescription = ref('')
const newPrompt = ref('')
const newTags = ref('')

function startCreateNew() {
  editingCustomAgentId.value = null
  newName.value = ''
  newRole.value = ''
  newDescription.value = ''
  newPrompt.value = ''
  newTags.value = ''
  currentTab.value = 'create'
}

function startEditAgent(agent: AgentProfile) {
  startCustomizeAgent(agent)
  editingCustomAgentId.value = agent.id
  newName.value = agent.name
}

function startCustomizeAgent(agent: AgentProfile) {
  newName.value = agent.isCustom
    ? agent.name
    : `${agent.name.replace(/\s*\(.*\)/, '').trim()} (ฉบับร้านฉัน)`
  newRole.value = agent.role
  newCategory.value = agent.category
  newPersonality.value = agent.personality
  newDescription.value = agent.description
  newPrompt.value = agent.systemPrompt
  newTags.value = (agent.specialtyTags || []).join(', ')

  if (agent.isCustom) {
    editingCustomAgentId.value = agent.id
  } else {
    editingCustomAgentId.value = null
  }

  inspectingAgent.value = null
  editingAgent.value = null
  currentTab.value = 'create'
}

function cancelCustomize() {
  editingCustomAgentId.value = null
  newName.value = ''
  newRole.value = ''
  newDescription.value = ''
  newPrompt.value = ''
  newTags.value = ''
  currentTab.value = 'my-team'
}

const personalities: { id: AgentPersonality; label: string }[] = [
  { id: 'analytical', label: 'วิเคราะห์ลึก' },
  { id: 'roast', label: 'ขวานผ่าซาก 🔥' },
  { id: 'professional', label: 'สุภาพทางการ' },
  { id: 'creative', label: 'ครีเอทีฟ' },
]

function handleCreateAgent() {
  if (!newName.value.trim() || !newRole.value.trim()) return

  const tags = newTags.value
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)

  const personalityObj = personalities.find((p) => p.id === newPersonality.value)
  const categoryObj = categories.find((c) => c.id === newCategory.value)

  const existing = editingCustomAgentId.value
    ? agentsList.value.find((agent) => agent.id === editingCustomAgentId.value)
    : null
  const partialAgent = {
    name: newName.value.trim(),
    role: newRole.value.trim(),
    category: newCategory.value,
    categoryLabel: categoryObj?.label ?? 'ทั่วไป',
    personality: newPersonality.value,
    personalityLabel: personalityObj?.label ?? 'วิเคราะห์แม่นยำ',
    description: newDescription.value.trim() || 'ผู้ช่วยเฉพาะทางประจำร้าน',
    systemPrompt: newPrompt.value.trim() || 'คุณคือผู้ช่วยเฉพาะทางสำหรับธุรกิจ ให้คำแนะนำอย่างเชี่ยวชาญ',
    color: existing?.color ?? '#111827',
    specialtyTags: tags.length ? tags : ['เฉพาะทาง'],
    enabled: existing?.enabled ?? true,
    chatScope: existing?.chatScope ?? 'all',
    allowedChatIds: existing?.allowedChatIds ?? [],
  }

  const generatedLogic = generateCustomExpertiseLogic(partialAgent)

  if (editingCustomAgentId.value) {
    updateAgent(editingCustomAgentId.value, {
      ...partialAgent,
      expertiseLogic: generatedLogic,
    })
  } else {
    createCustomAgent({
      ...partialAgent,
      expertiseLogic: generatedLogic,
    })
  }

  cancelCustomize()
}
</script>

<template>
  <AppModal
    :open="open"
    title="Agent Vault"
    size="lg"
    @update:open="emit('update:open', $event)"
  >
    <template #default>
      <!-- 1. LOGIC INSPECTOR SUBVIEW (MINIMAL) -->
      <div v-if="inspectingAgent" class="space-y-4">
        <div class="flex items-center justify-between border-b border-black/[0.06] pb-3">
          <button
            type="button"
            class="flex items-center gap-1.5 text-xs text-muted hover:text-ink transition"
            @click="closeLogicInspector"
          >
            <ArrowLeft class="h-3.5 w-3.5" />
            กลับ
          </button>
          <div class="flex items-center gap-2">
            <AgentAvatar :name="inspectingAgent.name" :color="inspectingAgent.color" :config="inspectingAgent.avatarConfig" size="xs" />
            <span class="text-xs font-semibold text-ink">{{ inspectingAgent.name }}</span>
          </div>
        </div>

        <!-- Identity -->
        <div class="flex items-center justify-between rounded-xl bg-neutral-50 px-3.5 py-3 border border-black/[0.04]">
          <div class="flex items-center gap-2.5">
            <AgentAvatar :name="inspectingAgent.name" :color="inspectingAgent.color" :config="inspectingAgent.avatarConfig" size="md" />
            <div>
              <div class="flex items-center gap-2">
                <h4 class="text-xs font-bold text-ink">{{ inspectingAgent.name }}</h4>
                <span class="text-[10px] text-muted">· {{ inspectingAgent.creator.name }}</span>
              </div>
              <p class="text-[11px] text-muted mt-0.5">{{ inspectingAgent.role }}</p>
            </div>
          </div>

          <button
            type="button"
            :class="[
              'rounded-full px-3 py-1 text-xs font-medium transition',
              inspectingAgent.enabled
                ? 'bg-black text-white hover:bg-neutral-800'
                : 'bg-neutral-200 text-ink hover:bg-black hover:text-white',
            ]"
            @click="toggleAgentEnabled(inspectingAgent.id)"
          >
            {{ inspectingAgent.enabled ? 'เปิดใช้งาน' : '+ เพิ่มเข้าทีม' }}
          </button>
        </div>

        <!-- Core Competency -->
        <div class="space-y-1">
          <p class="text-[11px] font-semibold text-muted uppercase tracking-wider">เหตุผลความเชี่ยวชาญ</p>
          <p class="text-xs text-ink leading-relaxed font-normal">
            {{ inspectingAgent.expertiseLogic?.whySpecialized }}
          </p>
        </div>

        <!-- Framework & Benchmark (Clean 2-Col) -->
        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div class="rounded-xl border border-black/[0.06] p-3">
            <div class="flex items-center gap-1.5 text-[11px] font-semibold text-muted mb-1">
              <Brain class="h-3.5 w-3.5 text-ink" />
              <span>Framework การคิด</span>
            </div>
            <p class="text-xs font-medium text-ink leading-snug">
              {{ inspectingAgent.expertiseLogic?.reasoningFramework }}
            </p>
          </div>

          <div class="rounded-xl border border-black/[0.06] p-3">
            <div class="flex items-center gap-1.5 text-[11px] font-semibold text-muted mb-1">
              <Award class="h-3.5 w-3.5 text-ink" />
              <span>ดัชนีชี้วัด (Benchmark)</span>
            </div>
            <div class="flex items-baseline gap-1.5">
              <span class="text-base font-bold text-ink">
                {{ inspectingAgent.expertiseLogic?.benchmarkScore.score }}
              </span>
              <span class="text-[11px] text-muted">
                {{ inspectingAgent.expertiseLogic?.benchmarkScore.label }}
              </span>
            </div>
            <p class="text-[10.5px] text-muted mt-0.5 leading-snug">
              {{ inspectingAgent.expertiseLogic?.benchmarkScore.metric }}
            </p>
          </div>
        </div>

        <!-- Knowledge Base -->
        <div class="space-y-1.5">
          <p class="text-[11px] font-semibold text-muted uppercase tracking-wider">คลังข้อมูลอ้างอิง</p>
          <div class="space-y-1">
            <div
              v-for="(kb, idx) in inspectingAgent.expertiseLogic?.knowledgeBase || []"
              :key="idx"
              class="flex items-center gap-2 text-xs text-ink"
            >
              <div class="h-1 w-1 rounded-full bg-neutral-400" />
              <span class="text-[11.5px] text-neutral-700">{{ kb }}</span>
            </div>
          </div>
        </div>

        <!-- System Prompt Toggle (Minimal Collapsible) -->
        <div class="border-t border-black/[0.06] pt-2">
          <button
            type="button"
            class="flex items-center gap-1.5 text-[11px] text-muted hover:text-ink transition"
            @click="showSystemPrompt = !showSystemPrompt"
          >
            <component :is="showSystemPrompt ? ChevronUp : ChevronDown" class="h-3 w-3" />
            <span>{{ showSystemPrompt ? 'ซ่อน System Prompt' : 'ดู System Prompt' }}</span>
          </button>
          <div v-if="showSystemPrompt" class="mt-2 rounded-lg bg-neutral-50 p-2.5 text-[11px] font-mono text-neutral-600 leading-relaxed border border-black/[0.04]">
            {{ inspectingAgent.systemPrompt }}
          </div>
        </div>

        <!-- Inspector Footer -->
        <div class="flex items-center justify-between pt-3 border-t border-black/[0.06]">
          <div class="flex items-center gap-3">
            <button
              type="button"
              class="text-xs text-muted hover:text-ink transition"
              @click="emit('editAvatar', inspectingAgent)"
            >
              สร้าง PFP
            </button>
            <button
              type="button"
              class="text-xs text-muted hover:text-ink transition"
              @click="openFiles(inspectingAgent)"
            >
              ไฟล์
            </button>
            <button
              type="button"
              class="text-xs text-muted hover:text-ink transition"
              @click="openMemory(inspectingAgent)"
            >
              ความจำ
            </button>
            <button
              type="button"
              class="text-xs text-muted hover:text-ink transition"
              @click="openAssignEditor(inspectingAgent)"
            >
              Assign ให้แชท
            </button>
            <button
              type="button"
              class="text-xs text-muted hover:text-ink transition"
              @click="openPermissionEditor(inspectingAgent)"
            >
              สิทธิ์แชท
            </button>
            <button
              type="button"
              class="text-xs text-muted hover:text-ink transition"
              @click="startEditAgent(inspectingAgent)"
            >
              แก้ไข Agent
            </button>
          </div>

          <div class="flex items-center gap-2">
            <AppButton
              size="sm"
              @click="emit('startChat', inspectingAgent.id)"
            >
              แชทกับ Agent นี้
            </AppButton>
            <AppButton size="sm" variant="secondary" @click="closeLogicInspector">
              ปิด
            </AppButton>
          </div>
        </div>
      </div>

      <!-- 2. PERMISSION EDITOR SUBVIEW (MINIMAL) -->
      <div v-else-if="editingAgent" class="space-y-4">
        <div class="flex items-center justify-between border-b border-black/[0.06] pb-3">
          <button
            type="button"
            class="flex items-center gap-1.5 text-xs text-muted hover:text-ink transition"
            @click="closePermissionEditor"
          >
            <ArrowLeft class="h-3.5 w-3.5" />
            กลับ
          </button>
          <span class="text-xs font-semibold text-ink">สิทธิ์ห้องแชท: {{ editingAgent.name }}</span>
        </div>

        <!-- Clean Scope Selector -->
        <div class="space-y-2">
          <label
            :class="[
              'flex items-center justify-between rounded-xl p-3 border transition cursor-pointer text-xs',
              tempScope === 'all'
                ? 'bg-neutral-50 border-black/30 font-semibold text-ink'
                : 'bg-white border-black/[0.06] text-muted hover:border-black/20',
            ]"
          >
            <div class="flex items-center gap-2">
              <input v-model="tempScope" type="radio" value="all" />
              <span>ทุกห้องแชท (All Chats)</span>
            </div>
            <span class="text-[11px] text-muted font-normal">พร้อมช่วยในทุกห้อง</span>
          </label>

          <label
            :class="[
              'flex items-center justify-between rounded-xl p-3 border transition cursor-pointer text-xs',
              tempScope === 'specific'
                ? 'bg-neutral-50 border-black/30 font-semibold text-ink'
                : 'bg-white border-black/[0.06] text-muted hover:border-black/20',
            ]"
          >
            <div class="flex items-center gap-2">
              <input v-model="tempScope" type="radio" value="specific" />
              <span>จำกัดเฉพาะห้องที่เลือก</span>
            </div>
            <span v-if="tempScope === 'specific'" class="text-[11px] text-ink font-semibold">
              เลือกไว้ {{ tempAllowedChats.length }} ห้อง
            </span>
          </label>
        </div>

        <!-- Chat Checklist -->
        <div v-if="tempScope === 'specific'" class="space-y-2 pt-1">
          <div class="flex items-center justify-between text-[11px] text-muted px-1">
            <span>เลือกห้องแชท:</span>
            <div class="flex items-center gap-2">
              <button type="button" class="text-ink hover:underline" @click="selectAllChats">ทั้งหมด</button>
              <span>·</span>
              <button type="button" class="hover:underline" @click="clearAllChats">ล้าง</button>
            </div>
          </div>

          <div v-if="conversations.length === 0" class="rounded-xl bg-neutral-50 p-4 text-center text-xs text-muted">
            ยังไม่มีประวัติการสนทนา
          </div>

          <div v-else class="max-h-52 overflow-y-auto rounded-xl border border-black/[0.06] divide-y divide-black/[0.04] bg-white">
            <div
              v-for="chat in conversations"
              :key="chat.id"
              class="flex items-center justify-between p-2.5 text-xs transition cursor-pointer hover:bg-neutral-50"
              @click="toggleChatPermission(chat.id)"
            >
              <div class="flex items-center gap-2 min-w-0 pr-2">
                <component
                  :is="tempAllowedChats.includes(chat.id) ? CheckSquare : Square"
                  class="h-3.5 w-3.5 shrink-0 text-ink"
                />
                <span class="truncate text-ink font-medium">{{ chat.title }}</span>
              </div>
              <span class="text-[10px] text-muted shrink-0">
                {{ tempAllowedChats.includes(chat.id) ? 'อนุญาต' : 'ปิด' }}
              </span>
            </div>
          </div>
        </div>

        <div class="flex items-center justify-end gap-2 pt-2 border-t border-black/[0.06]">
          <AppButton variant="secondary" size="sm" @click="closePermissionEditor">
            ยกเลิก
          </AppButton>
          <AppButton size="sm" @click="savePermissions">
            บันทึกสิทธิ์
          </AppButton>
        </div>
      </div>

      <!-- 2.5 BULK ASSIGN SUBVIEW -->
      <div v-else-if="assigningAgent" class="space-y-4">
        <div class="flex items-center justify-between border-b border-black/[0.06] pb-3">
          <button
            type="button"
            class="flex items-center gap-1.5 text-xs text-muted hover:text-ink transition"
            @click="closeAssignEditor"
          >
            <ArrowLeft class="h-3.5 w-3.5" />
            กลับ
          </button>
          <span class="text-xs font-semibold text-ink">Assign: {{ assigningAgent.name }}</span>
        </div>

        <div class="flex items-center gap-2.5 rounded-xl bg-neutral-50 px-3.5 py-3">
          <AgentAvatar :name="assigningAgent.name" :color="assigningAgent.color" :config="assigningAgent.avatarConfig" size="md" />
          <div class="min-w-0">
            <p class="truncate text-xs font-bold text-ink">{{ assigningAgent.name }}</p>
            <p class="truncate text-[11px] text-muted">เลือกแชทที่ต้องการให้ Agent นี้เป็นผู้ตอบ</p>
          </div>
        </div>

        <div v-if="conversations.length === 0" class="rounded-xl bg-neutral-50 p-4 text-center text-xs text-muted">
          ยังไม่มีประวัติการสนทนา
        </div>

        <div v-else class="max-h-64 overflow-y-auto rounded-xl border border-black/[0.06] divide-y divide-black/[0.04] bg-white">
          <div
            v-for="chat in conversations"
            :key="chat.id"
            class="flex items-center justify-between p-2.5 text-xs transition cursor-pointer hover:bg-neutral-50"
            @click="toggleAssignedChat(chat.id)"
          >
            <div class="flex items-center gap-2 min-w-0 pr-2">
              <component
                :is="tempAssignedChats.includes(chat.id) ? CheckSquare : Square"
                class="h-3.5 w-3.5 shrink-0 text-ink"
              />
              <span class="truncate text-ink font-medium">{{ chat.title }}</span>
            </div>
            <span class="text-[10px] text-muted shrink-0">
              {{ tempAssignedChats.includes(chat.id) ? 'เลือก' : 'ไม่เลือก' }}
            </span>
          </div>
        </div>

        <div class="flex items-center justify-between pt-2 border-t border-black/[0.06]">
          <span class="text-[10.5px] text-muted">
            เลือกแล้ว {{ tempAssignedChats.length }} แชท
          </span>
          <div class="flex items-center gap-2">
            <AppButton variant="secondary" size="sm" @click="closeAssignEditor">
              ยกเลิก
            </AppButton>
            <AppButton size="sm" :disabled="tempAssignedChats.length === 0" @click="saveAssignments">
              Assign
            </AppButton>
          </div>
        </div>
      </div>

      <!-- 2.5 FILE KNOWLEDGE SUBVIEW -->
      <div v-else-if="filesAgent" class="space-y-4">
        <div class="flex items-center justify-between border-b border-black/[0.06] pb-3">
          <button
            type="button"
            class="flex items-center gap-1.5 text-xs text-muted hover:text-ink transition"
            @click="closeFiles"
          >
            <ArrowLeft class="h-3.5 w-3.5" />
            กลับ
          </button>
          <span class="text-xs font-semibold text-ink">ไฟล์ความรู้: {{ filesAgent.name }}</span>
        </div>

        <div class="flex items-center gap-2.5 rounded-xl bg-neutral-50 px-3.5 py-3">
          <AgentAvatar :name="filesAgent.name" :color="filesAgent.color" :config="filesAgent.avatarConfig" size="md" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-xs font-bold text-ink">{{ filesAgent.name }}</p>
            <p class="text-[11px] text-muted">ไฟล์จะถูกใช้เป็นความรู้ประกอบการตอบของ Agent</p>
          </div>
        </div>

        <input
          ref="fileInput"
          type="file"
          class="sr-only"
          accept=".txt,.csv,.md,.markdown,.json,.tsv,text/plain,text/csv,text/markdown,application/json"
          @change="handleAgentFileChange"
        />
        <button
          type="button"
          class="flex w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-black/15 bg-neutral-50 px-4 py-5 text-center transition hover:border-black/30 hover:bg-white disabled:opacity-50"
          :disabled="fileUploading"
          @click="pickAgentFile"
        >
          <Upload class="h-4 w-4 text-muted" aria-hidden="true" />
          <span class="text-[11.5px] font-semibold text-ink">
            {{ fileUploading ? 'กำลังอัปโหลด...' : 'อัปโหลดไฟล์ความรู้' }}
          </span>
          <span class="text-[10px] text-muted">CSV, TXT, MD, JSON · สูงสุด 1 MB</span>
        </button>
        <p v-if="fileError" class="text-[11px] text-danger">{{ fileError }}</p>

        <div v-if="fileLoading" class="space-y-2">
          <div v-for="index in 3" :key="index" class="skeleton h-12 rounded-xl" />
        </div>
        <div v-else-if="agentFiles.length === 0" class="rounded-xl border border-dashed border-neutral-200 p-5 text-center text-xs text-muted">
          ยังไม่มีไฟล์ความรู้สำหรับ Agent นี้
        </div>
        <div v-else class="space-y-2">
          <div
            v-for="file in agentFiles"
            :key="file.id"
            class="flex items-center gap-2 rounded-xl border border-black/[0.06] bg-white p-3"
          >
            <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-ink">
              <FileText class="h-4 w-4" aria-hidden="true" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-[11.5px] font-medium text-ink">{{ file.title }}</p>
              <p class="text-[10px] text-muted">{{ formatFileSize(file.sizeBytes) }} · {{ file.createdAt.slice(0, 10) }}</p>
            </div>
            <button
              type="button"
              class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition hover:bg-red-50 hover:text-red-600"
              aria-label="ลบไฟล์"
              title="ลบไฟล์"
              @click="removeAgentFile(file)"
            >
              <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <!-- 2.6 MEMORY SUBVIEW -->
      <div v-else-if="memoryAgent" class="space-y-4">
        <div class="flex items-center justify-between border-b border-black/[0.06] pb-3">
          <button
            type="button"
            class="flex items-center gap-1.5 text-xs text-muted hover:text-ink transition"
            @click="closeMemory"
          >
            <ArrowLeft class="h-3.5 w-3.5" />
            กลับ
          </button>
          <span class="text-xs font-semibold text-ink">ความจำ: {{ memoryAgent.name }}</span>
        </div>

        <div class="flex items-center gap-2.5 rounded-xl bg-neutral-50 px-3.5 py-3">
          <AgentAvatar :name="memoryAgent.name" :color="memoryAgent.color" :config="memoryAgent.avatarConfig" size="md" />
          <div class="min-w-0">
            <p class="truncate text-xs font-bold text-ink">{{ memoryAgent.name }}</p>
            <p class="text-[11px] text-muted">ความจำจะถูกส่งให้ Agent ทุกครั้งที่ตอบ</p>
          </div>
        </div>

        <div class="space-y-2 rounded-xl border border-black/[0.06] p-3">
          <textarea
            v-model="memoryDraft"
            rows="3"
            maxlength="2000"
            placeholder="เช่น เป้าหมายหลักคือเพิ่มกำไร 10% ภายใน 6 เดือน / ลูกค้าหลักเป็นออฟฟิศใกล้ร้าน"
            class="w-full resize-none rounded-lg bg-neutral-50 px-3 py-2 text-xs leading-relaxed text-ink placeholder:text-muted focus:bg-white focus:outline-none focus:ring-1 focus:ring-black"
          />
          <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div v-if="currentChatId" class="flex items-center gap-1.5">
              <button
                type="button"
                :class="[
                  'rounded-full px-2.5 py-1 text-[10.5px] font-medium transition',
                  memoryScope === 'agent' ? 'bg-black text-white' : 'bg-neutral-100 text-muted hover:text-ink',
                ]"
                @click="memoryScope = 'agent'"
              >
                ทุกแชท
              </button>
              <button
                type="button"
                :class="[
                  'rounded-full px-2.5 py-1 text-[10.5px] font-medium transition',
                  memoryScope === 'chat' ? 'bg-black text-white' : 'bg-neutral-100 text-muted hover:text-ink',
                ]"
                @click="memoryScope = 'chat'"
              >
                เฉพาะแชทนี้
              </button>
            </div>
            <span v-else class="text-[10.5px] text-muted">ความจำนี้ใช้กับทุกแชทของ Agent</span>
            <button
              type="button"
              class="inline-flex h-8 items-center justify-center rounded-full bg-black px-4 text-[11.5px] font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-40"
              :disabled="memorySaving || !memoryDraft.trim()"
              @click="saveMemory"
            >
              {{ memorySaving ? 'กำลังบันทึก...' : 'เพิ่มความจำ' }}
            </button>
          </div>
          <p v-if="memoryError" class="text-[11px] text-danger">{{ memoryError }}</p>
        </div>

        <div v-if="memoryLoading" class="space-y-2">
          <div v-for="index in 3" :key="index" class="skeleton h-12 rounded-xl" />
        </div>
        <div v-else-if="memories.length === 0" class="rounded-xl border border-dashed border-neutral-200 p-5 text-center text-xs text-muted">
          ยังไม่มีความจำสำหรับ Agent นี้
        </div>
        <div v-else class="space-y-2">
          <div
            v-for="memory in memories"
            :key="memory.id"
            class="group/memory flex items-start gap-2 rounded-xl border border-black/[0.06] bg-white p-3"
          >
            <div class="min-w-0 flex-1">
              <p class="whitespace-pre-wrap text-[11.5px] leading-relaxed text-ink">{{ memory.content }}</p>
              <p class="mt-1 text-[10px] text-muted">
                {{ memory.scope === 'chat' ? 'เฉพาะแชท' : 'ทุกแชท' }} · {{ memory.createdAt.slice(0, 10) }}
              </p>
            </div>
            <button
              type="button"
              class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition hover:bg-red-50 hover:text-red-600"
              aria-label="ลบความจำ"
              title="ลบความจำ"
              @click="removeMemory(memory)"
            >
              <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <!-- 3. MAIN TABS VIEW (MINIMAL) -->
      <div v-else class="space-y-4">
        <!-- Minimal Segmented Tab Control -->
        <div class="flex items-center justify-between border-b border-black/[0.06] pb-3">
          <div class="inline-flex rounded-full bg-neutral-100 p-0.5">
            <button
              type="button"
              :class="[
                'rounded-full px-3 py-1 text-xs font-medium transition',
                currentTab === 'my-team' ? 'bg-white text-ink shadow-xs' : 'text-muted hover:text-ink',
              ]"
              @click="currentTab = 'my-team'"
            >
              ทีมของฉัน ({{ activeAgents.length }})
            </button>
            <button
              type="button"
              :class="[
                'rounded-full px-3 py-1 text-xs font-medium transition',
                currentTab === 'vault' ? 'bg-white text-ink shadow-xs' : 'text-muted hover:text-ink',
              ]"
              @click="currentTab = 'vault'"
            >
              คลังทั้งหมด ({{ agentsList.length }})
            </button>
          </div>

          <button
            type="button"
            :class="[
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition',
              currentTab === 'create' ? 'bg-black text-white' : 'text-muted hover:text-ink hover:bg-neutral-100',
            ]"
            @click="currentTab === 'create' ? cancelCustomize() : startCreateNew()"
          >
            <Plus class="h-3 w-3" />
            <span>สร้าง Agent</span>
          </button>
        </div>

        <!-- TAB 1: MY TEAM (MINIMAL CARDS) -->
        <div v-if="currentTab === 'my-team'" class="space-y-2">
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div
              v-for="agent in agentsList"
              :key="agent.id"
              :class="[
                'flex flex-col justify-between rounded-xl p-3.5 border transition',
                agent.enabled
                  ? 'bg-white border-black/10'
                  : 'bg-neutral-50/60 border-black/[0.04] opacity-50',
              ]"
            >
              <div>
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-2">
                      <AgentAvatar :name="agent.name" :color="agent.color" :config="agent.avatarConfig" size="md" />
                      <div class="min-w-0">
                        <h4 class="text-xs font-bold text-ink truncate">{{ agent.name }}</h4>
                        <p class="text-[11px] text-muted truncate mt-0.5">{{ agent.role }}</p>
                      </div>
                    </div>
                  </div>

                  <!-- Minimal Toggle Switch -->
                  <button
                    type="button"
                    :class="[
                      'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors duration-200 ease-in-out',
                      agent.enabled ? 'bg-black' : 'bg-neutral-200',
                    ]"
                    :aria-checked="agent.enabled"
                    :aria-label="agent.enabled ? `ปิด ${agent.name}` : `เปิด ${agent.name}`"
                    role="switch"
                    @click="toggleAgentEnabled(agent.id)"
                  >
                    <span
                      :class="[
                        'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out mt-0.5',
                        agent.enabled ? 'translate-x-[22px]' : 'translate-x-0.5',
                      ]"
                    />
                  </button>
                </div>

                <p class="mt-2 text-[11.5px] leading-relaxed text-muted line-clamp-2">
                  {{ agent.description }}
                </p>
              </div>

              <!-- Minimal Card Actions -->
              <div class="mt-3 pt-2 border-t border-black/[0.04] flex items-center justify-between text-[11px]">
                <span class="text-muted text-[10.5px]">
                  {{ agent.chatScope === 'specific' ? `จำกัด ${agent.allowedChatIds?.length || 0} แชท` : 'ทุกแชท' }}
                </span>

                <div class="flex items-center gap-1">
                  <button
                    type="button"
                    class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted transition hover:bg-neutral-100 hover:text-ink"
                    aria-label="เริ่มแชทกับ Agent"
                    title="แชทกับ Agent"
                    @click="emit('startChat', agent.id)"
                  >
                    <MessageSquare class="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted transition hover:bg-neutral-100 hover:text-ink"
                    aria-label="สร้าง PFP ของ Agent"
                    title="สร้าง PFP"
                    @click="emit('editAvatar', agent)"
                  >
                    <Palette class="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted transition hover:bg-neutral-100 hover:text-ink"
                    aria-label="ไฟล์ของ Agent"
                    title="ไฟล์"
                    @click="openFiles(agent)"
                  >
                    <FileText class="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted transition hover:bg-neutral-100 hover:text-ink"
                    aria-label="ความจำของ Agent"
                    title="ความจำ"
                    @click="openMemory(agent)"
                  >
                    <Database class="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted transition hover:bg-neutral-100 hover:text-ink"
                    aria-label="Assign Agent ให้หลายแชท"
                    title="Assign ให้แชท"
                    @click="openAssignEditor(agent)"
                  >
                    <Users class="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted transition hover:bg-neutral-100 hover:text-ink"
                    aria-label="ดูตรรกะของ Agent"
                    title="ตรรกะ"
                    @click="openLogicInspector(agent)"
                  >
                    <Brain class="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted transition hover:bg-neutral-100 hover:text-ink"
                    aria-label="ตั้งค่าสิทธิ์ของ Agent"
                    title="สิทธิ์"
                    @click="openPermissionEditor(agent)"
                  >
                    <Lock class="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted transition hover:bg-neutral-100 hover:text-ink"
                    aria-label="ปรับแต่ง Agent"
                    title="ปรับแต่ง"
                    @click="startEditAgent(agent)"
                  >
                    <Edit3 class="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    v-if="agent.isCustom"
                    type="button"
                    class="inline-flex h-6 w-6 items-center justify-center rounded-md text-neutral-400 transition hover:bg-red-50 hover:text-red-600"
                    aria-label="ลบ Agent"
                    title="ลบ Agent"
                    @click="deleteCustomAgent(agent.id)"
                  >
                    <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- TAB 2: VAULT DIRECTORY (MINIMAL) -->
        <div v-else-if="currentTab === 'vault'" class="space-y-3">
          <!-- Search & Filter -->
          <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div class="relative flex-1">
              <Search class="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted" />
              <input
                v-model="searchQuery"
                type="text"
                placeholder="ค้นหา Agent..."
                class="w-full rounded-lg bg-neutral-50 pl-8 pr-3 py-1.5 text-xs text-ink placeholder:text-muted focus:bg-white focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>

            <div class="flex items-center gap-1 overflow-x-auto no-scrollbar">
              <button
                v-for="cat in categories"
                :key="cat.id"
                type="button"
                :class="[
                  'whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition',
                  selectedCategory === cat.id
                    ? 'bg-black text-white'
                    : 'text-muted hover:text-ink',
                ]"
                @click="selectedCategory = cat.id"
              >
                {{ cat.label }}
              </button>
            </div>
          </div>

          <!-- Cards -->
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div
              v-for="agent in filteredVaultAgents"
              :key="agent.id"
              class="flex flex-col justify-between rounded-xl bg-white p-3.5 border border-black/[0.06] hover:border-black/20 transition"
            >
              <div>
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-2">
                      <AgentAvatar :name="agent.name" :color="agent.color" :config="agent.avatarConfig" size="md" />
                      <div class="min-w-0">
                        <h4 class="text-xs font-bold text-ink truncate">{{ agent.name }}</h4>
                        <p class="text-[11px] text-muted truncate mt-0.5">{{ agent.role }}</p>
                      </div>
                    </div>
                  </div>
                  <span class="text-[10px] text-muted shrink-0">{{ agent.creator.name }}</span>
                </div>

                <p class="mt-2 text-[11.5px] leading-relaxed text-muted line-clamp-2">
                  {{ agent.description }}
                </p>
              </div>

              <div class="mt-3 pt-2 border-t border-black/[0.04] flex items-center justify-between text-[11px]">
                <button
                  type="button"
                  class="text-muted hover:text-ink transition"
                  @click="openLogicInspector(agent)"
                >
                  ดูตรรกะ
                </button>

                <button
                  type="button"
                  :class="[
                    'rounded-full px-2.5 py-0.5 text-[11px] font-medium transition',
                    agent.enabled
                      ? 'bg-neutral-100 text-ink hover:bg-neutral-200'
                      : 'bg-black text-white hover:bg-neutral-800',
                  ]"
                  @click="toggleAgentEnabled(agent.id)"
                >
                  {{ agent.enabled ? 'อยู่ในทีมแล้ว' : '+ เพิ่มเข้าทีม' }}
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- TAB 3: CREATE / CUSTOMIZE FORM -->
        <div v-else class="space-y-5">
          <div class="border-b border-black/[0.06] pb-3">
            <h3 class="text-base font-bold text-ink">
              {{ editingCustomAgentId ? 'แก้ไขข้อมูล Agent' : 'สร้าง Agent ใหม่' }}
            </h3>
            <p class="mt-1 text-[12px] leading-relaxed text-muted">
              กำหนดชื่อ บทบาท สไตล์การตอบ และคำสั่งที่ใช้กำกับพฤติกรรมของ Agent
            </p>
          </div>

          <form class="space-y-5" @submit.prevent="handleCreateAgent">
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label class="mb-1.5 block text-[11.5px] font-medium text-ink-soft">ชื่อ Agent</label>
                <input
                  v-model="newName"
                  type="text"
                  required
                  placeholder="เช่น พี่ต่อ คุมต้นทุน"
                  class="h-10 w-full rounded-xl border border-transparent bg-neutral-50 px-3 text-[12.5px] text-ink transition placeholder:text-neutral-400 focus:border-black/10 focus:bg-white focus:outline-none focus:ring-1 focus:ring-black"
                />
              </div>
              <div>
                <label class="mb-1.5 block text-[11.5px] font-medium text-ink-soft">ตำแหน่ง / ความเชี่ยวชาญ</label>
                <input
                  v-model="newRole"
                  type="text"
                  required
                  placeholder="เช่น ผู้จัดการต้นทุนร้านอาหาร"
                  class="h-10 w-full rounded-xl border border-transparent bg-neutral-50 px-3 text-[12.5px] text-ink transition placeholder:text-neutral-400 focus:border-black/10 focus:bg-white focus:outline-none focus:ring-1 focus:ring-black"
                />
              </div>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label class="mb-1.5 block text-[11.5px] font-medium text-ink-soft">หมวดหมู่</label>
                <select
                  v-model="newCategory"
                  class="h-10 w-full rounded-xl border border-transparent bg-neutral-50 px-3 text-[12.5px] text-ink transition focus:border-black/10 focus:bg-white focus:outline-none focus:ring-1 focus:ring-black"
                >
                  <option value="finance">การเงิน & ต้นทุน</option>
                  <option value="market">ตลาด & เศรษฐกิจ</option>
                  <option value="strategy">กลยุทธ์ราคา</option>
                  <option value="operations">บริหารจัดการ</option>
                  <option value="marketing">การตลาดโซเชียล</option>
                </select>
              </div>
              <div>
                <label class="mb-1.5 block text-[11.5px] font-medium text-ink-soft">คำอธิบายย่อ</label>
                <input
                  v-model="newDescription"
                  type="text"
                  placeholder="สรุปหน้าที่และการวิเคราะห์สั้น ๆ"
                  class="h-10 w-full rounded-xl border border-transparent bg-neutral-50 px-3 text-[12.5px] text-ink transition placeholder:text-neutral-400 focus:border-black/10 focus:bg-white focus:outline-none focus:ring-1 focus:ring-black"
                />
              </div>
            </div>

            <div>
              <label class="mb-1.5 block text-[11.5px] font-medium text-ink-soft">สไตล์การตอบ</label>
              <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <button
                  v-for="p in personalities"
                  :key="p.id"
                  type="button"
                  :class="[
                    'inline-flex h-10 items-center justify-center rounded-xl border text-[12px] font-medium transition',
                    newPersonality === p.id
                      ? 'border-black bg-black text-white'
                      : 'border-transparent bg-neutral-50 text-muted hover:bg-neutral-100 hover:text-ink',
                  ]"
                  :aria-pressed="newPersonality === p.id"
                  @click="newPersonality = p.id"
                >
                  {{ p.label }}
                </button>
              </div>
            </div>

            <div>
              <label class="mb-1.5 block text-[11.5px] font-medium text-ink-soft">
                คำสั่ง Prompt กำกับพฤติกรรม
              </label>
              <textarea
                v-model="newPrompt"
                rows="4"
                placeholder="ระบุแนวทางการตอบ เช่น ให้ตรวจสอบ Food Cost อย่าให้เกิน 35% และเตือนเรื่องสต็อกของสด..."
                class="w-full resize-none rounded-xl border border-transparent bg-neutral-50 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink transition placeholder:text-neutral-400 focus:border-black/10 focus:bg-white focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>

            <div>
              <label class="mb-1.5 block text-[11.5px] font-medium text-ink-soft">ป้ายกำกับ (คั่นด้วยจุลภาค)</label>
              <input
                v-model="newTags"
                type="text"
                placeholder="เช่น คุมสต็อก, ชาบู, Food Cost"
                class="h-10 w-full rounded-xl border border-transparent bg-neutral-50 px-3 text-[12.5px] text-ink transition placeholder:text-neutral-400 focus:border-black/10 focus:bg-white focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>

            <div class="flex items-center justify-end gap-2 border-t border-black/[0.06] pt-4">
              <AppButton variant="secondary" size="sm" type="button" class="!h-10 px-4" @click="cancelCustomize">
                ยกเลิก
              </AppButton>
              <AppButton size="sm" type="submit" class="!h-10 px-5">
                {{ editingCustomAgentId ? 'บันทึก' : 'สร้าง Agent' }}
              </AppButton>
            </div>
          </form>
        </div>
      </div>
    </template>
  </AppModal>
</template>
