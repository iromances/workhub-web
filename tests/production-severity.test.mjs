import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { loadTsModule } from './load-ts-module.mjs'

const rules = await loadTsModule(new URL('../src/views/ops/patrol/productionSeverity.ts', import.meta.url))
const basis = await loadTsModule(new URL('../src/views/ops/patrol/severityBasis.ts', import.meta.url))
// 两仓同时检出时复用真实迁移，前端不保存第二份规则。
const migration = new URL('../../workhub-server/workhub-bootstrap/src/main/resources/db/schema/mysql/V20261228_070000__patrol_severity_standard.sql', import.meta.url)
const baseline = existsSync(migration) ? test : test.skip
const standard = existsSync(migration) && {
  revision: 1,
  content: JSON.parse(readFileSync(migration, 'utf8').split("VALUES (1, '")[1].split("', 'system'")[0]),
}
const initialRules = standard ? rules.findProductionRules(standard, '') : []
const productionById = new Map(initialRules.map(rule => [rule.id, rule]))

baseline('初版沿用四级全部 39 条，连续编号且支持编辑后原样保存', () => {
  assert.equal(rules.validateStandard(standard), '')
  assert.equal(productionById.size, 39)
  assert.deepEqual(standard.content.levels.map(l => l.rules.length), [15, 10, 8, 6])
  standard.content.levels.forEach((level, i) => level.rules.forEach((rule, j) => {
    assert.equal(rule.id, 'P' + i + '-' + String(j + 1).padStart(2, '0'))
  }))
})

baseline('非任务风险区分最晚开始时间、24 小时边界和有迫近证据的极高概率', () => {
  const [P0, P1, P2, P3] = standard.content.levels
  assert.match(P0.time, /灾难性.*已到或超过/)
  assert.match(P1.time, /灾难性.*大于 0.*不超过 24 小时/)
  assert.match(P1.time, /严重.*不超过 24 小时.*含已到期/)
  assert.match(P2.time, /灾难性或严重.*超过 24 小时/)
  assert.match(P2.time, /中等.*不限/)
  assert.match(P2.time, /轻微.*不超过 24 小时/)
  assert.match(P3.time, /轻微.*超过 24 小时/)
  assert.match(P0.likelihood, /灾难性.*极高.*证据.*迫近/)
  assert.match(P1.likelihood, /灾难性.*中或以上.*严重.*高或极高/)
  assert.match(P2.likelihood, /灾难性.*低.*严重.*中或低.*中等.*中或以上.*轻微.*极高/)
  assert.match(P3.likelihood, /中等.*低.*轻微.*高、中或低/)
})

baseline('关键 XXL-JOB 看实际职责、应执行义务和资金事实，首次确认即 P0', () => {
  const job = productionById.get('P0-04')
  for (const name of ['缴费单', '客户账单', '资方账单', '对账单', '交易', '代偿', '回购', '清分结算', '资金']) {
    assert.deepEqual(rules.findProductionRules(standard, '', 'xxljob ' + name), [job])
  }
  assert.match(job.basis, /直接负责.*账单出账.*对账单出账或结算.*该执行未执行或执行异常.*已证实的资金异常.*首次确认即报 P0.*无需等待重试/)
  assert.match(productionById.get('P0-04').note, /当批计划.*实际产出.*漏跑、调度失败、执行失败、卡死、静默.*关键结果缺失/)
  for (const term of ['账单出账', '对账单出账', '出账 结算', '交易 执行异常', '漏跑', '资金异常']) {
    assert.deepEqual(rules.findProductionRules(standard, 'P0', term), [job])
  }
  assert.match(productionById.get('P0-04').exclusion, /对账比对.*专项监控.*文件下载解析.*统计.*通知.*不触发 P0-04/)
  for (const term of ['专项对账监控', '对账文件下载', '余额统计', '采集账号']) {
    assert.deepEqual(rules.findProductionRules(standard, 'P0', term), [])
    assert.ok(rules.findProductionRules(standard, 'P2', term).length)
  }
  assert.match(productionById.get('P0-04').note, /应跑却触发失败，空批次也算异常。正常执行后确认无待办数据则不算/)
  assert.doesNotMatch(job.basis, /分钟|小时|连续|等待时间/)
  assert.match(productionById.get('P2-01').basis, /可安全补跑.*关键任务不走/)
  assert.match(productionById.get('P2-06').basis, /替代监测/)
})

