<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRouter, useSearch } from '@tanstack/vue-router'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import {
  ArrowUp,
  Check,
  ChevronRight,
  CircleStop,
  Database,
  FileSpreadsheet,
  History,
  Info,
  MessageSquare,
  Mic,
  PanelRightOpen,
  Paperclip,
  Rocket,
  SendHorizontal,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sprout,
  Target,
  TrendingUp,
  Wallet,
  X,
  Users,
  Plus,
  Lightbulb,
} from '@lucide/vue'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from 'reka-ui'
import AppModal from '@/components/ui/AppModal.vue'
import AppSheet from '@/components/ui/AppSheet.vue'
import ChatBubble from '@/components/features/ChatBubble.vue'
import ChatHistory from '@/components/features/ChatHistory.vue'
import AgentAvatar from '@/components/ui/AgentAvatar.vue'
import MobileNavButton from '@/components/layout/MobileNavButton.vue'
import { agentForConversation, agentsForConversation, participantsForConversation, resolveAgentByIdOrName, specialistForAgent } from '@/lib/conversationAgents'
import WelcomeMark from '@/components/brand/WelcomeMark.vue'
import AgentVaultModal from '@/components/features/AgentVaultModal.vue'
const AgentAvatarBuilder = defineAsyncComponent(() => import('@/components/features/AgentAvatarBuilder.vue'))
import { agentsList, isAgentAllowedInChat, updateAgent } from '@/lib/agentVault'
import { getIndustryProfile } from '@/lib/industries'
import { industryFocus } from '@/lib/industryFocus'
import { locale } from '@/lib/i18n'
import { createConversation, getConversations, getSession, listSources, planChatReply, saveConversations } from '@/lib/mockApi'
import { detachAllConversationRuns, isConversationStreaming, releaseStaleConversationRun, resumeConversationRun, startConversationRun, stopConversationStream } from '@/lib/chatRuntime'
import { listActiveChatRuns } from '@/lib/chatRuns'
import { formatNumber, timeAgo } from '@/lib/format'
import { markdownToPlainText } from '@/lib/markdown'
import { useToast } from '@/lib/toast'
import { deleteMedia, uploadImage, type MediaDto } from '@/lib/media'
import type { AgentProfile, ChatHandoff, ChatMessage, Conversation, SpecialistType } from '@/types'

const router = useRouter()
const routeSearch = useSearch({ from: '/app/assistant' })
const queryClient = useQueryClient()
const toast = useToast()
const session = getSession()
const industryProfile = getIndustryProfile(industryFocus.value)

const {
  data: conversationData,
  isPending: historyPending,
  isFetchedAfterMount,
} = useQuery({
  queryKey: ['conversations'],
  queryFn: getConversations,
  refetchOnMount: 'always',
})

const { data: sources } = useQuery({
  queryKey: ['sources'],
  queryFn: listSources,
})

const history = ref<Conversation[]>([])
const activeId = ref<string | null>(null)
const messages = ref<ChatMessage[]>([])
const composer = ref('')
const attachedFile = ref<File | null>(null)
const attachedImages = ref<MediaDto[]>([])
const imageUploading = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
let attachmentGeneration = 0
const isStreaming = computed(() => isConversationStreaming(activeId.value))
const planningChats = reactive(new Set<string>())
const isPlanning = computed(() => activeId.value ? planningChats.has(activeId.value) : false)
const isListening = ref(false)
const contextOpen = ref(false)
const historyOpen = ref(false)
const showAgentVault = ref(false)
const inspectAgentId = ref<string | null>(null)

function openAgentLogic(agentId: string) {
  inspectAgentId.value = agentId
  showAgentVault.value = true
}

function openVaultGeneral() {
  inspectAgentId.value = null
  showAgentVault.value = true
}

const activeAgents = computed(() => agentsList.value.filter((a) => a.enabled))
const historyCollapsed = ref(localStorage.getItem('rookar.assistant.history-collapsed') === '1')
const historyPanelWidth = ref(332)

function updateHistoryPanelWidth() {
  if (typeof window === 'undefined') return
  historyPanelWidth.value = window.innerWidth >= 1920 ? 520 : window.innerWidth >= 1440 ? 420 : 332
}

onMounted(() => {
  updateHistoryPanelWidth()
  window.addEventListener('resize', updateHistoryPanelWidth)
})

onUnmounted(() => {
  window.removeEventListener('resize', updateHistoryPanelWidth)
  detachAllConversationRuns()
})
const initialized = ref(false)
const messageList = ref<HTMLElement | null>(null)
const composerEl = ref<HTMLTextAreaElement | null>(null)
let scrollFrame: number | null = null

const firstName = computed(() => session?.user.name.split(' ')[0] ?? 'คุณ')
const totalRows = computed(() => (sources.value ?? []).reduce((sum, source) => sum + source.rowCount, 0))

type SpecialistRole = 'all' | 'finance' | 'market' | 'strategy' | 'planning'

const activeAgentId = ref<string | null>(null)
const activeGroupIds = ref<string[]>([])
const activeAgent = computed(() => resolveAgentByIdOrName(activeAgentId.value))
const activeGroupAgents = computed(() =>
  activeGroupIds.value
    .map((id) => resolveAgentByIdOrName(id))
    .filter((agent): agent is AgentProfile => Boolean(agent)),
)
const isGroupChat = computed(() => activeGroupAgents.value.length > 1)
const activeChatAgents = computed(() => isGroupChat.value ? activeGroupAgents.value : activeAgent.value ? [activeAgent.value] : [])
const activeAgentUsable = computed(() =>
  activeChatAgents.value.length > 0 &&
  activeChatAgents.value.every((agent) => agent.enabled && isAgentAllowedInChat(agent, activeId.value)),
)
const showAgentGate = computed(() =>
  !historyPending.value &&
  !activeAgent.value &&
  !isGroupChat.value &&
  messages.value.length === 0,
)
const groupPickerMode = ref(false)
const pendingGroupIds = ref<string[]>([])
const pendingHandoff = ref<ChatHandoff | null>(null)
const avatarBuilderOpen = ref(false)
const avatarBuilderAgent = ref<AgentProfile | null>(null)
const activeSpecialist = computed<SpecialistRole | null>(() => {
  if (!activeAgent.value) return null
  const specialist = specialistForAgent(activeAgent.value)
  return specialist === 'general' ? 'all' : specialist
})
const agentPickerOpen = ref(false)
const chatPickerOpen = ref(false)
let ignoreNextChatReset = false

const specialistRoles = [
  { id: 'all' as const, label: 'ภาพรวม (All)', icon: Sparkles, desc: 'มองภาพรวมธุรกิจและเชื่อมโยงทุกมิติ' },
  { id: 'finance' as const, label: 'การเงิน & ต้นทุน', icon: Wallet, desc: 'เจาะลึกต้นทุนหลัก ค่าแรง และสภาพคล่อง' },
  { id: 'market' as const, label: 'ตลาด & GDP', icon: TrendingUp, desc: 'วิเคราะห์ GDP เงินเฟ้อ และกำลังซื้อ' },
  { id: 'strategy' as const, label: 'กลยุทธ์ & ราคา', icon: Target, desc: 'ตั้งราคา แข่งขันในตลาด และรักษา Margin' },
  { id: 'planning' as const, label: 'แผนธุรกิจ (Planning)', icon: Rocket, desc: 'จัดทำ Action Plan ปฏิบัติการ 30 วัน' },
]

const activeSpecialistMeta = computed(() => {
  if (activeAgent.value?.id === 'agri-official') return { icon: Sprout, label: 'เกษตรกรรม' }
  return specialistRoles.find((role) => role.id === activeSpecialist.value) ?? null
})

function roleForAgent(agent: AgentProfile | null | undefined): SpecialistType {
  return specialistForAgent(agent)
}

async function planRunAgents(question: string, agents: AgentProfile[]) {
  if (agents.length <= 1) {
    return { runAgents: agents, teamMode: false, teamAgentIds: undefined as string[] | undefined }
  }
  const plan = await planChatReply(question, agents.map((agent) => agent.id), locale.value).catch(() => null)
  const byId = new Map(agents.map((agent) => [agent.id, agent]))
  const selected = plan?.agentIds
    .map((id) => byId.get(id))
    .filter((agent): agent is AgentProfile => Boolean(agent)) ?? []
  const lead = (plan?.leadAgentId ? byId.get(plan.leadAgentId) : selected[0]) ?? agents[0]
  if (!plan || selected.length === 0) {
    return { runAgents: [lead], teamMode: true, teamAgentIds: agents.map((agent) => agent.id) }
  }
  if (plan.mode === 'individual' && selected.length > 1) {
    return { runAgents: selected, teamMode: false, teamAgentIds: undefined }
  }
  if (plan.mode === 'combined' && selected.length > 1) {
    return { runAgents: [lead], teamMode: true, teamAgentIds: selected.map((agent) => agent.id) }
  }
  return { runAgents: [lead], teamMode: false, teamAgentIds: undefined }
}

