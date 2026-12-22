import type { LineReconcile, MissingCheck, PatrolCheckPayload, PatrolRequiredCheck, PatrolTask, TaskBrief } from '@/types/signal'
import { formatUtc, triggerTypeLabel } from './signalConfig'
import { ALL_BUSINESS_LINES, environmentLabel, scopeLabel } from './patrolConfig'

/**
 * 应检清单、巡检任务缺项与巡检负责人对账的纯逻辑（REQ-8537152e 阶段 3）：只做文案、归一化与表单校验。
 * 缺项怎么算、例外什么时候回报给负责人都在后端，这里不重复实现。
 * v1.4 起检查项可以配给「全部业务线」或某条业务线的「全部环境」：业务线自己配过清单就只用它那一份，没配过用全部业务线那一份。
 */

/** 检查项编号：与后端的校验一致。 */
export const CHECK_CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/
export const SEVERITIES = ['P0', 'P1', 'P2', 'P3'] as const

/** 巡检任务的状态，与批次同一套。 */
export const TASK_STATUSES: { code: string; label: string; tone: 'info' | 'primary' | 'success' | 'danger' }[] = [
  { code: 'QUEUED', label: '排队中', tone: 'info' },
  { code: 'RUNNING', label: '进行中', tone: 'primary' },
  { code: 'REPORTED', label: '已出报告', tone: 'success' },
  { code: 'FAILED', label: '失败', tone: 'danger' },
  { code: 'CANCELLED', label: '已取消', tone: 'info' },
]

export const MISSING_REASONS: { code: string; label: string; description: string }[] = [
  { code: 'MISSING', label: '报告没提到', description: '应检清单里有这一项，报告的 checks 里没有它' },
  { code: 'NOT_VERIFIED', label: '结论未验证', description: '报告里查了这一项，但结论是未验证' },
]

export const taskStatusLabel = (status: string | null | undefined) =>
  TASK_STATUSES.find(item => item.code === status)?.label || (status ? String(status) : '—')
export const taskStatusTone = (status: string | null | undefined) =>
  TASK_STATUSES.find(item => item.code === status)?.tone || 'info'
export const missingReasonLabel = (reason: string | null | undefined) =>
  MISSING_REASONS.find(item => item.code === reason)?.label || (reason ? String(reason) : '—')
export const missingReasonDescription = (reason: string | null | undefined) =>
  MISSING_REASONS.find(item => item.code === reason)?.description || ''

/** 缺项的一句话：编号 标题（原因），顿号分隔；没有缺项返回空串。 */
export function missingText(missing: MissingCheck[] | null | undefined): string {
  if (!missing || missing.length === 0) return ''
  return missing.map(item => `${item.code} ${item.title}（${missingReasonLabel(item.reason)}）`).join('、')
}

/** 从已结案工单回流、还没确认的提议：停用且记了提议人。 */
export function isPendingProposal(check: Pick<PatrolRequiredCheck, 'enabled' | 'origin' | 'proposedBy'>): boolean {
  return !check.enabled && check.origin === 'INCIDENT' && !!check.proposedBy
}

export function checkStateText(check: Pick<PatrolRequiredCheck, 'enabled' | 'origin' | 'proposedBy'>): string {
  if (isPendingProposal(check)) return '待确认'
  return check.enabled ? '启用' : '停用'
}

export function checkSourceText(check: Pick<PatrolRequiredCheck, 'origin' | 'sourceTicketId' | 'proposedBy'>): string {
  // 已关闭的工单在关闭时回流，已上线的工单在上线后的复查通过时回流：两种都叫结案
  if (check.origin === 'INCIDENT') return `工单 #${check.sourceTicketId ?? '—'} 结案后回流，${check.proposedBy || '—'} 提议`
  return '手工维护'
}

export function emptyCheckForm(businessLineCode = '', environmentCode = ''): PatrolCheckPayload {
  return {
    businessLineCode,
    environmentCode,
    checkCode: '',
    category: '',
    title: '',
    params: '',
    evidenceRequirement: '',
    defaultSeverity: 'P1',
    enabled: true,
    sortOrder: 0,
    remark: '',
  }
}

export function checkToForm(check: PatrolRequiredCheck): PatrolCheckPayload {
  return {
    businessLineCode: check.businessLineCode,
    environmentCode: check.environmentCode,
    checkCode: check.checkCode,
    category: check.category,
    title: check.title,
    params: check.paramsJson || '',
    evidenceRequirement: check.evidenceRequirement || '',
    defaultSeverity: check.defaultSeverity,
    enabled: check.enabled,
    sortOrder: check.sortOrder,
    remark: check.remark || '',
  }
}

/** 检查参数：留空表示没有；填了须是 JSON 对象。返回第一条错误文案，通过时返回空串。 */
export function validateParams(text: string): string {
  if (!text.trim()) return ''
  const hint = '检查参数须是 JSON 对象，例如 {"window":"1h"}'
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return hint
  }
  if (typeof parsed !== 'object' || parsed == null || Array.isArray(parsed)) return hint
  return ''
}

/**
 * 应检清单表单校验：业务线可以选「全部业务线」，环境可以选「全部环境」；全部业务线的检查项不绑定某一条业务线支持的环境。
 * 业务线与环境都没改时不要求业务线仍启用、环境仍在它支持的范围里：这条业务线后来停用或改过环境，检查项的内容与编号照常能改（后端同样的口径）。
 * 返回第一条错误文案，通过时返回空串。
 */
