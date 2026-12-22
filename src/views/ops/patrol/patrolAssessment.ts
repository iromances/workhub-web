import type { PatrolAction, PatrolDetail, PatrolItem, PatrolTiming } from '@/types/patrol-assessment'

export const NATURES: Record<string, string> = { FAULT: '故障', RISK: '隐患', IMPROVEMENT: '改进' }
export const STATUSES: Record<string, string> = {
  NEEDS_VERIFICATION: '需要核实', UNVERIFIED: '待核实', RECURRENCE: '复发待核实', AWAITING_ACK: '待接手',
  IMPROVEMENT: '改进待排期', PROCESSING: '处理中', CONTROLLED: '已受控', SCHEDULED: '已排期',
  RECHECKING: '待复查', AWAITING_CONFIRMATION: '待确认', CLOSED: '已结案', OBSERVED: '正常观察', TERMINATED: '已终止',
}
export const MODES: Record<string, string> = { OFF: '自动分级未启用', SHADOW: '影子比对', LIVE: '分级已启用', PAUSED: '自动处理已暂停' }
export const ACTIONS: Record<PatrolAction, string> = {
  ACK: '接手并填计划', VERIFY: '补证核实', ASSIGN: '转派', START: '开始处理', PROGRESS: '更新进展',
  CONTROL: '记录受控措施', SCHEDULE: '安排迭代', CONVERT: '转为工单', FOLLOW_UP: '新建后继工单', REQUEST_DOWNGRADE: '申请降级',
  APPROVE_DOWNGRADE: '批准降级', REQUEST_EXTENSION: '申请延期', APPROVE_BUSINESS: '业务方确认延期',
  APPROVE_SYSTEM: '系统方确认延期', REJECT_CHANGE: '驳回申请', RECHECK: '提交复查', RETRY_RECHECK: '重试复查',
  REVIEW: '复核验收', RETURN: '退回处理', CONFIRM: '确认结案', TERMINATE: '终止处置', REOPEN: '误关重开',
  NEW_ROUND: '确认新一轮复发', RESTORE_ROUND: '恢复原处置', CONFIRM_DELIVERY: '核对投递回执', POSTMORTEM: '补充复盘',
}
export const EVENTS: Record<string, string> = {
  ...ACTIONS, POSTMORTEM_DUE: '复盘到期提醒', SIGNAL: '收到监测信号', REPORT: '受理巡检报告', REASSESS: '到期重评', HISTORICAL: '补入历史',
  RESTORE_SIGNAL: '核实信号恢复', CONTROL_EXPIRED: '措施已到期', HANDOVER: '转人工核实',
  RECHECK_RESOLVED: '复查通过', RECHECK_FAILED: '复查执行失败', RECHECK_UNRESOLVED: '复查未通过', RECHECK_MISSING: '复查信息不足',
}
export const VERIFICATION: Record<string, string> = {
  VERIFIED: '已核实', INFERRED: '间接推断', UNVERIFIED: '未核实',
}
export const NOTICE_KINDS: Record<string, string> = {
  ALERT: '问题通报', WARNING: '待核实预警', SCOPE_REVIEW: '归属核对', UPGRADE: '风险升级', RECOVERY: '核实恢复',
  BACKUP: '转备值班', REMINDER: '处置提醒', POSTMORTEM_DUE: '复盘到期', EXPIRED: '措施失效', ASSIGNED: '责任人变更',
  RETURN: '复查退回', REOPEN: '处置重开',
}
export const RECEIPTS: Record<string, string> = {
  PENDING: '待投递', SENDING: '投递中', SENT: '已送达', RETRY: '等待重试', UNKNOWN: '待核对', FAILED: '失败', CANCELLED: '已取消',
}
export const ATTEMPTS: Record<string, string> = {
  QUEUED: '待执行', RUNNING: '执行中', FAILED: '执行失败', RESOLVED: '复查通过', UNRESOLVED: '未通过', SUPERSEDED: '已被替代',
}
export const TRIGGERS: Record<string, string> = { DIRECT: '原环境直接复查', PENDING_RELEASE: '待上线测试', RELEASED: '已上线复查' }
export const TARGETS: Record<string, string> = { CONTROL: '受控', FIX: '永久整改', SUBMIT: '提交复查', PLAN: '排期' }
export const TIMING: Partial<Record<keyof PatrolTiming, string>> = {
  respondDueAt: '接手截止', startDueAt: '最晚启动', progressDueAt: '进展更新', controlDueAt: '受控截止',
  fixDueAt: '永久整改', submitDueAt: '提交复查', planDueAt: '排期截止',
}
export const FACTS: Record<string, string> = {
  CORE_OUTAGE_NO_ALTERNATIVE: '核心业务中断且无替代', REPEATED_DEBIT_ONGOING: '大规模重复扣款持续发生',
  IRREVERSIBLE_DATA_LOSS: '不可逆数据丢失', LARGE_LEAK_ONGOING: '大规模泄漏仍在发生', FUND_LOSS: '资金损失',
  ACCOUNTING_ERROR: '已核实账务错误', SENSITIVE_LEAK: '敏感信息泄漏', REDUNDANCY_LOST: '冗余能力丧失',
  RECOVERY_POINT_EXCEEDED: '超过可恢复时间目标',
}

export function mainAction(item: Pick<PatrolItem, 'allowedActions' | 'handlingStatus' | 'needsVerification'>): PatrolAction | undefined {
  const choices: PatrolAction[] = ['ACK', 'REVIEW', 'CONFIRM', 'APPROVE_DOWNGRADE', 'APPROVE_SYSTEM', 'APPROVE_BUSINESS',
    'SCHEDULE', 'RETRY_RECHECK', 'START', 'RECHECK', 'PROGRESS', 'VERIFY', 'ASSIGN']
  if (item.needsVerification && item.handlingStatus !== 'RECURRENCE') choices.unshift('VERIFY')
  return choices.find(code => item.allowedActions.includes(code))
}

/** 只按服务端给出的截止时间显示倒计时，不计算级别或自行推断是否违约。 */
export function remaining(utc: string | undefined, now: number): string {
  if (!utc || !Number.isFinite(Date.parse(utc))) return '暂无时限'
  const diff = Date.parse(utc) - now
  const min = Math.ceil(Math.abs(diff) / 60000)
  if (min === 0) return '现在到期'
  const label = min >= 1440 ? Math.floor(min / 1440) + ' 天 ' + Math.floor((min % 1440) / 60) + ' 小时'
    : min >= 60 ? Math.floor(min / 60) + ' 小时 ' + min % 60 + ' 分' : min + ' 分钟'
  return (diff < 0 ? '已到期 ' : '剩余 ') + label
}

export function errorMessage(error: unknown, fallback: string) {
  const response = (error as { response?: { data?: { message?: string }; status?: number } })?.response
  return response?.data?.message || (response?.status === 403 ? '当前身份无权执行此操作'
    : response?.status === 404 ? '处置不存在或无权查看' : error instanceof Error ? error.message : fallback)
}

export function availableActions(detail: PatrolDetail): PatrolAction[] {
  const pendingReceipt = detail.deliveries.some(d => d.status === 'UNKNOWN' || d.status === 'FAILED')
  return detail.allowedActions.filter(key => ACTIONS[key] && (key !== 'CONFIRM_DELIVERY' || pendingReceipt))
}

export function splitEvidence(value?: string) {
  return (value || '').split(/[,\n，、]/).map(s => s.trim()).filter(Boolean)
}

export function isoTime(value: string | Date) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) throw new Error('时间格式不正确')
  return date.toISOString()
}
