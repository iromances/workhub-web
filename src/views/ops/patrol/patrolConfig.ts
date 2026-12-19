import type { NotifyChannel, NotifyPolicy, NotifyPolicyPayload, OncallRole, OncallRosterPayload } from '@/types/patrol'

/**
 * 值班与责任表、通报策略的纯逻辑（REQ-8537152e）：只做文案、归一化与表单校验。
 * 路由、静默期与时限的判定全部在后端，这里不重复实现。
 */

export const ALL_ENVIRONMENTS = ''

export const ONCALL_ROLES: { code: OncallRole; label: string; description: string }[] = [
  { code: 'PRIMARY', label: '主值班', description: 'P0、P1 的巡检通报第一时间发给他' },
  { code: 'BACKUP', label: '备值班', description: '工单响应超时后升级给他' },
  { code: 'DEV_OWNER', label: '开发负责人', description: '业务线研发侧的对接人' },
  { code: 'BIZ_OWNER', label: '业务负责人', description: '升级时一并通知' },
]

export const NOTIFY_CHANNELS: { code: NotifyChannel; label: string }[] = [
  { code: 'INBOX', label: '站内信' },
  { code: 'WECOM', label: '企微机器人' },
]

export const POLICY_SEVERITIES = ['P0', 'P1', 'P2'] as const

/** 环境编码统一大写；空串表示「全部环境」，具体环境的配置优先于它。 */
export function normalizeEnvironment(value: string | null | undefined): string {
  return (value || '').trim().toUpperCase()
}

export function environmentLabel(code: string | null | undefined): string {
  const normalized = normalizeEnvironment(code)
  return normalized || '全部环境'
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

/** 值班表表单校验：返回第一条错误文案，通过时返回空串。 */
export function validateRosterForm(form: OncallRosterPayload): string {
  if (!form.businessLineCode) return '请选择业务线'
  if (!form.role) return '请选择角色'
  if (!form.userName.trim()) return '请选择用户'
  return ''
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

/** 通报策略表单校验：返回第一条错误文案，通过时返回空串。 */
export function validatePolicyForm(form: NotifyPolicyPayload, options: { businessLineCodes: string[]; policies: NotifyPolicy[]; editingId?: number | null } = { businessLineCodes: [], policies: [] }): string {
  if (!form.businessLineCode) return '请选择业务线'
  if (!options.businessLineCodes.includes(form.businessLineCode)) return '该业务线不存在或未启用'
  if (!form.severity) return '请选择级别'
  if (!form.channels.length) return '请至少选择一个通报渠道'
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
  return duplicated ? '该业务线在该环境下已配置此级别的通报策略' : ''
}

/** 策略的唯一键：业务线、环境、级别；修改时原样带回。 */
export function policyScopeKey(businessLineCode: string, environmentCode: string, severity: string): string {
  return `${businessLineCode}|${normalizeEnvironment(environmentCode)}|${severity}`
}

/** 新建通报策略时默认带上的级别：同一业务线、环境下第一个还没配置的级别。 */
export function nextPolicySeverity(policies: NotifyPolicy[], businessLineCode: string, environmentCode: string): 'P0' | 'P1' | 'P2' {
  const scope = policyScopeKey(businessLineCode, environmentCode, '')
  const used = new Set(
    policies
      .filter(policy => policyScopeKey(policy.businessLineCode, policy.environmentCode, '') === scope)
      .map(policy => policy.severity),
  )
  return POLICY_SEVERITIES.find(severity => !used.has(severity)) || 'P1'
}
