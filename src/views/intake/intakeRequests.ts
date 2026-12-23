import type {
  IntakeRequestAllowedAction,
  IntakeRequestDecision,
  IntakeRequestDecisionAction,
  IntakeRequestDetail,
  IntakeRequestFormValues,
  IntakeRequestNode,
  IntakeRequestNodeStatus,
  IntakeRequestProgress,
  IntakeRequestRound,
  IntakeRequestScope,
  IntakeRequestStatus,
  IntakeRequestSummary,
  IntakeUserRef,
} from '@/types/intake-request'
import { businessLineLabel } from '../../constants/businessLine'

/**
 * 需求单（REQ-d4ba7da5）页面用的纯逻辑：状态与动作的文案、标签颜色、「现在轮到谁」、
 * 列表入口与详情 allowedActions 的对照、审批与重新提交的校验。不含请求，便于 node --test 直接断言。
 */

export type IntakeRequestTagType = 'primary' | 'success' | 'warning' | 'info' | 'danger'

/** el-step 的状态；未开始与已取消都画成未开始。 */
export type IntakeRequestStepStatus = '' | 'wait' | 'process' | 'finish' | 'error' | 'success'

export const INTAKE_REQUEST_STATUS_META: { code: IntakeRequestStatus; label: string; tagType: IntakeRequestTagType }[] = [
  { code: 'APPROVING', label: '审批中', tagType: 'primary' },
  { code: 'APPROVED', label: '已通过', tagType: 'success' },
  { code: 'REJECTED', label: '已驳回', tagType: 'danger' },
  { code: 'WITHDRAWN', label: '已撤回', tagType: 'info' },
]

/** 需求单与轮次的状态文案与标签颜色；接口给了不认识的值时原样显示。 */
export function intakeRequestStatusMeta(
  status: IntakeRequestStatus | string | null | undefined,
): { label: string; tagType: IntakeRequestTagType } {
  return INTAKE_REQUEST_STATUS_META.find(item => item.code === status) || { label: status || '—', tagType: 'info' }
}

/** 当前登录人能做的动作（详情的 allowedActions）的按钮文案。 */
export const INTAKE_REQUEST_ACTION_LABELS: Record<IntakeRequestAllowedAction, string> = {
  WITHDRAW: '撤回',
  RESUBMIT: '修改并重新提交',
  APPROVE: '同意',
  REJECT: '驳回',
}

/** 处理记录里的动作文案。 */
export const INTAKE_REQUEST_DECISION_LABELS: Record<IntakeRequestDecisionAction, string> = {
  SUBMIT: '提交',
  RESUBMIT: '重新提交',
  APPROVE: '同意',
  REJECT: '驳回',
  WITHDRAW: '撤回',
}

/** 处理记录的动作文案；接口给了不认识的值时原样显示。 */
export function intakeRequestDecisionLabel(action: IntakeRequestDecisionAction | string | null | undefined): string {
  return INTAKE_REQUEST_DECISION_LABELS[action as IntakeRequestDecisionAction] || action || '—'
}

export const INTAKE_REQUEST_NODE_STATUS_META: Record<
  IntakeRequestNodeStatus,
  { label: string; tagType: IntakeRequestTagType; step: IntakeRequestStepStatus }
> = {
  WAITING: { label: '未开始', tagType: 'info', step: 'wait' },
  APPROVING: { label: '审批中', tagType: 'warning', step: 'process' },
  APPROVED: { label: '已通过', tagType: 'success', step: 'success' },
  REJECTED: { label: '已驳回', tagType: 'danger', step: 'error' },
  CANCELLED: { label: '已取消', tagType: 'info', step: 'wait' },
}

/** 节点状态的文案、标签颜色与步骤条状态；接口给了不认识的值时原样显示。 */
export function intakeRequestNodeStatusMeta(
  status: IntakeRequestNodeStatus | string | null | undefined,
): { label: string; tagType: IntakeRequestTagType; step: IntakeRequestStepStatus } {
  return INTAKE_REQUEST_NODE_STATUS_META[status as IntakeRequestNodeStatus]
    || { label: status || '—', tagType: 'info', step: 'wait' }
}

