import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

// intakeRequests.ts 是需求单页面的纯逻辑，运行时只依赖 constants/businessLine（业务线的展示写法），用能跟随相对导入的加载器
const mod = await loadTsModule(new URL('../src/views/intake/intakeRequests.ts', import.meta.url))

const user = (userName, displayName = '') => ({ userName, displayName })
const node = (seq, status, extra = {}) => ({
  seq,
  name: `节点${seq}`,
  approveMode: 'OR',
  approverSource: 'FIXED',
  status,
  startedAt: null,
  finishedAt: null,
  approvers: [],
  ...extra,
})
const round = (roundNo, status, nodes, extra = {}) => ({
  roundNo,
  flowId: 1,
  status,
  currentNodeSeq: null,
  submittedAt: '2026-12-01T01:00:00',
  finishedAt: null,
  nodes,
  decisions: [],
  ...extra,
})
const detail = (extra = {}) => ({ status: 'APPROVING', rounds: [], currentNodeName: null, allowedActions: [], ...extra })
const file = (name, size) => ({ name, size })
const MB = 1024 * 1024

test('状态文案与标签颜色覆盖四种状态，不认识的状态原样显示', () => {
  assert.deepEqual(mod.INTAKE_REQUEST_STATUS_META.map(item => [item.code, item.label, item.tagType]), [
    ['APPROVING', '审批中', 'primary'],
    ['APPROVED', '已通过', 'success'],
    ['REJECTED', '已驳回', 'danger'],
    ['WITHDRAWN', '已撤回', 'info'],
  ])
  const metaOf = status => {
    const { label, tagType } = mod.intakeRequestStatusMeta(status)
    return { label, tagType }
  }
  assert.deepEqual(metaOf('REJECTED'), { label: '已驳回', tagType: 'danger' })
  assert.deepEqual(metaOf('SOMETHING_NEW'), { label: 'SOMETHING_NEW', tagType: 'info' })
  assert.deepEqual(mod.intakeRequestStatusMeta(null), { label: '—', tagType: 'info' })
})

test('动作、处理记录、审批方式与审批人来源的中文文案', () => {
  assert.deepEqual(mod.INTAKE_REQUEST_ACTION_LABELS, {
    WITHDRAW: '撤回',
    RESUBMIT: '修改并重新提交',
    APPROVE: '同意',
    REJECT: '驳回',
  })
  assert.deepEqual(mod.INTAKE_REQUEST_DECISION_LABELS, {
    SUBMIT: '提交',
    RESUBMIT: '重新提交',
    APPROVE: '同意',
    REJECT: '驳回',
    WITHDRAW: '撤回',
  })
  assert.deepEqual(mod.INTAKE_REQUEST_APPROVE_MODE_LABELS, { OR: '或签', AND: '会签' })
  assert.deepEqual(mod.INTAKE_REQUEST_APPROVER_SOURCE_LABELS, { FIXED: '固定审批人', DEV_OWNER: '开发负责人' })
})

test('节点状态对应标签颜色与步骤条状态，未通过和已取消都不画成通过', () => {
  assert.deepEqual(mod.INTAKE_REQUEST_NODE_STATUS_META.APPROVING, { label: '审批中', tagType: 'warning', step: 'process' })
  assert.deepEqual(mod.INTAKE_REQUEST_NODE_STATUS_META.APPROVED, { label: '已通过', tagType: 'success', step: 'success' })
  assert.deepEqual(mod.INTAKE_REQUEST_NODE_STATUS_META.REJECTED, { label: '已驳回', tagType: 'danger', step: 'error' })
  assert.deepEqual(mod.INTAKE_REQUEST_NODE_STATUS_META.WAITING, { label: '未开始', tagType: 'info', step: 'wait' })
  assert.deepEqual(mod.INTAKE_REQUEST_NODE_STATUS_META.CANCELLED, { label: '已取消', tagType: 'info', step: 'wait' })
})

