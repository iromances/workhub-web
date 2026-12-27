import type {
  IterationTicket,
  IterationTicketAction,
  IterationTicketAttributionStatus,
  IterationTicketQuery,
  IterationTicketStatus,
  IterationTicketSystemOption,
  IterationTicketTransitionPayload,
} from '@/types/iteration-ticket'
import { businessLineLabel } from '../../constants/businessLine'
import { ticketAnalysisText } from './ticketAnalysisText'

export const TICKET_STATUS_META: { code: IterationTicketStatus; label: string; tagType: 'info' | 'primary' | 'warning' | 'success' | 'danger' }[] = [
  { code: 'PENDING_DEV', label: '待开发', tagType: 'info' },
  { code: 'DEVELOPING', label: '开发中', tagType: 'primary' },
  { code: 'DEVELOPMENT_COMPLETED', label: '开发完成', tagType: 'primary' },
  { code: 'TESTING', label: '测试中', tagType: 'warning' },
  { code: 'PENDING_ACCEPTANCE', label: '待验收', tagType: 'warning' },
  { code: 'PENDING_RELEASE', label: '待上线', tagType: 'primary' },
  { code: 'RELEASED', label: '已上线', tagType: 'success' },
  { code: 'CLOSED', label: '已关闭', tagType: 'info' },
]

export const TICKET_ACTION_LABELS: Record<IterationTicketAction, string> = {
  START_DEV: '开始开发',
  MARK_DEV_COMPLETED: '标记开发完成',
  SUBMIT_TEST: '提交测试',
  TEST_PASS: '测试通过',
  TEST_REJECT: '测试打回',
  ACCEPT_PASS: '验收通过',
  ACCEPT_REJECT: '验收打回',
  RELEASE_DONE: '确认上线',
  ROLLBACK_STAGE: '回退上一阶段',
  CLOSE: '终止关闭',
  REOPEN: '重新打开',
}

export const TICKET_LOG_LABELS: Record<string, string> = {
  CREATE: '创建工单',
  UPDATE: '更新信息',
  TRANSITION: '阶段推进',
  ROLLBACK: '回退上一阶段',
  REJECT: '打回',
  CLOSE: '终止关闭',
  REOPEN: '重新打开',
  // REQ-8537152e 工单闭环：人工确认与看门狗的超时升级
  ACKNOWLEDGE: '确认工单',
  ESCALATE: '超时升级',
  AI_DEV_START: '启动 AI 开发',
  AI_DEV_COMPLETED: 'AI 开发完成',
  AI_REVIEW: '提测 AI 审核',
  AI_ACCEPT_START: '启动 AI 验收核查',
  AI_VERIFY_START: '启动上线后 AI 复查',
}

/** 根据状态映射四阶段进度条索引（0=开发, 1=测试, 2=验收, 3=上线, 4=全部完成）。 */
export function stageStepIndex(status: IterationTicketStatus): number {
  switch (status) {
    case 'PENDING_DEV':
    case 'DEVELOPING':
    case 'DEVELOPMENT_COMPLETED':
      return 0
    case 'TESTING':
      return 1
    case 'PENDING_ACCEPTANCE':
      return 2
    case 'PENDING_RELEASE':
      return 3
    case 'RELEASED':
      return 4
    case 'CLOSED':
      return -1
  }
}

export function statusTagType(status: IterationTicketStatus): 'info' | 'primary' | 'warning' | 'success' | 'danger' {
  return TICKET_STATUS_META.find(item => item.code === status)?.tagType || 'info'
}

export function severityTagType(severity: string): 'danger' | 'warning' | 'info' {
  if (severity === 'P0') return 'danger'
  if (severity === 'P1') return 'warning'
  return 'info'
}

/**
 * 某业务线可选的启用系统：业务线自有系统排前，各业务线共享的中台系统排后
 * （与后端 findSelectableByBusinessLineCode 口径一致）。未选业务线时返回空列表。
 */
export function selectableSystems(
  systems: IterationTicketSystemOption[] | undefined,
  businessLineCode: string,
): IterationTicketSystemOption[] {
  const code = businessLineCode.trim()
  if (!code) return []
  return (systems || [])
    .filter(system => system.systemScope === 'MIDDLE_PLATFORM' || system.businessLineCode === code)
    .sort((a, b) => {
      if (a.systemScope !== b.systemScope) return a.systemScope === 'BUSINESS_LINE' ? -1 : 1
      return a.systemName.localeCompare(b.systemName)
    })
}

