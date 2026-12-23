import type {
  IntakeFlow,
  IntakeFlowApproveMode,
  IntakeFlowApproverSource,
  IntakeFlowConfig,
  IntakeFlowNodeInput,
  IntakeFlowTypeCode,
  IntakeStageHandlerRole,
} from '@/types/intake-flow'
import type { IntakeUserRef } from '@/types/intake-request'

/**
 * 需求审批流配置（REQ-d4ba7da5）的纯逻辑：节点链的编辑与校验、保存请求体的组装、阶段处理人表格的初值与校验。
 * 规则都在后端，这里的校验只是提前拦，提示语与接口契约一致；最终以后端返回为准。
 */

/** 页签固定两个，顺序即页签顺序。 */
export const INTAKE_FLOW_TYPE_CODES: readonly IntakeFlowTypeCode[] = ['DEVELOPMENT', 'OPERATIONS']

export const INTAKE_FLOW_TYPE_LABELS: Record<IntakeFlowTypeCode, string> = {
  DEVELOPMENT: '研发需求',
  OPERATIONS: '数据提取/运维',
}

/** 契约里的上限。 */
export const MAX_FLOW_NODES = 20
export const MAX_NODE_APPROVERS = 50
export const MAX_NODE_NAME_LENGTH = 64

export const APPROVE_MODE_LABELS: Record<IntakeFlowApproveMode, string> = { OR: '或签', AND: '会签' }

export const APPROVER_SOURCE_LABELS: Record<IntakeFlowApproverSource, string> = {
  FIXED: '固定成员',
  DEV_OWNER: '这张单的开发负责人',
}

export function isFlowTypeCode(value: unknown): value is IntakeFlowTypeCode {
  return value === 'DEVELOPMENT' || value === 'OPERATIONS'
}

export type FlowConfigByType = Record<IntakeFlowTypeCode, IntakeFlowConfig | undefined>

/** 把接口返回的两种类型的配置按类型码分开；类型码不认识的项忽略，同一类型取第一项。 */
export function splitConfigsByType(configs: readonly IntakeFlowConfig[] | null | undefined): FlowConfigByType {
  const result: FlowConfigByType = { DEVELOPMENT: undefined, OPERATIONS: undefined }
  for (const config of Array.isArray(configs) ? configs : []) {
    const code = config?.requirementTypeCode
    if (isFlowTypeCode(code) && !result[code]) {
      result[code] = config
    }
  }
  return result
}

/** 用保存、停用接口返回的配置替换列表里同类型的那一项；列表里没有就追加。不改入参。 */
export function mergeFlowConfig(configs: readonly IntakeFlowConfig[], updated: IntakeFlowConfig): IntakeFlowConfig[] {
  const code = updated.requirementTypeCode
  return configs.some(item => item.requirementTypeCode === code)
    ? configs.map(item => (item.requirementTypeCode === code ? updated : item))
    : [...configs, updated]
}

export type FlowStateKind = 'ENABLED' | 'DISABLED' | 'UNCONFIGURED'

export interface FlowState {
  kind: FlowStateKind
  flow: IntakeFlow | null
}

/**
 * 页签顶部的状态。接口的 flow 是该类型当前启用的流程，没配置或已停用时为 null：
 * 有且 enabled 为已启用，有但不启用为已停用，没有为未配置。
 * 刚在当前页面停用过、接口又不再返回流程时，凭这次操作显示已停用；刷新后以接口为准。
 */
export function resolveFlowState(config: IntakeFlowConfig | null | undefined, disabledInSession = false): FlowState {
  const flow = config?.flow ?? null
  if (flow?.enabled) {
    return { kind: 'ENABLED', flow }
  }
  if (flow) {
    return { kind: 'DISABLED', flow }
  }
  return { kind: disabledInSession ? 'DISABLED' : 'UNCONFIGURED', flow: null }
}

const FLOW_STATE_LABELS: Record<FlowStateKind, string> = { ENABLED: '已启用', DISABLED: '已停用', UNCONFIGURED: '未配置' }

export function flowStateLabel(kind: FlowStateKind): string {
  return FLOW_STATE_LABELS[kind]
}

/** 后端 LocalDateTime 序列化成带 T 的 ISO 串，按 yyyy-MM-dd HH:mm:ss 展示；没有时为空字符串。 */
export function formatFlowTime(value: string | null | undefined): string {
  return value ? value.replace('T', ' ').slice(0, 19) : ''
}