test('是否属 ETC 只对数据提取 / 运维有意义：其余类型写「不适用」，没填的写「—」', () => {
  assert.equal(mod.intakeRequestEtcText('研发需求', true), '不适用')
  assert.equal(mod.intakeRequestEtcText(null, false), '不适用')
  assert.equal(mod.intakeRequestEtcText('数据提取/运维', true), '是')
  assert.equal(mod.intakeRequestEtcText('数据提取/运维', false), '否')
  assert.equal(mod.intakeRequestEtcText('数据提取/运维', null), '—')
})

test('人名优先显示名，其次账号，都没有写「—」；多人用顿号隔开', () => {
  assert.equal(mod.intakeRequestPersonText('石浩', 'shihao'), '石浩')
  assert.equal(mod.intakeRequestPersonText(null, 'shihao'), 'shihao')
  assert.equal(mod.intakeRequestPersonText('  ', 'shihao'), 'shihao')
  assert.equal(mod.intakeRequestPersonText(null, null), '—')
  assert.equal(mod.intakeRequestUserNames([user('shihao', '石浩'), user('cairui')]), '石浩、cairui')
  assert.equal(mod.intakeRequestUserNames([]), '')
  assert.equal(mod.intakeRequestUserNames(undefined), '')
})

test('最新一轮取轮次号最大的，正在审批的节点先按当前节点序号找、找不到再按状态找', () => {
  const older = round(1, 'WITHDRAWN', [node(1, 'APPROVED'), node(2, 'CANCELLED')])
  const latest = round(2, 'APPROVING', [node(1, 'APPROVED'), node(2, 'APPROVING'), node(3, 'WAITING')], { currentNodeSeq: 2 })
  assert.deepEqual(mod.intakeRequestRoundsDesc([older, latest]).map(item => item.roundNo), [2, 1])
  assert.deepEqual(mod.intakeRequestRoundsDesc(undefined), [])
  assert.equal(mod.intakeRequestLatestRound([older, latest]), latest)
  assert.equal(mod.intakeRequestLatestRound([]), null)
  assert.equal(mod.intakeRequestLatestRound(undefined), null)

  assert.equal(mod.intakeRequestActiveNode(latest)?.seq, 2)
  // 没有当前节点序号时按状态找
  const noSeq = round(2, 'APPROVING', [node(1, 'APPROVED'), node(2, 'APPROVING')])
  assert.equal(mod.intakeRequestActiveNode(noSeq)?.seq, 2)
  // 序号指着的节点不存在时也退回按状态找
  const staleSeq = { ...noSeq, currentNodeSeq: 9 }
  assert.equal(mod.intakeRequestActiveNode(staleSeq)?.seq, 2)
  assert.equal(mod.intakeRequestActiveNode(round(1, 'APPROVED', [node(1, 'APPROVED')])), null)
  assert.equal(mod.intakeRequestActiveNode(null), null)
})

test('「现在轮到谁」：审批中写当前节点与审批人，其余状态没有', () => {
  const approving = detail({
    currentNodeName: '研发负责人审批',
    rounds: [round(1, 'APPROVING', [
      node(1, 'APPROVED'),
      node(2, 'APPROVING', { name: '部门审批', approveMode: 'AND', approvers: [user('shihao', '石浩'), user('cairui')] }),
    ], { currentNodeSeq: 2 })],
  })
  assert.equal(mod.intakeRequestCurrentApproverText(approving), '当前节点「部门审批」，轮到 石浩、cairui（会签）')
  // 详情里找不到正在审批的节点时，退回列表带的当前节点名
  assert.equal(
    mod.intakeRequestCurrentApproverText(detail({ status: 'APPROVING', currentNodeName: '总经理审批', rounds: [] })),
    '当前节点「总经理审批」',
  )
  assert.equal(mod.intakeRequestCurrentApproverText(detail({ status: 'APPROVING', rounds: [] })), null)
  assert.equal(
    mod.intakeRequestCurrentApproverText({ ...approving, status: 'APPROVED' }),
    null,
  )
  assert.equal(mod.intakeRequestCurrentApproverText(null), null)
})