/**
 * 「系统」筛选下拉：
 * - 已选业务线：仅返回该业务线自有系统（排前）与中台系统（排后，标注「中台」）；
 * - 未选业务线：返回全部启用系统，按 systemName 去重并标注归属（同名系统可挂多条业务线）。
 */
export function systemFilterOptions(
  systems: IterationTicketSystemOption[] | undefined,
  businessLineCode: string,
): { value: string; label: string }[] {
  const lineSelected = businessLineCode.trim() !== ''
  const source = lineSelected ? selectableSystems(systems, businessLineCode) : (systems || [])
  const grouped = new Map<string, IterationTicketSystemOption[]>()
  for (const system of source) {
    if (!system.systemName) continue
    grouped.set(system.systemName, [...(grouped.get(system.systemName) || []), system])
  }
  return [...grouped.entries()]
    .map(([systemName, owners]) => ({
      value: systemName,
      label: systemFilterLabel(systemName, owners, lineSelected),
      isMiddle: owners.some(owner => owner.systemScope === 'MIDDLE_PLATFORM'),
    }))
    .sort((a, b) => {
      if (a.isMiddle !== b.isMiddle) return a.isMiddle ? 1 : -1
      return a.value.localeCompare(b.value)
    })
    .map(({ value, label }) => ({ value, label }))
}

function systemFilterLabel(systemName: string, owners: IterationTicketSystemOption[], lineSelected: boolean): string {
  if (owners.some(owner => owner.systemScope === 'MIDDLE_PLATFORM')) return `${systemName}（中台）`
  if (lineSelected) return systemName
  if (owners.length === 1) {
    const owner = owners[0]!
    return `${systemName} · ${businessLineLabel(owner.businessLineCode, owner.businessLineName)}`
  }
  const first = owners[0]!
  return `${systemName} · ${businessLineLabel(first.businessLineCode, first.businessLineName)} 等 ${owners.length} 条业务线`
}

/** 切换筛选业务线后校正已选系统：清空业务线时保留所有启用系统，切换到具体业务线时清除不属于该线的系统。 */
export function reconcileSystemName(
  systems: IterationTicketSystemOption[] | undefined,
  businessLineCode: string,
  systemName: string,
): string {
  const current = systemName.trim()
  if (!current) return ''
  return systemFilterOptions(systems, businessLineCode).some(option => option.value === current) ? current : ''
}

export interface TransitionDraft {
  resolveSignal: boolean
  action: IterationTicketAction
  targetStatus: string
  note: string
  devOwner: string
  testOwner: string
  acceptanceOwner: string
  releaseOwner: string
  // 所有自动开关默认 false（手工优先）
  autoAiDev: boolean
  devAgentId: string
  repoName: string
  branchName: string
  commitSha: string
  mrUrl: string
  devSummary: string
  testEnvCode: string
  autoAiReview: boolean
  forceConfirm: boolean
  autoCreateZentao: boolean
  zentaoUrl: string
  autoTriggerJenkins: boolean
  jenkinsBindingId: string
  testSummary: string
  autoAiAcceptance: boolean
  acceptanceAgentId: string
  acceptanceSummary: string
  autoPostReleaseCheck: boolean
  releaseCheckAgentId: string
  releaseVersion: string
  releaseSummary: string
}

