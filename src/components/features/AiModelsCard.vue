<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { Check, Cpu, FlaskConical, Plus, Power, Star } from '@lucide/vue'
import AppBadge from '@/components/ui/AppBadge.vue'
import AppButton from '@/components/ui/AppButton.vue'
import AppModal from '@/components/ui/AppModal.vue'
import { ApiError } from '@/lib/api/client'
import { createAiModel, listAiModels, testAiModel, updateAiModel } from '@/lib/aiModels'
import { useToast } from '@/lib/toast'
import type { AiModel } from '@/types'

const toast = useToast()
const visible = ref(false)
const loading = ref(false)
const saving = ref(false)
const testingId = ref<string | null>(null)
const models = ref<AiModel[]>([])
const addOpen = ref(false)
const form = ref({
  provider: 'opencode',
  modelId: '',
  label: '',
  baseUrl: 'https://opencode.ai/inference/go/v1',
  isDefault: false,
})

async function load() {
  loading.value = true
  try {
    models.value = await listAiModels()
    visible.value = true
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 401)) {
      visible.value = false
      return
    }
    visible.value = true
    toast.error('โหลดโมเดลไม่สำเร็จ', error instanceof Error ? error.message : undefined)
  } finally {
    loading.value = false
  }
}

async function addModel() {
  if (!form.value.modelId.trim() || !form.value.label.trim()) {
    toast.error('กรอกข้อมูลไม่ครบ', 'ต้องมี Model ID และชื่อที่แสดง')
    return
  }
  saving.value = true
  try {
    await createAiModel({
      provider: form.value.provider,
      modelId: form.value.modelId.trim(),
      label: form.value.label.trim(),
      baseUrl: form.value.baseUrl.trim(),
      isDefault: form.value.isDefault,
    })
    addOpen.value = false
    form.value = {
      provider: 'opencode',
      modelId: '',
      label: '',
      baseUrl: 'https://opencode.ai/inference/go/v1',
      isDefault: false,
    }
    await load()
    toast.success('เพิ่มโมเดลแล้ว')
  } catch (error) {
    toast.error('เพิ่มโมเดลไม่สำเร็จ', error instanceof Error ? error.message : undefined)
  } finally {
    saving.value = false
  }
}

async function setDefault(model: AiModel) {
  try {
    await updateAiModel(model.id, { isDefault: true, isActive: true })
    await load()
    toast.success(`ใช้ ${model.label} เป็นโมเดลหลักแล้ว`)
  } catch (error) {
    toast.error('ตั้งโมเดลหลักไม่สำเร็จ', error instanceof Error ? error.message : undefined)
  }
}

async function toggleActive(model: AiModel) {
  try {
    await updateAiModel(model.id, { isActive: !model.isActive })
    await load()
  } catch (error) {
    toast.error('อัปเดตสถานะไม่สำเร็จ', error instanceof Error ? error.message : undefined)
  }
}

async function test(model: AiModel) {
  testingId.value = model.id
  try {
    const result = await testAiModel(model.id)
    if (result.ok) toast.success(`ทดสอบ ${model.label} ผ่าน`, `${result.latencyMs} ms`)
    else toast.error(`ทดสอบ ${model.label} ไม่ผ่าน`, result.message)
  } catch (error) {
    toast.error('ทดสอบไม่สำเร็จ', error instanceof Error ? error.message : undefined)
  } finally {
    testingId.value = null
  }
}

onMounted(load)
</script>

