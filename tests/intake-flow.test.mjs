import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

/**
 * REQ-d4ba7da5 T-11「需求审批流配置」页的纯逻辑：页签与状态、节点链的编辑与校验、保存请求体、阶段处理人表格。
 * 校验的提示语逐条对照接口契约第 4 节；规则都在后端，这里只验证页面提前拦的那一层。
 */
const {
  APPROVE_MODE_LABELS,
  APPROVER_SOURCE_LABELS,
  INTAKE_FLOW_TYPE_CODES,
  INTAKE_FLOW_TYPE_LABELS,
  MAX_FLOW_NODES,
  MAX_NODE_APPROVERS,
  MAX_NODE_NAME_LENGTH,
  STAGE_HANDLER_ROLE_OPTIONS,
  approverDisplayName,
  approverLabel,
  buildApproverNameLookup,
  buildNodeInputs,
  buildStageHandlers,
  createNodeForm,
  defaultStageHandlerRole,
  editableNodesFromFlow,
  flowStateDetail,
  flowStateLabel,
  flowStatusText,
  formatFlowTime,
  mergeFlowConfig,
  moveNode,
  normalizeNodeForm,
  removeNode,
  requestErrorMessage,
  resolveFlowState,
  savedVersionText,
  splitConfigsByType,
  stageHandlerRows,
  staleApproverOptions,
  upsertNode,
  validateAddingNode,
  validateNodeChain,
  validateNodeForm,
  validateStageHandlers,
  withApproverSource,
} = await loadTsModule(new URL('../src/views/system/intakeFlowConfig.ts', import.meta.url))

const DEV_OWNER_ONLY = '只能有一个节点的审批人取这张单的开发负责人'

const user = (userName, displayName) => ({ userName, displayName })
const fixed = (name, approvers = ['alice'], approveMode = 'OR') => ({ name, approveMode, approverSource: 'FIXED', approvers })
const devOwner = name => ({ name, approveMode: 'OR', approverSource: 'DEV_OWNER', approvers: [] })
const many = count => Array.from({ length: count }, (_, index) => `user${index}`)
const namesOf = nodes => nodes.map(node => node.name)

/** 接口返回的一个节点：审批人是账号加姓名。 */
const savedNode = (seq, node, displayNames = {}) => ({
  seq, name: node.name, approveMode: node.approveMode, approverSource: node.approverSource,
  approvers: node.approvers.map(userName => user(userName, displayNames[userName] || userName)),
})
const flow = (nodes, version = 3, enabled = true) => ({
  flowId: 11, version, enabled, updatedBy: 'shihao', updatedAt: '2026-12-23T10:20:30', nodes,
})
const action = (actionCode, actionName = actionCode) => ({ actionCode, actionName })
const handler = (actionCode, handlerRole, actionName = actionCode) => ({
  actionCode, actionName, handlerRole, handlerRoleName: handlerRole, updatedBy: 'admin', updatedAt: '2026-12-23T09:00:00',
})
const config = (requirementTypeCode, extra = {}) => ({
  requirementTypeCode, requirementType: INTAKE_FLOW_TYPE_LABELS[requirementTypeCode], flow: null, handlers: [], actions: [], ...extra,
})

test('页签固定两个；接口返回的配置按类型码分开，保存后替换同类型的那一项', () => {
  assert.deepEqual(INTAKE_FLOW_TYPE_CODES, ['DEVELOPMENT', 'OPERATIONS'])
  assert.deepEqual(INTAKE_FLOW_TYPE_LABELS, { DEVELOPMENT: '研发需求', OPERATIONS: '数据提取/运维' })
  assert.deepEqual(APPROVE_MODE_LABELS, { OR: '或签', AND: '会签' })
  assert.deepEqual(APPROVER_SOURCE_LABELS, { FIXED: '固定成员', DEV_OWNER: '这张单的开发负责人' })

  const development = config('DEVELOPMENT')
  const operations = config('OPERATIONS')
  const unknown = config('MAINTENANCE')
  const split = splitConfigsByType([operations, unknown, development, config('DEVELOPMENT', { flow: flow([]) })])
  assert.equal(split.DEVELOPMENT, development, '同一类型取第一项')
  assert.equal(split.OPERATIONS, operations)
  for (const empty of [undefined, null, 'x', {}]) {
    assert.deepEqual(splitConfigsByType(empty), { DEVELOPMENT: undefined, OPERATIONS: undefined })
  }

  const updated = config('OPERATIONS', { flow: flow([]) })
  assert.deepEqual(mergeFlowConfig([development, operations], updated), [development, updated])
  assert.deepEqual(mergeFlowConfig([development], updated), [development, updated], '列表里没有这一项就追加')
  assert.equal(operations.flow, null, '不改原来的对象')
})

