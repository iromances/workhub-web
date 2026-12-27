import type { NotifyChannel, NotifyPolicy, NotifyPolicyPayload, OncallRole, OncallRosterEntry, OncallRosterPayload } from '@/types/patrol'
import { ALL_BUSINESS_LINES, ALL_BUSINESS_LINES_LABEL, businessLineLabel } from '../../../constants/businessLine'

/**
 * 值班与责任表、通报策略的纯逻辑（REQ-8537152e）：只做文案、归一化与表单校验。
 * 路由、静默期与时限的判定全部在后端，这里不重复实现。
 * v1.4 起配置的范围可以是「全部业务线」「全部环境」（{@link ALL_BUSINESS_LINES}、{@link ALL_ENVIRONMENTS}）：
 * 业务线自己配了就用业务线的，没配的退到全部业务线的。回退的顺序在后端，这里只管文案与下拉。
 */

export const ALL_ENVIRONMENTS = ''
// 业务线的展示写法与「全部业务线」的常量是全站共用的（REQ-a4dda753），这里原样再导出，四个面板与既有单测不用改。
export { ALL_BUSINESS_LINES, ALL_BUSINESS_LINES_LABEL, businessLineLabel } from '../../../constants/businessLine'

export const ONCALL_ROLES: { code: OncallRole; label: string; description: string }[] = [
  { code: 'PRIMARY', label: '主值班', description: 'P0、P1 的巡检通报第一时间发给他' },
  { code: 'BACKUP', label: '备值班', description: '工单响应超时后升级给他' },
  { code: 'DEV_OWNER', label: '开发负责人', description: '业务线研发侧的对接人' },
  { code: 'BIZ_OWNER', label: '业务负责人', description: '升级时一并通知，复核延期申请' },
  { code: 'DUTY_LEAD', label: '值班负责人', description: '核对强制事实、降级依据及高等级结案' },
  { code: 'FUND_OWNER', label: '资金负责人', description: '资金损失、重复扣款与账务错误专项通知' },
  { code: 'DATA_OWNER', label: '数据负责人', description: '数据丢失、泄漏及恢复能力专项通知' },
]

export const NOTIFY_CHANNELS: { code: NotifyChannel; label: string }[] = [
  { code: 'INBOX', label: '站内信' },
  { code: 'WECOM', label: '企微机器人' },
]

export const POLICY_SEVERITIES = ['P0', 'P1', 'P2', 'P3'] as const

/** 仅解释 PatrolGradingService 1.17-trial.1 的判级依据，实际命中以服务端分级试算为准。 */
export const POLICY_GRADE_RULES: Record<NotifyPolicy['severity'], {
  actual: string
  forced?: string
  time: string[]
  likelihood: string[]
  improvement?: string
}> = {
  P0: {
    actual: '已造成灾难性影响。',
    forced: '核心链路中断且无替代方案、大规模重复扣款持续发生、数据不可逆丢失，或大规模泄露仍在持续。',
    time: ['灾难性影响，已到或超过最晚开始处置时间。'],
    likelihood: ['灾难性影响，概率极高，且有证据表明失效迫近。'],
  },
  P1: {
    actual: '已造成严重影响。',
    forced: '出现资金损失、账务错误、敏感数据泄露、冗余失效，或超过恢复点目标。',
    time: ['灾难性影响，剩余大于 0 且不超过 24 小时。', '严重影响，剩余不超过 24 小时（含已到期）。'],
    likelihood: ['灾难性影响，概率为中或以上（符合 P0 时优先判 P0）。', '严重影响，概率为高或极高。'],
  },
  P2: {
    actual: '已造成中等影响。',
    time: ['灾难性或严重影响，剩余超过 24 小时。', '中等影响，不限剩余时间。', '轻微影响，剩余不超过 24 小时（含已到期）。'],
    likelihood: ['灾难性影响，概率低。', '严重影响，概率为中或低。', '中等影响，概率为中或以上。', '轻微影响，概率极高。'],
  },
  P3: {
    actual: '已造成轻微影响。',
    improvement: '没有业务损失，也未发现会导致失效的路径。',
    time: ['轻微影响，剩余超过 24 小时。'],
    likelihood: ['中等影响，概率低。', '轻微影响，概率为高、中或低。'],
  },
}

