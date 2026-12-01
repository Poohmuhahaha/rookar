import { z } from 'zod'
import { db } from '../db'
import { newId, nowIso } from '../auth'
import type {
  AgricultureCrop,
  AgriculturePlan,
  AgriculturePlanAllocation,
  AgriculturePlanInput,
  AgriculturePlanSource,
  AgricultureRiskLevel,
  AgricultureSeason,
  AgricultureWaterLevel,
  AgricultureWaterNeed,
} from '../../src/types'

export const agriculturePlanInputSchema = z.object({
  areaRai: z.coerce.number().positive().max(100_000),
  budgetThb: z.coerce.number().nonnegative().max(1_000_000_000).optional(),
  laborWorkers: z.coerce.number().nonnegative().max(10_000).optional(),
  water: z.enum(['sufficient', 'seasonal', 'limited']).default('sufficient'),
  season: z.enum(['now', 'rainy', 'dry', 'flexible']).default('now'),
  province: z.string().trim().max(120).optional(),
  targetCrop: z.string().trim().max(120).optional(),
})

const MIN_ALLOCATION_RAI = 0.5

const WATER_RANK: Record<AgricultureWaterNeed, number> = {
  low: 1,
  medium: 2,
  high: 3,
}

const AVAILABLE_WATER_RANK: Record<AgricultureWaterLevel, number> = {
  limited: 1,
  seasonal: 2,
  sufficient: 3,
}

const RISK_PENALTY: Record<AgricultureRiskLevel, number> = {
  low: 0,
  medium: 0.08,
  high: 0.18,
}

const ALL_SEASONS: AgricultureSeason[] = ['now', 'rainy', 'dry', 'flexible']