test('状态：有启用的流程是已启用；没有流程是未配置，刚在页面上停用过则是已停用', () => {
  const enabled = flow([savedNode(1, fixed('业务'))])
  assert.deepEqual(resolveFlowState(config('DEVELOPMENT', { flow: enabled })), { kind: 'ENABLED', flow: enabled })
  const off = flow([], 2, false)
  assert.deepEqual(resolveFlowState(config('DEVELOPMENT', { flow: off })), { kind: 'DISABLED', flow: off })
  assert.deepEqual(resolveFlowState(config('DEVELOPMENT')), { kind: 'UNCONFIGURED', flow: null })
  assert.deepEqual(resolveFlowState(undefined), { kind: 'UNCONFIGURED', flow: null })
  assert.deepEqual(resolveFlowState(null, true), { kind: 'DISABLED', flow: null }, '停用后接口不再返回流程，凭这次停用显示已停用')
  assert.deepEqual(resolveFlowState(config('OPERATIONS', { flow: enabled }), true), { kind: 'ENABLED', flow: enabled }, '有启用的流程时以流程为准')
})

test('状态文字：已启用带版本、更新人、更新时间，缺哪项省哪项', () => {
  const full = { kind: 'ENABLED', flow: { flowId: 1, version: 3, enabled: true, updatedBy: 'shihao', updatedAt: '2026-12-23T10:20:30', nodes: [] } }
  assert.equal(flowStatusText(full), '已启用（第 3 版，shihao 于 2026-12-23 10:20:30 更新）')
  assert.equal(flowStateLabel(full.kind), '已启用')
  assert.equal(flowStateDetail(full), '第 3 版，shihao 于 2026-12-23 10:20:30 更新')
  assert.equal(flowStatusText({ kind: 'ENABLED', flow: { ...full.flow, updatedBy: null } }), '已启用（第 3 版，于 2026-12-23 10:20:30 更新）')
  assert.equal(flowStatusText({ kind: 'DISABLED', flow: { ...full.flow, enabled: false, version: 2 } }), '已停用（第 2 版，shihao 于 2026-12-23 10:20:30 更新）')
  assert.equal(flowStatusText({ kind: 'ENABLED', flow: { ...full.flow, updatedAt: null } }), '已启用（第 3 版，shihao 更新）')
  assert.equal(flowStatusText({ kind: 'ENABLED', flow: { ...full.flow, updatedBy: null, updatedAt: null } }), '已启用（第 3 版）')
  assert.equal(flowStatusText({ kind: 'DISABLED', flow: null }), '已停用')
  assert.equal(flowStatusText({ kind: 'UNCONFIGURED', flow: null }), '未配置')
  assert.equal(flowStateDetail({ kind: 'UNCONFIGURED', flow: null }), '')
  assert.equal(formatFlowTime('2026-12-24T00:00:05.123'), '2026-12-24 00:00:05')
  assert.equal(formatFlowTime(undefined), '')

  assert.equal(savedVersionText(config('DEVELOPMENT', { flow: flow([], 4) })), '已保存，当前为第 4 版')
  assert.equal(savedVersionText(config('DEVELOPMENT')), '已保存')
  assert.equal(savedVersionText(null), '已保存')
})

test('从已保存的流程生成节点链：按 seq 排序，审批人只留账号，取开发负责人的节点归一成或签且不带审批人', () => {
  const source = flow([
    savedNode(2, devOwner('开发负责人确认')),
    savedNode(1, fixed('业务负责人', ['zhangsan', 'lisi'], 'AND'), { zhangsan: '张三', lisi: '李四' }),
  ])
  const copy = JSON.parse(JSON.stringify(source))
  assert.deepEqual(editableNodesFromFlow(source), [
    { name: '业务负责人', approveMode: 'AND', approverSource: 'FIXED', approvers: ['zhangsan', 'lisi'] },
    { name: '开发负责人确认', approveMode: 'OR', approverSource: 'DEV_OWNER', approvers: [] },
  ])
  assert.deepEqual(source, copy, '不改接口返回的对象')
  assert.deepEqual(editableNodesFromFlow(null), [])
  assert.deepEqual(editableNodesFromFlow(undefined), [])
})