/** 状态标签后面的说明：版本、更新人、更新时间，缺哪项省哪项。 */
export function flowStateDetail(state: FlowState): string {
  const flow = state.flow
  if (!flow) {
    return ''
  }
  const parts: string[] = []
  if (typeof flow.version === 'number') {
    parts.push(`第 ${flow.version} 版`)
  }
  if (flow.updatedBy && flow.updatedAt) {
    parts.push(`${flow.updatedBy} 于 ${formatFlowTime(flow.updatedAt)} 更新`)
  } else if (flow.updatedBy) {
    parts.push(`${flow.updatedBy} 更新`)
  } else if (flow.updatedAt) {
    parts.push(`于 ${formatFlowTime(flow.updatedAt)} 更新`)
  }
  return parts.join('，')
}

/** 完整的状态文字，如「已启用（第 3 版，shihao 于 2026-12-23 10:00:00 更新）」。 */
export function flowStatusText(state: FlowState): string {
  const detail = flowStateDetail(state)
  return detail ? `${flowStateLabel(state.kind)}（${detail}）` : flowStateLabel(state.kind)
}

/** 保存节点链成功后的提示。 */
export function savedVersionText(config: IntakeFlowConfig | null | undefined): string {
  const version = config?.flow?.version
  return typeof version === 'number' ? `已保存，当前为第 ${version} 版` : '已保存'
}

/** 页面上编辑中的一个节点；保存时由 buildNodeInputs 组装成请求体。 */
export interface EditableFlowNode {
  name: string
  approveMode: IntakeFlowApproveMode
  approverSource: IntakeFlowApproverSource
  /** 审批人账号；审批人取这张单的开发负责人时为空数组 */
  approvers: string[]
}

/** 节点编辑弹窗的表单。选「这张单的开发负责人」期间 approvers 仍留着先前选的人，确定时才清空。 */
export type NodeForm = EditableFlowNode

export function createNodeForm(): NodeForm {
  return { name: '', approveMode: 'OR', approverSource: 'FIXED', approvers: [] }
}

/** 节点名去首尾空格、审批人去重；审批人取这张单的开发负责人时审批方式固定为或签、审批人清空。 */
export function normalizeNodeForm(form: NodeForm): EditableFlowNode {
  const devOwner = form.approverSource === 'DEV_OWNER'
  return {
    name: form.name.trim(),
    approveMode: devOwner ? 'OR' : form.approveMode,
    approverSource: devOwner ? 'DEV_OWNER' : 'FIXED',
    approvers: devOwner ? [] : [...new Set(form.approvers)],
  }
}

/** 弹窗里切换审批人来源：选「这张单的开发负责人」时审批方式固定为或签。 */
export function withApproverSource(form: NodeForm, source: IntakeFlowApproverSource): NodeForm {
  return { ...form, approverSource: source, approveMode: source === 'DEV_OWNER' ? 'OR' : form.approveMode }
}

/** 从已保存的流程生成页面上的节点链：按 seq 排序，审批人只留账号；没有流程时为空。不改入参。 */
export function editableNodesFromFlow(flow: IntakeFlow | null | undefined): EditableFlowNode[] {
  return [...(flow?.nodes ?? [])]
    .sort((a, b) => a.seq - b.seq)
    .map(node => normalizeNodeForm({
      name: node.name ?? '',
      approveMode: node.approveMode,
      approverSource: node.approverSource,
      approvers: (node.approvers ?? []).map(approver => approver.userName),
    }))
}

/** 上移或下移一个节点，返回新数组；到头或下标无效时原样返回副本。 */
export function moveNode<T>(nodes: readonly T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction
  if (!Number.isInteger(index) || index < 0 || index >= nodes.length || target < 0 || target >= nodes.length) {
    return [...nodes]
  }
  const result = [...nodes]
  const current = result[index]
  result[index] = result[target]
  result[target] = current
  return result
}

export function removeNode<T>(nodes: readonly T[], index: number): T[] {
  return nodes.filter((_, position) => position !== index)
}

/** 新增节点追加到链尾；编辑时原位替换，下标失效按新增处理。返回新数组，不改入参。 */
export function upsertNode(nodes: readonly EditableFlowNode[], form: NodeForm, editingIndex: number | null): EditableFlowNode[] {
  const node = normalizeNodeForm(form)
  const editing = editingIndex !== null && Number.isInteger(editingIndex) && editingIndex >= 0 && editingIndex < nodes.length
  return editing ? nodes.map((item, index) => (index === editingIndex ? node : item)) : [...nodes, node]
}

