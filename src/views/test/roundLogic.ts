/** 测试轮次页的纯逻辑（REQ-e28a2785）：文案、能不能操作、通过率。不依赖任何运行时库。 */
import type { TestExecuteStatus, TestRoundCase, TestRoundReport, TestRoundResult } from '@/types/testRound'

export const ROUND_TYPE_LABELS: Record<string, string> = {
  SMOKE: '冒烟',
  FUNCTION: '功能',
  REGRESSION: '回归',
}

export const ROUND_STATUS_LABELS: Record<string, string> = {
  OPEN: '进行中',
  CLOSED: '已关闭',
}

export const RESULT_LABELS: Record<string, string> = {
  PENDING: '待执行',
  PASS: '通过',
  FAIL: '失败',
  BLOCKED: '阻塞',
  SKIPPED: '跳过',
  ERROR: '执行出错',
}

/** 人工能选的结果。执行出错也可以人工选：环境坏了、缺数据做不了。 */
export const RESULT_OPTIONS: TestRoundResult[] = ['PASS', 'FAIL', 'BLOCKED', 'SKIPPED', 'ERROR']

export const RESULT_SOURCE_LABELS: Record<string, string> = {
  HUMAN: '人工记录',
  AGENT: '员工回写',
}

export const EXECUTE_STATUS_LABELS: Record<string, string> = {
  RUNNING: '执行中',
  COMPLETED: '已完成',
  FAILED: '异常结束',
  CANCELLED: '已取消',
}

export const MAX_EVIDENCE = 6
export const MAX_EVIDENCE_MB = 20

export function resultTagType(result: string): 'success' | 'danger' | 'warning' | 'info' {
  if (result === 'PASS') return 'success'
  if (result === 'FAIL') return 'danger'
  if (result === 'BLOCKED' || result === 'ERROR') return 'warning'
  return 'info'
}

/** 通过率 = 通过 ÷（通过 + 失败）。执行出错、阻塞、跳过、未执行都不进分母；分母为 0 时是 null。 */
export function passRate(pass: number, fail: number): number | null {
  const denominator = pass + fail
  return denominator > 0 ? Math.round((pass / denominator) * 1000) / 10 : null
}

export function passRateText(pass: number, fail: number): string {
  const rate = passRate(pass, fail)
  return rate === null ? '—' : `${rate}%`
}

/** 轮次关了就不能再改；进行中的轮次要「轮次操作」权限。 */
export function canSetResult(roundStatus: string, hasPermission: boolean): boolean {
  return roundStatus === 'OPEN' && hasPermission
}

/** 只有失败或阻塞的用例能提缺陷；同一条只能提一张；执行出错不算失败、没有这个按钮。 */
export function canReportDefect(row: Pick<TestRoundCase, 'result' | 'ticketId'>, roundStatus: string, hasPermission: boolean): boolean {
  return hasPermission && roundStatus === 'OPEN' && (row.result === 'FAIL' || row.result === 'BLOCKED') && row.ticketId === null
}

export function isExecuteTerminal(status: TestExecuteStatus | null): boolean {
  return status !== 'RUNNING'
}

export function executeProgressText(progress: { executeStatus: TestExecuteStatus | null; reportedCount: number; pendingCount: number; summary: string | null }): string {
  if (progress.executeStatus === null) return '还没启动过'
  if (progress.executeStatus === 'RUNNING') return `执行中：已回写 ${progress.reportedCount} 条，还有 ${progress.pendingCount} 条没回写`
  return `${EXECUTE_STATUS_LABELS[progress.executeStatus] ?? progress.executeStatus}：已回写 ${progress.reportedCount} 条${progress.summary ? `，${progress.summary}` : ''}`
}

/** 勾选截图时的前端校验，返回给用户看的错误；没有错误返回 null。 */
export function validateEvidence(file: File, currentCount: number): string | null {
  if (currentCount >= MAX_EVIDENCE) return `一条用例最多 ${MAX_EVIDENCE} 张截图`
  if (file.size > MAX_EVIDENCE_MB * 1024 * 1024) return `单张截图不超过 ${MAX_EVIDENCE_MB}MB`
  if (!file.type.startsWith('image/')) return '只支持图片'
  return null
}

