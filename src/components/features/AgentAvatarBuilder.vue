<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Check, Shuffle } from '@lucide/vue'
import AppModal from '@/components/ui/AppModal.vue'
import AppButton from '@/components/ui/AppButton.vue'
import {
  AVATAR_ACCESSORY_OPTIONS,
  AVATAR_BACKGROUND_COLORS,
  AVATAR_CLOTHING_COLORS,
  AVATAR_FACE_OPTIONS,
  AVATAR_FACIAL_HAIR_OPTIONS,
  AVATAR_HAIR_COLORS,
  AVATAR_HAIR_OPTIONS,
  AVATAR_SKIN_COLORS,
  agentAvatarDataUri,
  normalizeAvatarConfig,
} from '@/lib/agentAvatar'
import type { AgentAvatarConfig } from '@/types'

const props = withDefaults(
  defineProps<{
    open: boolean
    agentName?: string
    initialConfig?: AgentAvatarConfig | null
  }>(),
  {
    agentName: 'Agent',
    initialConfig: null,
  },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  save: [config: AgentAvatarConfig]
}>()

type Tab = 'hair' | 'face' | 'extras' | 'colors'
const tab = ref<Tab>('hair')
const config = ref<AgentAvatarConfig>(normalizeAvatarConfig(props.initialConfig, props.agentName))
const preview = computed(() => agentAvatarDataUri(config.value, props.agentName))

watch(
  () => [props.open, props.initialConfig, props.agentName] as const,
  ([open]) => {
    if (open) {
      config.value = normalizeAvatarConfig(props.initialConfig, props.agentName)
      tab.value = 'hair'
    }
  },
  { immediate: true },
)

const tabs: { id: Tab; label: string }[] = [
  { id: 'hair', label: 'ทรงผม' },
  { id: 'face', label: 'ใบหน้า' },
  { id: 'extras', label: 'ลูกเล่น' },
  { id: 'colors', label: 'สี' },
]

function setField<K extends keyof AgentAvatarConfig>(key: K, value: AgentAvatarConfig[K]) {
  config.value = { ...config.value, [key]: value }
}

function randomItem<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)]
}

function randomize() {
  config.value = {
    ...config.value,
    seed: `${props.agentName}-${Date.now()}-${Math.random()}`,
    head: randomItem(AVATAR_HAIR_OPTIONS).id,
    face: randomItem(AVATAR_FACE_OPTIONS).id,
    facialHair: randomItem(AVATAR_FACIAL_HAIR_OPTIONS).id || null,
    accessories: randomItem(AVATAR_ACCESSORY_OPTIONS).id || null,
    skinColor: randomItem(AVATAR_SKIN_COLORS),
    headContrastColor: randomItem(AVATAR_HAIR_COLORS),
    clothingColor: randomItem(AVATAR_CLOTHING_COLORS),
    backgroundColor: randomItem(AVATAR_BACKGROUND_COLORS),
  }
  tab.value = 'hair'
}

function save() {
  emit('save', {
    ...normalizeAvatarConfig(config.value, props.agentName),
    avatarDataUri: preview.value,
  })
  emit('update:open', false)
}

function close() {
  emit('update:open', false)
}
</script>