export const AGRICULTURE_CROPS: AgricultureCrop[] = [
  {
    id: 'roselle',
    name: 'กระเจี๊ยบแดง',
    nameEn: 'Roselle',
    category: 'พืชสมุนไพร/แปรรูป',
    cycleDays: 150,
    costPerRai: 9_500,
    yieldPerRai: 250,
    pricePerKg: 95,
    priceRange: [60, 140],
    laborPerRai: 0.2,
    waterNeed: 'medium',
    riskLevel: 'medium',
    maxShare: 0.6,
    seasons: ['now', 'rainy', 'flexible'],
    source: 'ราคาและผลผลิตอ้างอิงกลาง ต้องตรวจสอบกับล้ง/ผู้รับซื้อในพื้นที่',
    note: 'ผลผลิตเป็นดอกแห้ง',
  },
  {
    id: 'jasmine-rice',
    name: 'ข้าวหอมมะลิ',
    nameEn: 'Jasmine rice',
    category: 'ธัญพืช',
    cycleDays: 150,
    costPerRai: 5_500,
    yieldPerRai: 450,
    pricePerKg: 15,
    priceRange: [13, 18],
    laborPerRai: 0.1,
    waterNeed: 'high',
    riskLevel: 'medium',
    maxShare: 0.7,
    seasons: ['now', 'rainy', 'flexible'],
    source: 'ราคาและผลผลิตอ้างอิงกลาง ต้องตรวจสอบกับโรงสี/ตลาดข้าวในพื้นที่',
  },
  {
    id: 'cassava',
    name: 'มันสำปะหลัง',
    nameEn: 'Cassava',
    category: 'พืชหัวอุตสาหกรรม',
    cycleDays: 300,
    costPerRai: 8_000,
    yieldPerRai: 3_500,
    pricePerKg: 2.8,
    priceRange: [2.2, 3.5],
    laborPerRai: 0.08,
    waterNeed: 'low',
    riskLevel: 'medium',
    maxShare: 0.7,
    seasons: ALL_SEASONS,
    source: 'ราคาและผลผลิตอ้างอิงกลาง ต้องตรวจสอบกับโรงแป้ง/ลานมันในพื้นที่',
  },
  {
    id: 'sweet-corn',
    name: 'ข้าวโพดหวาน',
    nameEn: 'Sweet corn',
    category: 'พืชผัก',
    cycleDays: 90,
    costPerRai: 9_000,
    yieldPerRai: 1_200,
    pricePerKg: 12,
    priceRange: [8, 16],
    laborPerRai: 0.2,
    waterNeed: 'medium',
    riskLevel: 'medium',
    maxShare: 0.5,
    seasons: ['now', 'dry', 'flexible'],
    source: 'ราคาและผลผลิตอ้างอิงกลาง ต้องตรวจสอบกับตลาดสด/ผู้รวบรวมในพื้นที่',
  },
  {
    id: 'chili',
    name: 'พริก',
    nameEn: 'Chili',
    category: 'พืชผัก',
    cycleDays: 180,
    costPerRai: 20_000,
    yieldPerRai: 1_200,
    pricePerKg: 40,
    priceRange: [25, 60],
    laborPerRai: 0.6,
    waterNeed: 'high',
    riskLevel: 'high',
    maxShare: 0.4,
    seasons: ['now', 'dry', 'flexible'],
    source: 'ราคาและผลผลิตอ้างอิงกลาง ต้องตรวจสอบกับตลาดสด/ผู้รวบรวมในพื้นที่',
  },
  {
    id: 'banana',
    name: 'กล้วยหอม',
    nameEn: 'Banana',
    category: 'ไม้ผล',
    cycleDays: 300,
    costPerRai: 15_000,
    yieldPerRai: 2_500,
    pricePerKg: 12,
    priceRange: [8, 16],
    laborPerRai: 0.25,
    waterNeed: 'medium',
    riskLevel: 'medium',
    maxShare: 0.6,
    seasons: ['now', 'flexible'],
    source: 'ราคาและผลผลิตอ้างอิงกลาง ต้องตรวจสอบกับตลาดผลไม้/ผู้รับซื้อในพื้นที่',
  },
  {
    id: 'morning-glory',
    name: 'ผักบุ้ง',
    nameEn: 'Morning glory',
    category: 'พืชผัก',
    cycleDays: 45,
    costPerRai: 12_000,
    yieldPerRai: 1_500,
    pricePerKg: 18,
    priceRange: [12, 25],
    laborPerRai: 0.6,
    waterNeed: 'high',
    riskLevel: 'high',
    maxShare: 0.4,
    seasons: ['now', 'dry', 'flexible'],
    source: 'ราคาและผลผลิตอ้างอิงกลาง ต้องตรวจสอบกับตลาดสดในพื้นที่',
  },
  {
    id: 'sugarcane',
    name: 'อ้อย',
    nameEn: 'Sugarcane',
    category: 'พืชอุตสาหกรรม',
    cycleDays: 365,
    costPerRai: 12_000,
    yieldPerRai: 10_000,
    pricePerKg: 1.3,
    priceRange: [1.1, 1.5],
    laborPerRai: 0.12,
    waterNeed: 'medium',
    riskLevel: 'medium',
    maxShare: 0.7,
    seasons: ['now', 'rainy', 'flexible'],
    source: 'ราคาและผลผลิตอ้างอิงกลาง ต้องตรวจสอบกับโรงงานน้ำตาลในพื้นที่',
  },
  {
    id: 'rubber',
    name: 'ยางพารา',
    nameEn: 'Rubber',
    category: 'ไม้ยืนต้น',
    cycleDays: 365,
    costPerRai: 10_000,
    yieldPerRai: 250,
    pricePerKg: 60,
    priceRange: [50, 70],
    laborPerRai: 0.05,
    waterNeed: 'medium',
    riskLevel: 'high',
    maxShare: 0.7,
    seasons: ['now', 'rainy', 'flexible'],
    source: 'ราคาและผลผลิตอ้างอิงกลาง ต้องตรวจสอบกับตลาดยางในพื้นที่',
    note: 'เริ่มกรีดได้หลังปลูกประมาณ 6-7 ปี จึงไม่เหมาะกับแผนระยะสั้น',
  },
]

const PLAN_SOURCES: AgriculturePlanSource[] = [
  {
    name: 'ชุดข้อมูลอ้างอิงพืชเศรษฐกิจ ROOKAR',
    note: 'ราคา ผลผลิต และต้นทุนเป็นค่าอ้างอิงกลาง ต้องตรวจสอบกับแหล่งรับซื้อจริงก่อนตัดสินใจ',
  },
  {
    name: 'GISTDA Disaster Platform (ข้อมูลน้ำท่วม)',
    url: 'https://disaster.gistda.or.th/services/open-api',
    note: 'ยังไม่ได้เชื่อมต่อข้อมูลรายพื้นที่ใน MVP นี้',
  },
  {
    name: 'Thailand Trade Report (ราคาส่งออก)',
    url: 'https://tradereport.moc.go.th/opendata/products',
    note: 'ยังไม่ได้เชื่อมต่อราคาส่งออกแบบเรียลไทม์ใน MVP นี้',
  },
]