function setConversationAgent(conversation: Conversation, agent: AgentProfile) {
  conversation.agentId = agent.id
  conversation.agentName = agent.name
  conversation.agentColor = agent.color
  conversation.agentIds = undefined
  conversation.isGroup = false
  conversation.specialistRole = roleForAgent(agent)
  conversation.agentNames = [agent.name]
}

function setConversationAgents(conversation: Conversation, agents: AgentProfile[]) {
  const first = agents[0]
  if (!first) return
  conversation.agentId = first.id
  conversation.agentName = first.name
  conversation.agentColor = first.color
  conversation.agentIds = agents.map((agent) => agent.id)
  conversation.isGroup = agents.length > 1
  conversation.specialistRole = roleForAgent(first)
  conversation.agentNames = agents.map((agent) => agent.name)
}

function openAgentPicker() {
  groupPickerMode.value = isGroupChat.value
  pendingGroupIds.value = isGroupChat.value ? [...activeGroupIds.value] : []
  agentPickerOpen.value = true
}

function manageAgents() {
  agentPickerOpen.value = false
  openVaultGeneral()
}

function selectAgent(agent: AgentProfile) {
  if (!isAgentAllowedInChat(agent, activeId.value)) {
    toast.error('Agent ไม่พร้อมใช้งาน', 'Agent นี้ไม่ได้รับอนุญาตในแชทนี้')
    return
  }
  const previous = activeAgent.value
  if (activeId.value && previous && previous.id !== agent.id && messages.value.some((message) => message.content.trim())) {
    pendingHandoff.value = {
      fromAgentId: previous.id,
      fromAgentName: previous.name,
      messageCount: messages.value.filter((message) => message.content.trim()).length,
    }
  }
  activeAgentId.value = agent.id
  activeGroupIds.value = []
  pendingGroupIds.value = []
  agentPickerOpen.value = false
  if (activeId.value) {
    const conversation = history.value.find((item) => item.id === activeId.value)
    if (conversation) {
      setConversationAgent(conversation, agent)
      syncConversation(conversation.id)
    }
  }
  nextTick(() => composerEl.value?.focus())
}

function assignAgentToChats(agentId: string, chatIds: string[]) {
  const agent = agentsList.value.find((item) => item.id === agentId && item.enabled)
  if (!agent) {
    toast.error('Agent ไม่พร้อมใช้งาน', 'เปิดใช้งาน Agent ก่อน assign')
    return
  }
  const targets = chatIds
    .map((id) => history.value.find((conversation) => conversation.id === id))
    .filter((conversation): conversation is Conversation => Boolean(conversation))
    .filter((conversation) => isAgentAllowedInChat(agent, conversation.id))
  if (targets.length === 0) {
    toast.error('Assign ไม่ได้', 'Agent นี้ไม่ได้รับอนุญาตในแชทที่เลือก')
    return
  }
  for (const conversation of targets) setConversationAgent(conversation, agent)
  if (activeId.value && targets.some((conversation) => conversation.id === activeId.value)) {
    activeAgentId.value = agent.id
    syncConversation(activeId.value)
  } else {
    saveConversations(history.value)
    void queryClient.invalidateQueries({ queryKey: ['conversations'] })
  }
  if (targets.length < chatIds.length) {
    toast.info('Assign บางแชท', 'ข้ามแชทที่ Agent ไม่ได้รับอนุญาต')
  }
  showAgentVault.value = false
  inspectAgentId.value = null
  toast.success('Assign Agent แล้ว', `${agent.name} ถูกใช้ใน ${targets.length} แชท`)
}

function isAgentSelected(agent: AgentProfile) {
  return groupPickerMode.value ? pendingGroupIds.value.includes(agent.id) : activeAgentId.value === agent.id
}

function toggleGroupAgent(agent: AgentProfile) {
  if (!isAgentAllowedInChat(agent, activeId.value)) {
    toast.error('Agent ไม่พร้อมใช้งาน', 'Agent นี้ไม่ได้รับอนุญาตในแชทนี้')
    return
  }
  pendingGroupIds.value = pendingGroupIds.value.includes(agent.id)
    ? pendingGroupIds.value.filter((id) => id !== agent.id)
    : [...pendingGroupIds.value, agent.id]
}

function toggleGroupPickerMode() {
  groupPickerMode.value = !groupPickerMode.value
  if (groupPickerMode.value) {
    pendingGroupIds.value = activeGroupIds.value.length > 1
      ? [...activeGroupIds.value]
      : activeAgentId.value
        ? [activeAgentId.value]
        : []
  }
}

function selectGroupChat() {
  const agents = pendingGroupIds.value
    .map((id) => resolveAgentByIdOrName(id))
    .filter((agent): agent is AgentProfile => Boolean(agent && agent.enabled && isAgentAllowedInChat(agent, activeId.value)))
  if (agents.length < 2) {
    toast.error('ต้องเลือกอย่างน้อย 2 Agent', 'สำหรับแชทกลุ่ม')
    return
  }
  const previous = activeAgent.value
  if (activeId.value && previous && messages.value.some((message) => message.content.trim())) {
    pendingHandoff.value = {
      fromAgentId: previous.id,
      fromAgentName: previous.name,
      messageCount: messages.value.filter((message) => message.content.trim()).length,
    }
  }
  activeGroupIds.value = agents.map((agent) => agent.id)
  activeAgentId.value = agents[0].id
  agentPickerOpen.value = false
  if (activeId.value) {
    const conversation = history.value.find((item) => item.id === activeId.value)
    if (conversation) {
      setConversationAgents(conversation, agents)
      syncConversation(conversation.id)
    }
  }
  nextTick(() => composerEl.value?.focus())
}

function openAgentAvatarBuilder(agent: AgentProfile) {
  showAgentVault.value = false
  avatarBuilderAgent.value = agent
  avatarBuilderOpen.value = true
}

function saveAgentAvatarConfig(config: import('@/types').AgentAvatarConfig) {
  if (!avatarBuilderAgent.value) return
  updateAgent(avatarBuilderAgent.value.id, { avatarConfig: config })
}

function startChatWithAgent(agentId: string) {
  const agent = agentsList.value.find((item) => item.id === agentId && item.enabled)
  if (!agent) {
    toast.error('Agent ไม่พร้อมใช้งาน', 'เปิดใช้งาน Agent ก่อนเริ่มแชท')
    return
  }
  showAgentVault.value = false
  inspectAgentId.value = null
  startNewChat(false)
  activeAgentId.value = agent.id
  activeGroupIds.value = []
  pendingHandoff.value = null
  void router.navigate({ to: '/app/assistant', search: { chat: 'new' }, replace: true })
  nextTick(() => composerEl.value?.focus())
}

function startWithPrompt(prompt: string, preferredAgentId?: string | null) {
  const preferred = preferredAgentId ? resolveAgentByIdOrName(preferredAgentId) : null
  const agent = (preferred?.enabled ? preferred : null) ?? activeAgent.value ?? agentsList.value.find((item) => item.enabled) ?? agentsList.value[0]
  if (!agent) return
  startNewChat(false)
  activeAgentId.value = agent.id
  activeGroupIds.value = []
  void send(prompt)
}