/** 一轮里的节点按序号从小到大，即审批顺序。 */
export function intakeRequestNodesInOrder(nodes: IntakeRequestNode[] | null | undefined): IntakeRequestNode[] {
  return [...(nodes || [])].sort((a, b) => a.seq - b.seq)
}

/** 一轮里的处理记录按时间先后排。 */
export function intakeRequestDecisionsInOrder(decisions: IntakeRequestDecision[] | null | undefined): IntakeRequestDecision[] {
  return [...(decisions || [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id)
}

/** 处理记录在时间线上的圆点颜色。 */
export function intakeRequestDecisionTone(action: IntakeRequestDecisionAction | string): 'primary' | 'success' | 'warning' | 'error' | 'info' {
  if (action === 'APPROVE') return 'success'
  if (action === 'REJECT') return 'error'
  if (action === 'SUBMIT' || action === 'RESUBMIT') return 'primary'
  return 'info'
}

export const INTAKE_REQUEST_APPROVE_MODE_LABELS: Record<IntakeRequestNode['approveMode'], string> = {
  OR: '或签',
  AND: '会签',
}

export const INTAKE_REQUEST_APPROVER_SOURCE_LABELS: Record<IntakeRequestNode['approverSource'], string> = {
  FIXED: '固定审批人',
  DEV_OWNER: '开发负责人',
}

// 需求类型的取值、各栏的叫法、必填与长度校验、附件大小格式化是新建与重新提交共用的规则，
// 统一放在 ./intakeRequestForm.ts，这里不重复定义。

const OPERATIONS_TYPE = '数据提取/运维'

/** 是否属 ETC 的展示：只对数据提取 / 运维有意义，其余类型写「不适用」，没填的写「—」。 */
export function intakeRequestEtcText(requirementType: string | null | undefined, etcBusiness: boolean | null): string {
  if (requirementType !== OPERATIONS_TYPE) return '不适用'
  return etcBusiness === null ? '—' : etcBusiness ? '是' : '否'
}

/** 人名：有显示名用显示名，没有用账号，都没有写「—」。 */
export function intakeRequestPersonText(name: string | null | undefined, userName: string | null | undefined): string {
  return (name || '').trim() || userName || '—'
}

/** 一组人的姓名，用顿号隔开；没有人时是空串，由调用方决定写什么。 */
export function intakeRequestUserNames(users: IntakeUserRef[] | null | undefined): string {
  return (users || []).map(user => user.displayName || user.userName).join('、')
}

/** 按轮次号从新到旧排（接口已经新的在前，这里不依赖它的顺序）。 */
export function intakeRequestRoundsDesc(rounds: IntakeRequestRound[] | null | undefined): IntakeRequestRound[] {
  return [...(rounds || [])].sort((a, b) => b.roundNo - a.roundNo)
}

/** 最新的一轮：轮次号最大的那轮。 */
export function intakeRequestLatestRound(rounds: IntakeRequestRound[] | null | undefined): IntakeRequestRound | null {
  return intakeRequestRoundsDesc(rounds)[0] || null
}

/** 一轮里正在审批的节点：先按这轮的当前节点序号找，找不到再按节点状态找。 */
export function intakeRequestActiveNode(
  round: Pick<IntakeRequestRound, 'currentNodeSeq' | 'nodes'> | null | undefined,
): IntakeRequestNode | null {
  if (!round) return null
  const current = round.currentNodeSeq === null ? undefined : round.nodes.find(node => node.seq === round.currentNodeSeq)
  return current || round.nodes.find(node => node.status === 'APPROVING') || null
}

/**
 * 「现在轮到谁」：审批中才有。最新一轮里找到正在审批的节点时写节点名和审批人，
 * 找不到节点时退回列表带的当前节点名；其余情况没有。
 */
export function intakeRequestCurrentApproverText(
  detail: Pick<IntakeRequestDetail, 'status' | 'rounds' | 'currentNodeName'> | null | undefined,
): string | null {
  if (!detail || detail.status !== 'APPROVING') return null
  const node = intakeRequestActiveNode(intakeRequestLatestRound(detail.rounds))
  if (node) {
    const names = intakeRequestUserNames(node.approvers)
    return `当前节点「${node.name}」，轮到 ${names}（${INTAKE_REQUEST_APPROVE_MODE_LABELS[node.approveMode]}）`
  }
  return detail.currentNodeName ? `当前节点「${detail.currentNodeName}」` : null
}

/** 详情里当前登录人能做的动作。页面能做什么只看这个，不按状态或角色在前端推断。 */
export function intakeRequestAllowedActions(
  detail: Pick<IntakeRequestDetail, 'allowedActions'> | null | undefined,
): IntakeRequestAllowedAction[] {
  return detail?.allowedActions || []
}

export function intakeRequestCan(
  detail: Pick<IntakeRequestDetail, 'allowedActions'> | null | undefined,
  action: IntakeRequestAllowedAction,
): boolean {
  return intakeRequestAllowedActions(detail).includes(action)
}

/**
 * 列表行的操作入口。Summary 不带 allowedActions（契约里它只在详情里），所以列表按状态给出入口；
 * 入口只是入口：点了先取详情，详情的 allowedActions 里没有这个动作就不做（见 intakeRequestIntentRefused）。
 */
export function intakeRequestRowEntries(
  row: Pick<IntakeRequestSummary, 'status'>,
  scope: IntakeRequestScope,
): IntakeRequestAllowedAction[] {
  if (scope === 'pending') return row.status === 'APPROVING' ? ['APPROVE', 'REJECT'] : []
  if (scope === 'mine') {
    if (row.status === 'APPROVING') return ['WITHDRAW']
    if (row.status === 'REJECTED' || row.status === 'WITHDRAWN') return ['RESUBMIT']
  }
  return []
}

/** 从列表入口进来，但详情不允许这个动作时给用户看的一句话。 */
export function intakeRequestIntentRefused(action: IntakeRequestAllowedAction | undefined): string {
  switch (action) {
    case 'WITHDRAW':
      return '该需求单当前不能撤回，请以详情里的状态为准'
    case 'RESUBMIT':
      return '该需求单当前不能重新提交，请以详情里的状态为准'
    case 'APPROVE':
    case 'REJECT':
      return '这张需求单当前不需要你处理，列表已刷新'
    default:
      return ''
  }
}

export interface IntakeRequestDecisionDraft {
  action: 'APPROVE' | 'REJECT' | null
  opinion: string
}

export const INTAKE_REQUEST_REJECT_OPINION_REQUIRED = '请填写驳回意见'

/** 审批弹窗提交前的校验：驳回必须填意见。返回提示文案，null 表示通过。 */
export function validateIntakeRequestDecision(
  draft: { action: string | null; opinion: string | null | undefined },
): string | null {
  if (draft.action !== 'APPROVE' && draft.action !== 'REJECT') return '请选择同意或驳回'
  if (draft.action === 'REJECT' && !(draft.opinion || '').trim()) return INTAKE_REQUEST_REJECT_OPINION_REQUIRED
  return null
}

/** 审批请求体：意见去首尾空格，没写就不传。 */
export function buildIntakeRequestDecisionRequest(
  draft: { action: 'APPROVE' | 'REJECT'; opinion: string | null | undefined },
): { action: 'APPROVE' | 'REJECT'; opinion?: string } {
  const opinion = (draft.opinion || '').trim()
  return opinion ? { action: draft.action, opinion } : { action: draft.action }
}

export function intakeRequestDecisionSuccessText(action: 'APPROVE' | 'REJECT'): string {
  return action === 'REJECT' ? '已驳回该需求单' : '已同意该需求单'
}

/** 修改并重新提交：表单初值取自需求单详情，空的都归成空串或 null。 */
export function intakeRequestFormFromDetail(detail: IntakeRequestDetail): IntakeRequestFormValues {
  return {
    requirementType: detail.requirementType || '',
    title: detail.title || '',
    summary: detail.summary || '',
    subsidiary: detail.subsidiary || '',
    businessLineCode: detail.businessLineCode || '',
    devOwnerUserName: detail.devOwnerUserName || '',
    qualityOwnerUserName: detail.qualityOwnerUserName || '',
    expectedDate: detail.expectedDate || '',
    estimatedEffort: detail.estimatedEffort || '',
    etcBusiness: detail.etcBusiness ?? null,
    remark: detail.remark || '',
  }
}

export interface IntakeRequestFileLike {
  name: string
  size: number
}

const MB = 1024 * 1024

/**
 * 重新提交时把新选的文件并进待上传列表，与新建用同一组限制（接口契约：最多 6 个，单个不超过 20 MB，合计不超过 50 MB）。
 * 只要有一条超限就整批不收，原列表不变，并返回原因（文案与后端一致）。
 * 与新建不同的两点：
 * - keptCount 是要保留的旧附件个数，数量上限按「保留的 + 新选的」算；
 * - 大小上限只能按新选的算，附件信息里没有大小，旧附件上传时已经校验过。
 */
export function mergeIntakeRequestResubmitFiles<T extends IntakeRequestFileLike>(
  current: T[],
  incoming: T[],
  keptCount = 0,
): { files: T[]; error: string | null } {
  const merged = [...current, ...incoming]
  if (keptCount + merged.length > 6) {
    return { files: current, error: '附件最多 6 个' }
  }
  if (merged.some(file => file.size > 20 * MB)) {
    return { files: current, error: '单个附件不能超过 20 MB' }
  }
  const total = merged.reduce((sum, file) => sum + file.size, 0)
  if (total > 50 * MB) {
    return { files: current, error: '附件总大小不能超过 50 MB' }
  }
  return { files: merged, error: null }
}

/**
 * buildIntakeRequestAttachmentPath 给的是带 /api 的完整路径（给 <a> 用）。http 实例的 baseURL 已经是 /api，
 * 直接传会变成 /api/api/…，所以把前缀去掉再交给实例；前缀对不上时原样返回。
 */
export function intakeRequestAttachmentApiPath(fullPath: string, baseUrl: string | null | undefined): string {
  const base = (baseUrl || '').replace(/\/+$/, '')
  if (base && (fullPath === base || fullPath.startsWith(`${base}/`))) return fullPath.slice(base.length) || '/'
  return fullPath
}

/** 请求失败时给用户看的一句话：后端 400 / 403 的 message 原样用；没有后端文案的失败用兜底文案。 */
export function intakeRequestErrorText(error: unknown, fallback: string): string {
  const failure = error as {
    isAxiosError?: boolean
    message?: unknown
    response?: { data?: { message?: unknown } } | null
  } | null
  const message = failure?.response?.data?.message
  if (typeof message === 'string' && message.trim()) return message
  if (failure?.isAxiosError) return fallback
  return typeof failure?.message === 'string' && failure.message ? failure.message : fallback
}

/** 深链接 ?requestId= 的取值：只认正整数，其余当作没有。 */
export function intakeRequestQueryId(value: unknown): number | null {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string' && typeof raw !== 'number') return null
  const text = String(raw).trim()
  if (!/^\d+$/.test(text)) return null
  const id = Number(text)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

/**
 * 去掉地址栏里的 requestId（其余查询参数原样保留），关闭详情后用。
 * 本来就没有这个参数时返回 null，调用方不用跳转。返回值与入参同一个类型，可以直接交回给路由。
 */
export function withoutIntakeRequestQuery<T extends Record<string, unknown>>(query: T): T | null {
  if (!('requestId' in query)) return null
  return Object.fromEntries(Object.entries(query).filter(([key]) => key !== 'requestId')) as T
}

/** 关联需求的入口，与站内信里研发负责人的跳转目标同一个写法。 */
export function intakeDemandPath(intakeId: number | null | undefined): string | null {
  return intakeId ? `/demands/list?intakeId=${intakeId}` : null
}

/**
 * 研发进度的各行。time 为 true 的是带时分的时间，交给页面按统一写法格式化；
 * 为 false 的是文字或纯日期，原样显示。空的在页面上写「—」。
 */
export function intakeRequestProgressRows(
  progress: IntakeRequestProgress | null | undefined,
): { label: string; value: string | null; time: boolean }[] {
  if (!progress) return []
  return [
    { label: '阶段', value: progress.demandStatus, time: false },
    { label: '研发负责人', value: progress.developmentOwnerName || progress.developmentOwnerUserName, time: false },
    { label: '测试负责人', value: progress.testOwnerName || progress.testOwnerUserName, time: false },
    { label: '预估工时', value: progress.totalEstimatedEffort, time: false },
    { label: '实际工时', value: progress.actualEffort, time: false },
    // 纯日期（yyyy-MM-dd），不能再按时间格式化，否则会被当成 UTC 零点换成别的时刻
    { label: '实际启动时间', value: progress.developmentStartedDate, time: false },
    { label: '实际完成时间', value: progress.actualCompletedTime, time: true },
    { label: '上线时间', value: progress.releasedTime, time: true },
  ]
}

/** 负责人选项的写法，与新建需求单的下拉一致：显示名（账号），没有显示名或两者相同时只写账号。 */
function intakeRequestOwnerLabel(user: IntakeUserRef): string {
  return user.displayName && user.displayName !== user.userName ? `${user.displayName}（${user.userName}）` : user.userName
}

/**
 * 开发负责人、质量负责人下拉的选项：候选接口给的在前；这张单上已有、但不在候选里的账号补在后面并标「当前值」。
 * 候选接口加载失败或账号后来被停用时，已有的值仍能显示出来，提交后由后端判断能不能用。
 */
export function intakeRequestOwnerOptions(
  loaded: IntakeUserRef[] | null | undefined,
  current: IntakeUserRef[] = [],
): { value: string; label: string }[] {
  const options = (loaded || []).map(user => ({ value: user.userName, label: intakeRequestOwnerLabel(user) }))
  for (const user of current) {
    if (user.userName && !options.some(option => option.value === user.userName)) {
      options.push({ value: user.userName, label: `${intakeRequestOwnerLabel(user)}（当前值）` })
    }
  }
  return options
}

/** 业务线下拉的选项：启用的业务线在前，按编码去重；这张单上的业务线不在列表里（已停用或没加载到）时补一项并标「当前值」。 */
export function intakeRequestBusinessLineOptions(
  lines: { businessLineCode: string; businessLineName: string; enabled?: boolean }[] | null | undefined,
  currentCode: string | null | undefined,
  currentName: string | null | undefined,
): { value: string; label: string }[] {
  // 多个项目组可能挂在同一条业务线下
  const byCode = new Map<string, string>()
  for (const line of lines || []) {
    if (line.enabled === false || !line.businessLineCode || byCode.has(line.businessLineCode)) continue
    byCode.set(line.businessLineCode, businessLineLabel(line.businessLineCode, line.businessLineName))
  }
  const options = Array.from(byCode, ([value, label]) => ({ value, label }))
  const code = currentCode || ''
  if (code && !byCode.has(code)) {
    options.push({ value: code, label: `${businessLineLabel(code, currentName)}（当前值）` })
  }
  return options
}

const NAIVE_DATE_TIME = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/
const WITH_ZONE = /(?:Z|[+-]\d{2}:\d{2})$/i

/**
 * 需求单相关时间的显示。需求域和需求清单一样，后端给的是不带时区标记的本地时间（LocalDateTime），原样显示；
 * 数字员工域的 localTime 会把它当成 UTC 再换算成本地时间，平白多出 8 小时，这里不能用。
 * 带时区标记（Z、+08:00）的值按真正的时刻换算成本地时间；纯日期只显示日期；认不出的格式原样显示。
 */
export function formatRequestTime(value: string | null | undefined): string {
  const text = (value ?? '').trim()
  if (!text) return '—'
  const matched = WITH_ZONE.test(text) ? null : NAIVE_DATE_TIME.exec(text)
  if (matched) {
    const [, year, month, day, hour, minute, second] = matched
    const date = `${year}/${Number(month)}/${Number(day)}`
    if (!hour) return date
    return `${date} ${hour.padStart(2, '0')}:${minute}${second ? `:${second}` : ''}`
  }
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? text : parsed.toLocaleString('zh-CN', { hour12: false })
}