function round(value: number, digits = 2) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function isSeasonAllowed(crop: AgricultureCrop, season: AgricultureSeason) {
  if (season === 'flexible') return true
  return crop.seasons.includes(season) || crop.seasons.includes('flexible')
}

function isWaterAllowed(crop: AgricultureCrop, water: AgricultureWaterLevel) {
  return WATER_RANK[crop.waterNeed] <= AVAILABLE_WATER_RANK[water]
}

function riskAdjustedProfit(crop: AgricultureCrop) {
  const profitPerRai = crop.yieldPerRai * crop.pricePerKg - crop.costPerRai
  return profitPerRai * (1 - RISK_PENALTY[crop.riskLevel])
}

function toAllocation(crop: AgricultureCrop, areaRai: number): AgriculturePlanAllocation {
  const cost = crop.costPerRai * areaRai
  const yieldKg = crop.yieldPerRai * areaRai
  const revenue = yieldKg * crop.pricePerKg
  return {
    cropId: crop.id,
    cropName: crop.name,
    cropNameEn: crop.nameEn,
    areaRai: round(areaRai, 2),
    cost: Math.round(cost),
    yieldKg: Math.round(yieldKg),
    revenue: Math.round(revenue),
    profit: Math.round(revenue - cost),
    breakEvenPrice: round(crop.costPerRai / crop.yieldPerRai, 2),
    riskLevel: crop.riskLevel,
  }
}