test('上移下移删除都不改原数组；到头或下标无效时内容不变', () => {
  const chain = [fixed('A'), fixed('B'), fixed('C')]
  assert.deepEqual(namesOf(moveNode(chain, 1, -1)), ['B', 'A', 'C'])
  assert.deepEqual(namesOf(moveNode(chain, 1, 1)), ['A', 'C', 'B'])
  assert.deepEqual(moveNode(chain, 0, -1), chain)
  assert.deepEqual(moveNode(chain, 2, 1), chain)
  for (const index of [-1, 3, 1.5, Number.NaN]) {
    assert.deepEqual(moveNode(chain, index, -1), chain)
  }
  assert.notEqual(moveNode(chain, 0, -1), chain, '到头时也返回副本')
  assert.deepEqual(namesOf(removeNode(chain, 1)), ['A', 'C'])
  assert.deepEqual(namesOf(chain), ['A', 'B', 'C'])
})

test('节点弹窗的校验提示语与契约一致，返回第一条错误', () => {
  assert.equal(MAX_NODE_NAME_LENGTH, 64)
  assert.equal(MAX_NODE_APPROVERS, 50)
  const cases = [
    ['节点名不能为空', { ...createNodeForm(), name: '   ' }],
    ['节点名最长 64 个字符', { ...createNodeForm(), name: '节'.repeat(MAX_NODE_NAME_LENGTH + 1) }],
    ['节点「评审」至少配置一个审批人', { ...createNodeForm(), name: ' 评审 ', approvers: [] }],
    ['节点「评审」的审批人最多 50 个', { ...createNodeForm(), name: '评审', approvers: many(MAX_NODE_APPROVERS + 1) }],
    [DEV_OWNER_ONLY, devOwner('开发负责人确认')],
    ['节点名「评审」重复', fixed('评审')],
  ]
  const chain = [fixed('评审'), devOwner('开发负责人确认')]
  for (const [message, form] of cases) {
    assert.equal(validateNodeForm(form, chain), message, JSON.stringify(form.name))
  }
  const edge = { ...createNodeForm(), name: '节'.repeat(MAX_NODE_NAME_LENGTH), approvers: many(MAX_NODE_APPROVERS) }
  assert.equal(validateNodeForm(edge, []), '', '正好 64 个字、50 个审批人通过')

  // 链级限制只和其余节点比：编辑自己时名字和「取开发负责人」都可以沿用
  assert.equal(validateNodeForm(devOwner('开发负责人确认'), chain, 1), '')
  assert.equal(validateNodeForm(fixed('评审'), chain, 0), '')
  assert.equal(validateNodeForm(devOwner('再确认'), chain, 0), DEV_OWNER_ONLY)
  assert.equal(validateNodeForm(fixed('开发负责人确认'), chain, 0), '节点名「开发负责人确认」重复')
})

test('选「这张单的开发负责人」时审批方式固定为或签；改回固定成员时保留之前选的审批人', () => {
  assert.deepEqual(createNodeForm(), { name: '', approveMode: 'OR', approverSource: 'FIXED', approvers: [] })
  const countersign = fixed('会签节点', ['alice'], 'AND')
  const switched = withApproverSource(countersign, 'DEV_OWNER')
  assert.equal(switched.approverSource, 'DEV_OWNER')
  assert.equal(switched.approveMode, 'OR')
  assert.deepEqual(switched.approvers, ['alice'], '表单里先留着，确定时才清空')
  assert.deepEqual(withApproverSource(switched, 'FIXED'), { ...countersign, approveMode: 'OR' })
  assert.equal(countersign.approveMode, 'AND', '不改入参')
  assert.deepEqual(normalizeNodeForm({ ...devOwner('确认'), approveMode: 'AND', approvers: ['alice'] }), devOwner('确认'))
  assert.deepEqual(normalizeNodeForm(fixed('  评审  ', ['alice', 'bob', 'alice'])), fixed('评审', ['alice', 'bob']))
})