/** 点「新增节点」时的拦截：链满了就提示契约里的话。可以新增时返回空字符串。 */
export function validateAddingNode(nodes: readonly EditableFlowNode[]): string {
  return nodes.length >= MAX_FLOW_NODES ? '审批节点最多 20 个' : ''
}

/** 单个节点的名称与审批人校验；节点名按去掉首尾空格后的算。 */
function nodeFieldError(node: EditableFlowNode): string {
  const name = node.name.trim()
  if (!name) {
    return '节点名不能为空'
  }
  if (name.length > MAX_NODE_NAME_LENGTH) {
    return '节点名最长 64 个字符'
  }
  if (node.approverSource === 'FIXED') {
    if (!node.approvers.length) {
      return `节点「${name}」至少配置一个审批人`
    }
    if (node.approvers.length > MAX_NODE_APPROVERS) {
      return `节点「${name}」的审批人最多 50 个`
    }
  }
  return ''
}

/**
 * 节点编辑弹窗的校验，返回第一条错误，合法时返回空字符串。
 * editingIndex 是正在编辑的节点在链里的下标，新增时为 null；链级限制只和链里其余节点比。
 */
export function validateNodeForm(form: NodeForm, nodes: readonly EditableFlowNode[], editingIndex: number | null = null): string {
  const node = normalizeNodeForm(form)
  const fieldError = nodeFieldError(node)
  if (fieldError) {
    return fieldError
  }
  const others = nodes.filter((_, index) => index !== editingIndex)
  if (node.approverSource === 'DEV_OWNER' && others.some(item => item.approverSource === 'DEV_OWNER')) {
    return '只能有一个节点的审批人取这张单的开发负责人'
  }
  if (others.some(item => item.name.trim() === node.name)) {
    return `节点名「${node.name}」重复`
  }
  return ''
}

/**
 * 保存节点链前的整条链校验，返回第一条错误，合法时返回空字符串。
 * 顺序：个数、逐个节点的名称与审批人、开发负责人节点的个数与审批方式、节点名重复。
 */
export function validateNodeChain(nodes: readonly EditableFlowNode[]): string {
  if (!nodes.length) {
    return '至少配置一个审批节点'
  }
  if (nodes.length > MAX_FLOW_NODES) {
    return '审批节点最多 20 个'
  }
  for (const node of nodes) {
    const fieldError = nodeFieldError(node)
    if (fieldError) {
      return fieldError
    }
  }
  if (nodes.filter(node => node.approverSource === 'DEV_OWNER').length > 1) {
    return '只能有一个节点的审批人取这张单的开发负责人'
  }
  if (nodes.some(node => node.approverSource === 'DEV_OWNER' && node.approveMode !== 'OR')) {
    return '审批人取这张单的开发负责人的节点只能是或签'
  }
  const names = new Set<string>()
  for (const node of nodes) {
    const name = node.name.trim()
    if (names.has(name)) {
      return `节点名「${name}」重复`
    }
    names.add(name)
  }
  return ''
}

/** 保存节点链的请求体：顺序即审批顺序；节点名去空格，取开发负责人的节点不带审批人。 */
export function buildNodeInputs(nodes: readonly EditableFlowNode[]): IntakeFlowNodeInput[] {
  return nodes.map(form => {
    const node = normalizeNodeForm(form)
    return {
      name: node.name,
      approveMode: node.approveMode,
      approverSource: node.approverSource,
      approvers: node.approvers,
    }
  })
}

/** 阶段处理人表格的一行；handlerRole 为空字符串表示还没选。 */
export interface StageHandlerRow {
  actionCode: string
  actionName: string
  handlerRole: IntakeStageHandlerRole | ''
}

export interface StageHandlerInput {
  actionCode: string
  handlerRole: IntakeStageHandlerRole
}

export const STAGE_HANDLER_ROLE_OPTIONS: ReadonlyArray<{ value: IntakeStageHandlerRole; label: string }> = [
  { value: 'APPLICANT', label: '需求提出人' },
  { value: 'DEV_OWNER', label: '研发负责人' },
  { value: 'TEST_OWNER', label: '测试负责人' },
  { value: 'ANY', label: '任何有权限的人' },
]

