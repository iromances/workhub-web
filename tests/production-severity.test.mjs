import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { loadTsModule } from './load-ts-module.mjs'

const rules = await loadTsModule(new URL('../src/views/ops/patrol/productionSeverity.ts', import.meta.url))
const basis = await loadTsModule(new URL('../src/views/ops/patrol/severityBasis.ts', import.meta.url))
const productionById = new Map(rules.productionRules.map(rule => [rule.id, rule]))
const standard = new URL('../../workhub-server/docs/研发规范/生产巡检分级判定规则.md', import.meta.url)

test('生产标准的编号唯一且连续，级别顺序和条数固定', () => {
  assert.equal(rules.productionRules.length, 39)
  assert.equal(productionById.size, 39)
  assert.deepEqual(Object.values(rules.productionLevels).map(it => it.label), ['紧急', '严重', '一般', '改进'])
  for (const [level, count] of Object.entries({ P0: 15, P1: 10, P2: 8, P3: 6 })) {
    assert.deepEqual(rules.findProductionRules(level).map(it => it.id),
      Array.from({ length: count }, (_, i) => level + '-' + String(i + 1).padStart(2, '0')))
  }
})

test('前后端同级检出时，页面逐条比对文档编号、名称和事实边界', { skip: !existsSync(standard) }, () => {
  const markdown = readFileSync(standard, 'utf8').replaceAll('**', '')
  assert.ok(markdown.includes('· ' + rules.PRODUCTION_EDITION + ' ·'))
  const rows = markdown.split('\n').filter(row => /^\| P\d-\d\d /.test(row)).map(row => {
    const [, id, title, basis] = row.split('|').map(value => value.trim())
    return { id, title, basis }
  })
  assert.deepEqual(rules.productionRules, rows)
  for (const exclusion of Object.values(rules.productionExclusions)) assert.ok(markdown.includes(exclusion))
  assert.ok(markdown.includes(rules.productionNotes['P0-04']))
  assert.match(markdown, /专项监控作业自身失败.*P2-06/)
  assert.doesNotMatch(markdown, /专项对账监控作业本身执行失败，按关键任务异常处理/)
})

test('关键 XXL-JOB 看实际职责、应执行义务和资金事实，首次确认即 P0', () => {
  const job = productionById.get('P0-04')
  for (const name of ['缴费单', '客户账单', '资方账单', '对账单', '交易', '代偿', '回购', '清分结算', '资金']) {
    assert.deepEqual(rules.findProductionRules('', 'xxljob ' + name), [job])
  }
  assert.match(job.basis, /直接负责.*账单出账.*对账单出账或结算.*该执行未执行或执行异常.*已证实的资金异常.*首次确认即报 P0.*无需等待重试/)
  assert.match(rules.productionNotes['P0-04'], /当批计划.*实际产出.*漏跑、调度失败、执行失败、卡死、静默.*关键结果缺失/)
  for (const term of ['账单出账', '对账单出账', '出账 结算', '交易 执行异常', '漏跑', '资金异常']) {
    assert.deepEqual(rules.findProductionRules('P0', term), [job])
  }
  assert.match(rules.productionExclusions['P0-04'], /对账比对.*专项监控.*文件下载解析.*统计.*通知.*不触发 P0-04/)
  for (const term of ['专项对账监控', '对账文件下载', '余额统计', '采集账号']) {
    assert.deepEqual(rules.findProductionRules('P0', term), [])
    assert.ok(rules.findProductionRules('P2', term).length)
  }
  assert.match(rules.productionNotes['P0-04'], /应跑却触发失败，空批次也算异常。正常执行后确认无待办数据则不算/)
  assert.doesNotMatch(job.basis, /分钟|小时|连续|等待时间/)
  assert.match(productionById.get('P2-01').basis, /可安全补跑.*关键任务不走/)
  assert.match(productionById.get('P2-06').basis, /替代监测/)
})