const quickPrompts = computed(() => {
  if (!activeSpecialist.value) return []
  const profile = industryProfile
  if (activeAgent.value?.id === 'agri-official') {
    return [
      'มีพื้นที่ 25 ไร่ งบ 150,000 บาท ควรปลูกอะไรให้กำไร',
      'ช่วยจัดสรรพื้นที่ปลูกพืชหลายชนิดให้สมดุลความเสี่ยง',
      'พื้นที่เพาะปลูกเสี่ยงน้ำท่วมแค่ไหน และควรเตรียมตัวอย่างไร',
      'ราคาส่งออกกระเจี๊ยบเป็นอย่างไร',
    ]
  }
  if (activeSpecialist.value === 'finance') {
    return [
      `ต้นทุนหลักของ${profile.shortLabel}`,
      'คำนวณจุดคุ้มทุน',
      profile.sample.costLabels.labor,
      'บริหารกระแสเงินสด',
    ]
  }
  if (activeSpecialist.value === 'market') {
    return [
      `ภาพรวมตลาด ${profile.shortLabel}`,
      'วิเคราะห์เทียบ GDP',
      'เงินเฟ้อกระทบอย่างไร',
      'แนวโน้มกำลังซื้อ',
    ]
  }
  if (activeSpecialist.value === 'strategy') {
    return [
      'กลยุทธ์ตั้งราคา',
      `เพิ่มรายได้จาก${profile.shortLabel}`,
      `ลด${profile.sample.costLabels.materials}`,
      'รักษาลูกค้าประจำ',
    ]
  }
  if (activeSpecialist.value === 'planning') {
    return [
      'สรุป Action Plan 30 วัน',
      'วางเป้าหมาย KPI',
      `แผนควบคุม${profile.sample.costLabels.materials}`,
      'ขั้นตอนเตรียมรับไฮซีซั่น',
    ]
  }
  return profile.sample.quickPrompts
})

async function resumeActiveRuns(): Promise<string | null> {
  const runs = await listActiveChatRuns().catch(() => [])
  const activeConversationIds = new Set(runs.map((run) => run.conversationId))
  for (const conversation of history.value) {
    if (activeConversationIds.has(conversation.id)) continue
    for (const message of conversation.messages) {
      if (!message.streaming) continue
      message.streaming = false
      if (!message.content.trim()) message.content = 'การตอบถูกหยุดก่อนเสร็จ'
    }
  }
  for (const run of runs) {
    const conversation = history.value.find((item) => item.id === run.conversationId)
    if (!conversation) continue
    resumeConversationRun({
      history: history.value,
      conversation,
      runId: run.id,
      onUpdate: () => {
        if (activeId.value === conversation.id) queueScroll()
      },
      onDone: () => {
        void queryClient.invalidateQueries({ queryKey: ['conversations'] })
        if (activeId.value === conversation.id) scrollToBottomSoon()
      },
    })
  }
  return runs[0]?.conversationId ?? null
}

watch(
  [conversationData, isFetchedAfterMount],
  async ([data, fetchedAfterMount]) => {
    if (!data || !fetchedAfterMount || initialized.value) return
    initialized.value = true
    history.value = data
      .map((conversation) => ({
        ...conversation,
        messages: conversation.messages.map((message) => ({
          ...message,
          citations: message.citations?.map((citation) => ({ ...citation })),
        })),
      }))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    const activeRunConversationId = await resumeActiveRuns()

    const pendingPrompt = routeSearch.value.prompt
    const pendingChat = routeSearch.value.chat
    if (pendingPrompt) {
      startWithPrompt(pendingPrompt, routeSearch.value.agent)
    } else if (pendingChat && pendingChat !== 'new') {
      const conversation = history.value.find((item) => item.id === pendingChat)
      if (conversation) selectConversation(conversation)
      else openChatPicker()
    } else if (pendingChat === 'new') {
      startNewChat(false)
    } else {
      const activeConversation = activeRunConversationId
        ? history.value.find((item) => item.id === activeRunConversationId)
        : null
      const target = activeConversation ?? history.value[0]
      if (target) {
        selectConversation(target)
        void router.navigate({ to: '/app/assistant', search: { chat: target.id }, replace: true })
      } else {
        startNewChat(false)
      }
    }
  },
  { immediate: true },
)

watch(
  () => routeSearch.value.prompt,
  (prompt, previous) => {
    if (!initialized.value || !prompt || prompt === previous) return
    startWithPrompt(prompt, routeSearch.value.agent)
  },
)

watch(
  () => routeSearch.value.chat,
  (chat, previous) => {
    if (!initialized.value || chat === previous) return
    if (chat === 'new') {
      if (ignoreNextChatReset) {
        ignoreNextChatReset = false
        return
      }
      startNewChat()
      return
    }
    if (!chat) {
      if (ignoreNextChatReset) {
        ignoreNextChatReset = false
        return
      }
      startNewChat(false)
      return
    }
    if (chat === activeId.value) return
    const conversation = history.value.find((item) => item.id === chat)
    if (conversation) selectConversation(conversation)
  },
)

watch(
  () => routeSearch.value.context,
  (context) => {
    if (context !== '1') return
    contextOpen.value = true
    void router.navigate({
      to: '/app/assistant',
      search: { ...routeSearch.value, context: undefined },
      replace: true,
    })
  },
)

watch(
  () => routeSearch.value.history,
  (history) => {
    if (history !== '1') return
    historyCollapsed.value = false
    if (!window.matchMedia('(min-width: 1280px)').matches) historyOpen.value = true
    void router.navigate({
      to: '/app/assistant',
      search: { ...routeSearch.value, history: undefined },
      replace: true,
    })
  },
)

watch(historyCollapsed, (value) => {
  localStorage.setItem('rookar.assistant.history-collapsed', value ? '1' : '0')
})