/** 创建阶段流转弹窗表单初值：所有自动开关默认关闭（纯手工），按需手动勾选开启。 */
export function createDefaultTransitionDraft(
  ticket: Pick<
    IterationTicket,
    | 'devOwner' | 'testOwner' | 'acceptanceOwner' | 'releaseOwner'
    | 'repoName' | 'branchName' | 'commitSha' | 'mrUrl' | 'devSummary'
    | 'testEnvCode' | 'testSummary' | 'acceptanceResult' | 'acceptanceSummary' | 'releaseVersion' | 'releaseSummary'
    | 'sourceAgentId' | 'devAgentId' | 'acceptanceAgentId' | 'releaseCheckAgentId'
  >,
  action: IterationTicketAction,
): TransitionDraft {
  return {
    action,
    targetStatus: action === 'ACCEPT_REJECT' ? 'DEVELOPING' : '',
    note: '',
    resolveSignal: false,
    devOwner: ticket.devOwner || '',
    testOwner: ticket.testOwner || '',
    acceptanceOwner: ticket.acceptanceOwner || '',
    releaseOwner: ticket.releaseOwner || '',
    autoAiDev: false,
    devAgentId: ticket.devAgentId || ticket.sourceAgentId || '',
    repoName: ticket.repoName || '',
    branchName: ticket.branchName || '',
    commitSha: ticket.commitSha || '',
    mrUrl: ticket.mrUrl || '',
    devSummary: ticket.devSummary || '',
    testEnvCode: ticket.testEnvCode || 'TEST',
    autoAiReview: false,
    forceConfirm: false,
    autoCreateZentao: false,
    zentaoUrl: '',
    autoTriggerJenkins: false,
    jenkinsBindingId: '',
    // 验收打回后必须区分上轮说明和本轮输入，旧记录仍可从详情和流转日志查看。
    testSummary: ticket.acceptanceResult === 'FAIL' ? '' : ticket.testSummary || '',
    autoAiAcceptance: false,
    acceptanceAgentId: ticket.acceptanceAgentId || ticket.sourceAgentId || '',
    acceptanceSummary: ticket.acceptanceResult === 'FAIL' ? '' : ticket.acceptanceSummary || '',
    autoPostReleaseCheck: false,
    releaseCheckAgentId: ticket.releaseCheckAgentId || ticket.sourceAgentId || '',
    releaseVersion: ticket.releaseVersion || '',
    releaseSummary: ticket.releaseSummary || '',
  }
}

/** 前端提交前轻量校验（与后端权威校验保持一致）。返回错误文案，null 表示通过。 */
export function validateTransitionDraft(draft: TransitionDraft): string | null {
  if (['TEST_REJECT', 'ACCEPT_REJECT', 'ROLLBACK_STAGE', 'CLOSE'].includes(draft.action) && !draft.note.trim()) {
    return draft.action === 'CLOSE' ? '关闭工单必须填写关闭原因'
      : draft.action === 'ROLLBACK_STAGE' ? '回退上一阶段必须填写回退原因' : '打回必须填写原因'
  }
  if (draft.action === 'SUBMIT_TEST') {
    if (!draft.testOwner.trim()) return '提交测试时请选择测试负责人'
    if (draft.testEnvCode.trim().toUpperCase() === 'PROD') return '提测环境不能选择生产环境 PROD'
    if (draft.autoCreateZentao && !draft.branchName.trim()) return '开启自动创建禅道测试单时必须填写研发分支名'
    if (draft.autoTriggerJenkins && !draft.jenkinsBindingId.trim()) return '开启自动触发 Jenkins 构建时请选择测试构建任务'
    if (draft.autoTriggerJenkins && !/^[a-fA-F0-9]{40}$/.test(draft.commitSha.trim())) {
      return '开启自动触发 Jenkins 构建时请提供 40 位完整 Commit SHA'
    }
  }
  return null
}