/** 环境编码统一大写；空串表示「全部环境」，具体环境的配置优先于它。 */
export function normalizeEnvironment(value: string | null | undefined): string {
  return (value || '').trim().toUpperCase()
}

export function environmentLabel(code: string | null | undefined): string {
  const normalized = normalizeEnvironment(code)
  return normalized || '全部环境'
}

/** 提示语里对这个范围的称呼：全部业务线，或「该业务线」。 */
export function scopeLabel(code: string | null | undefined): string {
  return code === ALL_BUSINESS_LINES ? ALL_BUSINESS_LINES_LABEL : '该业务线'
}

/**
 * 业务线下拉的选项：第一项是「全部业务线」，其后是启用的业务线，再加上表里已配置但后来停用的业务线（否则编辑、筛选时看不到旧数据）。
 */
export function businessLineChoices(
  enabled: { code: string; name: string }[],
  existing: { businessLineCode: string; businessLineName: string | null }[] = [],
): { value: string; label: string }[] {
  const choices = new Map<string, string>([[ALL_BUSINESS_LINES, ALL_BUSINESS_LINES_LABEL]])
  for (const line of enabled) choices.set(line.code, line.name)
  for (const row of existing) if (!choices.has(row.businessLineCode)) choices.set(row.businessLineCode, row.businessLineName || row.businessLineCode)
  return [...choices.entries()].map(([code, name]) => ({ value: code, label: businessLineLabel(code, name) }))
}

/**
 * 表单的业务线下拉：第一项是「全部业务线」，其后是启用的业务线。
 * 编辑时这条记录原来的业务线已经停用的话也带上，否则选中的值显示不出来、换掉之后也选不回去；别的已停用的业务线不给选，保存时后端会拒绝。
 * 行数据没带业务线名称时（应检清单）显示编码。
 */
export function businessLineFormChoices(
  enabled: { code: string; name: string }[],
  editing: { businessLineCode: string; businessLineName?: string | null } | null | undefined = undefined,
): { code: string; name: string }[] {
  const choices = [{ code: ALL_BUSINESS_LINES, name: ALL_BUSINESS_LINES_LABEL }, ...enabled]
  if (editing && !choices.some(line => line.code === editing.businessLineCode)) {
    choices.push({ code: editing.businessLineCode, name: editing.businessLineName || editing.businessLineCode })
  }
  return choices
}

/**
 * 某个范围能选的具体环境：具体业务线用它支持的环境；「全部业务线」用各启用业务线支持环境的并集（去重，保持先后），
 * 所以全部业务线也可以再限定一个环境。
 * 编辑时把这条记录原来的环境也带上：业务线已停用或主数据改过环境时它不在前面的列表里，改掉了还要能选回去。
 */
export function scopeEnvironments(
  lines: { code: string; environments: string[] }[],
  businessLineCode: string,
  editing: { businessLineCode: string; environmentCode: string | null } | null | undefined = undefined,
): string[] {
  const scoped = businessLineCode === ALL_BUSINESS_LINES
    ? [...new Set(lines.flatMap(line => line.environments))]
    : [...(lines.find(line => line.code === businessLineCode)?.environments ?? [])]
  const original = editing?.environmentCode
  if (editing && original && editing.businessLineCode === businessLineCode && !scoped.includes(original)) scoped.push(original)
  return scoped
}

/**
 * 环境下拉的选项：全部环境 + 这个范围能选的环境（见 {@link scopeEnvironments}）。当前值不在可选范围内时也要能显示。
 */
export function environmentChoices(
  environments: string[] | undefined,
  current: string | null | undefined,
): { value: string; label: string }[] {
  const list = (environments || []).map(code => ({ value: code, label: code }))
  if (current && current !== ALL_ENVIRONMENTS && !list.some(item => item.value === current)) {
    list.push({ value: current, label: `${current}（当前值）` })
  }
  return [{ value: ALL_ENVIRONMENTS, label: '全部环境' }, ...list]
}

