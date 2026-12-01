import { ref } from 'vue'
import { ACTIVE_INDUSTRY_ID, isIndustryLocked, normalizeIndustryId, type IndustryId } from './industries'

const STORAGE_KEY = 'rookar.industry.focus'

function initialIndustry(): IndustryId {
  if (typeof localStorage === 'undefined') return ACTIVE_INDUSTRY_ID
  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored && !isIndustryLocked(stored)) return normalizeIndustryId(stored)
  return ACTIVE_INDUSTRY_ID
}

export const industryFocus = ref<IndustryId>(initialIndustry())

export function setIndustryFocus(industryId: IndustryId) {
  if (isIndustryLocked(industryId)) return
  industryFocus.value = industryId
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, industryId)
  }
}
