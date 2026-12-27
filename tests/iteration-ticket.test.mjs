import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

// iterationTicket.ts 在运行时依赖 constants/businessLine（业务线的展示写法），要用能跟随相对导入的加载器
const ticketMod = await loadTsModule(new URL('../src/views/intake/iterationTicket.ts', import.meta.url))

test('工单分析优先展示完整句子，保留原始证据，略过空字段和重复项', () => {
  const sentence = '应用等待上游响应超时，导致本次任务失败。'
  const cause = sentence + '需要进一步验证调用链。'.repeat(28)
  const evidence = '异常时间\n\n\n原始日志\n  第一行\n  第二行'
  const items = ticketMod.ticketAnalysisItems({
    title: '任务失败', problemSummary: '   ', rootCause: cause, fixSuggestion: ' ' + cause, evidenceSummary: evidence,
  })
  assert.deepEqual(items.map(item => item.label), ['问题现象', '根因分析', '关键证据'])
  assert.equal(items[0].body, '任务失败')
  assert.equal(items[0].long, false)
  assert.equal(items[1].preview, sentence)
  assert.equal(items[1].long, true)
  assert.equal(items[1].body, cause)
  assert.equal(items[2].body, evidence)
  assert.equal(items[2].long, true)
})

test('没有句号的长消息缩略展示，查看全文仍能看到截点后的文字', () => {
  const message = '任'.repeat(111) + '🔎' + '继续核实'.repeat(36)
  const [item] = ticketMod.ticketAnalysisItems({ title: '工单', problemSummary: message })
  assert.equal(item.preview, '任'.repeat(111) + '🔎…')
  assert.equal(item.body, message)
})

const sampleTicket = {
  devOwner: 'dev1',
  testOwner: 'qa1',
  acceptanceOwner: 'pm1',
  releaseOwner: 'ops1',
  repoName: 'workhub-server',
  branchName: 'fix/tk-1',
  commitSha: '',
  mrUrl: '',
  devSummary: '',
  testEnvCode: 'TEST',
  testSummary: '',
  acceptanceSummary: '',
  releaseVersion: '',
  releaseSummary: '',
  sourceAgentId: 'agent-1',
  devAgentId: null,
  acceptanceAgentId: null,
  releaseCheckAgentId: null,
}

test('验收打回后重验，旧测试结论和打回原因不能预填到通过意见', () => {
  const previous = { ...sampleTicket, testSummary:'第一版测试通过', acceptanceSummary:'第一版验收退回', acceptanceResult:'FAIL' }
  for (const [action, field] of [['TEST_PASS','testSummary'], ['ACCEPT_PASS','acceptanceSummary']]) {
    const draft = ticketMod.createDefaultTransitionDraft(previous, action)
    assert.equal(draft[field], '')
    assert.equal(ticketMod.buildTransitionPayload(3, draft)[field], undefined)
    draft[field] = '  第二版已复核  '
    assert.equal(ticketMod.buildTransitionPayload(3, draft)[field], '第二版已复核')
  }
  const first = { ...previous, acceptanceResult:null }
  assert.equal(ticketMod.createDefaultTransitionDraft(first, 'TEST_PASS').testSummary, first.testSummary)
  assert.equal(ticketMod.createDefaultTransitionDraft(first, 'ACCEPT_PASS').acceptanceSummary, first.acceptanceSummary)
  assert.equal(previous.acceptanceSummary, '第一版验收退回')
})

test('all stage automation toggles default to false (manual first)', () => {
  for (const action of ['START_DEV', 'SUBMIT_TEST', 'TEST_PASS', 'RELEASE_DONE']) {
    const draft = ticketMod.createDefaultTransitionDraft(sampleTicket, action)
    assert.equal(draft.autoAiDev, false)
    assert.equal(draft.autoAiReview, false)
    assert.equal(draft.autoCreateZentao, false)
    assert.equal(draft.autoTriggerJenkins, false)
    assert.equal(draft.autoAiAcceptance, false)
    assert.equal(draft.autoPostReleaseCheck, false)
  }
})

test('validateTransitionDraft enforces required reasons and optional automation preconditions', () => {
  const rejectDraft = ticketMod.createDefaultTransitionDraft(sampleTicket, 'TEST_REJECT')
  assert.match(ticketMod.validateTransitionDraft(rejectDraft), /打回必须填写原因/)
  rejectDraft.note = '仍有空指针'
  assert.equal(ticketMod.validateTransitionDraft(rejectDraft), null)

  const rollbackDraft = ticketMod.createDefaultTransitionDraft(sampleTicket, 'ROLLBACK_STAGE')
  assert.match(ticketMod.validateTransitionDraft(rollbackDraft), /回退原因/)

  const submitManual = ticketMod.createDefaultTransitionDraft(sampleTicket, 'SUBMIT_TEST')
  assert.equal(ticketMod.validateTransitionDraft(submitManual), null)

  const submitJenkins = { ...submitManual, autoTriggerJenkins: true, jenkinsBindingId: 'jk-1', commitSha: 'short' }
  assert.match(ticketMod.validateTransitionDraft(submitJenkins), /40 位/)
  submitJenkins.commitSha = '0123456789abcdef0123456789abcdef01234567'
  assert.equal(ticketMod.validateTransitionDraft(submitJenkins), null)
})

