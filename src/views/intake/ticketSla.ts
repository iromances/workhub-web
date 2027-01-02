import type { IterationTicket, IterationTicketOptions, IterationTicketSeverity, IterationTicketSla } from '@/types/iteration-ticket'

/**
 * 工单时限的展示逻辑（REQ-8537152e）：把后端给出的确认、到期与升级记录翻译成状态标签和剩余时间。
 * 是否超时、是否升级由后端看门狗判定；这里只为展示按当前时间算一次剩余时间。
 */

export type SlaState = 'none' | 'pending' | 'acknowledged' | 'respondOverdue' | 'resolveOverdue'

export interface SlaView {
  state: SlaState
  label: string
  tagType: 'success' | 'info' | 'warning' | 'danger'
}

/** 后端时间为 UTC 且不带时区标记。 */
function toMillis(value: string): number {
  const normalized = /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`
  const time = Date.parse(normalized)
  return Number.isNaN(time) ? Number.NaN : time
}

export function slaState(ticket: Pick<IterationTicket, 'status' | 'sla'>, now = Date.now()): SlaView {
  const sla = ticket.sla
  if (ticket.status === 'CLOSED') return { state: 'none', label: '已关闭', tagType: 'info' }
  if (!sla || (!sla.respondDueAt && !sla.resolveDueAt)) return { state: 'none', label: '未设计划时限', tagType: 'info' }
  const resolveDue = sla.resolveDueAt ? toMillis(sla.resolveDueAt) : Number.NaN
  if (sla.resolveDueAt && !Number.isNaN(resolveDue) && resolveDue <= now) {
    return { state: 'resolveOverdue', label: '已超过解决时限', tagType: 'danger' }
  }
  const respondDue = sla.respondDueAt ? toMillis(sla.respondDueAt) : Number.NaN
  if (!sla.acknowledgedAt && sla.respondDueAt && !Number.isNaN(respondDue) && respondDue <= now) {
    return { state: 'respondOverdue', label: '已超过响应时限，仍未确认', tagType: 'danger' }
  }
  if (sla.acknowledgedAt) return { state: 'acknowledged', label: '已确认', tagType: 'success' }
  return { state: 'pending', label: '待确认', tagType: sla.respondDueAt ? 'warning' : 'info' }
}

/** 升级记录文案：没有升级时返回空串。 */
export function escalationText(sla: IterationTicketSla | null | undefined, source?: IterationTicket['sourceType']): string {
  if (!sla || !sla.escalationLevel) return ''
  const patrol = source === 'AGENT_PATROL' || sla.assessmentId != null
  const resolve = sla.escalationLevel >= 2
  const target = patrol
    ? (resolve ? '已记录解决超时升级' : '已记录响应超时升级')
    : (resolve ? '已升级到平台负责人' : '已升级到备值班与业务负责人')
  return sla.lastEscalatedAt ? `${target}（${localDateText(sla.lastEscalatedAt)}）` : target
}

function localDateText(value: string): string {
  const time = toMillis(value)
  return Number.isNaN(time) ? value : new Date(time).toLocaleString('zh-CN', { hour12: false })
}

/** 到期时间的剩余量：未到期写「剩 …」，已到期写「已超 …」。 */
export function remainingText(dueAt: string | null | undefined, now = Date.now()): string {
  if (!dueAt) return '—'
  const due = toMillis(dueAt)
  if (Number.isNaN(due)) return dueAt
  const minutes = Math.round(Math.abs(due - now) / 60000)
  const text = durationText(minutes)
  return due > now ? `剩 ${text}` : `已超 ${text}`
}

function durationText(minutes: number): string {
  if (minutes < 1) return '不足 1 分钟'
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const rest = minutes % 60
  if (days > 0) return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`
  if (hours > 0) return rest > 0 ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`
  return `${rest} 分钟`
}

/** 能否点「确认」：未关闭且还没确认过。确认不是状态流转，已关闭的工单不需要确认。 */
export function canAcknowledge(ticket: Pick<IterationTicket, 'status' | 'sla'> | null | undefined): boolean {
  return !!ticket && !ticket.sla?.assessmentId && ticket.status !== 'CLOSED' && !ticket.sla?.acknowledgedAt
}

export function firstSeenSourceLabel(source: IterationTicketSla['firstSeenSource']): string {
  if (source === 'SIGNAL') return '信号'
  if (source === 'REPORT') return '报告'
  if (source === 'CREATED_AT') return '按建单时间估算'
  return '来源未知'
}

export function severityHistory(sla: IterationTicketSla): string {
  if (!sla.initialSeverity && !sla.peakSeverity) return ''
  const initial = sla.initialSeverity ? '初始 ' + sla.initialSeverity : '初始未知'
  const label = sla.initialSeverity ? '历史最高' : '切换后最高'
  return initial + (sla.peakSeverity ? '，' + label + ' ' + sla.peakSeverity : '')
}

export function canWriteP3(lines: IterationTicketOptions['businessLines'], line?: string, env?: string): boolean {
  return !!lines.find(item => item.code === line)?.p3Environments?.includes(env?.trim().toUpperCase() || '')
}

export function editableSeverities(ticket: Pick<IterationTicket, 'severity' | 'sourceType' | 'signature' | 'businessLineCode' | 'environmentCode'> & { sla?: IterationTicketSla }, p3 = false): IterationTicketSeverity[] {
  if (ticket.sla?.assessmentId) return [ticket.severity]
  const levels: IterationTicketSeverity[] = ['P0', 'P1', 'P2']
  if (p3 || ticket.severity === 'P3') levels.push('P3')
  const tracked = ticket.sourceType === 'AGENT_PATROL' && ticket.signature?.trim()
    && ticket.businessLineCode?.trim() && ticket.environmentCode?.trim()
  return tracked ? levels.slice(0, levels.indexOf(ticket.severity) + 1) : levels
}

/** 没有配置时限的巡检单仍要显示首见和级别历史。 */
export function showSlaSection(ticket: Pick<IterationTicket, 'status' | 'sla'> | null | undefined): boolean {
  const sla = ticket?.sla
  if (!sla) return false
  return !!(sla.firstSeenAt || sla.initialSeverity || sla.peakSeverity || sla.respondDueAt || sla.resolveDueAt || sla.acknowledgedAt || sla.escalationLevel || sla.closedAt)
}
