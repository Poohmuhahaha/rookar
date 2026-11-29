import { createAvatar } from '@dicebear/core'
import { openPeeps } from '@dicebear/collection'
import type { AgentAvatarConfig } from '@/types'

const DEFAULT_HEAD = 'short1'
const DEFAULT_FACE = 'smile'
const DEFAULT_SKIN = '#f1d3b6'
const DEFAULT_CLOTHING = '#2563eb'
const DEFAULT_HAIR = '#3b2416'
const DEFAULT_BACKGROUND = '#f5efe3'

export function normalizeAvatarConfig(config?: AgentAvatarConfig | null, seed?: string): AgentAvatarConfig {
  return {
    seed: config?.seed || seed || 'rookar-agent',
    head: config?.head || DEFAULT_HEAD,
    face: config?.face || DEFAULT_FACE,
    facialHair: config?.facialHair ?? null,
    accessories: config?.accessories ?? null,
    skinColor: config?.skinColor || DEFAULT_SKIN,
    clothingColor: config?.clothingColor || DEFAULT_CLOTHING,
    headContrastColor: config?.headContrastColor || DEFAULT_HAIR,
    backgroundColor: config?.backgroundColor || DEFAULT_BACKGROUND,
  }
}

function diceColor(value?: string | null): string[] {
  if (!value) return []
  return [value.replace(/^#/, '')]
}

export function agentAvatarDataUri(config?: AgentAvatarConfig | null, seed?: string): string {
  const resolved = normalizeAvatarConfig(config, seed)
  return createAvatar(openPeeps, {
    seed: resolved.seed,
    head: resolved.head ? [resolved.head] : [],
    face: resolved.face ? [resolved.face] : [],
    facialHair: resolved.facialHair ? [resolved.facialHair] : [],
    facialHairProbability: resolved.facialHair ? 100 : 0,
    accessories: resolved.accessories ? [resolved.accessories] : [],
    accessoriesProbability: resolved.accessories ? 100 : 0,
    mask: [],
    maskProbability: 0,
    skinColor: diceColor(resolved.skinColor),
    clothingColor: diceColor(resolved.clothingColor),
    headContrastColor: diceColor(resolved.headContrastColor),
    backgroundColor: diceColor(resolved.backgroundColor),
  } as any).toDataUri()
}

export const AVATAR_HAIR_OPTIONS = [
  { id: 'short1', label: 'ผมสั้น 1' },
  { id: 'short2', label: 'ผมสั้น 2' },
  { id: 'medium1', label: 'ผมกลาง' },
  { id: 'mediumBangs', label: 'ผมกลางมีหน้าม้า' },
  { id: 'long', label: 'ผมยาว' },
  { id: 'bun', label: 'มวยผม' },
  { id: 'afro', label: 'Afro' },
  { id: 'dreads1', label: 'Dreadlocks' },
  { id: 'mohawk', label: 'Mohawk' },
  { id: 'shaved1', label: 'โกนหัว' },
  { id: 'hatBeanie', label: 'หมวกบีนนี่' },
  { id: 'hijab', label: 'ฮิญาบ' },
  { id: 'turban', label: 'ผ้าโพกหัว' },
]

export const AVATAR_FACE_OPTIONS = [
  { id: 'smile', label: 'ยิ้ม' },
  { id: 'smileBig', label: 'ยิ้มกว้าง' },
  { id: 'calm', label: 'สงบ' },
  { id: 'serious', label: 'จริงจัง' },
  { id: 'cheeky', label: 'ขี้เล่น' },
  { id: 'suspicious', label: 'สงสัย' },
  { id: 'tired', label: 'เหนื่อย' },
  { id: 'lovingGrin1', label: 'ยิ้มอบอุ่น' },
  { id: 'eyesClosed', label: 'หลับตา' },
]

export const AVATAR_FACIAL_HAIR_OPTIONS = [
  { id: '', label: 'ไม่มี' },
  { id: 'moustache1', label: 'หนวด' },
  { id: 'goatee1', label: 'เคราแพะ' },
  { id: 'full', label: 'เคราสั้น' },
]

export const AVATAR_ACCESSORY_OPTIONS = [
  { id: '', label: 'ไม่มี' },
  { id: 'glasses', label: 'แว่นตา' },
  { id: 'glasses2', label: 'แว่นกรอบบาง' },
  { id: 'sunglasses', label: 'แว่นกันแดด' },
  { id: 'eyepatch', label: 'ผ้าปิดตา' },
]

export const AVATAR_SKIN_COLORS = ['#f7d7bd', '#f1d3b6', '#e6b892', '#c98f68', '#9c6544', '#70452d', '#4b2d1e']
export const AVATAR_HAIR_COLORS = ['#3b2416', '#6b4423', '#a56a3a', '#d2a15d', '#e8d5a1', '#8d8d8d', '#1f1f1f', '#7c3aed']
export const AVATAR_CLOTHING_COLORS = ['#2563eb', '#059669', '#dc2626', '#7c3aed', '#d97706', '#0f172a', '#64748b', '#db2777']
export const AVATAR_BACKGROUND_COLORS = ['#f5efe3', '#e8eef7', '#f3e8ff', '#e7f6ee', '#fef3c7', '#fee2e2', '#e5e7eb', '#ffffff']


function hashText(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash)
}

export function createDefaultAvatarConfig(name: string, color?: string): AgentAvatarConfig {
  const hash = hashText(name)
  const head = AVATAR_HAIR_OPTIONS[hash % AVATAR_HAIR_OPTIONS.length]?.id || DEFAULT_HEAD
  const face = AVATAR_FACE_OPTIONS[(hash >> 3) % AVATAR_FACE_OPTIONS.length]?.id || DEFAULT_FACE
  const skinColor = AVATAR_SKIN_COLORS[(hash >> 5) % AVATAR_SKIN_COLORS.length] || DEFAULT_SKIN
  const headContrastColor = AVATAR_HAIR_COLORS[(hash >> 7) % AVATAR_HAIR_COLORS.length] || DEFAULT_HAIR
  const clothingColor = color && /^#[0-9a-f]{6}$/i.test(color)
    ? color
    : AVATAR_CLOTHING_COLORS[(hash >> 9) % AVATAR_CLOTHING_COLORS.length] || DEFAULT_CLOTHING
  const backgroundColor = AVATAR_BACKGROUND_COLORS[(hash >> 11) % AVATAR_BACKGROUND_COLORS.length] || DEFAULT_BACKGROUND
  const config: AgentAvatarConfig = {
    seed: name,
    head,
    face,
    facialHair: null,
    accessories: null,
    skinColor,
    headContrastColor,
    clothingColor,
    backgroundColor,
  }
  return { ...config, avatarDataUri: agentAvatarDataUri(config, name) }
}
