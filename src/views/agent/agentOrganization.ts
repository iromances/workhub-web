import type { AgentDefinition, AgentOptions, AgentOrgTaskView, AgentRelationView, AgentSubordinateRequest } from '@/types/agent'

export interface BusinessLineOption { code: string; name: string }

/** 添加下属时可选的业务线：启用业务线里属于所选员工授权范围的那些；员工未限定授权范围时全部可选。 */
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

/** 关系的有效范围文案，口径同工位指引的组织关系段。 */
export function relationScopeText(view: Pick<AgentRelationView, 'businessLineCode' | 'scopes' | 'unrestricted'>): string {
  const scopes = view.scopes.map(scope => `${scope.businessLineCode}/${scope.environmentCode}`).join('、')
  if (view.businessLineCode === null) return view.unrestricted || !scopes ? '不限业务线' : `不限业务线（${scopes}）`
  return scopes || view.businessLineCode
}

/** 关系限定的业务线已不在对方当前授权范围内。 */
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