export function calculateAgriculturePlan(input: AgriculturePlanInput): AgriculturePlan {
  const areaRai = Number.isFinite(input.areaRai) && input.areaRai > 0 ? input.areaRai : 0
  const budgetThb = Number.isFinite(input.budgetThb) && (input.budgetThb ?? 0) > 0
    ? input.budgetThb as number
    : null
  const laborWorkers = Number.isFinite(input.laborWorkers) && (input.laborWorkers ?? 0) > 0
    ? input.laborWorkers as number
    : null

  const constraints: string[] = []
  const warnings: string[] = []
  const assumptions: string[] = [
    'ราคา ผลผลิต และต้นทุนเป็นค่าอ้างอิงกลางจากชุดข้อมูล ROOKAR ต้องตรวจสอบกับล้ง/ตลาด/ผู้รับซื้อในพื้นที่ก่อนตัดสินใจ',
    'ต้นทุนต่อไร่รวมปัจจัยการผลิต ค่าแรง และค่าดำเนินงานเบื้องต้น แต่ไม่รวมค่าเช่าที่ดิน ค่าเสื่อมอุปกรณ์ และดอกเบี้ย',
    'ผลผลิตจริงขึ้นกับคุณภาพดิน แหล่งน้ำ และการจัดการของแต่ละแปลง',
    'แผนนี้เป็นการประมาณการเพื่อประกอบการตัดสินใจ ไม่ใช่การรับประกันผลกำไร',
  ]

  if (budgetThb !== null) constraints.push(`งบลงทุน ${budgetThb.toLocaleString('th-TH')} บาท`)
  else warnings.push('ไม่ได้ระบุเงินลงทุน จึงยังไม่จำกัดพื้นที่ตามงบ')

  if (laborWorkers !== null) constraints.push(`แรงงาน ${laborWorkers} คน`)
  else warnings.push('ไม่ได้ระบุจำนวนแรงงาน จึงยังไม่จำกัดพื้นที่ตามแรงงาน')

  if (input.province?.trim()) {
    assumptions.push(`ยังไม่ได้ตรวจสอบข้อมูลน้ำท่วมและสภาพดินเฉพาะพื้นที่ ${input.province.trim()} ต้องตรวจสอบกับหน่วยงานท้องถิ่นเพิ่มเติม`)
  }

  if (areaRai < MIN_ALLOCATION_RAI) {
    warnings.push(`พื้นที่ ${areaRai} ไร่ น้อยกว่าขั้นต่ำสำหรับการวางแผน (${MIN_ALLOCATION_RAI} ไร่)`)
    return {
      input,
      allocations: [],
      totals: { areaUsed: 0, areaUnused: round(areaRai, 2), cost: 0, revenue: 0, profit: 0, margin: 0, breakEvenPrice: null },
      constraints,
      assumptions,
      warnings,
      sources: PLAN_SOURCES,
    }
  }

  let candidates = AGRICULTURE_CROPS.filter(
    (crop) => isWaterAllowed(crop, input.water) && isSeasonAllowed(crop, input.season),
  )

  if (input.targetCrop?.trim()) {
    const target = input.targetCrop.trim().toLowerCase()
    const matched = candidates.filter(
      (crop) =>
        crop.id === target ||
        crop.name.toLowerCase().includes(target) ||
        crop.nameEn.toLowerCase().includes(target),
    )
    if (matched.length > 0) candidates = matched
    else warnings.push(`ไม่พบพืช "${input.targetCrop.trim()}" ที่ตรงกับเงื่อนไขน้ำ/ฤดูปลูก ใช้พืชที่เหมาะสมแทน`)
  }

  if (candidates.length === 0) {
    warnings.push('ไม่พบพืชที่ตรงกับเงื่อนไขแหล่งน้ำและฤดูปลูกที่ระบุ')
    return {
      input,
      allocations: [],
      totals: { areaUsed: 0, areaUnused: round(areaRai, 2), cost: 0, revenue: 0, profit: 0, margin: 0, breakEvenPrice: null },
      constraints,
      assumptions,
      warnings,
      sources: PLAN_SOURCES,
    }
  }

  const ranked = [...candidates].sort((a, b) => riskAdjustedProfit(b) - riskAdjustedProfit(a))
  let remainingArea = areaRai
  let remainingBudget = budgetThb ?? Number.POSITIVE_INFINITY
  let laborRequired = 0
  const allocations: AgriculturePlanAllocation[] = []

  for (const crop of ranked) {
    if (remainingArea < MIN_ALLOCATION_RAI) break
    const budgetArea = Number.isFinite(remainingBudget) ? remainingBudget / crop.costPerRai : Number.POSITIVE_INFINITY
    const shareArea = areaRai * crop.maxShare
    const allocatable = Math.min(remainingArea, budgetArea, shareArea)
    if (allocatable < MIN_ALLOCATION_RAI) continue

    const area = round(allocatable, 2)
    allocations.push(toAllocation(crop, area))
    remainingArea = round(remainingArea - area, 2)
    laborRequired += crop.laborPerRai * area
    if (Number.isFinite(remainingBudget)) remainingBudget = Math.max(0, remainingBudget - crop.costPerRai * area)
  }

  if (allocations.length === 0) {
    const cheapest = [...candidates].sort((a, b) => a.costPerRai - b.costPerRai)[0]
    const minBudgetForArea = Math.round(cheapest.costPerRai * areaRai)
    const maxAreaWithBudget = budgetThb !== null ? round(budgetThb / cheapest.costPerRai, 2) : null
    warnings.push(
      `งบลงทุน ${budgetThb?.toLocaleString('th-TH') ?? '—'} บาท ไม่เพียงพอต่อการปลูกพืชใดในพื้นที่ ${areaRai} ไร่`,
    )
    warnings.push(`พืชที่ต้นทุนต่ำที่สุดในเงื่อนไขนี้คือ ${cheapest.name} ต้องใช้งบประมาณ ${minBudgetForArea.toLocaleString('th-TH')} บาท สำหรับพื้นที่เต็ม`)
    if (maxAreaWithBudget !== null) {
      warnings.push(`ถ้าคงงบเดิม ปลูกได้ประมาณ ${maxAreaWithBudget} ไร่ หรือต้องเพิ่มงบเป็นอย่างน้อย ${minBudgetForArea.toLocaleString('th-TH')} บาท`)
    }
  }

  const areaUsed = round(allocations.reduce((sum, item) => sum + item.areaRai, 0), 2)
  const areaUnused = round(Math.max(0, areaRai - areaUsed), 2)
  const cost = allocations.reduce((sum, item) => sum + item.cost, 0)
  const revenue = allocations.reduce((sum, item) => sum + item.revenue, 0)
  const profit = revenue - cost
  const totalYield = allocations.reduce((sum, item) => sum + item.yieldKg, 0)

  if (laborWorkers !== null && laborRequired > laborWorkers) {
    warnings.push(
      `แรงงานที่แผนนี้ต้องใช้ประมาณ ${round(laborRequired, 1)} คน แต่มี ${laborWorkers} คน ควรวางแผนจ้างเพิ่มหรือใช้เครื่องจักรทดแทน`,
    )
  }
  if (areaUnused >= MIN_ALLOCATION_RAI) {
    warnings.push(`ยังมีพื้นที่ว่าง ${areaUnused} ไร่ จากข้อจำกัดงบและสัดส่วนพืชที่แนะนำ`)
  }
  if (allocations.some((item) => item.cropId === 'rubber')) {
    warnings.push('ยางพาราเริ่มกรีดได้หลังปลูกประมาณ 6-7 ปี จึงไม่เหมาะกับแผนที่ต้องการผลตอบแทนระยะสั้น')
  }
  if (input.water === 'limited') {
    warnings.push('แหล่งน้ำจำกัด ทำให้พืชที่ต้องการน้ำสูงถูกตัดออกจากตัวเลือก')
  }

  return {
    input,
    allocations,
    totals: {
      areaUsed,
      areaUnused,
      cost: Math.round(cost),
      revenue: Math.round(revenue),
      profit: Math.round(profit),
      margin: revenue > 0 ? round((profit / revenue) * 100, 1) : 0,
      breakEvenPrice: totalYield > 0 ? round(cost / totalYield, 2) : null,
    },
    constraints,
    assumptions,
    warnings,
    sources: PLAN_SOURCES,
  }
}