baseline('财务辅助作业按实际影响复核，EAS 查询不会把排除说明当作关键任务', () => {
  assert.match(productionById.get('P0-04').exclusion, /EAS.*凭证.*不属于关键 XXL-JOB.*不触发 P0-04/)
  for (const keyword of ['EAS', 'thctay-eas', 'eas 凭证', '财务凭证', 'EAS 推送']) {
    assert.deepEqual(rules.findProductionRules(standard, 'P0', keyword), [])
    assert.deepEqual(rules.findProductionRules(standard, '', keyword).map(it => it.id), ['P2-01'])
  }
  assert.match(productionById.get('P2-01').basis, /可补制且不影响结账/)
  assert.match(productionById.get('P1-05').basis, /重要流程已被阻断.*立即.*财务结账/)
  assert.match(productionById.get('P2-01').note, /P1-05/)
  assert.deepEqual(rules.findProductionRules(standard, '', '应收付对账单生成').map(it => it.id), ['P0-04'])
})

baseline('单台非计划宕机至少 P1，资金错扣或确认外泄不设规模门槛', () => {
  assert.match(productionById.get('P1-01').basis, /1 台宕机.*仍为 P1.*升 P0/)
  assert.match(productionById.get('P0-03').basis, /一笔即可/)
  assert.match(productionById.get('P0-06').basis, /未授权/)
  assert.doesNotMatch(productionById.get('P0-06').basis, /大规模|持续/)
  assert.match(productionById.get('P1-03').basis, /正常处理中的异步状态不命中/)
})

baseline('支持编号和多词检索，清空后恢复全量', () => {
  for (const rule of initialRules) {
    assert.deepEqual(rules.findProductionRules(standard, '', rule.id.toLowerCase()), [rule])
  }
  assert.deepEqual(rules.findProductionRules(standard, 'P0', 'P0-04 结算'), [productionById.get('P0-04')])
  assert.deepEqual(rules.findProductionRules(standard, '', 'P004'), [productionById.get('P0-04')])
  assert.equal(rules.findProductionRules(standard, 'P1', 'p1-01')[0].id, 'P1-01')
  assert.equal(rules.findProductionRules(standard, '', '实例宕机')[0].id, 'P1-01')
  assert.equal(rules.findProductionRules(standard, '', '代扣')[0].id, 'P0-04')
  assert.deepEqual(rules.findProductionRules(standard, 'P2', 'P1-01'), [])
  assert.deepEqual(rules.findProductionRules(standard, '', '无此规则'), [])
  assert.equal(rules.findProductionRules(standard, '', '  ').length, 39)
})

test('编辑结果立即参与检索，停用和排除内容不作为正向命中，新增条款不复用编号', () => {
  const level = { code: 'P1', label: '严重', summary: '范围', time: '时间', likelihood: '概率', rules: [] }
  const draft = { revision: 3, content: { guidance: '原则', riskGuidance: '风险', levels: [level] } }
  level.rules.push({ ...rules.newSeverityRule(level), title: '旧项', basis: '旧依据', enabled: false })
  assert.match(rules.validateStandard(draft), /P1 至少保留/)
  const next = rules.newSeverityRule(level)
  assert.equal(next.id, 'P1-02')
  level.rules.push(next)
  assert.match(rules.validateStandard(draft), /补全 P1-02/)
  Object.assign(next, { title: '新条款', basis: '已核实', note: '说明', exclusion: '例外' })
  assert.equal(rules.validateStandard(draft), '')
  assert.deepEqual(rules.findProductionRules(draft, ''), [next])
  for (const keyword of ['P1-01', '例外', '旧项']) assert.deepEqual(rules.findProductionRules(draft, '', keyword), [])
  assert.deepEqual(rules.findProductionRules(draft, '', '新条款 已核实 说明'), [next])
  assert.equal(rules.referenceText(draft)('P1-01、P1-02、P1-019'), 'P1-01（已停用）、P1-02、P1-019')
  assert.equal(level.rules[0].id, 'P1-01')
  assert.equal(rules.includesProduction(' DEV '), false)
  assert.equal(rules.includesProduction(' prod '), true)
  assert.equal(rules.includesProduction(''), true)
})