/** 将表单草稿组装为后端流转请求体。 */
export function buildTransitionPayload(expectedVersion: number, draft: TransitionDraft): IterationTicketTransitionPayload {
  return {
    expectedVersion,
    action: draft.action,
    resolveSignal: draft.action === 'CLOSE' && draft.resolveSignal ? true : undefined,
    targetStatus: draft.targetStatus || undefined,
    note: draft.note.trim() || undefined,
    devOwner: draft.devOwner || undefined,
    testOwner: draft.testOwner || undefined,
    acceptanceOwner: draft.acceptanceOwner || undefined,
    releaseOwner: draft.releaseOwner || undefined,
    autoAiDev: draft.action === 'START_DEV' ? draft.autoAiDev : undefined,
    devAgentId: draft.action === 'START_DEV' && draft.autoAiDev ? (draft.devAgentId || undefined) : undefined,
    repoName: draft.repoName.trim() || undefined,
    branchName: draft.branchName.trim() || undefined,
    commitSha: draft.commitSha.trim() || undefined,
    mrUrl: draft.mrUrl.trim() || undefined,
    devSummary: draft.devSummary.trim() || undefined,
    testEnvCode: draft.action === 'SUBMIT_TEST' ? (draft.testEnvCode.trim() || 'TEST') : undefined,
    autoAiReview: draft.action === 'SUBMIT_TEST' ? draft.autoAiReview : undefined,
    forceConfirm: draft.action === 'SUBMIT_TEST' ? draft.forceConfirm : undefined,
    autoCreateZentao: draft.action === 'SUBMIT_TEST' ? draft.autoCreateZentao : undefined,
    zentaoUrl: draft.action === 'SUBMIT_TEST' && draft.autoCreateZentao ? (draft.zentaoUrl.trim() || undefined) : undefined,
    autoTriggerJenkins: draft.action === 'SUBMIT_TEST' ? draft.autoTriggerJenkins : undefined,
    jenkinsBindingId: draft.action === 'SUBMIT_TEST' && draft.autoTriggerJenkins ? (draft.jenkinsBindingId || undefined) : undefined,
    testSummary: draft.action === 'TEST_PASS' ? (draft.testSummary.trim() || undefined) : undefined,
    autoAiAcceptance: draft.action === 'TEST_PASS' ? draft.autoAiAcceptance : undefined,
    acceptanceAgentId: draft.action === 'TEST_PASS' && draft.autoAiAcceptance ? (draft.acceptanceAgentId || undefined) : undefined,
    acceptanceSummary: draft.action === 'ACCEPT_PASS' ? (draft.acceptanceSummary.trim() || undefined) : undefined,
    autoPostReleaseCheck: draft.action === 'RELEASE_DONE' ? draft.autoPostReleaseCheck : undefined,
    releaseCheckAgentId: draft.action === 'RELEASE_DONE' && draft.autoPostReleaseCheck ? (draft.releaseCheckAgentId || undefined) : undefined,
    releaseVersion: draft.action === 'RELEASE_DONE' ? (draft.releaseVersion.trim() || undefined) : undefined,
    releaseSummary: draft.action === 'RELEASE_DONE' ? (draft.releaseSummary.trim() || undefined) : undefined,
  }
}

export const TICKET_SOURCE_LABELS: Record<IterationTicket['sourceType'], string> = {
  AGENT_CHAT: '数字员工会话',
  AGENT_PATROL: '巡检',
  MANUAL: '手工新建',
}

type TicketAnalysis = Pick<IterationTicket, 'sourceType' | 'title' | 'problemSummary' | 'impactSummary' | 'rootCause' | 'fixSuggestion' | 'evidenceSummary'>

// 旧影响说明有时带编号。过滤预测后不保留断号，保留金额、小数和负号。
const impactBullet = /^[ \t]*(?:[（(]\d+[）)]|(?:\d+|[一二三四五六七八九十]+)[.．、)）](?!\d)|[-*•](?!\d))[ \t]*/u

function patrolImpactText(value: TicketAnalysis['impactSummary']) {
  // 旧报告有时混写预测和事实。按句去掉明确的预测，保留否定和「仍待核实」等限定。
  const text = ticketAnalysisText(value).split(/(?<=[。！？；\n])/u)
    .map(part => part.replace(impactBullet, '').replace(/^\s*(?:实际(?:业务)?|业务)影响\s*[：:]\s*/, ''))
    .filter(part => !/^\s*(?:潜在影响|潜在风险|可能|预计|若未|如不及时)/.test(part))
    .join('').trim()
  return !text || /^(?:未知|不详|暂无|无数据|未提供|[尚暂]?未(?:核实|确认)|待确认|N\/A|null|[-—]+)[。.]?$/i.test(text)
    ? '待核实' : text
}

/** 只整理阅读态。先清理再回退、去重，编辑表单仍读取工单原值。 */
export function ticketAnalysisItems(ticket: TicketAnalysis) {
  const impact = ticket.sourceType === 'AGENT_PATROL' ? patrolImpactText(ticket.impactSummary) : ''
  const problem = [ticketAnalysisText(ticket.problemSummary), ticketAnalysisText(ticket.title)]
    .find(text => text && text !== impact)
  const fields = [
    ['问题现象', problem],
    ['实际影响', impact],
    ['根因分析', ticketAnalysisText(ticket.rootCause)],
    ['修复建议', ticketAnalysisText(ticket.fixSuggestion)],
    ['关键证据', ticketAnalysisText(ticket.evidenceSummary)],
  ] as const
  const seen = new Set<string>()
  return fields.flatMap(([label, body]) => {
    if (!body || seen.has(body)) return []
    seen.add(body)
    return [{ label, body }]
  })
}