test('新增追加到链尾、编辑原位替换、下标失效按新增处理；链满 20 个后不能再新增', () => {
  const chain = [fixed('A'), fixed('B')]
  assert.deepEqual(namesOf(upsertNode(chain, fixed('C'), null)), ['A', 'B', 'C'])
  assert.deepEqual(upsertNode(chain, fixed(' C ', ['bob']), 1), [fixed('A'), fixed('C', ['bob'])])
  assert.deepEqual(namesOf(upsertNode(chain, fixed('C'), 5)), ['A', 'B', 'C'])
  assert.deepEqual(namesOf(upsertNode(chain, fixed('C'), -1)), ['A', 'B', 'C'])
  assert.deepEqual(namesOf(chain), ['A', 'B'])

  assert.equal(MAX_FLOW_NODES, 20)
  assert.equal(validateAddingNode(chain), '')
  assert.equal(validateAddingNode(many(MAX_FLOW_NODES - 1).map((_, index) => fixed(`节点${index}`))), '')
  assert.equal(validateAddingNode(many(MAX_FLOW_NODES).map((_, index) => fixed(`节点${index}`))), '审批节点最多 20 个')
})

test('整条链校验：条数、单个节点、开发负责人节点的个数与审批方式、节点名重复，提示语与契约一致', () => {
  const twenty = many(MAX_FLOW_NODES).map((_, index) => fixed(`节点${index}`))
  assert.equal(validateNodeChain([]), '至少配置一个审批节点')
  assert.equal(validateNodeChain(twenty), '', '正好 20 个节点通过')
  assert.equal(validateNodeChain([...twenty, fixed('多出来的')]), '审批节点最多 20 个')
  assert.equal(validateNodeChain([devOwner('一级'), devOwner('二级')]), DEV_OWNER_ONLY)
  assert.equal(validateNodeChain([{ ...devOwner('一级'), approveMode: 'AND' }]), '审批人取这张单的开发负责人的节点只能是或签')
  assert.equal(validateNodeChain([fixed('评审'), devOwner('确认'), fixed(' 评审 ')]), '节点名「评审」重复')
  assert.equal(validateNodeChain([fixed('  ')]), '节点名不能为空')
  assert.equal(validateNodeChain([fixed('节'.repeat(MAX_NODE_NAME_LENGTH + 1))]), '节点名最长 64 个字符')
  assert.equal(validateNodeChain([fixed('评审', [])]), '节点「评审」至少配置一个审批人')
  assert.equal(validateNodeChain([fixed('评审', many(MAX_NODE_APPROVERS + 1))]), '节点「评审」的审批人最多 50 个')
  assert.equal(validateNodeChain([fixed('业务', ['zhangsan', 'lisi'], 'AND'), devOwner('开发负责人确认'), fixed('技术', ['wangwu'])]), '')
})

test('保存节点链的请求体：顺序不变、节点名去空格、取开发负责人的节点不带审批人、只有契约里的四个字段', () => {
  const body = buildNodeInputs([
    fixed('  业务负责人  ', ['zhangsan', 'lisi'], 'AND'),
    { ...devOwner('开发负责人确认'), approvers: ['stale'] },
    fixed('技术总监'),
  ])
  assert.deepEqual(body, [
    { name: '业务负责人', approveMode: 'AND', approverSource: 'FIXED', approvers: ['zhangsan', 'lisi'] },
    { name: '开发负责人确认', approveMode: 'OR', approverSource: 'DEV_OWNER', approvers: [] },
    { name: '技术总监', approveMode: 'OR', approverSource: 'FIXED', approvers: ['alice'] },
  ])
  for (const node of body) {
    assert.deepEqual(Object.keys(node), ['name', 'approveMode', 'approverSource', 'approvers'])
  }
  assert.deepEqual(buildNodeInputs([]), [])
})