test('stageStepIndex maps lifecycle statuses to four-stage progress accurately', () => {
  assert.equal(ticketMod.stageStepIndex('PENDING_DEV'), 0)
  assert.equal(ticketMod.stageStepIndex('DEVELOPING'), 0)
  assert.equal(ticketMod.stageStepIndex('DEVELOPMENT_COMPLETED'), 0)
  assert.equal(ticketMod.stageStepIndex('TESTING'), 1)
  assert.equal(ticketMod.stageStepIndex('PENDING_ACCEPTANCE'), 2)
  assert.equal(ticketMod.stageStepIndex('PENDING_RELEASE'), 3)
  assert.equal(ticketMod.stageStepIndex('RELEASED'), 4)
  assert.equal(ticketMod.stageStepIndex('CLOSED'), -1)
})

test('buildTransitionPayload sends automation flags only for their matching stage', () => {
  const draft = ticketMod.createDefaultTransitionDraft(sampleTicket, 'START_DEV')
  draft.autoAiDev = true
  const payload = ticketMod.buildTransitionPayload(3, draft)
  assert.equal(payload.expectedVersion, 3)
  assert.equal(payload.autoAiDev, true)
  assert.equal(payload.devAgentId, 'agent-1')
  assert.equal(payload.autoCreateZentao, undefined)
})

const sampleSystems = [
  { systemName: 'xxt-pay', systemScope: 'MIDDLE_PLATFORM', businessLineCode: '', businessLineName: '' },
  { systemName: 'scf-order', systemScope: 'BUSINESS_LINE', businessLineCode: 'BL000001', businessLineName: '保费分期' },
  { systemName: 'assets-saps', systemScope: 'BUSINESS_LINE', businessLineCode: 'BL000002', businessLineName: '资产A' },
  { systemName: 'assets-saps', systemScope: 'BUSINESS_LINE', businessLineCode: 'BL000009', businessLineName: '资产B' },
  { systemName: 'workhub-server', systemScope: 'BUSINESS_LINE', businessLineCode: 'BL000000', businessLineName: '工作台' },
]

test('selectableSystems returns business-line systems before middle-platform systems and empty without line', () => {
  assert.deepEqual(ticketMod.selectableSystems(sampleSystems, ''), [])
  assert.deepEqual(
    ticketMod.selectableSystems(sampleSystems, 'BL000001').map(s => s.systemName),
    ['scf-order', 'xxt-pay'],
  )
})

test('systemFilterOptions deduplicates shared systems without business line and narrows when line selected', () => {
  const allOptions = ticketMod.systemFilterOptions(sampleSystems, '')
  assert.deepEqual(
    allOptions.map(o => o.value),
    ['assets-saps', 'scf-order', 'workhub-server', 'xxt-pay'],
  )
  // 业务线写「名称（编码）」，与系统名之间用「 · 」隔开，避免括号套括号
  assert.equal(allOptions[0].label, 'assets-saps · 资产A（BL000002） 等 2 条业务线')
  assert.equal(allOptions[1].label, 'scf-order · 保费分期（BL000001）')
  assert.equal(allOptions[3].label, 'xxt-pay（中台）')

  const bl1Options = ticketMod.systemFilterOptions(sampleSystems, 'BL000001')
  assert.deepEqual(bl1Options, [
    { value: 'scf-order', label: 'scf-order' },
    { value: 'xxt-pay', label: 'xxt-pay（中台）' },
  ])
})

test('systemFilterOptions falls back to the business line code alone when the owner has no name', () => {
  const options = ticketMod.systemFilterOptions([
    { systemName: 'legacy-app', systemScope: 'BUSINESS_LINE', businessLineCode: 'BL000012', businessLineName: '' },
  ], '')
  assert.deepEqual(options, [{ value: 'legacy-app', label: 'legacy-app · BL000012' }])
})