test('能做什么只看详情的 allowedActions，不按状态推断', () => {
  assert.deepEqual(mod.intakeRequestAllowedActions(null), [])
  assert.deepEqual(mod.intakeRequestAllowedActions({ allowedActions: undefined }), [])
  const allowed = detail({ allowedActions: ['APPROVE', 'REJECT'] })
  assert.equal(mod.intakeRequestCan(allowed, 'APPROVE'), true)
  assert.equal(mod.intakeRequestCan(allowed, 'WITHDRAW'), false)
  // 审批中但没有 WITHDRAW（例如没有新建权限的人）时不能撤回
  assert.equal(mod.intakeRequestCan(detail({ status: 'APPROVING', allowedActions: [] }), 'WITHDRAW'), false)
})

test('列表行的操作入口按范围与状态给出：我提的看状态，待我审批给同意与驳回，我已处理的没有', () => {
  assert.deepEqual(mod.intakeRequestRowEntries({ status: 'APPROVING' }, 'mine'), ['WITHDRAW'])
  assert.deepEqual(mod.intakeRequestRowEntries({ status: 'REJECTED' }, 'mine'), ['RESUBMIT'])
  assert.deepEqual(mod.intakeRequestRowEntries({ status: 'WITHDRAWN' }, 'mine'), ['RESUBMIT'])
  assert.deepEqual(mod.intakeRequestRowEntries({ status: 'APPROVED' }, 'mine'), [])
  assert.deepEqual(mod.intakeRequestRowEntries({ status: 'APPROVING' }, 'pending'), ['APPROVE', 'REJECT'])
  assert.deepEqual(mod.intakeRequestRowEntries({ status: 'APPROVED' }, 'pending'), [])
  assert.deepEqual(mod.intakeRequestRowEntries({ status: 'APPROVING' }, 'handled'), [])
  assert.match(mod.intakeRequestIntentRefused('WITHDRAW'), /不能撤回/)
  assert.match(mod.intakeRequestIntentRefused('RESUBMIT'), /不能重新提交/)
  assert.match(mod.intakeRequestIntentRefused('APPROVE'), /不需要你处理/)
  assert.equal(mod.intakeRequestIntentRefused(undefined), '')
})

test('审批校验：驳回意见必填，提示语与后端一致；同意可以不填意见', () => {
  assert.equal(mod.validateIntakeRequestDecision({ action: 'REJECT', opinion: '' }), '请填写驳回意见')
  assert.equal(mod.validateIntakeRequestDecision({ action: 'REJECT', opinion: '   ' }), '请填写驳回意见')
  assert.equal(mod.validateIntakeRequestDecision({ action: 'REJECT', opinion: null }), '请填写驳回意见')
  assert.equal(mod.validateIntakeRequestDecision({ action: 'REJECT', opinion: '需求描述不清' }), null)
  assert.equal(mod.validateIntakeRequestDecision({ action: 'APPROVE', opinion: '' }), null)
  assert.equal(mod.validateIntakeRequestDecision({ action: null, opinion: '' }), '请选择同意或驳回')
  assert.equal(mod.validateIntakeRequestDecision({ action: 'SUBMIT', opinion: '' }), '请选择同意或驳回')
})

test('审批请求体：意见去首尾空格，没写就不传', () => {
  assert.deepEqual(mod.buildIntakeRequestDecisionRequest({ action: 'REJECT', opinion: '  范围太大  ' }), {
    action: 'REJECT',
    opinion: '范围太大',
  })
  assert.deepEqual(mod.buildIntakeRequestDecisionRequest({ action: 'APPROVE', opinion: '   ' }), { action: 'APPROVE' })
  assert.deepEqual(mod.buildIntakeRequestDecisionRequest({ action: 'APPROVE', opinion: null }), { action: 'APPROVE' })
  assert.equal(mod.intakeRequestDecisionSuccessText('APPROVE'), '已同意该需求单')
  assert.equal(mod.intakeRequestDecisionSuccessText('REJECT'), '已驳回该需求单')
})

