import { computed, ref } from 'vue'
import { ACTIVE_INDUSTRY_ID, isIndustryLocked, normalizeIndustryId, type IndustryId } from './industries'

const STORAGE_KEY = 'rookar.industry.focus'

function initialIndustry(): IndustryId {
  if (typeof localStorage === 'undefined') return ACTIVE_INDUSTRY_ID
  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored && !isIndustryLocked(stored)) return normalizeIndustryId(stored)
  return ACTIVE_INDUSTRY_ID
}

if (typeof localStorage !== 'undefined') {
  const stored = localStorage.getItem(STORAGE_KEY)
  if (!stored || isIndustryLocked(stored)) localStorage.setItem(STORAGE_KEY, ACTIVE_INDUSTRY_ID)
}

const storedFocus = ref<IndustryId>(initialIndustry())

export const industryFocus = computed<IndustryId>({
  get: () => (isIndustryLocked(storedFocus.value) ? ACTIVE_INDUSTRY_ID : storedFocus.value),
  set: (industryId: IndustryId) => {
    if (isIndustryLocked(industryId)) return
    storedFocus.value = industryId
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, industryId)
    }
  },
})

export function setIndustryFocus(industryId: IndustryId) {
  industryFocus.value = industryId
}