/** 还没保存过处理人的动作在表格里的初值，与 Design 3.7 的默认配置一致：验收通过归需求提出人，测试通过归测试负责人，其余归研发负责人。 */
const STAGE_HANDLER_DEFAULTS: Readonly<Record<string, IntakeStageHandlerRole>> = {
  CONFIRM_ACCEPTANCE: 'APPLICANT',
  PASS_TESTING: 'TEST_OWNER',
}

export function isStageHandlerRole(value: unknown): value is IntakeStageHandlerRole {
  return STAGE_HANDLER_ROLE_OPTIONS.some(option => option.value === value)
}

export function defaultStageHandlerRole(actionCode: string): IntakeStageHandlerRole {
  return STAGE_HANDLER_DEFAULTS[actionCode] ?? 'DEV_OWNER'
}

/**
 * 阶段处理人表格的行：按该类型的 actions 逐行列出，处理人取 handlers 里已保存的值，没保存过的用默认值。
 * handlers 里有、actions 里没有的动作不列出。
 */
export function stageHandlerRows(config: IntakeFlowConfig | null | undefined): StageHandlerRow[] {
  const saved = new Map((config?.handlers ?? []).map(handler => [handler.actionCode, handler.handlerRole]))
  return (config?.actions ?? []).map(action => {
    const role = saved.get(action.actionCode)
    return {
      actionCode: action.actionCode,
      actionName: action.actionName,
      handlerRole: isStageHandlerRole(role) ? role : defaultStageHandlerRole(action.actionCode),
    }
  })
}

/** 保存阶段处理人前的校验：每一行都要选了处理人角色。合法时返回空字符串。 */
export function validateStageHandlers(rows: readonly StageHandlerRow[]): string {
  const missing = rows.filter(row => !isStageHandlerRole(row.handlerRole)).map(row => row.actionCode)
  return missing.length ? `阶段处理人缺少动作：${missing.join('、')}` : ''
}

/** 保存阶段处理人的请求体，顺序即表格行的顺序；没选角色的行不带上（页面先校验，不会出现）。 */
export function buildStageHandlers(rows: readonly StageHandlerRow[]): StageHandlerInput[] {
  return rows.flatMap(row => (isStageHandlerRole(row.handlerRole) ? [{ actionCode: row.actionCode, handlerRole: row.handlerRole }] : []))
}

/**
 * 账号到姓名的对照表，节点链表格里显示审批人姓名用。
 * 候选接口是实时的，优先；已保存节点里的审批人补上保存后才停用、不在候选里的账号。
 */
export function buildApproverNameLookup(
  configs: readonly IntakeFlowConfig[] | null | undefined,
  options: readonly IntakeUserRef[] | null | undefined,
): Map<string, string> {
  const names = new Map<string, string>()
  const put = (user: IntakeUserRef) => {
    if (user.userName && user.displayName && !names.has(user.userName)) {
      names.set(user.userName, user.displayName)
    }
  }
  for (const option of options ?? []) {
    put(option)
  }
  const saved = (configs ?? []).flatMap(config => (config?.flow?.nodes ?? []).flatMap(node => node?.approvers ?? []))
  saved.forEach(put)
  return names
}

/** 审批人显示姓名；没有姓名时显示账号。 */
export function approverLabel(user: IntakeUserRef): string {
  return user.displayName || user.userName
}

/** 按账号查姓名，查不到时显示账号。 */
export function approverDisplayName(userName: string, names: ReadonlyMap<string, string>): string {
  return names.get(userName) || userName
}

/**
 * 弹窗里已选、但不在候选里的账号（保存后才停用的账号）。补成选项后标签才能显示成姓名；
 * 保存时后端会拒绝，提示「不是启用账号」。
 */
export function staleApproverOptions(
  selected: readonly string[],
  options: readonly IntakeUserRef[],
  names: ReadonlyMap<string, string>,
): IntakeUserRef[] {
  const known = new Set(options.map(option => option.userName))
  return selected
    .filter(userName => !known.has(userName))
    .map(userName => ({ userName, displayName: `${approverDisplayName(userName, names)}（当前不可选）` }))
}

/** 接口失败时给用户看的话：后端返回的 message 原样用，没有就用在页面上写好的那一句。 */
export function requestErrorMessage(error: unknown, fallback: string): string {
  const message = (error as { response?: { data?: { message?: unknown } } } | null)?.response?.data?.message
  return typeof message === 'string' && message ? message : fallback
}