test('财务辅助作业按实际影响复核，EAS 查询不会把排除说明当作关键任务', () => {
  assert.match(rules.productionExclusions['P0-04'], /EAS.*凭证.*不属于关键 XXL-JOB.*不触发 P0-04/)
  for (const keyword of ['EAS', 'thctay-eas', 'eas 凭证', '财务凭证', 'EAS 推送']) {
    assert.deepEqual(rules.findProductionRules('P0', keyword), [])
    assert.deepEqual(rules.findProductionRules('', keyword).map(it => it.id), ['P2-01'])
  }
  assert.match(productionById.get('P2-01').basis, /可补制且不影响结账/)
  assert.match(productionById.get('P1-05').basis, /重要流程已被阻断.*立即.*财务结账/)
  assert.match(rules.productionNotes['P2-01'], /P1-05/)
  assert.deepEqual(rules.findProductionRules('', '应收付对账单生成').map(it => it.id), ['P0-04'])
})

test('单台非计划宕机至少 P1，资金错扣或确认外泄不设规模门槛', () => {
  assert.match(productionById.get('P1-01').basis, /1 台宕机.*仍为 P1.*升 P0/)
  assert.match(productionById.get('P0-03').basis, /一笔即可/)
  assert.match(productionById.get('P0-06').basis, /未授权/)
  assert.doesNotMatch(productionById.get('P0-06').basis, /大规模|持续/)
  assert.match(productionById.get('P1-03').basis, /正常处理中的异步状态不命中/)
})

test('级别悬浮不附通用策略，信号和工单仍可查看命中事实，完整标准由用户主动打开', () => {
  const view = name => readFileSync(new URL('../src/views/ops/patrol/' + name + '.vue', import.meta.url), 'utf8')
  const policy = view('NotifyPolicyPanel')
  assert.doesNotMatch(policy, /PolicySeverityHint|severityDropdownOpen|grade-hint|grade-tag|grade-option|<el-tooltip/)
  assert.match(policy, /<el-tag [^>]*>\{\{ row\.severity \}\}<\/el-tag>/)
  assert.match(policy, /<el-select v-model="form.severity"[^>]*>\s*<el-option v-for="severity in POLICY_SEVERITIES"/)
  const badge = view('SeverityBadge')
  assert.doesNotMatch(badge, /productionSeverity|productionLevels|PRODUCTION_EDITION|生产复核参考|分级标准|environment/)
  assert.match(badge, /explainHit\(hit.rule, hit.basis\)/)
  assert.match(badge, /basis.ruleVersion/)
  assert.match(policy, /<ProductionSeverityGuide/)
  assert.match(view('ProductionSeverityGuide'), /@click="show">分级标准/)
})

test('支持编号和多词检索，清空后恢复全量', () => {
  for (const rule of rules.productionRules) {
    assert.deepEqual(rules.findProductionRules('', rule.id.toLowerCase()), [rule])
  }
  assert.deepEqual(rules.findProductionRules('P0', 'P0-04 结算'), [productionById.get('P0-04')])
  assert.deepEqual(rules.findProductionRules('', 'P004'), [productionById.get('P0-04')])
  assert.equal(rules.findProductionRules('P1', 'p1-01')[0].id, 'P1-01')
  assert.equal(rules.findProductionRules('', '实例宕机')[0].id, 'P1-01')
  assert.equal(rules.findProductionRules('', '代扣')[0].id, 'P0-04')
  assert.deepEqual(rules.findProductionRules('P2', 'P1-01'), [])
  assert.deepEqual(rules.findProductionRules('', '无此规则'), [])
  assert.equal(rules.findProductionRules('', '  ').length, 39)
})

test('原始命中按实际编号展示，不借用生产标准生成历史命中', () => {
  assert.equal(basis.ruleNames.F01, '已核实的重大事故')
  assert.equal(basis.ruleNames['P0-04'], '关键 XXL-JOB 任务异常')
  const legacy = basis.workOrderHint({ id: 1, severity: 'P2', sourceType: 'AGENT_PATROL', problemSummary: '关键 XXL-JOB 回购失败' })
  assert.equal(legacy.severity, 'P2')
  assert.equal(legacy.basis, undefined)
  assert.match(legacy.note, /未保存/)
})
