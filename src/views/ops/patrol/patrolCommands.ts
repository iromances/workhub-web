import type { PatrolAction, PatrolDetail, PatrolRisk } from '@/types/patrol-assessment'
import { isoTime, splitEvidence, TRIGGERS } from './patrolAssessment'

export type FormValues = Record<string, string>
export interface FormField {
  key: string
  label: string
  type: 'text' | 'textarea' | 'time' | 'select'
  max?: number
  choices?: Record<string, string>
  optional?: boolean
  hint?: string
}

const text = (key: string, label: string, max = 500, hint?: string, optional = false): FormField =>
  ({ key, label, type: max > 128 ? 'textarea' : 'text', max, hint, optional })
const time = (key: string, label: string): FormField => ({ key, label, type: 'time' })
const select = (key: string, label: string, choices: Record<string, string>): FormField => ({ key, label, type: 'select', choices })
const reason = text('reason', '操作理由')
const evidence = text('evidence', '依据或变更记录', 1000)
const refs = text('evidenceRefs', '证据编号', 4000, '同一发现的证据键，用逗号分隔')
const owner = text('owner', '责任人账号', 64, '有对应范围权限的用户账号')
const update = time('nextUpdateAt', '预计更新时间')

export const CONFIRM_ACTIONS = new Set<PatrolAction>([
  'VERIFY', 'CONTROL', 'CONVERT', 'FOLLOW_UP', 'APPROVE_DOWNGRADE', 'APPROVE_SYSTEM', 'APPROVE_BUSINESS', 'REJECT_CHANGE',
  'RECHECK', 'RETRY_RECHECK', 'REVIEW', 'RETURN', 'CONFIRM', 'TERMINATE', 'REOPEN', 'NEW_ROUND', 'RESTORE_ROUND', 'CONFIRM_DELIVERY',
])

export function fieldsFor(action: PatrolAction, detail: PatrolDetail, values: FormValues): FormField[] {
  const a = detail.assessment
  switch (action) {
    case 'VERIFY': return [
      ...(a.restrictedKey ? [text('businessLineCode', '业务线编码', 32), text('environmentCode', '环境编码', 64),
        text('signature', '问题签名', 200)] : []),
      time('observedAt', '实际观测时间'),
      text('sourceRunId', '补充报告轮次', 36, '沿用现有证据时留空', true),
      text('sourceFindingKey', '补充发现编号', 128, '与补充报告轮次同时填写', true), reason,
    ]
    case 'FOLLOW_UP': return [text('reason', '新增开发工作', 500, '说明原交付仍未解决的问题及下一步开发内容')]
    case 'ACK': return [text('nextAction', '下一步'), update]
    case 'START':
    case 'PROGRESS': return [text('progress', '进展及下一步', 1000), update]
    case 'ASSIGN':
    case 'RETURN': return [owner, reason]
    case 'CONTROL': return [evidence, text('remainingRisk', '剩余风险'), time('until', '措施有效至'),
      text('expiryAlert', '失效预警方式'), text('permanentOwner', '整改负责人账号', 64), time('permanentDueAt', '永久整改期限')]
    case 'SCHEDULE': return [text('iteration', '迭代', 100), owner, time('acceptanceAt', '计划验收时间')]
    case 'REQUEST_DOWNGRADE': return [select('severity', '申请级别', Object.fromEntries(
      ['P1', 'P2', 'P3'].filter(s => a.currentSeverity && s > a.currentSeverity).map(s => [s, s]))), refs, reason]
    case 'REQUEST_EXTENSION': return [select('targetType', '延期目标', {
      ...(a.timing.fixDueAt ? { FIX: '永久整改' } : {}), ...(a.timing.submitDueAt ? { SUBMIT: '提交复查' } : {}),
    }), time('targetDate', '申请截止时间'), refs, reason]
    case 'APPROVE_DOWNGRADE': return [refs, reason]
    case 'RECHECK': return [
      select('triggerPoint', '复查类型', a.ticketId ? TRIGGERS : { DIRECT: TRIGGERS.DIRECT! }),
      ...(values.triggerPoint === 'PENDING_RELEASE' ? [text('testEnvironment', '工单测试环境', 64)] : []),
      text('fixVersion', '整改版本', 100), evidence, text('acceptanceCriteria', '验收标准', 1000),
    ]
    case 'REVIEW': return [evidence, text('businessMetrics', '业务指标'),
      ...(a.domain === 'ACCOUNTING' || a.trustedFacts?.some(f => ['FUND_LOSS', 'ACCOUNTING_ERROR', 'REPEATED_DEBIT_ONGOING'].includes(f))
        ? [text('reconciliation', '对账记录')] : []),
      ...(a.trustedFacts?.includes('RECOVERY_POINT_EXCEEDED') ? [text('restoreTest', '隔离恢复验证')] : []),
    ]
    case 'TERMINATE': return [select('terminationType', '终止类型', { FALSE_POSITIVE: '误报', DUPLICATE: '重复', CANCELLED: '取消' }),
      ...(values.terminationType === 'DUPLICATE' ? [text('duplicateId', '重复处置编号', 18)] : []), reason]
    case 'CONFIRM_DELIVERY': return [
      select('deliveryId', '待核对回执', Object.fromEntries(detail.deliveries.filter(d => ['UNKNOWN', 'FAILED'].includes(d.status))
        .map(d => [d.id, '#' + d.id + ' · ' + d.channel + ' · ' + d.target]))),
      select('received', '实际结果', { true: '确认已送达', false: '确认未送达，重新排队' }), reason,
    ]
    case 'POSTMORTEM': return [text('evidence', '复盘记录', 1000)]
    default: return [reason]
  }
}

/** 只收当前动作可见字段。重试时由调用者保留同一请求编号。 */
export function buildCommand(action: PatrolAction, detail: PatrolDetail, values: FormValues, requestId: string, risk?: PatrolRisk) {
  if (!detail.allowedActions.includes(action)) throw new Error('处置已变化，请刷新后重试')
  const payload: Record<string, unknown> = { action, expectedVersion: detail.assessment.version, requestId }
  for (const field of fieldsFor(action, detail, values)) {
    const value = values[field.key]?.trim()
    if (!value && field.optional) continue
    if (!value) throw new Error('请填写' + field.label)
    if (field.choices && !Object.hasOwn(field.choices, value)) throw new Error('请选择有效的' + field.label)
    if (field.type === 'time') payload[field.key] = isoTime(value)
    else if (field.key === 'received') payload.received = value === 'true'
    else if (field.key === 'deliveryId' || field.key === 'duplicateId') {
      if (!Number.isSafeInteger(Number(value)) || Number(value) < 1) throw new Error('编号不正确')
      payload[field.key] = Number(value)
    } else if (field.key === 'evidenceRefs') payload.evidenceRefs = splitEvidence(value)
    else payload[field.key] = value
  }
  if (action === 'VERIFY') {
    if (!risk?.evidenceKeys.length) throw new Error('请填写可回查的证据编号')
    if (!!payload.sourceRunId !== !!payload.sourceFindingKey) throw new Error('请同时填写补充报告轮次和发现编号')
    payload.risk = risk
    payload.evidenceRefs = risk.evidenceKeys
  }
  return payload
}