test('重新提交的表单从详情取初值，空的都归成空串或 null', () => {
  const values = mod.intakeRequestFormFromDetail({
    requirementType: '数据提取/运维',
    title: '标题',
    summary: '描述',
    subsidiary: '子公司',
    businessLineCode: 'BL000002',
    devOwnerUserName: 'dev1',
    qualityOwnerUserName: null,
    expectedDate: null,
    estimatedEffort: '3 人天',
    etcBusiness: false,
    remark: null,
  })
  assert.deepEqual(values, {
    requirementType: '数据提取/运维',
    title: '标题',
    summary: '描述',
    subsidiary: '子公司',
    businessLineCode: 'BL000002',
    devOwnerUserName: 'dev1',
    qualityOwnerUserName: '',
    expectedDate: '',
    estimatedEffort: '3 人天',
    etcBusiness: false,
    remark: '',
  })
  // 研发需求的 ETC 是 null，原样保留，不在表单里替用户选「是」或「否」
  const development = mod.intakeRequestFormFromDetail({
    requirementType: '研发需求', title: '标题', summary: '简介', subsidiary: '子公司', businessLineCode: 'BL000001',
    devOwnerUserName: 'dev1', qualityOwnerUserName: 'qa1', expectedDate: '2026-12-20', estimatedEffort: null,
    etcBusiness: null, remark: '备注',
  })
  assert.equal(development.etcBusiness, null)
  assert.equal(development.expectedDate, '2026-12-20')
  assert.equal(development.qualityOwnerUserName, 'qa1')
  assert.equal(development.remark, '备注')
})

test('附件限制：最多 6 个（含保留的旧附件）、单个不超过 20 MB、合计不超过 50 MB，超限整批不收', () => {
  const current = [file('a.pdf', MB)]
  const ok = mod.mergeIntakeRequestResubmitFiles(current, [file('b.docx', 2 * MB)], 3)
  assert.equal(ok.error, null)
  assert.deepEqual(ok.files.map(item => item.name), ['a.pdf', 'b.docx'])

  const tooMany = mod.mergeIntakeRequestResubmitFiles([file('a.pdf', 1)], [file('b.pdf', 1), file('c.pdf', 1)], 4)
  assert.equal(tooMany.error, '附件最多 6 个')
  assert.deepEqual(tooMany.files.map(item => item.name), ['a.pdf'])

  const tooBig = mod.mergeIntakeRequestResubmitFiles([], [file('big.zip', 20 * MB + 1)])
  assert.equal(tooBig.error, '单个附件不能超过 20 MB')
  assert.deepEqual(tooBig.files, [])
  assert.equal(mod.mergeIntakeRequestResubmitFiles([], [file('edge.zip', 20 * MB)]).error, null)

  const tooHeavy = mod.mergeIntakeRequestResubmitFiles([file('a.zip', 17 * MB)], [file('b.zip', 17 * MB), file('c.zip', 17 * MB)])
  assert.equal(tooHeavy.error, '附件总大小不能超过 50 MB')
  assert.deepEqual(tooHeavy.files.map(item => item.name), ['a.zip'])
  assert.equal(mod.mergeIntakeRequestResubmitFiles([], [file('a.zip', 20 * MB), file('b.zip', 20 * MB), file('c.zip', 10 * MB)]).error, null)

  // 没选新文件时原列表不变、不报错
  assert.deepEqual(mod.mergeIntakeRequestResubmitFiles(current, [], 5), { files: current, error: null })
})

test('附件下载路径去掉 http 实例已经带的 /api 前缀，前缀对不上时原样返回', () => {
  assert.equal(
    mod.intakeRequestAttachmentApiPath('/api/intake-requests/12/attachments/34', '/api'),
    '/intake-requests/12/attachments/34',
  )
  assert.equal(
    mod.intakeRequestAttachmentApiPath('/api/intake-requests/12/attachments/34', '/api/'),
    '/intake-requests/12/attachments/34',
  )
  assert.equal(mod.intakeRequestAttachmentApiPath('/api/intake-requests/12/attachments/34', ''), '/api/intake-requests/12/attachments/34')
  assert.equal(mod.intakeRequestAttachmentApiPath('/api/intake-requests/12/attachments/34', undefined), '/api/intake-requests/12/attachments/34')
  assert.equal(mod.intakeRequestAttachmentApiPath('/api/intake-requests/12/attachments/34', '/gateway'), '/api/intake-requests/12/attachments/34')
})