test('策略列表、表单和下拉悬浮共用发布版本，编辑入口受权限限制，工单和信号的原始依据分开展示', () => {
  const view = name => readFileSync(new URL('../src/views/ops/patrol/' + name + '.vue', import.meta.url), 'utf8')
  const policy = view('NotifyPolicyPanel')
  assert.equal(policy.match(/<PolicySeverityHint /g).length, 3)
  assert.match(policy, /<ProductionSeverityGuide :editable="canUpdate"/)
  assert.match(view('PolicySeverityHint'), /@before-show="standards.load\(\)"/)
  assert.match(view('SeverityReference'), /filter\(rule => rule.enabled\)/)
  assert.match(view('ProductionSeverityGuide'), /if \(!props.editable/)
  assert.match(view('ProductionSeverityEditor'), /standards.publish\(draft.value\)/)
  const badge = view('SeverityBadge')
  assert.match(badge, /explainHit\(hit.rule, hit.basis\)/)
  assert.match(badge, /basis.ruleVersion/)
  assert.match(badge, /<SeverityReference v-if="showReference"/)
})

test('原始命中按实际编号展示，不借用生产标准生成历史命中', () => {
  assert.equal(basis.ruleNames.F01, '已核实的重大事故')
  assert.equal(basis.ruleNames['P0-04'], undefined)
  const legacy = basis.workOrderHint({ id: 1, severity: 'P2', sourceType: 'AGENT_PATROL', problemSummary: '关键 XXL-JOB 回购失败' })
  assert.equal(legacy.severity, 'P2')
  assert.equal(legacy.basis, undefined)
  assert.match(legacy.note, /未保存/)
})

// 复用版本迁移，不在前端镜像判级矩阵。
const autoFile = new URL('V20270101_222500__patrol_severity_automatic.sql', migration)
const autoTest = standard && existsSync(autoFile) ? test : test.skip
function migratedStandard() {
  const patch = readFileSync(autoFile, 'utf8').split("JSON_MERGE_PATCH(content_json, '")[1].split("')")[0]
  const merged = structuredClone(standard)
  merged.content.automatic = JSON.parse(patch).automatic
  return { ...merged, revision: 2, mode: 'LIVE' }
}

autoTest('核实单笔支付和关键任务可举证，保护事实和预测要由服务端计算', () => {
  const draft = migratedStandard()
  const ids = () => rules.claimableRules(draft).map(item => item.id)
  assert.ok(ids().includes('P0-04') && ids().includes('P0-03'))
  assert.ok(!ids().includes('P0-06') && !ids().includes('P0-15'))
  draft.content.automatic.computedOnly.push('P0-04')
  assert.ok(!ids().includes('P0-04'))
  draft.content.automatic.computedOnly.push('P1-99')
  assert.match(rules.validateStandard(draft), /条款编号/)
})

autoTest('自动判级显示服务端运行模式，不把保存视为启用', () => {
  const draft = migratedStandard()
  assert.equal(rules.validateStandard(draft), '')
  assert.match(rules.automaticState(draft), /已启用.*范围/)
  for (const [mode, text] of Object.entries({ OFF: '未启用', SHADOW: '仅比对', PAUSED: '已暂停' })) {
    assert.ok(rules.automaticState({ ...draft, mode }).includes(text))
  }
  assert.match(rules.automaticState(standard), /未返回/)
})

autoTest('已停用目标可保留、明确待核实且不能再选择，非法条件不得保存', () => {
  const draft = migratedStandard()
  draft.content.levels[0].rules[5].enabled = false
  assert.equal(rules.validateStandard(draft), '')
  assert.deepEqual(rules.disabledTargets(draft), ['P0-06'])
  assert.equal(rules.automaticChoices(draft).find(c => c.value === 'P0-06').disabled, true)
  const auto = draft.content.automatic
  for (const invalid of [0, 1.5, 525601, undefined]) {
    auto.windowMinutes = invalid
    assert.match(rules.validateStandard(draft), /时间窗口/)
  }
  auto.windowMinutes = 60
  auto.impacts.MODERATE.actual = 'P1-99'
  assert.match(rules.validateStandard(draft), /有效/)
  auto.impacts.MODERATE.actual = 'VERIFY'
  assert.equal(rules.validateStandard(draft), '')
  delete auto.impacts.MINOR.likelihood.LOW
  assert.match(rules.validateStandard(draft), /有效/)
})