export function countResults(rows: Pick<TestRoundCase, 'result'>[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const key of Object.keys(RESULT_LABELS)) counts[key] = 0
  for (const row of rows) counts[row.result] = (counts[row.result] ?? 0) + 1
  return counts
}

/** 报告下面那段总结，和后端 report_json 里的 summary 是同一个口径。 */
export function reportSummaryText(report: TestRoundReport): string {
  const rate = report.passRate === null ? '没有可计算的通过率' : `通过率 ${report.passRate}%`
  const extras: string[] = []
  if (report.error) extras.push(`执行出错 ${report.error} 条`)
  if (report.blocked) extras.push(`阻塞 ${report.blocked} 条`)
  if (report.notRun) extras.push(`未执行 ${report.notRun} 条`)
  const tickets = report.tickets.total ? `；提出缺陷 ${report.tickets.total} 张，其中 ${report.tickets.open} 张未关闭` : ''
  return `共 ${report.total} 条用例：通过 ${report.pass}、失败 ${report.fail}，${rate}${extras.length ? `（${extras.join('、')}）` : ''}${tickets}。`
}

/** 门禁预检给测试负责人看的一句话。 */
export function gateText(gate: { allowed: boolean; waiverAllowed: boolean; reasons: string[]; blockingTickets: string[]; roundCount?: number }): string {
  if (gate.allowed) return gate.roundCount ? '可以点「测试通过」' : '还没建过测试轮次，「测试通过」不受限制'
  const who = gate.blockingTickets.length ? `（${gate.blockingTickets.join('、')}）` : ''
  const reason = gate.reasons.length ? gate.reasons.join('；') : '有条件没满足'
  return gate.waiverAllowed ? `${reason}${who}。填理由（至少 5 个字）可以通过` : `${reason}${who}`
}

/** 门禁的三种结果：照常提交、带理由提交、这次不提交。 */
export type TestWaiver = { kind: 'ALLOWED' } | { kind: 'WAIVED'; reason: string } | { kind: 'STOPPED' }

/** 能过就过；被拦且能填理由的交给页面去问；被拦且不能放行的直接停。 */
export function decideGate(gate: { allowed: boolean; waiverAllowed: boolean }): 'ALLOWED' | 'ASK_WAIVER' | 'STOPPED' {
  if (gate.allowed) return 'ALLOWED'
  return gate.waiverAllowed ? 'ASK_WAIVER' : 'STOPPED'
}

/** 放行理由至少 5 个字。返回给用户看的错误，没有错误返回空串。 */
export function waiverReasonError(reason: string): string {
  return reason.trim().length >= 5 ? '' : '理由至少 5 个字'
}

/** 把报告写成一份 Markdown，下载用。和页面上的报告是同一份内容。 */
export function buildReportMarkdown(report: TestRoundReport): string {
  const lines = [
    `# ${report.roundNo} ${report.title} · 测试报告`,
    '',
    `- 类型：${ROUND_TYPE_LABELS[report.roundType] ?? report.roundType}`,
    `- 环境：${report.environmentCode || '未指定'}`,
    `- 起止：${report.startedAt || '—'} 至 ${report.closedAt || '—'}`,
    '',
    reportSummaryText(report),
    '',
    '| 用例 | 通过 | 失败 | 阻塞 | 跳过 | 执行出错 | 未执行 | 通过率 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    `| ${report.total} | ${report.pass} | ${report.fail} | ${report.blocked} | ${report.skipped} | ${report.error} | ${report.notRun} | ${passRateText(report.pass, report.fail)} |`,
    '',
  ]
  if (report.failures.length) {
    lines.push('## 失败明细', '')
    for (const item of report.failures) lines.push(`- ${item.caseNo} ${item.title}${item.remark ? `：${item.remark}` : ''}`)
    lines.push('')
  }
  if (report.errors.length) {
    lines.push('## 执行出错明细（不算失败，交回人工处理）', '')
    for (const item of report.errors) lines.push(`- ${item.caseNo} ${item.title}${item.reason ? `：${item.reason}` : ''}`)
    lines.push('')
  }
  if (report.tickets.total) {
    lines.push('## 缺陷', '', `共提出 ${report.tickets.total} 张，未关闭 ${report.tickets.open} 张。`, '')
  }
  return lines.join('\n')
}