test('阶段处理人的初值：取已保存的配置，没保存过的按默认值', () => {
  assert.deepEqual(STAGE_HANDLER_ROLE_OPTIONS, [
    { value: 'APPLICANT', label: '需求提出人' },
    { value: 'DEV_OWNER', label: '研发负责人' },
    { value: 'TEST_OWNER', label: '测试负责人' },
    { value: 'ANY', label: '任何有权限的人' },
  ])
  const saved = config('DEVELOPMENT', {
    actions: [action('START_CLARIFICATION', '开始澄清'), action('PASS_TESTING', '测试通过'), action('CONFIRM_ACCEPTANCE', '验收通过'), action('CLOSE_REQUIREMENT', '关闭需求')],
    handlers: [handler('START_CLARIFICATION', 'ANY', '开始澄清'), handler('LEGACY_ACTION', 'TEST_OWNER')],
  })
  assert.deepEqual(stageHandlerRows(saved), [
    { actionCode: 'START_CLARIFICATION', actionName: '开始澄清', handlerRole: 'ANY' },
    { actionCode: 'PASS_TESTING', actionName: '测试通过', handlerRole: 'TEST_OWNER' },
    { actionCode: 'CONFIRM_ACCEPTANCE', actionName: '验收通过', handlerRole: 'APPLICANT' },
    { actionCode: 'CLOSE_REQUIREMENT', actionName: '关闭需求', handlerRole: 'DEV_OWNER' },
  ])
  // 认不出的角色值也用默认值
  const unknownRole = config('OPERATIONS', { actions: [action('CONFIRM_RECORDED', '确认收录')], handlers: [handler('CONFIRM_RECORDED', 'WHO')] })
  assert.deepEqual(stageHandlerRows(unknownRole), [{ actionCode: 'CONFIRM_RECORDED', actionName: '确认收录', handlerRole: 'DEV_OWNER' }])
  assert.deepEqual(stageHandlerRows(null), [])
  assert.equal(defaultStageHandlerRole('ROLLBACK_STAGE'), 'DEV_OWNER')
})

test('阶段处理人每一行都选了才能提交，提示缺少的动作码；请求体只带动作码与角色', () => {
  const rows = [
    { actionCode: 'START_CLARIFICATION', actionName: '开始澄清', handlerRole: 'DEV_OWNER' },
    { actionCode: 'PASS_TESTING', actionName: '测试通过', handlerRole: '' },
    { actionCode: 'CONFIRM_ACCEPTANCE', actionName: '验收通过', handlerRole: '' },
  ]
  assert.equal(validateStageHandlers(rows), '阶段处理人缺少动作：PASS_TESTING、CONFIRM_ACCEPTANCE')
  assert.equal(validateStageHandlers([]), '')
  const body = buildStageHandlers(rows)
  assert.deepEqual(body, [{ actionCode: 'START_CLARIFICATION', handlerRole: 'DEV_OWNER' }], '没选角色的行不带上')
  assert.deepEqual(Object.keys(body[0]), ['actionCode', 'handlerRole'])
  assert.deepEqual(buildStageHandlers([{ ...rows[1], handlerRole: 'APPLICANT' }]), [{ actionCode: 'PASS_TESTING', handlerRole: 'APPLICANT' }])
})

test('审批人显示姓名：候选优先，已保存节点里补齐；不在候选里的已选账号补成带说明的选项', () => {
  const saved = config('DEVELOPMENT', {
    flow: flow([{
      seq: 1, name: '业务', approveMode: 'OR', approverSource: 'FIXED',
      approvers: [user('gone', '离职的人'), user('alice', '旧姓名'), user('nameless', '')],
    }]),
  })
  const names = buildApproverNameLookup([saved], [user('alice', '爱丽丝')])
  assert.deepEqual([...names], [['alice', '爱丽丝'], ['gone', '离职的人']])
  assert.equal(buildApproverNameLookup(null, null).size, 0)
  assert.equal(approverDisplayName('alice', names), '爱丽丝')
  assert.equal(approverDisplayName('stranger', names), 'stranger')
  assert.equal(approverLabel(user('zhangsan', '张三')), '张三')
  assert.equal(approverLabel(user('zhangsan', '')), 'zhangsan')

  const options = [user('alice', '爱丽丝')]
  assert.deepEqual(staleApproverOptions(['alice', 'gone', 'unknown'], options, names), [
    { userName: 'gone', displayName: '离职的人（当前不可选）' },
    { userName: 'unknown', displayName: 'unknown（当前不可选）' },
  ])
  assert.deepEqual(staleApproverOptions([], options, names), [])
})

test('接口失败时后端返回的 message 原样给出，没有时用页面写好的那一句', () => {
  assert.equal(
    requestErrorMessage({ response: { status: 400, data: { message: DEV_OWNER_ONLY } } }, '保存节点链失败'),
    DEV_OWNER_ONLY,
  )
  assert.equal(requestErrorMessage({ response: { status: 403, data: { message: '没有权限' } } }, '保存节点链失败'), '没有权限')
  const failures = [
    undefined, null, new Error('Network Error'), {}, { response: {} }, { response: { data: {} } },
    { response: { data: { message: '' } } }, { response: { data: { message: { code: 1 } } } },
  ]
  for (const failure of failures) {
    assert.equal(requestErrorMessage(failure, '保存节点链失败'), '保存节点链失败')
  }
})
