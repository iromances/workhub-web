import type { IterationTicket, TicketRecheck, TicketRecheckView } from '@/types/iteration-ticket'

/**
 * 工单复查的展示逻辑（REQ-8537152e）：把每一轮复查的状态、结论与能否再次发起翻译成页面文案。
 * 复查什么时候起、结论怎么判、未解决通知谁都在后端，这里不重复实现。
 */

/** 后端时间为 UTC 且不带时区标记。 */
function toMillis(value: string): number {
  const normalized = /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`
  const time = Date.parse(normalized)
  return Number.isNaN(time) ? Number.NaN : time
}

function localDateText(value: string): string {
  const time = toMillis(value)
  return Number.isNaN(time) ? value : new Date(time).toLocaleString('zh-CN', { hour12: false })
}

export const RECHECK_STATUSES: { code: string; label: string; tone: 'info' | 'primary' | 'success' | 'warning' | 'danger' }[] = [
  { code: 'QUEUED', label: '排队中', tone: 'info' },
  { code: 'RUNNING', label: '复查中', tone: 'primary' },
  { code: 'RESOLVED', label: '复查通过', tone: 'success' },
  { code: 'UNRESOLVED', label: '未解决', tone: 'danger' },
  { code: 'FAILED', label: '没有完成', tone: 'warning' },
]

const TRIGGER_LABELS: Record<string, string> = { PENDING_RELEASE: '待上线', RELEASED: '已上线' }

export const recheckStatusLabel = (status: string | null | undefined) =>
  RECHECK_STATUSES.find(item => item.code === status)?.label || (status ? String(status) : '—')
export const recheckStatusTone = (status: string | null | undefined) =>
  RECHECK_STATUSES.find(item => item.code === status)?.tone || 'info'
export const triggerLabel = (status: string | null | undefined) => TRIGGER_LABELS[status || ''] || status || '—'

/** 「复查」区块是否显示：巡检自动建的工单（带签名）才复查；已经起过复查的也显示。 */
export function showRecheckSection(ticket: IterationTicket | null | undefined, view: TicketRecheckView | null): boolean {
  if (view && view.count > 0) return true
  return !!ticket && !!ticket.signature
}

/** 复查情况的一句话。 */
export function recheckSummary(view: TicketRecheckView | null | undefined): string {
  if (!view) return '尚未读取'
  if (view.count === 0) return '还没有起过复查：进入待上线、已上线时自动各起一轮'
  const passed = view.items.filter(item => item.status === 'RESOLVED').length
  return `已起 ${view.count} 轮，通过 ${passed} 轮${view.passedAt ? `，最近通过 ${localDateText(view.passedAt)}` : ''}`
}

/** 这一轮的结论或没有完成的原因。 */
export function recheckResult(item: TicketRecheck): string {
  if (item.summary) return item.summary
  if (item.failureReason) return `没有完成：${item.failureReason}`
  return item.status === 'QUEUED' || item.status === 'RUNNING' ? '复查进行中，结论出来后写回这里' : '—'
}

/** 能否再发起一轮：工单在触发点上；这个触发点还没有起过复查，或上一回没起来（没有绑上轮次）。 */
export function canTriggerRecheck(ticket: IterationTicket | null | undefined, view: TicketRecheckView | null, canOperate: boolean): boolean {
  if (!canOperate || !ticket || !ticket.signature || ticket.sla?.assessmentId) return false
  if (ticket.status !== 'PENDING_RELEASE' && ticket.status !== 'RELEASED') return false
  const existing = view?.items.find(item => item.triggerStatus === ticket.status)
  return !existing || (existing.status === 'FAILED' && !existing.runId)
}

/** 能否把工单的签名沉淀为应检项：已结案（已上线或已关闭）的巡检工单，还没有起草过。 */
export function canProposeCheck(ticket: IterationTicket | null | undefined, view: TicketRecheckView | null, canCreateCheck: boolean): boolean {
  if (!canCreateCheck || !ticket || !ticket.signature || ticket.sla?.assessmentId) return false
  if (ticket.status !== 'RELEASED' && ticket.status !== 'CLOSED') return false
  return !view?.backflowProposed
}