test('失败提示：后端的 message 原样显示，没有后端文案的请求失败用兜底文案', () => {
  assert.equal(
    mod.intakeRequestErrorText({ isAxiosError: true, message: 'Request failed with status code 400', response: { data: { message: '该节点已由张三处理' } } }, '审批未完成'),
    '该节点已由张三处理',
  )
  assert.equal(mod.intakeRequestErrorText({ isAxiosError: true, message: 'Network Error' }, '加载失败'), '加载失败')
  assert.equal(mod.intakeRequestErrorText({ isAxiosError: true, response: { data: { message: '   ' } } }, '加载失败'), '加载失败')
  assert.equal(mod.intakeRequestErrorText(new Error('本地校验没过'), '加载失败'), '本地校验没过')
  assert.equal(mod.intakeRequestErrorText(undefined, '加载失败'), '加载失败')
  assert.equal(mod.intakeRequestErrorText({}, '加载失败'), '加载失败')
})

test('深链接 ?requestId= 只认正整数；清参数时只去掉 requestId', () => {
  assert.equal(mod.intakeRequestQueryId('12'), 12)
  assert.equal(mod.intakeRequestQueryId(['12', '13']), 12)
  assert.equal(mod.intakeRequestQueryId(7), 7)
  for (const bad of ['abc', '0', '-1', '1.5', '', '  ', '12x', null, undefined, {}]) {
    assert.equal(mod.intakeRequestQueryId(bad), null, `应把 ${JSON.stringify(bad)} 当作没有`)
  }
  assert.deepEqual(mod.withoutIntakeRequestQuery({ requestId: '12', tab: 'pending', page: '2' }), { tab: 'pending', page: '2' })
  assert.deepEqual(mod.withoutIntakeRequestQuery({ requestId: '12' }), {})
  assert.equal(mod.withoutIntakeRequestQuery({ page: '2' }), null)
})

test('关联需求的入口与研发进度的各行', () => {
  assert.equal(mod.intakeDemandPath(88), '/demands/list?intakeId=88')
  assert.equal(mod.intakeDemandPath(null), null)
  assert.equal(mod.intakeDemandPath(undefined), null)

  assert.deepEqual(mod.intakeRequestProgressRows(null), [])
  const rows = mod.intakeRequestProgressRows({
    demandStatus: '开发中',
    requirementType: null,
    requirementName: null,
    developmentOwnerUserName: 'shihao',
    developmentOwnerName: '石浩',
    testOwnerUserName: 'cairui',
    testOwnerName: null,
    totalEstimatedEffort: '3 人天',
    actualEffort: null,
    developmentStartedDate: '2026-12-02',
    actualCompletedTime: null,
    releasedTime: null,
  })
  assert.deepEqual(rows.map(row => row.label), [
    '阶段', '研发负责人', '测试负责人', '预估工时', '实际工时', '实际启动时间', '实际完成时间', '上线时间',
  ])
  // 实际启动时间是纯日期，不能按时间格式化（会被当成 UTC 零点换成别的时刻）
  assert.deepEqual(
    rows.map(row => [row.value, row.time]),
    [
      ['开发中', false], ['石浩', false], ['cairui', false], ['3 人天', false], [null, false],
      ['2026-12-02', false], [null, true], [null, true],
    ],
  )
})

