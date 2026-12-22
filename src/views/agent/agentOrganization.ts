import type { AgentDefinition, AgentOptions, AgentOrgTaskView, AgentRelationView, AgentSubordinateRequest } from '@/types/agent'
import { businessLineLabel } from '../../constants/businessLine'

export interface BusinessLineOption { code: string; name: string }

/** 业务线名称的对照：数字员工选项里的 scopes（或其中一部分），只用编码与名称两项。 */
export type LineNames = readonly { businessLineCode: string; businessLineName: string }[]

/** 添加下属时可选的业务线：启用业务线里属于所选员工配置的业务线的那些；员工未限定业务线时全部可选。 */
export function businessLineOptions(candidate: Pick<AgentDefinition, 'configuration'>, options: Pick<AgentOptions, 'scopes'>): BusinessLineOption[] {
  const allowed = candidate.configuration.scopes.length === 0 ? null
    : new Set(candidate.configuration.scopes.map(scope => scope.businessLineCode))
  return options.scopes
    .filter(line => !allowed || allowed.has(line.businessLineCode))
    .map(line => ({ code: line.businessLineCode, name: line.businessLineName }))
}

/** 候选下属：当前登录人可见的员工，排除员工自己；可按名称筛选（不分大小写）。 */
export function subordinateCandidates<T extends Pick<AgentDefinition, 'id' | 'configuration'>>(
  agents: T[], selfId: string, keyword = '',
): T[] {
  const search = keyword.trim().toLowerCase()
  return agents.filter(agent => agent.id !== selfId && (!search || agent.configuration.name.toLowerCase().includes(search)))
}

/** 添加下属的请求体：业务线与职责说明去首尾空白，留空即不限、不填。 */
export function subordinateRequest(
  agentId: string, businessLineCode: string | null | undefined, duty: string | null | undefined,
): AgentSubordinateRequest {
  return { agentId, businessLineCode: businessLineCode?.trim() || null, duty: duty?.trim() || null }
}

/**
 * 范围文字「名称（编码）/环境」：名称取自数字员工选项（lines），对照里没有这条业务线时是「编码/环境」。
 * 全站只有这一种写法，与后端工位指引里的范围文字一致。对照由页面传入，这里不取数。
 */
export function scopeText(businessLineCode: string, environmentCode: string, lines: LineNames): string {
  const name = lines.find(line => line.businessLineCode === businessLineCode)?.businessLineName
  return `${businessLineLabel(businessLineCode, name)}/${environmentCode}`
}

/**
 * 关系的有效范围文案，口径同工位指引的组织关系段；lines 是业务线名称的对照，不给时范围只写编码。
 * 关系不限业务线、但对方自己配置的业务线有限时写「不限业务线：范围」，不用括号包住范围（范围里已经有一层括号）。
 */
export function relationScopeText(
  view: Pick<AgentRelationView, 'businessLineCode' | 'scopes' | 'unrestricted'>,
  lines: LineNames = [],
): string {
  const scopes = view.scopes.map(scope => scopeText(scope.businessLineCode, scope.environmentCode, lines)).join('、')
  if (view.businessLineCode === null) return view.unrestricted || !scopes ? '不限业务线' : `不限业务线：${scopes}`
  return scopes || businessLineLabel(
    view.businessLineCode,
    lines.find(line => line.businessLineCode === view.businessLineCode)?.businessLineName,
  )
}

/** 关系限定的业务线已不在对方当前配置的业务线里。 */
export function relationScopeUnavailable(view: Pick<AgentRelationView, 'businessLineCode' | 'scopeAvailable'>): boolean {
  return view.businessLineCode !== null && !view.scopeAvailable
}

export const orgTaskStatusLabels: Record<AgentOrgTaskView['status'], string> = {
  OPEN: '进行中', SUCCEEDED: '已完成', FAILED: '失败', CANCELLED: '已停止',
}
export const orgTaskDirectionLabels: Record<AgentOrgTaskView['direction'], string> = { SENT: '派出', RECEIVED: '收到' }

/** 任务行的说明：方向加类型，例如「派出的任务」「收到的汇报」。 */
export function orgTaskSubject(task: Pick<AgentOrgTaskView, 'direction' | 'kind'>): string {
  return `${orgTaskDirectionLabels[task.direction]}的${task.kind === 'REPORT' ? '汇报' : '任务'}`
}

/** 组织关系页进入时展示的员工：地址带 agentId 且在可见列表里就用它，否则用列表第一个；没有可选员工时为空。 */
export function initialOrganizationAgent<T extends Pick<AgentDefinition, 'id'>>(agents: T[], requested?: string | null): string {
  if (requested && agents.some(agent => agent.id === requested)) return requested
  return agents[0]?.id ?? ''
}