export function validateCheckForm(
  form: PatrolCheckPayload,
  options: { lines: { code: string; environments: string[] }[]; checks: PatrolRequiredCheck[]; editingId: number | null },
): string {
  if (!form.businessLineCode) return '请选择业务线'
  const editing = options.checks.find(check => check.id === options.editingId)
  const code = form.checkCode.trim().toUpperCase()
  // 业务线与环境都没改：不要求业务线仍启用、环境仍在它支持的范围里（后端同样的口径）；编号怎么改都与范围无关
  const scopeUnchanged = form.businessLineCode === editing?.businessLineCode && form.environmentCode === editing?.environmentCode
  const everyLine = form.businessLineCode === ALL_BUSINESS_LINES
  const line = everyLine ? undefined : options.lines.find(item => item.code === form.businessLineCode)
  if (!everyLine && !line && !scopeUnchanged) return '该业务线不存在或未启用'
  if (line && !scopeUnchanged && form.environmentCode && line.environments.length > 0 && !line.environments.includes(form.environmentCode)) {
    return '环境不在这条业务线支持的范围里'
  }
  if (!CHECK_CODE_PATTERN.test(code)) return '检查项编号须是 1 到 64 位的大写字母、数字或下划线，并以字母开头'
  const duplicated = options.checks.some(check =>
    check.id !== options.editingId
    && check.businessLineCode === form.businessLineCode
    && check.environmentCode === form.environmentCode
    && check.checkCode === code)
  if (duplicated) return `${scopeLabel(form.businessLineCode)}在${environmentLabel(form.environmentCode)}下已有这个检查项`
  if (!form.category.trim()) return '请填写检查类别'
  if (form.category.trim().length > 64) return '检查类别不能超过 64 个字符'
  if (!form.title.trim()) return '请填写检查内容'
  if (form.title.trim().length > 200) return '检查内容不能超过 200 个字符'
  const paramsError = validateParams(form.params)
  if (paramsError) return paramsError
  if ((form.evidenceRequirement || '').trim().length > 500) return '证据要求不能超过 500 个字符'
  if (!SEVERITIES.includes(form.defaultSeverity as (typeof SEVERITIES)[number])) return '默认级别只能是 P0 至 P3'
  if (form.sortOrder != null && (!Number.isInteger(form.sortOrder) || form.sortOrder < 0 || form.sortOrder > 9999)) {
    return '排序须是 0 到 9999 的整数'
  }
  if ((form.remark || '').length > 500) return '备注不能超过 500 个字符'
  return ''
}

/** 任务是否超时：过了截止时间还没交报告，或交了报告但缺项一直没补。只用于列表提示，口径与后端一致。 */
export function isOverdue(task: Pick<PatrolTask, 'status' | 'dueAt' | 'missing'>, now = Date.now()): boolean {
  if (!task.dueAt) return false
  const due = Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(task.dueAt) ? task.dueAt : `${task.dueAt}Z`)
  if (Number.isNaN(due) || due >= now) return false
  if (task.status === 'REPORTED') return !!task.missing && task.missing.length > 0
  return task.status === 'QUEUED' || task.status === 'RUNNING'
}

/** 一条业务线的对账里最需要人注意的程度。 */
export type ReconcileTone = 'danger' | 'warning' | 'success'

export function reconcileTone(line: LineReconcile): ReconcileTone {
  // 已交报告但有缺项的任务同时出现在两个列表里，只有没交报告的超时、失败和事件积压才算紧急
  if (line.backlog || line.failedOrOverdue.some(task => task.status !== 'REPORTED')) return 'danger'
  if (line.missing.length > 0 || line.failedOrOverdue.length > 0) return 'warning'
  return 'success'
}

/** 对账事实的一行摘要。 */
export function reconcileSummary(line: LineReconcile): string {
  const parts = [
    `应交检查 ${line.requiredChecks.length} 项`,
    `定时 ${line.scheduledTasks} 次`,
    `已交报告 ${line.reportedTasks} 次`,
    `缺项 ${line.missing.length} 次`,
    `失败或超时 ${line.failedOrOverdue.length} 次`,
    `未结束事件 ${line.activeIncidents}（待派 ${line.pendingIncidents}）`,
    `未结束批次 ${line.unfinishedBatches}`,
    `未关闭工单 ${line.openTickets}`,
  ]
  if (line.backlog) parts.push('事件积压已超过阈值')
  return parts.join('；')
}

/** 对账里一条任务的说明：为什么列在这里。 */
export function briefText(task: TaskBrief): string {
  const head = `${triggerTypeLabel(task.triggerType)}，状态 ${taskStatusLabel(task.status)}`
  if (task.status === 'REPORTED') return `${head}，缺项 ${missingText(task.missing) || '—'}`
  const due = formatUtc(task.dueAt)
  return due ? `${head}，截止 ${due}` : head
}

export const RECONCILE_TONE_TEXT: Record<ReconcileTone, string> = { danger: '需要处理', warning: '有缺项', success: '正常' }

/** 一条业务线在对账里要列出的任务：失败或超时的与缺项的合并去重（已交报告但有缺项的任务两边都在）。 */
export function reconcileTasks(line: LineReconcile): TaskBrief[] {
  const seen = new Set<number>()
  return [...line.failedOrOverdue, ...line.missing].filter(task => !seen.has(task.id) && !!seen.add(task.id))
}

/** 对账里一条任务的回报情况：即时派发的任务有自己的回报机制，不在这里回报。 */
export function briefReportText(task: Pick<TaskBrief, 'exceptionReportedAt' | 'triggerType'>): string {
  if (task.exceptionReportedAt) return `已回报 ${formatUtc(task.exceptionReportedAt)}`
  return task.triggerType === 'MANUAL' ? '不另回报' : '未回报'
}
