import { agentsList } from './agentVault'
import type { AgentProfile, Conversation, SpecialistType } from '@/types'

export type ConversationAgent = {
  name: string
  color: string
  role?: string
}

const categoryByRole: Record<SpecialistType, AgentProfile['category'] | null> = {
  general: null,
  finance: 'finance',
  market: 'market',
  strategy: 'strategy',
  planning: 'operations',
}

export function resolveAgentByIdOrName(agentId?: string | null, agentName?: string | null): AgentProfile | null {
  if (agentId) {
    const byId = agentsList.value.find((agent) => agent.id === agentId)
    if (byId) return byId
  }
  if (agentName) {
    const byName = agentsList.value.find((agent) => agent.name === agentName)
    if (byName) return byName
  }
  return null
}

export function specialistForAgent(agent?: AgentProfile | null): SpecialistType {
  switch (agent?.category) {
    case 'finance':
      return 'finance'
    case 'market':
    case 'marketing':
      return 'market'
    case 'strategy':
      return 'strategy'
    case 'operations':
    case 'community':
    case 'agriculture':
      return 'planning'
    default:
      return 'general'
  }
}

export function agentForConversation(conversation: Conversation): AgentProfile | null {
  const direct = resolveAgentByIdOrName(conversation.agentId, conversation.agentName)
  if (direct) return direct

  for (const name of conversation.agentNames ?? []) {
    const match = resolveAgentByIdOrName(null, name)
    if (match) return match
  }

  for (const message of [...(conversation.messages ?? [])].reverse()) {
    if (message.role !== 'assistant') continue
    const match = resolveAgentByIdOrName(message.agentId, message.answeredBy)
    if (match) return match
  }

  if (conversation.specialistRole) {
    const category = categoryByRole[conversation.specialistRole]
    if (category) {
      const match = agentsList.value.find((agent) => agent.category === category)
      if (match) return match
    }
  }

  return agentsList.value.find((agent) => agent.enabled) ?? agentsList.value[0] ?? null
}

export function agentsForConversation(conversation: Conversation): AgentProfile[] {
  if (conversation.agentIds?.length) {
    return conversation.agentIds
      .map((id) => resolveAgentByIdOrName(id))
      .filter((agent): agent is AgentProfile => Boolean(agent))
  }
  const agent = agentForConversation(conversation)
  return agent ? [agent] : []
}

export function participantsForConversation(conversation: Conversation): AgentProfile[] {
  const agents: AgentProfile[] = []
  const seen = new Set<string>()
  const add = (agent: AgentProfile | null) => {
    if (!agent || seen.has(agent.id)) return
    seen.add(agent.id)
    agents.push(agent)
  }

  for (const agent of agentsForConversation(conversation)) add(agent)
  for (const message of conversation.messages ?? []) {
    if (message.role !== 'assistant') continue
    add(resolveAgentByIdOrName(message.agentId, message.answeredBy))
    for (const name of message.agentNames ?? []) add(resolveAgentByIdOrName(null, name))
  }
  for (const name of conversation.agentNames ?? []) add(resolveAgentByIdOrName(null, name))

  return agents.slice(0, 6)
}

export function conversationAgents(conversation: Conversation): ConversationAgent[] {
  const names = new Set<string>()

  for (const name of conversation.agentNames ?? []) {
    if (name) names.add(name)
  }

  for (const message of conversation.messages ?? []) {
    if (message.role !== 'assistant') continue
    if (message.answeredBy) names.add(message.answeredBy)
    for (const name of message.agentNames ?? []) {
      if (name) names.add(name)
    }
  }

  if (names.size === 0 && conversation.specialistRole) {
    const category = categoryByRole[conversation.specialistRole]
    if (category) {
      const match = agentsList.value.find((agent) => agent.category === category)
      if (match) names.add(match.name)
    }
  }

  const agents = [...names].map((name) => {
    const profile = agentsList.value.find((agent) => agent.name === name)
    return {
      name,
      color: profile?.color ?? '#18181b',
      role: profile?.role,
    }
  })

  return agents.slice(0, 6)
}
