export type Role = 'owner' | 'manager' | 'staff' | 'admin'

export interface User {
  id: string
  name: string
  username?: string | null
  email: string
  role: Role
  initials: string
  avatarUrl?: string
}

export interface BusinessProfile {
  name: string
  type: string
  typeLabel: string
  employees: string
  revenueRange: string
  goals: string[]
  skipped?: boolean
}

export interface Session {
  user: User
  business: BusinessProfile | null
  onboardingComplete: boolean
  plan: 'Free' | 'Pro' | 'Enterprise'
  createdAt: string
}

export type DataType = 'sales' | 'materials' | 'labor' | 'expenses'
export type DataQuality = 'complete' | 'partial' | 'duplicate'

export interface DataSource {
  id: string
  name: string
  type: DataType
  typeLabel: string
  rowCount: number
  quality: DataQuality
  updatedAt: string
  period: string
  fileName: string
  isDemo?: boolean
  industryId?: string
  industryConfidence?: number
}

export interface KpiPoint {
  label: string
  revenue: number
  profit: number
}

export interface CostSlice {
  key: 'materials' | 'labor' | 'expenses'
  label: string
  value: number
  share: number
  color: string
}

export interface MacroIndicatorValue {
  value: number
  year: string
  source?: string
  periodLabel?: string
  projected?: boolean
}

export type MacroIndicatorKey =
  | 'gdpGrowth'
  | 'householdConsumptionGrowth'
  | 'cpiInflation'
  | 'unemploymentRate'
  | 'governmentDebt'
  | 'currentAccountBalance'

export interface SectorBenchmark {
  countryName: string
  periodLabel: string
  indicators: Record<MacroIndicatorKey, MacroIndicatorValue>
  source: string
  sourceUrl: string
  lastUpdated: string
  fetchedAt: string
  stale?: boolean
}

export interface IndustryEconomicsIndicator {
  key: string
  label: string
  labelEn: string
  note: string
  noteEn: string
  useCase: string
  useCaseEn: string
  value: number
  previousValue: number | null
  delta: number | null
  history: { year: string; value: number }[]
  unit: 'percent' | 'years' | 'score' | 'per_1000' | 'per_million' | 'kg_oe'
  year: string
  periodLabel: string
}

export interface IndustryEconomics {
  industryId: string
  label: string
  labelEn: string
  indicators: IndustryEconomicsIndicator[]
  source: string
  sourceUrl: string
  lastUpdated: string
  stale?: boolean
}

export interface DashboardIndustryMeta {
  id: string
  label: string
  shortLabel: string
  accent: string
  sourceCount: number
  realSourceCount: number
  demoSourceCount: number
  coverageMonths: number
  totalMonths: number
  confidence: number
  unmatchedSources: number
}

export interface DashboardSegment {
  key: string
  label: string
  value: number
  share: number
}


export interface DashboardSummary {
  rangeLabel: string
  hasSales?: boolean
  hasCost?: boolean
  revenue: number
  profit: number
  cost: number
  margin: number
  revenueDelta: number
  profitDelta: number
  costDelta: number
  marginDelta: number
  series: KpiPoint[]
  revenueSpark: number[]
  profitSpark: number[]
  costSpark: number[]
  marginSpark: number[]
  costBreakdown: CostSlice[]
  industry?: DashboardIndustryMeta
  segments?: DashboardSegment[]
  costSegments?: DashboardSegment[]
  insight: {
    title: string
    body: string
    action: string
    prompt: string
  }
  lastUpdated: string
}

export interface ImportErrorRow {
  row: number
  field: string
  message: string
}

export interface ImportClassification {
  type: DataType
  confidence: number
  reason: string
}

export interface ImportPreview {
  previewId?: string
  classification?: ImportClassification
  fileName: string
  fileSize: number
  totalRows: number
  validRows: number
  duplicateRows: number
  errorRows: number
  columns: string[]
  rows: Record<string, string>[]
  errors: ImportErrorRow[]
  type: DataType
}

