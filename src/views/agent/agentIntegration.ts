import type { AgentDefinition, AgentIntegrationBindingItem, AgentIntegrationBindingStatus, AgentIntegrationGroup, AgentIntegrationIdentitySource, AgentIntegrationManualBindRequest, AgentIntegrationRunMode, AgentIntegrationTask, AgentIntegrationTaskStatus } from '@/types/agent'

/** 标签的颜色，同 el-tag 的 type。 */
export type IntegrationTagType = 'success' | 'warning' | 'danger' | 'info'

/** 分身运行方式文案。 */
export const integrationRunModeLabels: Record<AgentIntegrationRunMode, string> = { SERVER: '服务器运行', LOCAL: '本机运行' }
/** 绑定状态文案。 */
export const integrationBindingStatusLabels: Record<AgentIntegrationBindingStatus, string> = {
  ACTIVE: '正常', TOKEN_INVALID: '密钥失效', REMOVED: '已移除',
}
/** 平台任务状态文案（状态机见 Design §3.5）。 */
export const integrationTaskStatusLabels: Record<AgentIntegrationTaskStatus, string> = {
  RECEIVED: '已收到', ACCEPTED: '已接单', QUEUED: '处理中',
  COMPLETED: '已完成', FAILED: '运行失败', EXPIRED: '已过期',
  REPORTED: '已答复', REPORT_FAILED: '答复失败', REPORT_ABANDONED: '答复已放弃',
  REJECTED: '已拒绝', DUPLICATE: '重复任务',
}
/** 账号对应来源的文案。 */
export const integrationIdentitySourceLabels: Record<AgentIntegrationIdentitySource, string> = {
  CREATE: '新建分身', ADMIN: '管理员对应', AUTO: '自动对应',
}

/** 状态文案；后端新增而前端还不认识的状态原样显示编码，空值为「—」。 */
export function integrationStatusLabel(labels: Record<string, string>, status: string | null | undefined): string {
  if (!status) return '—'
  return labels[status] ?? status
}

const runningTaskStatuses = new Set<string>(['RECEIVED', 'ACCEPTED', 'QUEUED', 'COMPLETED'])
const failedTaskStatuses = new Set<string>(['REJECTED', 'FAILED', 'EXPIRED', 'REPORT_FAILED', 'REPORT_ABANDONED'])

/** 平台任务状态标签的颜色：还在处理（含已跑完但没交回）为警示色，已答复为成功色，被拒绝、失败、过期、放弃答复为危险色，其余为信息色。 */
export function integrationTaskTagType(status: string | null | undefined): IntegrationTagType {
  if (!status) return 'info'
  if (failedTaskStatuses.has(status)) return 'danger'
  if (status === 'REPORTED') return 'success'
  return runningTaskStatuses.has(status) ? 'warning' : 'info'
}

/** 绑定状态标签的颜色：正常为成功色，密钥失效为危险色，其余（已移除）为信息色。 */
export function integrationBindingTagType(status: string | null | undefined): IntegrationTagType {
  if (status === 'ACTIVE') return 'success'
  return status === 'TOKEN_INVALID' ? 'danger' : 'info'
}

/** 在线状态文案：只有服务器运行的绑定由 WorkHub 发心跳；本机运行的不发心跳，不显示在线与否。 */
export function integrationOnlineText(runMode: string | null | undefined, online: boolean): string {
  if (runMode !== 'SERVER') return '—'
  return online ? '在线' : '离线'
}

/** 后端还没升级（接口不存在，返回 404）时为 true：Agent 接入的分区或页面据此显示「暂不可用」。 */
export function isIntegrationUnsupported(error: unknown): boolean {
  const response = (error as { response?: { status?: number } } | null)?.response
  return response?.status === 404
}

/** 所在群的文案：群名用顿号连接；没有群时为空串。 */
export function integrationGroupsText(groups: readonly AgentIntegrationGroup[] | null | undefined): string {
  return (groups ?? []).map(group => group.name).filter(Boolean).join('、')
}

/** 平台用户的展示：显示名优先，没有显示名时用标识。 */
export function integrationUserLabel(displayName: string | null | undefined, userId: string | null | undefined): string {
  return displayName?.trim() || userId || '—'
}

/** 账号的展示：显示名（账号名），两者相同时只写一个。 */
export function integrationAccountLabel(displayName: string | null | undefined, username: string | null | undefined): string {
  const name = displayName?.trim() || ''
  const account = username?.trim() || ''
  if (name && account && name !== account) return `${name}（${account}）`
  return name || account || '—'
}

/** 任务发起人的展示：优先显示名；没对应上 WorkHub 账号时写明未对应。 */
export function integrationRequesterText(task: Pick<AgentIntegrationTask, 'requesterUserName' | 'requesterDisplayName'>): string {
  return task.requesterDisplayName || task.requesterUserName || '未对应账号'
}

/** 任务状态的说明：失败原因优先，其次失败编码；没有时为空串。 */
export function integrationTaskFailureText(task: Pick<AgentIntegrationTask, 'failureCode' | 'failureMessage'>): string {
  return task.failureMessage || task.failureCode || ''
}

/** 手工绑定提交前的校验，通过时返回空串。 */
export function validateManualBind(gateway: string, token: string): string {
  if (!gateway.trim()) return '请输入接入地址'
  if (!/^https?:\/\/\S+$/i.test(gateway.trim())) return '接入地址须以 http:// 或 https:// 开头，且不含空格'
  if (!token.trim()) return '请输入接入密钥'
  return ''
}

/** 手工绑定的请求体：接入地址与密钥去掉首尾空白（粘贴时容易带上换行）。 */
export function manualBindRequest(gateway: string, token: string): AgentIntegrationManualBindRequest {
  return { gateway: gateway.trim(), token: token.trim() }
}

/**
 * 手工绑定失败的提示：服务端对请求错误（4xx）给出的文案直接展示，服务端异常只给兜底文案。
 * 文案里带着刚提交的密钥时也改用兜底文案，页面上任何地方都不出现完整密钥。
 */
export function manualBindFailure(error: unknown, token: string, fallback: string): string {
  const response = (error as { response?: { status?: number; data?: { message?: unknown } } } | null)?.response
  const message = response?.data?.message
  const text = response?.status != null && response.status < 500 && typeof message === 'string' ? message : ''
  return text && !text.includes(token.trim()) ? text : fallback
}

/** 手工绑定可选的员工：可见员工列表，再加上地址里指定的那名（它可能不在前 100 名里）；按 id 去重，指定的排在最前。 */
export function manualBindAgents<T extends Pick<AgentDefinition, 'id'>>(agents: T[], requested: T | null): T[] {
  if (!requested) return agents
  return [requested, ...agents.filter(agent => agent.id !== requested.id)]
}

/** 绑定列表的筛选：关键字匹配数字员工名、归属人或平台 Agent 的名字与编号（不分大小写）；status 为空串时不限状态。 */
export function filterIntegrationBindings<
  T extends Pick<AgentIntegrationBindingItem, 'agentName' | 'ownerUserName' | 'ownerDisplayName' | 'platformAgentName' | 'platformAgentId' | 'status'>,
>(items: T[], keyword: string, status: string): T[] {
  const search = keyword.trim().toLowerCase()
  return items.filter(item => (!search
    || [item.agentName, item.ownerDisplayName, item.ownerUserName, item.platformAgentName, item.platformAgentId]
      .some(field => field?.toLowerCase().includes(search)))
    && (!status || item.status === status))
}