test('reconcileSystemName clears mismatched systems on line switch but preserves middle-platform and valid systems', () => {
  assert.equal(ticketMod.reconcileSystemName(sampleSystems, 'BL000000', 'scf-order'), '')
  assert.equal(ticketMod.reconcileSystemName(sampleSystems, 'BL000000', 'xxt-pay'), 'xxt-pay')
  assert.equal(ticketMod.reconcileSystemName(sampleSystems, 'BL000009', 'assets-saps'), 'assets-saps')
  assert.equal(ticketMod.reconcileSystemName(sampleSystems, '', 'scf-order'), 'scf-order')
})

test('developer filter maps the dropdown value to exact owner or unassigned query params', () => {
  const options = ticketMod.developerFilterOptions([
    { userName: 'cairui', displayName: '蔡锐' },
    { userName: 'sh', displayName: '' },
  ])
  assert.deepEqual(options, [
    { value: '__UNASSIGNED__', label: '未指派' },
    { value: 'cairui', label: '蔡锐 (cairui)' },
    { value: 'sh', label: 'sh' },
  ])
  assert.deepEqual(ticketMod.developerFilterOptions(undefined), [{ value: '__UNASSIGNED__', label: '未指派' }])
  assert.deepEqual(ticketMod.developerFilterParams(''), {})
  assert.deepEqual(ticketMod.developerFilterParams('  '), {})
  assert.deepEqual(ticketMod.developerFilterParams(ticketMod.UNASSIGNED_DEVELOPER_VALUE), { devUnassigned: true })
  assert.deepEqual(ticketMod.developerFilterParams('cairui'), { devOwner: 'cairui' })
})

test('source labels cover patrol tickets and occurrence text only shows repeated patrol findings', () => {
  assert.deepEqual(ticketMod.TICKET_SOURCE_LABELS, {
    AGENT_CHAT: '数字员工会话',
    AGENT_PATROL: '巡检',
    MANUAL: '手工新建',
  })
  assert.equal(ticketMod.occurrenceText({ sourceType: 'AGENT_PATROL', occurrenceCount: 3 }), '巡检发现 3 次')
  assert.equal(ticketMod.occurrenceText({ sourceType: 'AGENT_PATROL', occurrenceCount: 1 }), null)
  assert.equal(ticketMod.occurrenceText({ sourceType: 'MANUAL', occurrenceCount: 5 }), null)
})

test('developer owner text shows the suspected introducer only when unassigned with a clue', () => {
  const clue = { authorName: 'lvliuhao', authorEmail: '' }
  assert.equal(ticketMod.developerOwnerText({ devOwner: 'cairui', introducer: clue }), 'cairui')
  assert.equal(ticketMod.developerOwnerText({ devOwner: null, introducer: clue }), '未指派（疑似 lvliuhao）')
  assert.equal(
    ticketMod.developerOwnerText({ devOwner: null, introducer: { authorName: null, authorEmail: 'sh@xxt.com' } }),
    '未指派（疑似 sh@xxt.com）',
  )
  assert.equal(ticketMod.developerOwnerText({ devOwner: null, introducer: { authorName: null, authorEmail: null } }), '—')
  assert.equal(ticketMod.developerOwnerText({ devOwner: null, introducer: null }), '—')
})

test('attribution status meta distinguishes verified, reported and none', () => {
  assert.equal(ticketMod.ATTRIBUTION_STATUS_META.VERIFIED.label, '已核实')
  assert.equal(ticketMod.ATTRIBUTION_STATUS_META.REPORTED.label, '待确认')
  assert.equal(ticketMod.ATTRIBUTION_STATUS_META.NONE.label, '没有线索')
})

test('处置转单展示建单人，保留原巡检和手工建单来源', () => {
  const ticket = { sourceType: 'AGENT_PATROL', createdBy: 'primary', sla: { assessmentId: 2 } }
  assert.equal(ticketMod.ticketSourceText(ticket), '巡检处置 #2 · 建单人 primary')
  assert.equal(ticketMod.ticketSourceText({ ...ticket, createdBy: 'system' }), '巡检处置 #2 · 建单人 系统')
  assert.equal(ticketMod.ticketSourceText({ ...ticket, sla: {}, sourceAgentName: '值班助手' }), '巡检自动建单（值班助手）')
  assert.equal(ticketMod.ticketSourceText({ sourceType: 'MANUAL' }), '手工新建')
})

test('关闭巡检工单时须明确确认解决，其他阶段不携带解决标记', () => {
  const draft = ticketMod.createDefaultTransitionDraft(sampleTicket, 'CLOSE')
  assert.equal(ticketMod.buildTransitionPayload(0, draft).resolveSignal, undefined)
  draft.resolveSignal = true
  assert.equal(ticketMod.buildTransitionPayload(0, draft).resolveSignal, true)
  draft.action = 'START_DEV'
  assert.equal(ticketMod.buildTransitionPayload(0, draft).resolveSignal, undefined)
})
