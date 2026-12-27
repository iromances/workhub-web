import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

// iterationTicket.ts 在运行时依赖 constants/businessLine（业务线的展示写法），要用能跟随相对导入的加载器
const ticketMod = await loadTsModule(new URL('../src/views/intake/iterationTicket.ts', import.meta.url))

test('巡检工单在现象后单列实际影响，保留业务范围和待核实项，隐藏来源', () => {
  const impact = '未找到 12-20 账期的对账单。\n是否影响后续结算仍待核实。'
  const ticket = Object.freeze({
    sourceType: 'AGENT_PATROL', title: '任务漏跑', problemSummary: '13:00 调度失败 14 次。',
    impactSummary: 'run_readonly_query / db-prod.example.bill：' + impact,
    rootCause: '执行器拒绝连接。', fixSuggestion: '核查补跑记录。', evidenceSummary: '任务 94 未重试。',
  })
  const items = ticketMod.ticketAnalysisItems(ticket)
  assert.deepEqual(items.map(i => i.label), ['问题现象', '实际影响', '根因分析', '修复建议', '关键证据'])
  assert.equal(items[1].body, impact)
  assert.match(ticket.impactSummary, /^run_readonly_query/)
})

test('巡检影响缺失、纯技术信息或旧接口无字段时显示待核实，确认无影响时保留原结论', () => {
  const patrol = { sourceType: 'AGENT_PATROL', title: '调度失败 14 次', evidenceSummary: '已查到 1,592.46 元的账单。' }
  for (const impactSummary of [undefined, null, '  ', 'db-prod.example.task_log', '未知', 'N/A']) {
    const [, impact] = ticketMod.ticketAnalysisItems({ ...patrol, impactSummary })
    assert.deepEqual(impact, { label: '实际影响', body: '待核实' })
  }
  const confirmed = '经核实，全部 12 笔已按时结算，未影响客户。'
  assert.equal(ticketMod.ticketAnalysisItems({ ...patrol, impactSummary: confirmed })[1].body, confirmed)
  for (const sourceType of ['MANUAL', 'AGENT_CHAT', 'TEST_BUG']) {
    const items = ticketMod.ticketAnalysisItems({ ...patrol, sourceType, impactSummary: confirmed })
    assert.deepEqual(items.map(i => i.label), ['问题现象', '关键证据'])
  }
})

test('旧报告里影响和关键证据相同仍保留实际影响，不能把潜在后果写成既成事实', () => {
  const patrol = { sourceType: 'AGENT_PATROL', title: '调度异常', problemSummary: '任务漏跑。' }
  const impactSummary = '未生成 12 月 20 日的对账单。'
  const items = ticketMod.ticketAnalysisItems({ ...patrol, impactSummary, evidenceSummary: impactSummary })
  assert.deepEqual(items, [{ label: '问题现象', body: patrol.problemSummary }, { label: '实际影响', body: impactSummary }])
  const duplicate = ticketMod.ticketAnalysisItems({ ...patrol, problemSummary: impactSummary, impactSummary })
  assert.deepEqual(duplicate, [{ label: '问题现象', body: patrol.title }, { label: '实际影响', body: impactSummary }])
  const potential = ticketMod.ticketAnalysisItems({ ...patrol, impactSummary: '可能造成下一批次延迟。' })
  assert.deepEqual(potential[1], { label: '实际影响', body: '待核实' })
})

test('预测和已确认影响混排时保留事实和未知项，不把金额推断成损失', () => {
  const fact = '确认 1 张对账单未生成，涉及 1,592.46 元。'
  const pending = '是否延误结算仍待核实。'
  for (const text of [
    '预计下一批次会延迟。实际影响：' + fact + pending,
    '潜在影响：下一批次延迟。\n' + fact + pending,
    '实际业务影响：' + fact + '可能导致客户投诉。' + pending,
  ]) {
    const [, impact] = ticketMod.ticketAnalysisItems({ sourceType: 'AGENT_PATROL', title: '调度异常', impactSummary: text })
    assert.equal(impact.body, fact + pending)
  }
})

test('旧报告按序号或项目符号列出预测时，只保留已发生的影响和明确的待核实项', () => {
  const impact = impactSummary => ticketMod.ticketAnalysisItems({ sourceType: 'AGENT_PATROL', title: '调度异常', impactSummary })[1].body
  for (const text of ['1. 可能延误结算。', '（1）预计延迟 5 笔。', '一、实际影响：可能延误对账。', '- 尚未核实。', '• 潜在风险：批次积压。']) {
    assert.equal(impact(text), '待核实', text)
  }
  assert.equal(impact('1. 预计延误 5 笔。\n2. 实际影响：未找到 12 月 20 日的对账单。\n3. 是否影响结算仍待核实。'),
    '未找到 12 月 20 日的对账单。\n是否影响结算仍待核实。')
  assert.equal(impact('1.5 小时内未生成对账单。'), '1.5 小时内未生成对账单。')
  assert.equal(impact('-5.20 元为已核实差额。'), '-5.20 元为已核实差额。')
  assert.equal(impact('1. 未生成对账单。\n2. 预计会影响结算。'), '未生成对账单。')
})