export interface Citation {
  id: string
  title: string
  period: string
  value: string
  source: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  streaming?: boolean
  citations?: Citation[]
  feedback?: 'up' | 'down' | null
  createdAt: string
  error?: boolean
  errorMessage?: string
  specialistRole?: 'finance' | 'market' | 'strategy' | 'planning' | 'general'
  agentNames?: string[]
  answeredBy?: string
  agentId?: string
  agentColor?: string
  toolEvents?: AiToolEvent[]
  actionPlan?: { id: string; text: string; done: boolean }[]
  mediaIds?: string[]
}

export type SpecialistType = 'general' | 'finance' | 'market' | 'strategy' | 'planning'

export interface Conversation {
  id: string
  title: string
  preview: string
  updatedAt: string
  group: 'วันนี้' | 'เมื่อวาน' | 'ก่อนหน้านี้'
  thumbnail?: string
  avatars?: string[]
  agentNames?: string[]
  agentId?: string
  agentName?: string
  agentColor?: string
  agentIds?: string[]
  isGroup?: boolean
  specialistRole?: SpecialistType
  messages: ChatMessage[]
}

export interface AiToolEvent {
  id?: string
  name?: string
  label?: string
  status?: 'running' | 'done' | 'error'
  summary?: string
  details?: string
}

export interface AiStreamEvent {
  type: 'token' | 'citation' | 'done' | 'error' | 'tool_start' | 'tool_result' | 'usage'
  value?: string
  citation?: Citation
  message?: string
  tool?: AiToolEvent
  usage?: { inputTokens: number; outputTokens: number }
}

export interface DashboardRange {
  value: '3m' | '6m' | '12m'
  label: string
}

export const DATA_TYPES: Record<
  DataType,
  { label: string; description: string; accent: string }
> = {
  sales: {
    label: 'ยอดขาย',
    description: 'ยอดขายรายวันหรือรายการขาย',
    accent: 'brand',
  },
  materials: {
    label: 'ต้นทุนวัตถุดิบ',
    description: 'ค่าวัตถุดิบและบรรจุภัณฑ์',
    accent: 'amber',
  },
  labor: {
    label: 'ค่าแรง',
    description: 'เงินเดือน ค่าจ้าง และโอที',
    accent: 'blue',
  },
  expenses: {
    label: 'ค่าใช้จ่ายอื่น',
    description: 'ค่าเช่า ค่าน้ำ ค่าไฟ และอื่น ๆ',
    accent: 'violet',
  },
}

export type AgentPersonality = 'professional' | 'roast' | 'analytical' | 'creative' | 'direct'
export type AgentCategory = 'finance' | 'market' | 'strategy' | 'operations' | 'marketing' | 'community' | 'agriculture'
export type ChatScope = 'all' | 'specific'

export interface AgentBenchmarkScore {
  label: string
  score: string
  metric: string
}

export interface AgentExpertiseLogic {
  whySpecialized: string
  reasoningFramework: string
  knowledgeBase: string[]
  coreStrengths: string[]
  benchmarkScore: AgentBenchmarkScore
}

export type AgentMemoryScope = 'agent' | 'chat'

export interface AgentMemory {
  id: string
  agentId: string
  scope: AgentMemoryScope
  conversationId?: string | null
  content: string
  source: string
  createdAt: string
  updatedAt: string
}

export type ChatPlanMode = 'single' | 'combined' | 'individual'

export interface ChatPlan {
  mode: ChatPlanMode
  agentIds: string[]
  leadAgentId?: string
  source?: 'ai' | 'fallback'
}

export interface ChatHandoff {
  fromAgentId?: string
  fromAgentName: string
  messageCount?: number
}

export interface AgentAvatarConfig {
  seed?: string
  head?: string
  face?: string
  facialHair?: string | null
  accessories?: string | null
  skinColor?: string
  clothingColor?: string
  headContrastColor?: string
  backgroundColor?: string
  avatarDataUri?: string
}

export interface AgentFile {
  id: string
  agentId: string
  title: string
  mimeType: string
  sizeBytes: number
  createdAt: string
}