// 巡检处置既可能自动建单，也可能由有权操作的人转单。保留统一筛选来源，按实际记录展示建单人。
export function ticketSourceText(ticket: Pick<IterationTicket, 'sourceType' | 'sla' | 'createdBy' | 'sourceAgentName' | 'sourceAgentId'>): string {
  const agent = ticket.sourceAgentName || ticket.sourceAgentId || '数字员工'
  if (ticket.sourceType === 'AGENT_PATROL') {
    if (ticket.sla?.assessmentId) {
      const creator = ticket.createdBy === 'system' ? '系统' : ticket.createdBy
      return `巡检处置 #${ticket.sla.assessmentId}${creator ? ' · 建单人 ' + creator : ''}`
    }
    return `巡检自动建单（${agent}）`
  }
  if (ticket.sourceType === 'AGENT_CHAT') return `来自${agent}的会话`
  return TICKET_SOURCE_LABELS[ticket.sourceType] || ticket.sourceType
}

/** 「开发人员」下拉里「未指派」一项的取值；账号名是字母数字，不会与之冲突。 */
export const UNASSIGNED_DEVELOPER_VALUE = '__UNASSIGNED__'

/** 「开发人员」筛选下拉：置顶「未指派」，其后为活跃账号。 */
export function developerFilterOptions(
  users: { userName: string; displayName: string }[] | undefined,
): { value: string; label: string }[] {
  return [
    { value: UNASSIGNED_DEVELOPER_VALUE, label: '未指派' },
    ...(users || []).map(user => ({
      value: user.userName,
      label: user.displayName ? `${user.displayName} (${user.userName})` : user.userName,
    })),
  ]
}

/**
 * 「开发人员」下拉的取值 → 列表查询参数：
 * 选「未指派」只查没有研发负责人的工单；选具体账号按账号名精确筛选；清空则不带条件。
 */
export function developerFilterParams(value: string): Pick<IterationTicketQuery, 'devOwner' | 'devUnassigned'> {
  const current = (value || '').trim()
  if (!current) return {}
  if (current === UNASSIGNED_DEVELOPER_VALUE) return { devUnassigned: true }
  return { devOwner: current }
}

/** 未指派时的疑似引入人（姓名，没有姓名时用邮箱）；已指派或没有线索返回 null。 */
export function suspectedDeveloper(ticket: Pick<IterationTicket, 'devOwner' | 'introducer'>): string | null {
  if (ticket.devOwner || !ticket.introducer) return null
  return ticket.introducer.authorName || ticket.introducer.authorEmail || null
}

/** 巡检发现次数文案：仅巡检自动建单且发现不止一次时显示，其余返回 null。 */
export function occurrenceText(ticket: Pick<IterationTicket, 'sourceType' | 'occurrenceCount'>): string | null {
  return ticket.sourceType === 'AGENT_PATROL' && ticket.occurrenceCount > 1 ? `巡检发现 ${ticket.occurrenceCount} 次` : null
}

export const ATTRIBUTION_STATUS_META: Record<
  IterationTicketAttributionStatus,
  { label: string; tagType: 'success' | 'warning' | 'info' }
> = {
  VERIFIED: { label: '已核实', tagType: 'success' },
  REPORTED: { label: '待确认', tagType: 'warning' },
  NONE: { label: '没有线索', tagType: 'info' },
}

/** 研发负责人展示文案：已指派显示账号；未指派但有疑似引入人时提示待人工指派；否则「—」。 */
export function developerOwnerText(ticket: Pick<IterationTicket, 'devOwner' | 'introducer'>): string {
  if (ticket.devOwner) return ticket.devOwner
  const suspect = suspectedDeveloper(ticket)
  return suspect ? `未指派（疑似 ${suspect}）` : '—'
}