test('工单分析直接显示长文和多行正文，略过空字段和重复项', () => {
  const sentence = '应用等待上游响应超时，导致本次任务失败。'
  const cause = sentence + '需要进一步验证调用链。'.repeat(28)
  const evidence = '异常时间\n\n\n原始日志\n  第一行\n  第二行'
  const items = ticketMod.ticketAnalysisItems({
    title: '任务失败', problemSummary: '   ', rootCause: cause, fixSuggestion: ' ' + cause, evidenceSummary: evidence,
  })
  assert.deepEqual(items.map(item => item.label), ['问题现象', '根因分析', '关键证据'])
  assert.equal(items[0].body, '任务失败')
  assert.ok(items.every(item => !('preview' in item) && !('long' in item)))
  assert.equal(items[1].body, cause)
  assert.equal(items[2].body, evidence)
})

test('没有句号的长消息不截断，保留换行、表情、业务名、时间及金额', () => {
  const message = '任'.repeat(111) + '🔎' + '继续核实'.repeat(36)
  const text = message + '\nProduct 与 Feedback 在 13:01 核对 1,592.46 元，版本 v2.1.3。'
  const [item] = ticketMod.ticketAnalysisItems({ title: '工单', problemSummary: text })
  assert.deepEqual(item, { label: '问题现象', body: text })
})

test('旧巡检工单四节都隐藏查询明细，留下可读的事实，原值仍可供编辑', () => {
  const ticket = Object.freeze({
    title: '任务 94 漏跑',
    problemSummary: '保费分期 prod XXL-JOB 调度失败 14 次；scf_self_xxl.xxl_job_log trigger_code=500 共 14 条（日志 id 11~24）',
    rootCause: '执行器拒绝连接。是否与发布有关仍待核实。\nSELECT trigger_msg FROM xxl_job_log WHERE trigger_code=500',
    fixSuggestion: '1. 核对 12-20 账期。\n2. 确认缺失后补跑任务 94。\n数据库：db-prod.scf_self_xxl',
    evidenceSummary: [
      'run_readonly_query / db-prod.scf_self_xxl.xxl_job_log JOIN xxl_job_info、xxl_job_group：14 次失败均提示连接被拒绝。',
      'RUN_READONLY_QUERY / DB_PROD.scf_self_saps.statement、statement_charge_resource: 12-20 账期未生成对账单。',
      'search_intakes keyword=还款：developmentBranchName feature/example，releasedTime 12-21',
    ].join('\n'),
  })
  const items = ticketMod.ticketAnalysisItems(ticket)
  assert.deepEqual(items.map(item => item.label), ['问题现象', '根因分析', '修复建议', '关键证据'])
  assert.match(items[0].body, /保费分期 XXL-JOB 调度失败 14 次/)
  assert.equal(items[1].body, '执行器拒绝连接。是否与发布有关仍待核实。')
  assert.equal(items[2].body, '1. 核对 12-20 账期。\n2. 确认缺失后补跑任务 94。')
  assert.equal(items[3].body, '14 次失败均提示连接被拒绝。\n12-20 账期未生成对账单。')
  assert.doesNotMatch(items.map(x => x.body).join('\n'), /db|prod|query|scf_self|xxl_job|trigger_|select|search_intakes|数据库|JOIN/i)
  assert.match(ticket.evidenceSummary, /^run_readonly_query/)
})

test('标题兜底也要清理，按显示文本去重，只有技术明细时不回显原文', () => {
  assert.deepEqual(ticketMod.ticketAnalysisItems({
    title: '【PROD】任务 94 漏跑', problemSummary: 'db-prod.test.xx_log',
    rootCause: '任务 94 漏跑', fixSuggestion: '  ', evidenceSummary: 'run_readonly_query / db-prod.schema.table：任务 94 漏跑',
  }), [{ label: '问题现象', body: '任务 94 漏跑' }])
  assert.deepEqual(ticketMod.ticketAnalysisItems({
    title: 'db-prod.demo.orders', problemSummary: 'RUN_READONLY_QUERY',
    rootCause: 'SQL：SELECT * FROM demo.orders', fixSuggestion: 'DB / PROD',
    evidenceSummary: '数据库：demo\n表名：orders\n字段名：bill_date',
  }), [])
})

test('技术片段和业务结果混排时不泄漏路径、原始查询和日志，也不删掉否定词和数值', () => {
  const ticket = {
    title: '对账核实',
    rootCause: '1. 连接被拒绝（http://192.0.2.1:10001）。\n2. 原因待核实。',
    evidenceSummary: [
      'run_readonly_query / db-prod.example.task_log：任务 94 未执行，13:00 未重试。',
      '查询结果：12-20 未出账，涉及 1,592.46 元。',
      '`db-prod`.`scf_self_saps`.`bill_detail` JOIN bill_item ON bill_detail.id = bill_item.id',
      '```sql', 'SELECT *', 'FROM demo.orders', 'WHERE status = 1', '```',
    ].join('\n'),
  }
  const text = ticketMod.ticketAnalysisItems(ticket).map(item => item.body).join('\n')
  assert.match(text, /1\. 连接被拒绝。\n2\. 原因待核实。/)
  assert.match(text, /任务 94 未执行，13:00 未重试。/)
  assert.match(text, /12-20 未出账，涉及 1,592\.46 元。/)
  assert.doesNotMatch(text, /db|prod|192\.0|http|query|scf_|bill_|JOIN|sql|select|orders|status|查询结果/i)
})

