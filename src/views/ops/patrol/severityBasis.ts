import type { IterationTicket } from '@/types/iteration-ticket'
import type { PatrolItem, PatrolLevel, SeverityBasis, TicketSeverity } from '@/types/patrol-assessment'
import type { SignalIncident } from '@/types/signal'
import { ticketAnalysisText } from '../../intake/ticketAnalysisText'
import { productionRules } from './productionSeverity'

export interface LevelHint {
  severity?: PatrolLevel
  basis?: SeverityBasis
  ticketId?: number
  note?: string
  summary?: string
}

export const ruleNames: Record<string, string> = {
  ...Object.fromEntries(productionRules.map(rule => [rule.id, rule.title])),
  A01: '实际业务影响', F01: '已核实的重大事故', F02: '已核实的强制事实',
  T01: '最晚处置时间与潜在影响', M01: '未来 30 天风险', I01: '纯改进', V2: '沿用已核实的旧版建议',
}

/** 保留后端的原始判级事实，只补足证据引用、耗时的含义。 */
export function explainHit(rule: string, basis: string): string {
  if (rule === 'F01' || rule === 'F02') return basis.replace(' / ', '，证据编号 ')
  if (rule === 'A01') return basis.replace(/^实际影响 (.+)$/, '已造成$1影响')
  if (rule === 'T01') {
    return basis.replace(/扣除 (\d+) \+ (\d+) \+ (\d+) 分钟/, '扣除处置 $1 分钟、验证 $2 分钟和缓冲 $3 分钟')
  }
  return basis
}

function ticketHint(ticket: Pick<TicketSeverity, 'severity' | 'sourceType' | 'initialSeverity' | 'assessmentId' | 'problemSummary' | 'severityBasis'>): LevelHint {
  const { severity, sourceType, initialSeverity, assessmentId, severityBasis } = ticket
  if (assessmentId) return { severity, basis: severityBasis?.severity === severity ? severityBasis : undefined }
  if (sourceType === 'MANUAL') return { severity, note: '手工工单，级别由人工指定。' }
  if (sourceType === 'AGENT_CHAT') return { severity, note: '会话工单，级别由会话建单或后续编辑指定。' }
  if (sourceType !== 'AGENT_PATROL') return { severity }
  if (initialSeverity && initialSeverity !== severity) {
    return { severity, note: `巡检报告初定 ${initialSeverity}，后调整为 ${severity}。没有保存此次调整的规则明细。` }
  }
  const text = ticketAnalysisText(ticket.problemSummary).replace(/\s+/g, ' ')
  return {
    severity, note: '沿用巡检报告的级别，未保存自动判级规则。',
    summary: text && text.length >= 180 ? text.slice(0, 179) + '…' : text,
  }
}

export function workOrderHint(ticket: IterationTicket, row?: TicketSeverity | PatrolItem): LevelHint {
  const assessmentId = ticket.sla?.assessmentId
  const agrees = row && ('sourceType' in row
    ? row.id === ticket.id && row.assessmentId === assessmentId && row.severity === ticket.severity
    : row.ticketId === ticket.id && row.id === assessmentId && row.currentSeverity === ticket.severity)
  return ticketHint({
    severity: ticket.severity, sourceType: ticket.sourceType, problemSummary: ticket.problemSummary,
    assessmentId, initialSeverity: ticket.sla?.initialSeverity, severityBasis: agrees ? row.severityBasis : undefined,
  })
}

export function signalHint(signal: SignalIncident, item?: PatrolItem, ticket?: TicketSeverity): LevelHint {
  const current = item?.incidentId === signal.id ? item : undefined
  if (current?.currentSeverity) return { severity: current.currentSeverity, basis: current.severityBasis }
  if (ticket && signal.relatedTicketId === ticket.id && signal.fingerprint === ticket.signature
      && signal.businessLineCode === ticket.businessLineCode && signal.environmentCode === ticket.environmentCode) {
    return { ...ticketHint(ticket), ticketId: ticket.id }
  }
  if (current?.alertSeverity) return { note: `预警为 ${current.alertSeverity}，本轮尚未确认级别。` }
  return { note: current?.handlingStatus === 'OBSERVED' ? '本轮为正常观察，无需定级。' : '本轮暂无可见的确认级别。' }
}