test('节点按序号排、处理记录按时间排，不认识的状态与动作原样显示', () => {
  assert.deepEqual(
    mod.intakeRequestNodesInOrder([node(3, 'WAITING'), node(1, 'APPROVED'), node(2, 'APPROVING')]).map(item => item.seq),
    [1, 2, 3],
  )
  assert.deepEqual(mod.intakeRequestNodesInOrder(undefined), [])

  const decision = (id, createdAt, extra = {}) => ({
    id, nodeSeq: null, nodeName: null, userName: 'u', displayName: null, action: 'APPROVE', opinion: null, createdAt, ...extra,
  })
  assert.deepEqual(
    mod.intakeRequestDecisionsInOrder([
      decision(1, '2026-12-03T02:00:00'), decision(3, '2026-12-02T02:00:00'), decision(2, '2026-12-02T02:00:00'),
    ]).map(item => item.id),
    [2, 3, 1],
  )
  assert.deepEqual(mod.intakeRequestDecisionsInOrder(null), [])

  assert.deepEqual(mod.intakeRequestNodeStatusMeta('APPROVING'), { label: '审批中', tagType: 'warning', step: 'process' })
  assert.deepEqual(mod.intakeRequestNodeStatusMeta('NEW_STATUS'), { label: 'NEW_STATUS', tagType: 'info', step: 'wait' })
  assert.equal(mod.intakeRequestDecisionLabel('RESUBMIT'), '重新提交')
  assert.equal(mod.intakeRequestDecisionLabel('UNKNOWN'), 'UNKNOWN')
  assert.equal(mod.intakeRequestDecisionLabel(null), '—')
  assert.deepEqual(
    ['SUBMIT', 'RESUBMIT', 'APPROVE', 'REJECT', 'WITHDRAW'].map(mod.intakeRequestDecisionTone),
    ['primary', 'primary', 'success', 'error', 'info'],
  )
})

test('负责人与业务线下拉：候选在前，这张单上已有但不在候选里的值补在后面并标「当前值」', () => {
  // 写法与新建需求单的下拉一致：显示名（账号）
  assert.deepEqual(
    mod.intakeRequestOwnerOptions([user('dev1', '石浩'), user('dev2', ''), user('dev3', 'dev3')], [user('dev1', '石浩'), user('qa9', '老张'), user('', '无账号')]),
    [
      { value: 'dev1', label: '石浩（dev1）' },
      { value: 'dev2', label: 'dev2' },
      { value: 'dev3', label: 'dev3' },
      { value: 'qa9', label: '老张（qa9）（当前值）' },
    ],
  )
  // 候选接口没加载到时，已有的值仍能显示出来
  assert.deepEqual(mod.intakeRequestOwnerOptions(undefined, [user('dev1', '石浩')]), [{ value: 'dev1', label: '石浩（dev1）（当前值）' }])
  assert.deepEqual(mod.intakeRequestOwnerOptions([user('dev1', '石浩')]), [{ value: 'dev1', label: '石浩（dev1）' }])
  assert.deepEqual(mod.intakeRequestOwnerOptions(null), [])

  const lines = [
    { businessLineCode: 'BL000001', businessLineName: '保费分期', enabled: true },
    // 多个项目组挂在同一条业务线下，按编码去重
    { businessLineCode: 'BL000001', businessLineName: '保费分期', enabled: true },
    { businessLineCode: 'BL000002', businessLineName: '资产平台', enabled: false },
    { businessLineCode: '', businessLineName: '没有编码', enabled: true },
  ]
  assert.deepEqual(mod.intakeRequestBusinessLineOptions(lines, 'BL000001', '保费分期'), [{ value: 'BL000001', label: '保费分期（BL000001）' }])
  assert.deepEqual(mod.intakeRequestBusinessLineOptions(lines, 'BL000002', '资产平台'), [
    { value: 'BL000001', label: '保费分期（BL000001）' },
    { value: 'BL000002', label: '资产平台（BL000002）（当前值）' },
  ])
  assert.deepEqual(mod.intakeRequestBusinessLineOptions(undefined, 'BL000009', null), [{ value: 'BL000009', label: 'BL000009（当前值）' }])
  assert.deepEqual(mod.intakeRequestBusinessLineOptions(undefined, '', ''), [])
})
