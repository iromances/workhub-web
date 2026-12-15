import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

// accountingScenes.ts 只依赖类型，转译后可直接导入（沿用 agent-report 测试的做法）。
const sourceUrl = new URL('../src/views/ops/accountingScenes.ts', import.meta.url)
const source = readFileSync(sourceUrl, 'utf8')
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ScriptKind.ESNext ? ts.ModuleKind.ESNext : ts.ModuleKind.ESNext },
}).outputText
const { groupScenes, splitRuleCode, splitRuleName, sqlKindName, sqlKindDesc, triggerName } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
)

test('批次来源区分数字员工、手动、自动和重试，未知来源保留原值', () => {
  assert.equal(triggerName('AGENT'), '数字员工')
  assert.equal(triggerName('MANUAL'), '手动')
  assert.equal(triggerName('SCHEDULED'), '自动')
  assert.equal(triggerName('RETRY'), '重试')
  assert.equal(triggerName('OTHER'), 'OTHER')
})

const integrity = (familyCode, checkId, familyName, checkName, status, anomalyCount) => ({
  id: Math.random(), runId: 4,
  ruleCode: `${familyCode}_${checkId}`,
  ruleName: `${familyName}·${checkName}`,
  category: '单据支付一致性', granularity: 'SCENARIO', severity: 'ERROR', status,
  anomalyCount, differenceAmount: 0, sampleJson: '[]', message: null, durationMs: 1, createdAt: '',
})
const flow = (suffix, status) => ({
  id: Math.random(), runId: 5,
  ruleCode: `BATCH_WITHHOLD_${suffix}`,
  ruleName: '应发起 vs 实际',
  category: '批量代扣', granularity: 'SCENARIO', severity: 'ERROR', status,
  anomalyCount: suffix === 'EXPECTED_VS_ACTUAL' ? 2 : 0, differenceAmount: 0, sampleJson: '[]',
  message: null, durationMs: 1, createdAt: '',
})

test('splitRuleCode separates lowercase family from uppercase check id', () => {
  assert.deepEqual(splitRuleCode('ol_saps_bill_TOTAL_DETAILS'), { familyCode: 'ol_saps_bill', checkId: 'TOTAL_DETAILS' })
  assert.deepEqual(splitRuleCode('ol_saps_bill_settlement_PAID_N'), { familyCode: 'ol_saps_bill_settlement', checkId: 'PAID_N' })
  assert.equal(splitRuleCode('BATCH_WITHHOLD_STARTED_ON_TIME'), null)
  assert.equal(splitRuleCode('unknown'), null)
})

test('splitRuleName splits on the first middot and falls back to whole name', () => {
  assert.deepEqual(splitRuleName('智能柜客户账单·总额与明细'), { sceneName: '智能柜客户账单', checkName: '总额与明细' })
  assert.deepEqual(splitRuleName('没有间隔符'), { sceneName: '没有间隔符', checkName: '没有间隔符' })
})

test('groupScenes groups integrity rows by family in execution order and aggregates', () => {
  const scenes = groupScenes([
    integrity('ol_saps_bill', 'TOTAL_DETAILS', '智能柜客户账单', '总额与明细', 'PASS', 0),
    integrity('ol_saps_bill', 'MISSING_DETAILS', '智能柜客户账单', '明细缺失', 'WARN', 1),
    integrity('ol_saps_bill', 'PAID_SETTLEMENT', '智能柜客户账单', '已付与结算明细', 'ERROR', 4),
    integrity('ol_saps_slip', 'TOTAL_DETAILS', '智能柜缴费单', '总额与明细', 'PASS', 0),
    integrity('ol_saps_bill', 'BALANCE', '智能柜客户账单', '已付未付红冲平衡', 'FAILED', 0),
  ])
  assert.equal(scenes.length, 2)
  assert.equal(scenes[0].key, 'ol_saps_bill')
  assert.equal(scenes[0].name, '智能柜客户账单')
  assert.equal(scenes[0].checkCount, 4)
  assert.equal(scenes[0].anomalyCount, 5)
  assert.equal(scenes[0].status, 'FAILED', 'FAILED 比 ERROR 更差')
  assert.deepEqual(scenes[0].abnormal.map(row => row.ruleCode),
    ['ol_saps_bill_MISSING_DETAILS', 'ol_saps_bill_PAID_SETTLEMENT', 'ol_saps_bill_BALANCE'])
  assert.equal(scenes[1].key, 'ol_saps_slip')
  assert.equal(scenes[1].status, 'PASS')
})

test('groupScenes treats flow dimensions as one scene by category', () => {
  const scenes = groupScenes([
    flow('STARTED_ON_TIME', 'PASS'),
    flow('EXPECTED_VS_ACTUAL', 'ERROR'),
    flow('SUCCESS_RATE', 'SKIPPED'),
  ])
  assert.equal(scenes.length, 1)
  assert.equal(scenes[0].key, '批量代扣')
  assert.equal(scenes[0].checkCount, 3)
  assert.equal(scenes[0].anomalyCount, 2)
  assert.equal(scenes[0].status, 'ERROR')
})

test('groupScenes keeps unmappable rule codes as their own scene instead of dropping', () => {
  const scenes = groupScenes([
    integrity('ol_saps_bill', 'TOTAL_DETAILS', '智能柜客户账单', '总额与明细', 'PASS', 0),
    { ...integrity('WEIRD', 'X', '奇怪行', '奇怪检查', 'WARN', 3), ruleCode: 'WEIRD' },
    { ...integrity('no_dot', 'NAME', '没有间隔符', '没有间隔符', 'PASS', 0), ruleCode: 'no_dot_NAME' },
  ])
  assert.equal(scenes.length, 3)
  // 全大写的编码切分不出小写规则组，整条编码作为一个场景
  assert.equal(scenes[1].key, 'WEIRD')
  assert.equal(scenes[1].name, '奇怪行')
  // 名称没有「·」时整段作为场景名；编码按大小写正常切分
  assert.equal(scenes[2].key, 'no_dot')
  assert.equal(scenes[2].name, '没有间隔符')
})

test('sqlKindName and sqlKindDesc map SQL code suffix to Chinese labels', () => {
  assert.equal(sqlKindName('AI_OL_SAPS_BILL_BOUNDS'), '边界')
  assert.equal(sqlKindName('AI_OL_SAPS_BILL_SUMMARY'), '汇总')
  assert.equal(sqlKindName('AI_OL_SAPS_BILL_SAMPLE'), '样本')
  assert.equal(sqlKindName('OPS_SCN_WITHHOLD_ACTUAL'), '')
  assert.equal(sqlKindDesc('AI_X_BOUNDS'), '取驱动表主键范围，供分批执行')
  assert.ok(sqlKindDesc('AI_X_SUMMARY').includes('检查项'))
})