test('旧工单的长证据只保留当前问题的事实，去掉查证路径、明细编号与无关检索', () => {
  const evidenceSummary = [
    'run_readonly_query / db-prod.demo.task_log JOIN task_info：14 条 trigger_msg 均含「code：500 msg：Connection refused，for url: http://192.0.2.5:9000」；失败重试次数 0。各任务 last_ok_before/first_ok_after：19→12:58/13:04；21、36→12:30/13:30。',
    'run_readonly_query / db-prod.demo.statement、statement_charge_resource：statement 类型 10061 共 112 张，最新 id 455 账期 12-19，账期 12-20 不存在。',
    'search_intakes keyword=还款：developmentBranchName feature/example，releasedTime 12-21。无关需求 0 条。',
  ].join('\n')
  const [problem, evidence] = ticketMod.ticketAnalysisItems({
    title: '工单', problemSummary: '任务 94 未执行（db-prod.demo.task_log）。SQL: SELECT * FROM demo.task_log',
    evidenceSummary,
  })
  assert.equal(problem.body, '任务 94 未执行。')
  assert.equal(evidence.body, '14 条记录均提示“连接被拒绝”；失败重试次数 0。\n账期 12-20 不存在。')
})

test('兼容行内、括号、跨行来源，保留带数字和文件名的正常业务说明', () => {
  const summary = '请核对 12-20 的 bill.csv，参见 OrderService.java 第 20 行。'
  const items = ticketMod.ticketAnalysisItems({
    title: '问题', problemSummary: '[DB-PROD] 任务 94 未执行。', rootCause: '原因暂未确认（数据库：db-prod.demo.logs）。',
    fixSuggestion: summary,
    evidenceSummary: [
      '来源：run_readonly_query / db-prod.demo.logs：13:00 失败 14 次。',
      'SELECT id, status', 'FROM demo.orders', 'WHERE failed=1', 'LIMIT 100;',
      '基于 db-prod.demo.task_log 查询发现 14 条任务失败。',
    ].join('\n'),
  })
  assert.deepEqual(items.map(i => i.body), ['任务 94 未执行。', '原因暂未确认。', summary, '13:00 失败 14 次。\n14 条任务失败。'])
})

test('移除来源不能删掉否定、条件和不确定性，也不能误删人工附件和服务名', () => {
  const [problem, cause, action, facts] = ticketMod.ticketAnalysisItems({
    title: '对账', problemSummary: '通过 db-prod.demo.bill 未查到对账单。',
    rootCause: '数据库未查到重试记录。原因仍待核实。',
    fixSuggestion: '若仍未生成，请核对 bill_20261220.csv 和 pay_callback 服务。',
    evidenceSummary: 'db-prod.logs 中未查询到成功记录。\n在 db-prod.demo.task_log 中有 14 条失败记录。',
  })
  assert.equal(problem.body, '未查到对账单。')
  assert.equal(cause.body, '未查到重试记录。原因仍待核实。')
  assert.equal(action.body, '若仍未生成，请核对 bill_20261220.csv 和 pay_callback 服务。')
  assert.equal(facts.body, '未查询到成功记录。\n有 14 条失败记录。')
})

test('带命名空间的工具、不同环境和来源中带序号的表名不影响结论', () => {
  const [problem, cause, evidence] = ticketMod.ticketAnalysisItems({
    title: '【PROD】对账失败', rootCause: 'db-prod.logs 未查到：成功记录。',
    evidenceSummary: 'mcp__workhub__run_readonly_query / DB-TEST.example.jobs2: 13:00 失败 14 次。',
  })
  assert.equal(problem.body, '对账失败')
  assert.equal(cause.body, '未查到：成功记录。')
  assert.equal(evidence.body, '13:00 失败 14 次。')
})

test('中文和全角来源提示不会混入证据，纯元数据不作为事实展示', () => {
  const fact = '任务 94 未执行，未找到 12-20 的对账单。'
  for (const source of ['生产库', '只读库', '主库', '数据库', '库表', 'PROD库', '生产环境', 'ｄｂ－ｐｒｏｄ']) {
    const [, evidence] = ticketMod.ticketAnalysisItems({ title: '对账', evidenceSummary: source + '：' + fact })
    assert.equal(evidence?.body, fact, source)
  }
  const items = ticketMod.ticketAnalysisItems({ title: '对账', evidenceSummary: '只读库：demo\n表名：任务表\n字段：任务状态' })
  assert.deepEqual(items, [{ label: '问题现象', body: '对账' }])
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