<template>
  <article v-if="visible" class="card-fade-static p-6 sm:p-7">
    <div class="relative z-10">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2">
          <Cpu class="h-4 w-4 text-muted" aria-hidden="true" />
          <h2 class="text-base font-bold text-ink">โมเดล AI</h2>
          <AppBadge tone="neutral">Admin</AppBadge>
        </div>
        <AppButton size="sm" variant="secondary" @click="addOpen = true">
          <template #left>
            <Plus class="h-3.5 w-3.5" aria-hidden="true" />
          </template>
          เพิ่มโมเดล
        </AppButton>
      </div>

      <p class="mt-2 text-[11.5px] leading-relaxed text-muted">
        สลับโมเดลหลักของทั้ง platform โดยไม่ต้องแก้ env หรือ deploy ใหม่
      </p>

      <div v-if="loading" class="mt-4 space-y-2">
        <div class="skeleton h-16 rounded-xl" />
        <div class="skeleton h-16 rounded-xl" />
      </div>

      <div v-else class="mt-4 space-y-2">
        <div
          v-for="model in models"
          :key="model.id"
          class="rounded-xl bg-white/70 px-3.5 py-3 ring-1 ring-black/5"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <p class="truncate text-[12.5px] font-semibold text-ink">{{ model.label }}</p>
                <span v-if="model.isDefault" class="inline-flex items-center gap-1 rounded-full bg-black px-2 py-0.5 text-[9px] font-semibold text-white">
                  <Star class="h-2.5 w-2.5" aria-hidden="true" />
                  Default
                </span>
                <span v-if="!model.isActive" class="rounded-full bg-neutral-200 px-2 py-0.5 text-[9px] font-semibold text-muted">
                  ปิด
                </span>
              </div>
              <p class="mt-0.5 truncate text-[10.5px] text-muted">{{ model.provider }} · {{ model.modelId }}</p>
              <p class="truncate text-[10px] text-faint">{{ model.baseUrl }}</p>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              <button
                type="button"
                class="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[10.5px] font-semibold text-ink-soft transition hover:bg-neutral-100 disabled:opacity-40"
                :disabled="testingId === model.id"
                @click="test(model)"
              >
                <FlaskConical class="h-3.5 w-3.5" aria-hidden="true" />
                {{ testingId === model.id ? 'กำลังทดสอบ' : 'ทดสอบ' }}
              </button>
              <button
                v-if="!model.isDefault"
                type="button"
                class="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-neutral-100 hover:text-ink"
                aria-label="ตั้งเป็นโมเดลหลัก"
                @click="setDefault(model)"
              >
                <Check class="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                class="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted transition hover:bg-neutral-100 hover:text-ink"
                :aria-label="model.isActive ? 'ปิดโมเดล' : 'เปิดโมเดล'"
                @click="toggleActive(model)"
              >
                <Power class="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
        <p v-if="models.length === 0" class="rounded-xl bg-white/60 px-4 py-6 text-center text-[11.5px] text-muted">
          ยังไม่มีโมเดล — เพิ่มโมเดลแรกเพื่อเริ่มใช้งาน
        </p>
      </div>
    </div>
  </article>

  <AppModal
    :open="addOpen"
    title="เพิ่มโมเดล AI"
    description="เพิ่มโมเดลที่ provider รองรับ แล้วเลือกเป็นโมเดลหลักได้ภายหลัง"
    @update:open="addOpen = $event"
  >
    <div class="space-y-3">
      <label class="block text-[11.5px] font-medium text-ink">
        Provider
        <select v-model="form.provider" class="mt-1 h-10 w-full rounded-xl bg-neutral-50 px-3 text-[12.5px] text-ink outline-none focus:bg-white focus:ring-1 focus:ring-black">
          <option value="opencode">OpenCode Go</option>
          <option value="opencode-go">OpenCode Go (alias)</option>
          <option value="openai">OpenAI-compatible</option>
          <option value="deepseek">DeepSeek-compatible</option>
        </select>
      </label>
      <label class="block text-[11.5px] font-medium text-ink">
        Model ID
        <input v-model="form.modelId" class="mt-1 h-10 w-full rounded-xl bg-neutral-50 px-3 text-[12.5px] text-ink outline-none placeholder:text-faint focus:bg-white focus:ring-1 focus:ring-black" placeholder="deepseek-v4.2" />
      </label>
      <label class="block text-[11.5px] font-medium text-ink">
        ชื่อที่แสดง
        <input v-model="form.label" class="mt-1 h-10 w-full rounded-xl bg-neutral-50 px-3 text-[12.5px] text-ink outline-none placeholder:text-faint focus:bg-white focus:ring-1 focus:ring-black" placeholder="DeepSeek V4.2" />
      </label>
      <label class="block text-[11.5px] font-medium text-ink">
        Base URL
        <input v-model="form.baseUrl" class="mt-1 h-10 w-full rounded-xl bg-neutral-50 px-3 text-[12px] text-ink outline-none placeholder:text-faint focus:bg-white focus:ring-1 focus:ring-black" />
      </label>
      <label class="flex items-center gap-2 text-[12px] text-ink">
        <input v-model="form.isDefault" type="checkbox" class="h-4 w-4 rounded border-neutral-300" />
        ใช้เป็นโมเดลหลักทันที
      </label>
      <p class="text-[10.5px] leading-relaxed text-muted">
        API key ใช้ค่า OPENAI_API_KEY ของ Worker และจะไม่ถูกเก็บในฐานข้อมูล
      </p>
    </div>
    <template #footer>
      <AppButton variant="secondary" @click="addOpen = false">ยกเลิก</AppButton>
      <AppButton :loading="saving" @click="addModel">เพิ่มโมเดล</AppButton>
    </template>
  </AppModal>
</template>