<template>
  <AppModal
    :open="open"
    title="สร้าง PFP ของ Agent"
    description="แต่งทรงผม ใบหน้า อุปกรณ์ และสีให้ Agent ของคุณ"
    size="lg"
    @update:open="emit('update:open', $event)"
  >
    <div class="grid gap-5 sm:grid-cols-[210px_1fr]">
      <div class="flex flex-col items-center">
        <div class="relative h-44 w-44 overflow-hidden rounded-full bg-neutral-100 ring-8 ring-neutral-50">
          <img :src="preview" :alt="agentName" class="h-full w-full object-cover" />
        </div>
        <p class="mt-3 max-w-[210px] truncate text-center text-[13px] font-semibold text-ink">{{ agentName }}</p>
        <p class="mt-0.5 text-center text-[10.5px] text-muted">PFP จะแสดงในแชทและประวัติการสนทนา</p>
        <button
          type="button"
          class="mt-3 inline-flex items-center gap-1.5 rounded-full bg-neutral-100 px-3 py-1.5 text-[11px] font-semibold text-ink transition hover:bg-neutral-200"
          @click="randomize"
        >
          <Shuffle class="h-3.5 w-3.5" aria-hidden="true" />
          สุ่มใหม่
        </button>
      </div>

      <div class="min-w-0 space-y-4">
        <div class="inline-flex w-full rounded-full bg-neutral-100 p-0.5">
          <button
            v-for="item in tabs"
            :key="item.id"
            type="button"
            :class="[
              'flex-1 rounded-full px-2 py-1.5 text-[11px] font-medium transition',
              tab === item.id ? 'bg-white text-ink shadow-xs' : 'text-muted hover:text-ink',
            ]"
            @click="tab = item.id"
          >
            {{ item.label }}
          </button>
        </div>

        <div v-if="tab === 'hair'" class="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <button
            v-for="item in AVATAR_HAIR_OPTIONS"
            :key="item.id"
            type="button"
            :class="[
              'flex items-center justify-between rounded-xl border px-2.5 py-2 text-left text-[11px] transition',
              config.head === item.id ? 'border-black bg-ink-50 font-semibold text-ink' : 'border-black/10 text-muted hover:border-black/20 hover:text-ink',
            ]"
            @click="setField('head', item.id)"
          >
            <span>{{ item.label }}</span>
            <Check v-if="config.head === item.id" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </button>
        </div>

        <div v-else-if="tab === 'face'" class="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <button
            v-for="item in AVATAR_FACE_OPTIONS"
            :key="item.id"
            type="button"
            :class="[
              'flex items-center justify-between rounded-xl border px-2.5 py-2 text-left text-[11px] transition',
              config.face === item.id ? 'border-black bg-ink-50 font-semibold text-ink' : 'border-black/10 text-muted hover:border-black/20 hover:text-ink',
            ]"
            @click="setField('face', item.id)"
          >
            <span>{{ item.label }}</span>
            <Check v-if="config.face === item.id" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </button>
        </div>

        <div v-else-if="tab === 'extras'" class="space-y-4">
          <div>
            <p class="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted">หนวดเครา</p>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                v-for="item in AVATAR_FACIAL_HAIR_OPTIONS"
                :key="item.label"
                type="button"
                :class="[
                  'rounded-xl border px-2.5 py-2 text-[11px] transition',
                  (config.facialHair || '') === item.id ? 'border-black bg-ink-50 font-semibold text-ink' : 'border-black/10 text-muted hover:border-black/20 hover:text-ink',
                ]"
                @click="setField('facialHair', item.id || null)"
              >
                {{ item.label }}
              </button>
            </div>
          </div>
          <div>
            <p class="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted">แว่น / อุปกรณ์</p>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <button
                v-for="item in AVATAR_ACCESSORY_OPTIONS"
                :key="item.label"
                type="button"
                :class="[
                  'rounded-xl border px-2.5 py-2 text-[11px] transition',
                  (config.accessories || '') === item.id ? 'border-black bg-ink-50 font-semibold text-ink' : 'border-black/10 text-muted hover:border-black/20 hover:text-ink',
                ]"
                @click="setField('accessories', item.id || null)"
              >
                {{ item.label }}
              </button>
            </div>
          </div>
        </div>

        <div v-else class="space-y-4">
          <div>
            <p class="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted">สีผิว</p>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="color in AVATAR_SKIN_COLORS"
                :key="color"
                type="button"
                class="h-8 w-8 rounded-full ring-2 ring-offset-2 transition"
                :class="config.skinColor === color ? 'ring-black' : 'ring-transparent hover:ring-black/20'"
                :style="{ backgroundColor: color }"
                :aria-label="`สีผิว ${color}`"
                @click="setField('skinColor', color)"
              />
            </div>
          </div>
          <div>
            <p class="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted">สีผม</p>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="color in AVATAR_HAIR_COLORS"
                :key="color"
                type="button"
                class="h-8 w-8 rounded-full ring-2 ring-offset-2 transition"
                :class="config.headContrastColor === color ? 'ring-black' : 'ring-transparent hover:ring-black/20'"
                :style="{ backgroundColor: color }"
                :aria-label="`สีผม ${color}`"
                @click="setField('headContrastColor', color)"
              />
            </div>
          </div>
          <div>
            <p class="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted">สีเสื้อ</p>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="color in AVATAR_CLOTHING_COLORS"
                :key="color"
                type="button"
                class="h-8 w-8 rounded-full ring-2 ring-offset-2 transition"
                :class="config.clothingColor === color ? 'ring-black' : 'ring-transparent hover:ring-black/20'"
                :style="{ backgroundColor: color }"
                :aria-label="`สีเสื้อ ${color}`"
                @click="setField('clothingColor', color)"
              />
            </div>
          </div>
          <div>
            <p class="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted">พื้นหลัง</p>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="color in AVATAR_BACKGROUND_COLORS"
                :key="color"
                type="button"
                class="h-8 w-8 rounded-full ring-2 ring-offset-2 transition"
                :class="config.backgroundColor === color ? 'ring-black' : 'ring-transparent hover:ring-black/20'"
                :style="{ backgroundColor: color }"
                :aria-label="`พื้นหลัง ${color}`"
                @click="setField('backgroundColor', color)"
              />
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="mt-5 flex items-center justify-end gap-2 border-t border-black/5 pt-4">
      <AppButton variant="secondary" size="sm" @click="close">
        ยกเลิก
      </AppButton>
      <AppButton size="sm" @click="save">
        บันทึก PFP
      </AppButton>
    </div>
  </AppModal>
</template>