type AgriculturePlanRow = {
  id: string
  input_json: string
  result_json: string
  created_at: string
}

function parsePlanRow(row: AgriculturePlanRow): AgriculturePlan | null {
  try {
    const plan = JSON.parse(row.result_json) as AgriculturePlan
    return { ...plan, id: row.id, createdAt: row.created_at }
  } catch {
    return null
  }
}

let planTableReady = false

async function ensureAgriculturePlanTable() {
  if (planTableReady) return
  await db.query(
    `CREATE TABLE IF NOT EXISTS agriculture_plans (
       id TEXT PRIMARY KEY,
       user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       input_json TEXT NOT NULL,
       result_json TEXT NOT NULL,
       created_at TEXT NOT NULL
     )`,
  ).run()
  await db.query(
    'CREATE INDEX IF NOT EXISTS idx_agriculture_plans_user ON agriculture_plans(user_id, created_at DESC)',
  ).run()
  planTableReady = true
}

export async function createAgriculturePlan(
  userId: string,
  input: AgriculturePlanInput,
): Promise<AgriculturePlan> {
  const plan = calculateAgriculturePlan(input)
  const id = newId('agriplan')
  const createdAt = nowIso()
  try {
    await ensureAgriculturePlanTable()
    await db.query(
      `INSERT INTO agriculture_plans (id, user_id, input_json, result_json, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(id, userId, JSON.stringify(input), JSON.stringify(plan), createdAt)
    return { ...plan, id, createdAt }
  } catch (error) {
    console.error('[agriculture] plan persistence failed; returning calculation only', error)
    return { ...plan, createdAt }
  }
}

export async function listAgriculturePlans(userId: string, limit = 20): Promise<AgriculturePlan[]> {
  try {
    await ensureAgriculturePlanTable()
    const rows = await db
      .query<AgriculturePlanRow>(
        `SELECT id, input_json, result_json, created_at
         FROM agriculture_plans
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(userId, Math.min(Math.max(limit, 1), 50))
    return rows.map(parsePlanRow).filter((plan): plan is AgriculturePlan => Boolean(plan))
  } catch (error) {
    console.error('[agriculture] plan list failed', error)
    return []
  }
}

export async function getAgriculturePlan(userId: string, id: string): Promise<AgriculturePlan | null> {
  try {
    await ensureAgriculturePlanTable()
    const row = await db
      .query<AgriculturePlanRow>(
        `SELECT id, input_json, result_json, created_at
         FROM agriculture_plans
         WHERE user_id = ? AND id = ?`,
      )
      .get(userId, id)
    return row ? parsePlanRow(row) : null
  } catch (error) {
    console.error('[agriculture] plan read failed', error)
    return null
  }
}