/** 切换业务线后环境还成不成立：新范围不支持原来选的环境时退回「全部环境」，支持就保留。editing 是正在修改的那条记录，新增时不传。 */
export function environmentAfterLineChange(
  lines: { code: string; environments: string[] }[],
  businessLineCode: string,
  environmentCode: string,
  editing?: { businessLineCode: string; environmentCode: string | null },
): string {
  const supported = scopeEnvironments(lines, businessLineCode, editing)
  return environmentCode !== ALL_ENVIRONMENTS && !supported.includes(environmentCode) ? ALL_ENVIRONMENTS : environmentCode
}

export function roleLabel(role: OncallRole | string | null | undefined): string {
  return ONCALL_ROLES.find(item => item.code === role)?.label || role || '—'
}

export function channelLabels(channels: NotifyChannel[] | null | undefined): string {
  return (channels || []).map(code => NOTIFY_CHANNELS.find(item => item.code === code)?.label || code).join('、') || '—'
}

export function roleDescription(role: OncallRole | string | null | undefined): string {
  return ONCALL_ROLES.find(item => item.code === role)?.description || ''
}

/** 分钟数的可读写法：整天写天、整小时写小时，其余写分钟；空表示不检查。 */
export function minutesText(minutes: number | null | undefined): string {
  if (minutes == null) return '不检查'
  if (minutes % 1440 === 0) return `${minutes / 1440} 天`
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60} 小时`
  return `${minutes} 分钟`
}

/** 静默期：策略没填时用服务端默认值（随下拉选项下发）。 */
export function suppressHoursText(hours: number | null | undefined, defaultHours = 24): string {
  if (hours == null) return `默认 ${defaultHours} 小时`
  return hours % 24 === 0 ? `${hours / 24} 天` : `${hours} 小时`
}

export function emptyRosterForm(businessLineCode = ''): OncallRosterPayload {
  return { businessLineCode, environmentCode: ALL_ENVIRONMENTS, role: 'PRIMARY', userName: '', enabled: true, remark: '' }
}

/**
 * 值班表表单校验：业务线可以选「全部业务线」；业务线、环境、角色、用户是唯一键，与别的记录都相同就重复，编辑自己时不算。
 * 返回第一条错误文案，通过时返回空串。
 */
export function validateRosterForm(
  form: OncallRosterPayload,
  options: { rosters: OncallRosterEntry[]; editingId: number | null } = { rosters: [], editingId: null },
): string {
  if (!form.businessLineCode) return '请选择业务线'
  if (!form.role) return '请选择角色'
  const userName = form.userName.trim()
  if (!userName) return '请选择用户'
  const duplicated = options.rosters.some(row =>
    row.id !== options.editingId
    && row.businessLineCode === form.businessLineCode
    && normalizeEnvironment(row.environmentCode) === normalizeEnvironment(form.environmentCode)
    && row.role === form.role
    && row.userName === userName)
  return duplicated ? `该用户已是${scopeLabel(form.businessLineCode)}在${environmentLabel(form.environmentCode)}的${roleLabel(form.role)}` : ''
}

/**
 * 操作失败时给用户看的原因：后端校验不通过时返回 400，原因在响应体里，优先用它；
 * 没有的话退回请求库的错误文案，再没有用兜底文案。
 */
export function failureMessage(error: unknown, fallback: string): string {
  const message = (error as { response?: { data?: { message?: unknown } } } | null)?.response?.data?.message
  if (typeof message === 'string' && message.trim()) return message
  return error instanceof Error && error.message ? error.message : fallback
}

export function emptyPolicyForm(businessLineCode = ''): NotifyPolicyPayload {
  return {
    businessLineCode,
    environmentCode: ALL_ENVIRONMENTS,
    severity: 'P1',
    channels: ['INBOX'],
    respondMinutes: 30,
    resolveMinutes: 240,
    suppressHours: null,
    progressMinutes: null,
    calendarVersion: null,
    targetType: null,
  }
}

const MINUTE_LIMIT = 44640
const HOUR_LIMIT = 2160

function minutesError(value: number | null, label: string): string {
  if (value == null) return ''
  if (!Number.isInteger(value) || value < 1 || value > MINUTE_LIMIT) {
    return `${label}须为 1 到 ${MINUTE_LIMIT} 分钟的整数，留空表示不检查`
  }
  return ''
}

/**
 * 通报策略表单校验：业务线可以选「全部业务线」；改到的业务线必须在启用列表里，没改的那条可以已经停用。
 * 返回第一条错误文案，通过时返回空串。
 */
export function validatePolicyForm(form: NotifyPolicyPayload, options: { businessLineCodes: string[]; policies: NotifyPolicy[]; editingId?: number | null } = { businessLineCodes: [], policies: [] }): string {
  if (!form.businessLineCode) return '请选择业务线'
  const editing = options.policies.find(policy => policy.id === options.editingId)
  // 业务线没改就不要求它仍启用：策略所在的那条业务线后来停用了，这条策略照常能改（后端同样的口径）
  if (form.businessLineCode !== ALL_BUSINESS_LINES && !options.businessLineCodes.includes(form.businessLineCode)
    && form.businessLineCode !== editing?.businessLineCode) return '该业务线不存在或未启用'
  if (!form.severity) return '请选择级别'
  if (!POLICY_SEVERITIES.includes(form.severity)) return '级别只能是 P0 至 P3'
  if (form.severity === 'P3' && !form.channels.includes('INBOX')) return 'P3 改进需选择站内信'
  if (!form.channels.length) return '请至少选择一个通报渠道'
  if (form.progressMinutes != null && (!Number.isInteger(form.progressMinutes) || form.progressMinutes < 1 || form.progressMinutes > 1440)) {
    return '进展周期应为 1 至 1440 分钟'
  }
  if (form.targetType && !['CONTROL', 'FIX', 'SUBMIT', 'PLAN'].includes(form.targetType)) return '请选择有效目标'
  if (form.calendarVersion && form.calendarVersion !== 'CN-2026') return '请选择有效的工作日历'
  const respondError = minutesError(form.respondMinutes, '响应时限')
  if (respondError) return respondError
  const resolveError = minutesError(form.resolveMinutes, '解决时限')
  if (resolveError) return resolveError
  if (form.suppressHours != null && (!Number.isInteger(form.suppressHours) || form.suppressHours < 1 || form.suppressHours > HOUR_LIMIT)) {
    return `静默期须为 1 到 ${HOUR_LIMIT} 小时的整数，留空用默认值`
  }
  if (form.respondMinutes != null && form.resolveMinutes != null && form.resolveMinutes < form.respondMinutes) {
    return '解决时限不应短于响应时限'
  }
  const scope = policyScopeKey(form.businessLineCode, form.environmentCode, form.severity)
  const duplicated = options.policies.find(policy =>
    policy.id !== options.editingId
    && policyScopeKey(policy.businessLineCode, policy.environmentCode, policy.severity) === scope)
  return duplicated ? `${scopeLabel(form.businessLineCode)}在${environmentLabel(form.environmentCode)}下已配置此级别的通报策略` : ''
}

/** 策略的唯一键：业务线、环境、级别；修改时原样带回。 */
export function policyScopeKey(businessLineCode: string, environmentCode: string, severity: string): string {
  return `${businessLineCode}|${normalizeEnvironment(environmentCode)}|${severity}`
}

/** 新建通报策略时默认带上的级别：同一业务线、环境下第一个还没配置的级别。 */
export function nextPolicySeverity(policies: NotifyPolicy[], businessLineCode: string, environmentCode: string): 'P0' | 'P1' | 'P2' | 'P3' {
  const scope = policyScopeKey(businessLineCode, environmentCode, '')
  const used = new Set(
    policies
      .filter(policy => policyScopeKey(policy.businessLineCode, policy.environmentCode, '') === scope)
      .map(policy => policy.severity),
  )
  return POLICY_SEVERITIES.find(severity => !used.has(severity)) || 'P1'
}
