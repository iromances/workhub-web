import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { loadTsModule } from './load-ts-module.mjs'

const rules = await loadTsModule(new URL('../src/views/ops/patrol/productionSeverity.ts', import.meta.url))
const basis = await loadTsModule(new URL('../src/views/ops/patrol/severityBasis.ts', import.meta.url))
const productionById = new Map(rules.productionRules.map(rule => [rule.id, rule]))
const standard = new URL('../../workhub-server/docs/生产巡检分级判定规则.md', import.meta.url)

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
})

test('关键 XXL-JOB 九类职责首次异常即 P0，普通作业和采集故障不混用', () => {
  const job = productionById.get('P0-04')
  for (const name of ['缴费单', '客户账单', '资方账单', '对账单', '交易', '代偿', '回购', '清分结算', '资金']) {
    assert.deepEqual(rules.findProductionRules('', 'xxljob ' + name), [job])
  }
  assert.match(job.basis, /执行失败、调度失败、卡死、静默.*业务结果错误.*首次识别立即报 P0.*无需等待重试/)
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

test('按适用环境展示，支持编号和多词检索，清空后恢复全量', () => {
  assert.ok(rules.includesProduction(' prod ') && rules.includesProduction(''))
  assert.ok(!rules.includesProduction('DEV') && !rules.includesProduction('PREPROD'))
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