export interface AgentProfile {
  id: string
  name: string
  role: string
  avatar?: string
  avatarConfig?: AgentAvatarConfig
  icon?: string
  color: string
  personality: AgentPersonality
  personalityLabel: string
  description: string
  systemPrompt: string
  category: AgentCategory
  categoryLabel: string
  creator: {
    name: string
    isOfficial?: boolean
    avatar?: string
  }
  enabled: boolean
  isCustom?: boolean
  downloads?: number
  rating?: number
  specialtyTags?: string[]
  chatScope?: ChatScope
  allowedChatIds?: string[]
  expertiseLogic?: AgentExpertiseLogic
}

export interface AiModel {
  id: string
  provider: string
  modelId: string
  label: string
  baseUrl: string
  capabilities: string[]
  contextWindow?: number | null
  inputCostPerMillion?: number | null
  outputCostPerMillion?: number | null
  isActive: boolean
  isDefault: boolean
  fallbackModelId?: string | null
  createdAt: string
  updatedAt: string
}

export interface AiModelTestResult {
  ok: boolean
  modelId: string
  latencyMs: number
  status?: number
  message?: string
}

export type RoutineSchedule = 'manual' | 'daily' | 'weekly'

export interface Routine {
  id: string
  agentId?: string | null
  name: string
  prompt: string
  schedule: RoutineSchedule
  timeOfDay: string
  weekday?: number | null
  enabled: boolean
  requiresApproval: boolean
  nextRunAt?: string | null
  lastRunAt?: string | null
  createdAt: string
  updatedAt: string
}

export interface RoutineRun {
  id: string
  routineId: string
  status: string
  output?: string | null
  error?: string | null
  inputTokens: number
  outputTokens: number
  startedAt: string
  finishedAt?: string | null
  createdAt: string
}

export interface Approval {
  id: string
  routineId?: string | null
  routineRunId?: string | null
  title: string
  content: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: string
  decidedAt?: string | null
}

export interface WorkspaceNotification {
  id: string
  kind: string
  title: string
  body: string
  href?: string | null
  readAt?: string | null
  createdAt: string
}

export type ChatRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'

export interface ChatRun {
  id: string
  conversationId: string
  status: ChatRunStatus
  messages: ChatMessage[]
  error?: string | null
  createdAt: string
  updatedAt: string
  finishedAt?: string | null
}

export type AgricultureWaterLevel = 'sufficient' | 'seasonal' | 'limited'
export type AgricultureSeason = 'now' | 'rainy' | 'dry' | 'flexible'
export type AgricultureWaterNeed = 'low' | 'medium' | 'high'
export type AgricultureRiskLevel = 'low' | 'medium' | 'high'

export interface AgriculturePlanInput {
  areaRai: number
  budgetThb?: number
  laborWorkers?: number
  water: AgricultureWaterLevel
  season: AgricultureSeason
  province?: string
  targetCrop?: string
}

export interface AgricultureCrop {
  id: string
  name: string
  nameEn: string
  category: string
  cycleDays: number
  costPerRai: number
  yieldPerRai: number
  pricePerKg: number
  priceRange: [number, number]
  laborPerRai: number
  waterNeed: AgricultureWaterNeed
  riskLevel: AgricultureRiskLevel
  maxShare: number
  seasons: AgricultureSeason[]
  source: string
  note?: string
}

export interface AgriculturePlanAllocation {
  cropId: string
  cropName: string
  cropNameEn: string
  areaRai: number
  cost: number
  yieldKg: number
  revenue: number
  profit: number
  breakEvenPrice: number
  riskLevel: AgricultureRiskLevel
}

export interface AgriculturePlanTotals {
  areaUsed: number
  areaUnused: number
  cost: number
  revenue: number
  profit: number
  margin: number
  breakEvenPrice: number | null
}

export interface AgriculturePlanSource {
  name: string
  url?: string
  note?: string
}

export interface AgriculturePlan {
  id?: string
  input: AgriculturePlanInput
  allocations: AgriculturePlanAllocation[]
  totals: AgriculturePlanTotals
  constraints: string[]
  assumptions: string[]
  warnings: string[]
  sources: AgriculturePlanSource[]
  createdAt?: string
}