watch(composer, () => {
  nextTick(() => {
    const element = composerEl.value
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 132)}px`
  })
})

watch(
  () => messages.value.length,
  () => scrollToBottomSoon(),
)

function scrollToBottom() {
  const element = messageList.value
  if (!element) return
  element.scrollTop = element.scrollHeight
}

function scrollToBottomSoon() {
  void nextTick(() => {
    scrollToBottom()
    window.requestAnimationFrame(() => {
      scrollToBottom()
      window.setTimeout(scrollToBottom, 80)
    })
  })
}

function queueScroll() {
  if (scrollFrame !== null) return
  scrollFrame = window.requestAnimationFrame(() => {
    scrollToBottom()
    scrollFrame = null
  })
}


function selectConversation(conversation: Conversation) {
  activeId.value = conversation.id
  pendingHandoff.value = null
  const groupAgents = agentsForConversation(conversation)
  if (conversation.agentIds && conversation.agentIds.length > 1 && groupAgents.length > 1) {
    activeGroupIds.value = groupAgents.map((item) => item.id)
    activeAgentId.value = groupAgents[0].id
  } else {
    activeGroupIds.value = []
    const agent = agentForConversation(conversation)
    activeAgentId.value = agent?.id ?? null
    if (agent && conversation.agentId !== agent.id) {
      setConversationAgent(conversation, agent)
      saveConversations(history.value)
    }
  }
  agentPickerOpen.value = false
  chatPickerOpen.value = false
  messages.value = conversation.messages
  scrollToBottomSoon()
}

function resetChatView() {
  activeId.value = null
  activeAgentId.value = null
  activeGroupIds.value = []
  groupPickerMode.value = false
  pendingGroupIds.value = []
  pendingHandoff.value = null
  messages.value = []
  composer.value = ''
  contextOpen.value = false
  agentPickerOpen.value = false
  void discardAttachedImages()
}

function startNewChat(openPicker = true) {
  resetChatView()
  agentPickerOpen.value = openPicker
  chatPickerOpen.value = false
}

function openChatPicker() {
  resetChatView()
  agentPickerOpen.value = false
  chatPickerOpen.value = true
}

function startNewChatFromPicker() {
  chatPickerOpen.value = false
  ignoreNextChatReset = true
  startNewChat()
  void router.navigate({ to: '/app/assistant', search: { chat: 'new' }, replace: true })
}

function chooseConversationFromPicker(conversation: Conversation) {
  chatPickerOpen.value = false
  chooseConversation(conversation)
}

function syncConversation(conversationId: string) {
  const conversation = history.value.find((item) => item.id === conversationId)
  if (!conversation) return
  conversation.messages = messages.value
  if (isGroupChat.value) {
    setConversationAgents(conversation, activeGroupAgents.value)
  } else if (activeAgent.value) {
    setConversationAgent(conversation, activeAgent.value)
  } else {
    conversation.agentId = undefined
    conversation.agentName = undefined
    conversation.agentColor = undefined
    conversation.agentIds = undefined
    conversation.isGroup = false
    conversation.agentNames = []
    conversation.specialistRole = undefined
  }
  const lastAnswer = [...messages.value]
    .reverse()
    .find((message) => message.role === 'assistant' && message.content.trim())
  if (lastAnswer) {
    conversation.preview = markdownToPlainText(lastAnswer.content).slice(0, 120)
  }
  conversation.updatedAt = new Date().toISOString()
  saveConversations(history.value)
  void queryClient.invalidateQueries({ queryKey: ['conversations'] })
}

function pickFile() {
  if (isStreaming.value || imageUploading.value) return
  fileInput.value?.click()
}

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

async function addImages(files: File[]) {
  const generation = attachmentGeneration
  const remaining = Math.max(0, 4 - attachedImages.value.length)
  if (remaining === 0) {
    toast.info('แนบรูปครบแล้ว', 'แนบรูปได้สูงสุด 4 รูปต่อข้อความ')
    return
  }
  const accepted = files.slice(0, remaining)
  if (files.length > remaining) {
    toast.info('แนบรูปได้สูงสุด 4 รูป', 'รูปที่เกินจะถูกข้าม')
  }
  imageUploading.value = true
  try {
    for (const file of accepted) {
      try {
        const media = await uploadImage(file, {
          kind: 'chat_image',
          maxEdge: 1600,
          quality: 0.82,
          fileName: 'chat.webp',
        })
        if (generation !== attachmentGeneration) {
          void deleteMedia(media.id).catch(() => undefined)
          continue
        }
        attachedImages.value.push(media)
      } catch (error) {
        toast.error('อัปโหลดรูปไม่สำเร็จ', error instanceof Error ? error.message : 'กรุณาลองใหม่')
      }
    }
  } finally {
    imageUploading.value = false
  }
}

async function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  if (files.length === 0) return

  const imageFiles: File[] = []
  let csv: File | null = null
  for (const file of files) {
    if (file.name.toLowerCase().endsWith('.csv')) {
      if (csv) {
        toast.info('แนบ CSV ได้ครั้งละ 1 ไฟล์', `ข้าม ${file.name}`)
        continue
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error('ไฟล์ใหญ่เกินไป', 'รองรับ CSV ไม่เกิน 10 MB')
        continue
      }
      csv = file
      continue
    }
    if (IMAGE_TYPES.has(file.type)) {
      imageFiles.push(file)
      continue
    }
    toast.error('ไฟล์ไม่รองรับ', 'รองรับ CSV, JPG, PNG หรือ WebP')
  }

  if (csv) attachedFile.value = csv
  if (imageFiles.length > 0) await addImages(imageFiles)
}

function removeAttachment() {
  attachedFile.value = null
}

function removeAttachedImage(id: string) {
  attachedImages.value = attachedImages.value.filter((image) => image.id !== id)
  void deleteMedia(id).catch(() => undefined)
}

function discardAttachedImages() {
  attachmentGeneration += 1
  const images = attachedImages.value
  attachedImages.value = []
  for (const image of images) {
    void deleteMedia(image.id).catch(() => undefined)
  }
}

async function send(rawQuestion: string) {
  const agents = isGroupChat.value ? activeGroupAgents.value : activeAgent.value ? [activeAgent.value] : []
  if (agents.length === 0 || !activeAgentUsable.value) {
    agentPickerOpen.value = true
    return
  }
  if (imageUploading.value) {
    toast.info('กำลังอัปโหลดรูป', 'กรุณารอให้อัปโหลดเสร็จก่อนส่ง')
    return
  }
  const attachment = attachedFile.value
  const images = attachedImages.value.slice(0, 4)
  const hasImages = images.length > 0
  const question = rawQuestion.trim() || (
    hasImages ? 'ช่วยวิเคราะห์รูปที่แนบให้หน่อย' : attachment ? 'ช่วยวิเคราะห์ไฟล์นี้ให้หน่อย' : ''
  )
  const releasedStaleRun = activeId.value ? releaseStaleConversationRun(activeId.value) : false
  if (!question || (isStreaming.value && !releasedStaleRun) || isPlanning.value) return

  let attachmentPayload: { name: string; content: string } | null = null
  if (attachment) {
    try {
      attachmentPayload = { name: attachment.name, content: (await attachment.text()).slice(0, 20000) }
    } catch {
      toast.error('อ่านไฟล์ไม่สำเร็จ', 'กรุณาตรวจสอบไฟล์ CSV แล้วลองใหม่')
      return
    }
  }
  composer.value = ''
  attachedFile.value = null
  attachedImages.value = []
  const handoff = pendingHandoff.value
  pendingHandoff.value = null

  let conversation: Conversation | undefined
  if (!activeId.value) {
    const created = createConversation(question.slice(0, 56))
    history.value.unshift(created)
    activeId.value = created.id
    conversation = history.value.find((item) => item.id === created.id) ?? created
  } else {
    conversation = history.value.find((item) => item.id === activeId.value)
  }
  if (!conversation) return
  if (agents.length > 1) setConversationAgents(conversation, agents)
  else setConversationAgent(conversation, agents[0])
  messages.value = conversation.messages
  conversation.updatedAt = new Date().toISOString()
  history.value.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())

  const conversationId = conversation.id
  void router.navigate({ to: '/app/assistant', search: { chat: conversationId }, replace: true })
  const notes: string[] = []
  if (attachment) notes.push(`[ไฟล์แนบ: ${attachment.name}]`)
  if (hasImages) notes.push(`[แนบรูป ${images.length} รูป]`)
  const userContent = notes.length > 0 ? `${question}\n\n${notes.join('\n')}` : question
  const mediaIds = hasImages ? images.map((image) => image.id) : undefined

  let runPlan = { runAgents: agents, teamMode: false, teamAgentIds: undefined as string[] | undefined }
  if (agents.length > 1) {
    planningChats.add(conversationId)
    try {
      runPlan = await planRunAgents(question, agents)
    } finally {
      planningChats.delete(conversationId)
    }
  }
  const started = startConversationRun({
    history: history.value,
    conversation,
    agents: runPlan.runAgents.map((agent) => ({ agent, specialist: roleForAgent(agent) })),
    question,
    userContent,
    attachment: attachmentPayload,
    mediaIds,
    teamMode: runPlan.teamMode,
    teamAgentIds: runPlan.teamAgentIds,
    handoff,
    onUpdate: () => {
      if (activeId.value === conversationId) queueScroll()
    },
    onDone: () => {
      void queryClient.invalidateQueries({ queryKey: ['conversations'] })
      if (activeId.value === conversationId) {
        scrollToBottomSoon()
        void nextTick(() => composerEl.value?.focus())
      }
    },
  })
  if (!started) {
    toast.info('กำลังสร้างคำตอบ', 'Chat นี้มีคำตอบที่กำลังทำงานอยู่แล้ว')
  }
}

async function regenerateFromUserIndex(index: number) {
  const userMessage = messages.value[index]
  if (!userMessage || userMessage.role !== 'user') return
  if (isStreaming.value) return
  const question = userMessage.content.trim()
  if (!question) return

  const conversationBefore = activeId.value ? history.value.find((item) => item.id === activeId.value) : null
  const conversationAgents = (conversationBefore?.agentIds ?? [])
    .map((id) => resolveAgentByIdOrName(id))
    .filter((agent): agent is AgentProfile => Boolean(agent && agent.enabled && isAgentAllowedInChat(agent, activeId.value)))
  const agents = conversationAgents.length > 1
    ? conversationAgents
    : (() => {
      const agent = resolveAgentByIdOrName(userMessage.agentId, userMessage.answeredBy ?? userMessage.agentNames?.[0])
        ?? activeAgent.value
        ?? agentsList.value.find((item) => item.enabled)
        ?? null
      return agent ? [agent] : []
    })()
  if (agents.length === 0) {
    agentPickerOpen.value = true
    return
  }

  let conversation = conversationBefore
  if (!conversation) {
    const created = createConversation(question.slice(0, 56))
    history.value.unshift(created)
    activeId.value = created.id
    conversation = history.value.find((item) => item.id === created.id) ?? created
    messages.value = conversation.messages
  }
  if (agents.length > 1) setConversationAgents(conversation, agents)
  else setConversationAgent(conversation, agents[0])
  activeAgentId.value = agents[0].id
  activeGroupIds.value = agents.length > 1 ? agents.map((agent) => agent.id) : []

  // Ensure the message being regenerated belongs to the shared conversation array.
  const sourceIndex = conversation.messages.findIndex((message) => message.id === userMessage.id)
  if (sourceIndex < 0) return
  conversation.messages.splice(sourceIndex + 1)
  messages.value = conversation.messages

  const conversationId = conversation.id
  void router.navigate({ to: '/app/assistant', search: { chat: conversationId }, replace: true })
  let runPlan = { runAgents: agents, teamMode: false, teamAgentIds: undefined as string[] | undefined }
  if (agents.length > 1) {
    planningChats.add(conversation.id)
    try {
      runPlan = await planRunAgents(question, agents)
    } finally {
      planningChats.delete(conversation.id)
    }
  }
  startConversationRun({
    history: history.value,
    conversation,
    agents: runPlan.runAgents.map((agent) => ({ agent, specialist: roleForAgent(agent) })),
    question,
    userMessage,
    attachment: null,
    mediaIds: userMessage.mediaIds,
    teamMode: runPlan.teamMode,
    teamAgentIds: runPlan.teamAgentIds,
    handoff: null,
    onUpdate: () => {
      if (activeId.value === conversationId) queueScroll()
    },
    onDone: () => {
      void queryClient.invalidateQueries({ queryKey: ['conversations'] })
      if (activeId.value === conversationId) {
        scrollToBottomSoon()
        void nextTick(() => composerEl.value?.focus())
      }
    },
  })
}


async function handleEditMessage(id: string, content: string) {
  if (isStreaming.value) {
    toast.info('กำลังสร้างคำตอบ', 'กดหยุดคำตอบก่อนแก้ไขข้อความ')
    return
  }
  const index = messages.value.findIndex((item) => item.id === id && item.role === 'user')
  if (index < 0) return
  const edited = messages.value[index]
  const next = content.trim()
  if (!next || next === edited.content) return

  edited.content = next
  toast.success('แก้ไขข้อความแล้ว', 'กำลังสร้างคำตอบใหม่')
  await regenerateFromUserIndex(index)
}

function handleRetryAnswer(assistantId: string) {
  if (isStreaming.value) {
    toast.info('กำลังสร้างคำตอบ', 'กดหยุดคำตอบก่อนสร้างใหม่')
    return
  }
  const assistantIndex = messages.value.findIndex((item) => item.id === assistantId)
  if (assistantIndex < 0 || messages.value[assistantIndex].role !== 'assistant') return

  let userIndex = -1
  for (let index = assistantIndex - 1; index >= 0; index -= 1) {
    if (messages.value[index].role === 'user') {
      userIndex = index
      break
    }
  }
  if (userIndex < 0) return
  toast.success('กำลังสร้างคำตอบใหม่')
  void regenerateFromUserIndex(userIndex)
}

async function deleteConversation(conversation: Conversation) {
  stopConversationStream(conversation.id)
  const historyIndex = history.value.findIndex((item) => item.id === conversation.id)
  if (historyIndex >= 0) history.value.splice(historyIndex, 1)
  if (activeId.value === conversation.id) {
    activeId.value = null
    activeAgentId.value = null
    activeGroupIds.value = []
    messages.value = []
    const next = history.value[0]
    if (next) {
      selectConversation(next)
      void router.navigate({ to: '/app/assistant', search: { chat: next.id }, replace: true })
    } else {
      ignoreNextChatReset = true
      startNewChat(false)
      void router.navigate({ to: '/app/assistant', search: { chat: 'new' }, replace: true })
    }
  }
  await saveConversations(history.value)
  await queryClient.invalidateQueries({ queryKey: ['conversations'] })
  toast.success('ลบแชทแล้ว')
}

function chooseConversation(conversation: Conversation) {
  selectConversation(conversation)
  historyOpen.value = false
  void router.navigate({
    to: '/app/assistant',
    search: { chat: conversation.id },
    replace: true,
  })
}

function newChatFromHistory() {
  ignoreNextChatReset = true
  startNewChat(false)
  historyOpen.value = false
  void router.navigate({ to: '/app/assistant', search: { chat: 'new' }, replace: true })
}

function stopAnswer() {
  stopConversationStream(activeId.value)
}

function toggleVoiceInput() {
  if (isListening.value) {
    isListening.value = false
    toast.info('หยุดการบันทึกเสียง', '')
  } else {
    isListening.value = true
    toast.info('พร้อมรับคำสั่งเสียง', 'กำลังฟังคำสั่งของคุณ...')
    setTimeout(() => {
      if (isListening.value) {
        isListening.value = false
        composer.value = 'สรุปภาพรวมธุรกิจและแนวโน้มกำไร 6 เดือนล่าสุดให้หน่อย'
        toast.success('แปลงเสียงเป็นข้อความเรียบร้อย')
      }
    }, 2400)
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    if (isStreaming.value) {
      if (composer.value.trim()) {
        toast.info('กำลังสรุปคำตอบก่อนหน้า', 'รอสักครู่แล้วกดส่งอีกครั้งได้เลยครับ')
      }
      return
    }
    void send(composer.value)
  }
}

function handleFeedback(messageId: string, value: 'up' | 'down' | null) {
  const message = messages.value.find((item) => item.id === messageId)
  if (!message) return
  message.feedback = value
  if (activeId.value) syncConversation(activeId.value)
  else saveConversations(history.value)
  if (value) toast.success('ขอบคุณสำหรับความคิดเห็น', 'เราจะใช้ปรับคุณภาพคำตอบต่อไป')
}

async function copyMessage(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success('คัดลอกคำตอบแล้ว')
  } catch {
    toast.error('คัดลอกไม่สำเร็จ', 'เบราว์เซอร์ไม่อนุญาตให้เข้าถึงคลิปบอร์ด')
  }
}
</script>

<template>
  <div class="flex h-full min-h-0 overflow-hidden bg-white">
  <section
    class="relative flex min-w-0 flex-1 flex-col bg-white"
    :class="messages.length === 0 ? 'overflow-y-auto' : 'overflow-hidden'"
  >
    <div class="pointer-events-none absolute inset-x-0 top-0 z-10 h-16 bg-white xl:hidden" aria-hidden="true" />
    <MobileNavButton class="absolute left-3 top-3 z-20 rounded-full bg-[#f4f5f7] lg:hidden" />
    <button
      type="button"
      class="absolute right-3 top-3 z-20 inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#f4f5f7] text-ink transition hover:bg-[#eceef1] xl:hidden"
      aria-label="เปิดประวัติแชท"
      @click="historyOpen = true"
    >
      <PanelRightOpen class="h-4 w-4" aria-hidden="true" />
    </button>
    <button
      type="button"
      :class="[
        'absolute right-3 top-3 z-20 hidden h-9 w-9 items-center justify-center rounded-full bg-[#f4f5f7] text-ink transition-all duration-300 hover:bg-[#eceef1] xl:inline-flex',
        historyCollapsed
          ? 'opacity-100 pointer-events-auto scale-100 delay-150'
          : 'opacity-0 pointer-events-none scale-90 delay-0',
      ]"
      aria-label="เปิดประวัติแชท"
      @click="historyCollapsed = false"
    >
      <PanelRightOpen class="h-4 w-4" aria-hidden="true" />
    </button>

    <div v-if="showAgentGate" class="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-6 pt-20 sm:px-6">
      <div class="mx-auto my-auto w-full max-w-3xl">
        <div class="text-center">
          <h2 class="mt-4 text-[26px] font-bold tracking-tight text-ink sm:text-[32px]">เลือก Agent ก่อนเริ่มแชท</h2>
          <p class="mx-auto mt-2 max-w-md text-[12.5px] leading-relaxed text-muted">
            ทุกห้องแชทต้องมี Agent ประจำ 1 ตัว เลือกคนที่คุณอยากคุยด้วยก่อน แล้วค่อยเริ่มพิมพ์
          </p>
        </div>

        <div v-if="activeAgents.length === 0" class="mt-8 rounded-2xl border border-dashed border-neutral-300 p-8 text-center">
          <p class="text-[13px] font-semibold text-ink">ยังไม่มี Agent ที่เปิดใช้งาน</p>
          <p class="mt-1 text-[11.5px] text-muted">เปิดใช้งานหรือสร้าง Agent ใน Agent Vault</p>
          <button
            type="button"
            class="mt-4 rounded-full bg-ink px-4 py-2 text-[11.5px] font-semibold text-white transition hover:bg-black"
            @click="openVaultGeneral"
          >
            จัดการ Agent
          </button>
        </div>

        <div v-else class="mt-8 grid gap-3 sm:grid-cols-2">
          <button
            v-for="agent in activeAgents"
            :key="agent.id"
            type="button"
            class="group relative flex items-start gap-3 rounded-[20px] border border-black/[0.08] bg-white p-4 text-left shadow-[0_2px_10px_rgba(0,0,0,0.05)] ring-1 ring-black/[0.02] transition duration-200 hover:-translate-y-0.5 hover:border-black/20 hover:shadow-[0_10px_28px_rgba(0,0,0,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2"
            :aria-label="`เลือก ${agent.name}`"
            @click="selectAgent(agent)"
          >
            <AgentAvatar :name="agent.name" :color="agent.color" :config="agent.avatarConfig" size="md" />
            <span class="min-w-0 flex-1 pr-6">
              <span class="block truncate text-[13px] font-semibold text-ink">{{ agent.name }}</span>
              <span class="mt-0.5 block text-[11.5px] leading-relaxed text-muted">{{ agent.role }}</span>
              <span class="mt-2 inline-flex rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold text-muted">
                {{ agent.categoryLabel }}
              </span>
            </span>
            <span class="absolute right-3 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-neutral-100 text-muted transition group-hover:bg-black group-hover:text-white">
              <ChevronRight class="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </button>
        </div>

        <div class="mt-5 flex items-center justify-center gap-3 text-[11px] text-muted">
          <button type="button" class="font-medium text-ink-soft transition hover:text-ink" @click="openAgentPicker">
            เปิดตัวเลือกแบบเต็ม
          </button>
          <span>·</span>
          <button type="button" class="font-medium text-ink-soft transition hover:text-ink" @click="openVaultGeneral">
            จัดการ Agent
          </button>
        </div>
      </div>
    </div>

    <div
      v-else
      :class="messages.length === 0 ? 'my-auto flex w-full flex-col' : 'flex min-h-0 flex-1 flex-col'"
    >
    <div
      ref="messageList"
      class="no-scrollbar px-4 sm:px-6"
      :class="messages.length === 0 ? 'pb-0 pt-6' : 'min-h-0 flex-1 overflow-y-auto pb-4 pt-16 sm:pb-6'"
      role="log"
      aria-label="บทสนทนากับ AI"
      aria-live="polite"
      :aria-busy="isStreaming || undefined"
    >
      <div v-if="historyPending" class="mx-auto w-full max-w-3xl space-y-6">
        <div class="skeleton ml-auto h-12 w-1/2 rounded-2xl" />
        <div class="skeleton h-24 w-4/5 rounded-2xl" />
      </div>

      <div v-else-if="messages.length === 0" class="flex flex-col">
        <div class="mx-auto w-full max-w-2xl text-center">
          <h3 class="text-[32px] font-bold tracking-tight text-ink sm:text-[38px]">
            ยินดีต้อนรับ, {{ firstName }}!
          </h3>
          <p class="mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-muted">
            วันนี้อยากให้ ROOKAR ช่วยวิเคราะห์อะไรดีครับ?
          </p>

          <div v-if="isGroupChat" class="mx-auto mt-4 flex max-w-md items-center gap-3 rounded-2xl bg-[#f4f5f7] px-4 py-3 text-left">
            <div class="flex -space-x-2">
              <AgentAvatar
                v-for="agent in activeGroupAgents.slice(0, 4)"
                :key="agent.id"
                :name="agent.name"
                :color="agent.color"
                :config="agent.avatarConfig"
                size="md"
              />
            </div>
            <div class="min-w-0 flex-1">
              <p class="truncate text-[12.5px] font-semibold text-ink">ทีม {{ activeGroupAgents.length }} Agents</p>
              <p class="truncate text-[11px] text-muted">{{ activeGroupAgents.map((agent) => agent.name).join(' · ') }}</p>
            </div>
            <button
              type="button"
              class="shrink-0 rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-ink transition hover:bg-neutral-100"
              @click="agentPickerOpen = true"
            >
              เปลี่ยน
            </button>
          </div>
          <div v-else-if="activeAgent" class="mx-auto mt-4 flex max-w-md items-center gap-3 rounded-2xl bg-[#f4f5f7] px-4 py-3 text-left">
            <AgentAvatar :name="activeAgent.name" :color="activeAgent.color" :config="activeAgent.avatarConfig" size="md" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[12.5px] font-semibold text-ink">{{ activeAgent.name }}</p>
              <p class="truncate text-[11px] text-muted">{{ activeAgent.role }}</p>
            </div>
            <button
              type="button"
              class="shrink-0 rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-ink transition hover:bg-neutral-100"
              @click="agentPickerOpen = true"
            >
              เปลี่ยน
            </button>
          </div>
          <button
            v-else
            type="button"
            class="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#f4f5f7] px-3 py-1.5 text-[11.5px] font-semibold text-ink transition hover:bg-[#eceef1]"
            @click="agentPickerOpen = true"
          >
            <Info class="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            เลือก Agent
          </button>

        </div>
      </div>

      <div v-else class="mx-auto w-full max-w-3xl space-y-7">
        <ChatBubble
          v-for="message in messages"
          :key="message.id"
          :message="message"
          @feedback="(value) => handleFeedback(message.id, value)"
          @copy="copyMessage"
          @edit="handleEditMessage"
          @retry="handleRetryAnswer"
        />
      </div>
    </div>

    <div
      class="shrink-0 px-4 sm:px-6"
      :class="messages.length === 0 ? 'pb-6 pt-6 sm:pb-8 sm:pt-8' : 'pb-4 pt-2 sm:pb-6 sm:pt-3'"
    >
      <div class="mx-auto w-full max-w-3xl">
        <!-- Quick Prompts from Active Specialist Role -->
        <div v-if="activeSpecialistMeta" class="mb-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <span class="shrink-0 text-[11px] font-semibold text-muted flex items-center gap-1 mr-1">
            <component :is="activeSpecialistMeta.icon" class="h-3 w-3" />
            {{ activeSpecialistMeta.label }}:
          </span>
          <button
            v-for="qp in quickPrompts"
            :key="qp"
            type="button"
            class="shrink-0 rounded-full bg-[#f4f5f7] px-3 py-1 text-[11px] font-medium text-ink hover:bg-[#eceef1] transition"
            @click="send(qp)"
          >
            {{ qp }}
          </button>
        </div>

        <div class="rounded-[24px] bg-surface p-3">
          <div
            v-if="attachedFile"
            class="mb-2 flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-[11.5px] text-ink-soft"
          >
            <FileSpreadsheet class="h-3.5 w-3.5 shrink-0 text-brand-500" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate">{{ attachedFile.name }}</span>
            <button
              type="button"
              class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-neutral-200 hover:text-ink focus-visible:bg-neutral-200 focus-visible:text-ink"
              aria-label="เอาไฟล์แนบออก"
              @click="removeAttachment"
            >
              <X class="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div v-if="attachedImages.length || imageUploading" class="mb-2 flex flex-wrap items-center gap-2">
            <div
              v-for="image in attachedImages"
              :key="image.id"
              class="group/image relative h-16 w-16 overflow-hidden rounded-xl bg-neutral-200"
            >
              <img
                :src="image.thumbUrl"
                :alt="image.fileName || 'รูปแนบ'"
                class="h-full w-full object-cover"
                loading="lazy"
              />
              <button
                type="button"
                class="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/65 text-white transition hover:bg-black"
                aria-label="เอารูปแนบออก"
                @click="removeAttachedImage(image.id)"
              >
                <X class="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
            <div
              v-if="imageUploading"
              class="flex h-16 w-16 items-center justify-center rounded-xl bg-neutral-100 text-[10px] text-muted"
            >
              กำลังอัปโหลด
            </div>
          </div>
          <div class="flex items-start gap-2.5 px-3 pt-1">
            <div v-if="isGroupChat && activeGroupAgents.length" class="mt-0.5 flex shrink-0 -space-x-1.5">
              <AgentAvatar
                v-for="agent in activeGroupAgents.slice(0, 4)"
                :key="agent.id"
                :name="agent.name"
                :color="agent.color"
                :config="agent.avatarConfig"
                size="xs"
              />
              <span
                v-if="activeGroupAgents.length > 4"
                class="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-800 text-[8px] font-bold text-white ring-2 ring-white"
              >
                +{{ activeGroupAgents.length - 4 }}
              </span>
            </div>
            <div v-else class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-neutral-100">
              <AgentAvatar v-if="activeAgent" :name="activeAgent.name" :color="activeAgent.color" :config="activeAgent.avatarConfig" size="xs" />
              <img v-else src="/ai-avatar.png" alt="ROOKAR AI" class="h-full w-full object-cover" />
            </div>
            <textarea
              ref="composerEl"
              v-model="composer"
              rows="1"
              maxlength="1000"
              :disabled="!activeAgentUsable || isPlanning"
              :placeholder="activeAgent ? '✦ ถามเกี่ยวกับยอดขาย ต้นทุน หรือสั่งให้ AI วิเคราะห์...' : 'เลือก Agent ก่อนเริ่มพิมพ์…'"
              class="max-h-[132px] min-h-[32px] flex-1 resize-none bg-transparent py-0.5 text-[13.5px] leading-relaxed text-ink placeholder:text-muted/65 focus:outline-none disabled:cursor-not-allowed"
              aria-label="คำถามถึง AI"
              @keydown="handleKeydown"
            />
          </div>
          <div class="mt-2.5 flex flex-nowrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              class="inline-flex h-8.5 w-8.5 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-white text-[11.5px] font-medium text-ink-soft transition hover:bg-neutral-100 hover:text-ink sm:w-auto sm:justify-start sm:px-3.5"
              aria-label="เปลี่ยน Agent"
              @click="openAgentPicker"
            >
              <Users class="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              <span class="hidden sm:inline sm:max-w-[150px] sm:truncate">
                {{ isGroupChat ? `ทีม ${activeGroupAgents.length} Agents` : activeAgent?.name ?? 'เลือก Agent' }}
              </span>
            </button>
            <button
              type="button"
              class="inline-flex h-8.5 w-8.5 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-white text-[11.5px] font-medium text-ink-soft transition hover:bg-neutral-100 hover:text-ink sm:w-auto sm:justify-start sm:px-3.5"
              aria-label="เลือกแชท"
              @click="openChatPicker"
            >
              <History class="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              <span class="hidden sm:inline">เลือกแชท</span>
            </button>
            <button
              type="button"
              class="inline-flex h-8.5 w-8.5 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-white text-[11.5px] font-medium text-ink-soft transition hover:bg-neutral-100 hover:text-ink focus-visible:bg-neutral-100 focus-visible:text-ink disabled:pointer-events-none disabled:opacity-45 sm:w-auto sm:justify-start sm:px-3.5"
              :disabled="!activeAgentUsable || isPlanning || imageUploading"
              aria-label="แนบไฟล์หรือรูปภาพ"
              @click="pickFile"
            >
              <Paperclip class="h-3.5 w-3.5" aria-hidden="true" />
              <span class="hidden sm:inline">แนบไฟล์</span>
            </button>
            <input
              ref="fileInput"
              type="file"
              class="sr-only"
              accept=".csv,image/jpeg,image/png,image/webp"
              multiple
              @change="handleFileChange"
            />
            <DropdownMenuRoot>
              <DropdownMenuTrigger as-child>
                <button
                  type="button"
                  class="inline-flex h-8.5 w-8.5 items-center justify-center rounded-full bg-white text-ink-soft transition hover:bg-neutral-100 hover:text-ink focus-visible:bg-neutral-100 focus-visible:text-ink"
                  aria-label="ตัวเลือกเพิ่มเติม"
                  title="ตัวเลือกเพิ่มเติม"
                >
                  <Plus class="h-4 w-4" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuPortal>
                <DropdownMenuContent
                  side="bottom"
                  align="start"
                  :side-offset="8"
                  class="z-[70] min-w-[190px] rounded-2xl border border-black/5 bg-white p-1.5 focus:outline-none"
                >
                  <DropdownMenuItem
                    class="flex cursor-pointer select-none items-center gap-2 rounded-xl px-3 py-2.5 text-[12px] font-medium text-ink outline-none transition data-[highlighted]:bg-neutral-100"
                    @select="contextOpen = true"
                  >
                    <SlidersHorizontal class="h-4 w-4 text-muted" aria-hidden="true" />
                    บริบท AI
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenuPortal>
            </DropdownMenuRoot>

            <div class="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                :class="[
                  'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors disabled:pointer-events-none disabled:opacity-40',
                  isListening ? 'bg-rose-500 text-white' : 'text-muted hover:bg-neutral-200 hover:text-ink'
                ]"
                :disabled="!activeAgentUsable || isPlanning"
                aria-label="คำสั่งเสียง (Voice input)"
                title="คำสั่งเสียง (Voice input)"
                @click="toggleVoiceInput"
              >
                <Mic class="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                v-if="isStreaming"
                type="button"
                class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink-100 text-ink transition hover:bg-ink-200"
                aria-label="หยุดการตอบ"
                @click="stopAnswer"
              >
                <CircleStop class="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                v-else
                type="button"
                class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-white transition hover:bg-black disabled:bg-ink-100 disabled:text-faint"
                :disabled="!activeAgentUsable || isStreaming || isPlanning || imageUploading || (!composer.trim() && !attachedFile && attachedImages.length === 0)"
                aria-label="ส่งคำถาม"
                @click="send(composer)"
              >
                <ArrowUp class="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
    </div>
  </section>

  <!-- Desktop Chat History Sidebar (Silky Smooth Negative-Margin Slide) -->
  <aside
    :class="[
      'relative hidden h-full shrink-0 p-3 xl:block',
      'transition-[margin] duration-300 ease-in-out will-change-[margin-right]',
    ]"
    :style="{
      width: `${historyPanelWidth}px`,
      marginRight: historyCollapsed ? `-${historyPanelWidth}px` : '0px',
    }"
    aria-label="ประวัติการสนทนา"
  >
    <div class="card-fade-static h-full overflow-hidden">
      <ChatHistory
        :conversations="history"
        :active-id="activeId"
        :loading="historyPending"
        closable
        @select="chooseConversation"
        @new-chat="newChatFromHistory"
        @close="historyCollapsed = true"
        @delete="deleteConversation"
      />
    </div>
  </aside>

  <AppSheet
    :open="contextOpen"
    title="บริบท AI"
    description="ข้อมูลและคำถามที่ใช้ประกอบการตอบ"
    side="right"
    @update:open="contextOpen = $event"
  >
    <div class="space-y-3">
      <section class="bg-ink-50 p-4">
        <div class="flex items-start justify-between gap-2">
          <div>
            <h3 class="text-[13px] font-semibold text-ink">ข้อมูลที่ AI ใช้</h3>
            <p class="mt-0.5 text-[11px] text-muted">{{ formatNumber(totalRows) }} แถวจาก {{ sources?.length ?? 0 }} แหล่งข้อมูล</p>
          </div>
          <Database class="h-4 w-4 text-brand-400" aria-hidden="true" />
        </div>

        <ul class="mt-3 space-y-2">
          <li v-for="source in (sources ?? []).slice(0, 4)" :key="source.id" class="flex items-center gap-2">
            <FileSpreadsheet class="h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <span class="block truncate text-[12px] font-medium text-ink">{{ source.name }}</span>
              <span class="block text-[10.5px] text-muted">{{ formatNumber(source.rowCount) }} แถว · {{ source.period }}</span>
            </div>
          </li>
        </ul>
      </section>

      <section class="bg-ink-50 p-4">
        <h3 class="text-[13px] font-semibold text-ink">ลองถามแบบนี้</h3>
        <div class="mt-2.5 space-y-1.5">
          <button
            v-for="prompt in quickPrompts"
            :key="prompt"
            type="button"
            class="flex h-10 w-full items-center justify-between gap-2 rounded-lg bg-surface px-3 text-left text-[11.5px] leading-relaxed text-ink-soft transition hover:text-brand-900"
            @click="send(prompt); contextOpen = false"
          >
            {{ prompt }}
            <SendHorizontal class="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
          </button>
        </div>
      </section>

      <section class="rounded-2xl bg-neutral-900 p-4 text-white">
        <div class="flex items-center gap-1.5">
          <ShieldCheck class="h-4 w-4 text-white" aria-hidden="true" />
          <h3 class="text-[12px] font-semibold text-white">ข้อมูลของคุณเป็นส่วนตัว</h3>
        </div>
        <p class="mt-1.5 text-[11px] leading-relaxed text-neutral-300">
          ข้อมูลและบทสนทนาถูกเก็บไว้ในเบราว์เซอร์ของคุณเท่านั้น
        </p>
      </section>
    </div>
  </AppSheet>

  <AppSheet
    :open="historyOpen"
    title="ประวัติแชท"
    side="right"
    hide-header
    :padded="false"
    width="w-[min(340px,92vw)]"
    @update:open="historyOpen = $event"
  >
    <ChatHistory
      :conversations="history"
      :active-id="activeId"
      :loading="historyPending"
      closable
      @select="chooseConversation"
      @new-chat="newChatFromHistory"
      @close="historyOpen = false"
      @delete="deleteConversation"
    />
  </AppSheet>

  <AppModal
    :open="chatPickerOpen"
    title="เลือกบทสนทนา"
    description="เลือกแชทที่ต้องการคุยต่อ หรือเริ่มแชทใหม่"
    size="lg"
    @update:open="chatPickerOpen = $event"
  >
    <div class="space-y-3">
      <button
        type="button"
        class="flex w-full items-center gap-3 rounded-2xl bg-black px-4 py-3 text-left text-white transition hover:bg-neutral-800"
        @click="startNewChatFromPicker"
      >
        <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15">
          <Plus class="h-4 w-4" aria-hidden="true" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="block text-[13px] font-semibold">เริ่มแชทใหม่</span>
          <span class="block text-[11.5px] text-neutral-300">เลือก Agent ก่อนเริ่มพิมพ์</span>
        </span>
      </button>

      <div v-if="history.length === 0" class="rounded-2xl border border-dashed border-neutral-300 p-8 text-center">
        <p class="text-[13px] font-semibold text-ink">ยังไม่มีประวัติแชท</p>
        <p class="mt-1 text-[11.5px] text-muted">เริ่มแชทใหม่เพื่อให้ ROOKAR ช่วยวิเคราะห์ธุรกิจของคุณ</p>
      </div>

      <div v-else class="space-y-2">
        <button
          v-for="conversation in history"
          :key="conversation.id"
          type="button"
          class="flex w-full items-start gap-3 rounded-2xl bg-white p-4 text-left ring-1 ring-black/5 transition hover:ring-black/15"
          @click="chooseConversationFromPicker(conversation)"
        >
          <span class="flex h-9 min-w-9 shrink-0 items-center justify-center gap-1 rounded-xl bg-neutral-100 px-1.5 text-ink">
            <template v-if="participantsForConversation(conversation).length">
              <AgentAvatar
                v-for="agent in participantsForConversation(conversation).slice(0, 2)"
                :key="agent.id"
                :name="agent.name"
                :color="agent.color"
                :config="agent.avatarConfig"
                size="sm"
              />
              <span
                v-if="participantsForConversation(conversation).length > 2"
                class="flex h-5 w-5 items-center justify-center rounded-full bg-ink text-[8px] font-bold text-white ring-2 ring-white"
              >
                +{{ participantsForConversation(conversation).length - 2 }}
              </span>
            </template>
            <MessageSquare v-else class="h-4 w-4" aria-hidden="true" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="flex items-center gap-2">
              <span class="truncate text-[13px] font-semibold text-ink"><span data-i18n-skip>{{ conversation.title }}</span></span>
              <span class="shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold text-muted">
                {{ participantsForConversation(conversation).length > 1 ? `ทีม ${participantsForConversation(conversation).length}` : participantsForConversation(conversation)[0]?.categoryLabel ?? 'Agent' }}
              </span>
            </span>
            <span class="mt-0.5 block truncate text-[11.5px] text-muted"><span data-i18n-skip>{{ markdownToPlainText(conversation.preview) || 'ยังไม่มีข้อความ' }}</span></span>
          </span>
          <span class="shrink-0 text-[10.5px] text-muted">{{ timeAgo(conversation.updatedAt, locale) }}</span>
        </button>
      </div>
    </div>
  </AppModal>

  <AppModal
    :open="agentPickerOpen"
    :title="groupPickerMode ? 'เลือก Agent สำหรับแชทกลุ่ม' : activeId ? 'เปลี่ยน Agent ของแชทนี้' : 'เลือก Agent ประจำแชท'"
    :description="groupPickerMode ? 'เลือก 2–6 Agent เพื่อให้แต่ละคนช่วยตอบในแชทเดียวกัน' : 'ทุกข้อความในแชทนี้จะใช้ Agent คนนี้ จนกว่าคุณจะเปลี่ยน'"
    size="lg"
    @update:open="agentPickerOpen = $event"
  >
    <div class="mb-3 flex items-center justify-between gap-2 border-b border-black/5 pb-3">
      <div>
        <p class="text-[12px] font-semibold text-ink">โหมดแชท</p>
        <p class="text-[10.5px] text-muted">
          {{ groupPickerMode ? `เลือกแล้ว ${pendingGroupIds.length} Agent` : 'คุยกับ Agent เดียว' }}
        </p>
      </div>
      <button
        type="button"
        :class="[
          'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition',
          groupPickerMode ? 'bg-black text-white' : 'bg-neutral-100 text-ink hover:bg-neutral-200',
        ]"
        @click="toggleGroupPickerMode"
      >
        <Users class="h-3.5 w-3.5" aria-hidden="true" />
        แชทกลุ่ม
      </button>
    </div>

    <div v-if="activeAgents.length === 0" class="rounded-2xl border border-dashed border-neutral-300 p-8 text-center">
      <p class="text-[13px] font-semibold text-ink">ยังไม่มี Agent ที่เปิดใช้งาน</p>
      <p class="mt-1 text-[11.5px] text-muted">เปิดใช้งานหรือสร้าง Agent ใน Agent Vault</p>
    </div>

    <div v-else class="grid gap-3 sm:grid-cols-2">
      <button
        v-for="agent in activeAgents"
        :key="agent.id"
        type="button"
        :class="[
          'flex items-start gap-3 rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-45',
          isAgentSelected(agent)
            ? 'border-black bg-ink text-white'
            : 'border-black/10 bg-white hover:border-black/20 hover:bg-neutral-50',
        ]"
        :disabled="!isAgentAllowedInChat(agent, activeId)"
        @click="groupPickerMode ? toggleGroupAgent(agent) : selectAgent(agent)"
      >
        <AgentAvatar :name="agent.name" :color="agent.color" :config="agent.avatarConfig" size="md" />
        <span class="min-w-0 flex-1">
          <span :class="['block truncate text-[13px] font-semibold', isAgentSelected(agent) ? 'text-white' : 'text-ink']">{{ agent.name }}</span>
          <span :class="['mt-0.5 block text-[11.5px] leading-relaxed', isAgentSelected(agent) ? 'text-white/65' : 'text-muted']">{{ agent.role }}</span>
          <span
            :class="[
              'mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1',
              isAgentSelected(agent)
                ? 'bg-white/10 text-white/80 ring-white/10'
                : 'bg-white text-muted ring-black/5',
            ]"
          >
            {{ agent.categoryLabel }}
          </span>
          <span v-if="!isAgentAllowedInChat(agent, activeId)" :class="['mt-1 block text-[10px]', isAgentSelected(agent) ? 'text-red-200' : 'text-danger']">
            ไม่ได้รับอนุญาตในแชทนี้
          </span>
        </span>
        <Check
          v-if="isAgentSelected(agent)"
          class="mt-0.5 h-4 w-4 shrink-0 text-white"
          aria-hidden="true"
        />
      </button>
    </div>

    <div class="mt-4 flex items-center justify-between gap-3 border-t border-black/5 pt-3">
      <button
        type="button"
        class="text-[11.5px] font-medium text-muted transition hover:text-ink"
        @click="manageAgents"
      >
        จัดการ Agent / สร้างใหม่
      </button>
      <button
        v-if="groupPickerMode"
        type="button"
        class="inline-flex h-8 items-center justify-center rounded-full bg-black px-4 text-[11.5px] font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-40"
        :disabled="pendingGroupIds.length < 2"
        @click="selectGroupChat"
      >
        เริ่มแชทกลุ่ม ({{ pendingGroupIds.length }})
      </button>
      <span v-else class="text-[10.5px] text-muted">ใช้ Agent เดิมได้หลายแชท</span>
    </div>
  </AppModal>

  <!-- Agent Vault & Custom Boardroom Modal with Chat Permissions & Logic Inspector -->
  <AgentVaultModal
    v-model:open="showAgentVault"
    :current-chat-id="activeId"
    :conversations="history"
    :initial-agent-id="inspectAgentId"
    @start-chat="startChatWithAgent"
    @assign-chats="assignAgentToChats"
    @edit-avatar="openAgentAvatarBuilder"
  />

  <AgentAvatarBuilder
    v-model:open="avatarBuilderOpen"
    :agent-name="avatarBuilderAgent?.name ?? 'Agent'"
    :initial-config="avatarBuilderAgent?.avatarConfig ?? null"
    @save="saveAgentAvatarConfig"
  />
  </div>
</template>