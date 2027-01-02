import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTsModule } from './load-ts-module.mjs'

const load = name => loadTsModule(new URL('../src/views/ops/patrol/' + name + '.ts', import.meta.url))
const ui = await load('patrolAssessment')
const commands = await load('patrolCommands')
const risk = await load('patrolRisk')
const detail = {
  assessment: { id: 15, version: 3, handlingStatus: 'PROCESSING', currentSeverity: 'P1',
    domain: 'SYSTEM_ALERT', timing: { submitDueAt: '2026-12-29T06:00:00Z' } },
  allowedActions: Object.keys(ui.ACTIONS), deliveries: [],
}

test('处置操作以服务端允许动作为限，受管单接手必填下一步和带时区的预计更新时间', () => {
  const input = { nextAction: '准备扩容', nextUpdateAt: '2026-12-22T10:00:00+08:00', role: 'admin', evidence: '不应提交' }
  const command = commands.buildCommand('ACK', detail, input, 'ack-1')
  assert.deepEqual(command, { action: 'ACK', expectedVersion: 3, requestId: 'ack-1', nextAction: '准备扩容',
    nextUpdateAt: '2026-12-22T02:00:00.000Z' })
  assert.deepEqual(command, commands.buildCommand('ACK', detail, input, 'ack-1'))
  assert.throws(() => commands.buildCommand('ACK', detail, { ...input, nextAction: '  ' }, 'ack-2'), /下一步/)
  assert.throws(() => commands.buildCommand('ACK', { ...detail, allowedActions: [] }, input, 'ack-3'), /刷新/)
  assert.equal(ui.mainAction({ ...detail.assessment, allowedActions: ['ASSIGN', 'RECHECK', 'PROGRESS'] }), 'RECHECK')
  assert.equal(ui.mainAction({ ...detail.assessment, allowedActions: [] }), undefined)
})

test('风险输入允许零分钟，缺失值保持未知，改变预测方式不携带旧事实', () => {
  const form = risk.riskDraft()
  assert.deepEqual(risk.riskPayload(form), { nature: 'RISK', evidenceKeys: [] })
  Object.assign(form, { evidence: '容量01，手册02', potentialImpact: 'CATASTROPHIC', prediction: 'TIME',
    failureAt: '2026-12-22T15:00:00+08:00', actionMinutes: 25, validationMinutes: 10 })
  assert.throws(() => risk.riskPayload(form), /分钟/)
  form.bufferMinutes = 0
  const facts = risk.riskPayload(form)
  assert.equal(facts.failureAt, '2026-12-22T07:00:00.000Z')
  assert.equal(facts.bufferMinutes, 0)
  assert.deepEqual(facts.evidenceKeys, ['容量01', '手册02'])
  form.prediction = 'CAPACITY'
  assert.throws(() => risk.riskPayload(form), /容量/)
  Object.assign(form, { remaining: 120, netGrowth: 20, unit: 'GB', windowSeconds: 3600,
    sampledAt: '2026-12-22T01:00:00Z', validUntil: '2026-12-22T04:00:00Z' })
  const capacity = risk.riskPayload(form)
  assert.equal(capacity.capacity.windowSeconds, 3600)
  assert.ok(!('failureAt' in capacity))
  form.nature = 'IMPROVEMENT'
  assert.deepEqual(risk.riskPayload(form), { nature: 'IMPROVEMENT', evidenceKeys: ['容量01', '手册02'] })
  form.nature = 'NORMAL'
  assert.throws(() => risk.riskPayload(form), /观察窗口/)
  form.evidence = 'A,A'
  assert.throws(() => risk.riskPayload(form), /重复/)
})

test('复查按触发点清理测试环境，人工验收要求资金对账和恢复验证', () => {
  const data = { ...detail, assessment: { ...detail.assessment, ticketId: 7, domain: 'ACCOUNTING', trustedFacts: ['RECOVERY_POINT_EXCEEDED'] } }
  const values = { triggerPoint: 'PENDING_RELEASE', fixVersion: 'v1', evidence: '变更记录', acceptanceCriteria: '账务一致' }
  assert.throws(() => commands.buildCommand('RECHECK', data, values, 'r1'), /测试环境/)
  values.testEnvironment = 'TEST'
  assert.equal(commands.buildCommand('RECHECK', data, values, 'r1').testEnvironment, 'TEST')
  values.triggerPoint = 'RELEASED'
  assert.ok(!('testEnvironment' in commands.buildCommand('RECHECK', data, values, 'r2')))
  assert.deepEqual(commands.fieldsFor('REVIEW', data, {}).map(f => f.key), ['evidence', 'businessMetrics', 'reconciliation', 'restoreTest'])
  assert.ok(!ui.availableActions(data).includes('CONFIRM_DELIVERY'))
  const unknown = { ...data, deliveries: [{ id: 28, status: 'UNKNOWN', target: 'test', channel: 'WECOM' }] }
  const receipt = commands.buildCommand('CONFIRM_DELIVERY', unknown, { deliveryId: '28', received: 'false', reason: '已核对' }, 'r3')
  assert.equal(receipt.received, false)
  assert.equal(receipt.deliveryId, 28)
})

test('处置倒计时由服务端截止时刻驱动，未设置时不推断目标', () => {
  const now = Date.parse('2026-12-22T09:00:00+08:00')
  assert.equal(ui.remaining('2026-12-22T09:10:00+08:00', now), '剩余 10 分钟')
  assert.equal(ui.remaining('2026-12-22T00:56:00Z', now), '已到期 4 分钟')
  assert.equal(ui.remaining(null, now), '暂无时限')
})

test('新增开发工作须有明确说明并二次确认，不能由前端指定关联单', () => {
  assert.equal(commands.CONFIRM_ACTIONS.has('FOLLOW_UP'), true)
  assert.throws(() => commands.buildCommand('FOLLOW_UP', detail, {}, 'follow'), /新增开发工作/)
  assert.deepEqual(commands.buildCommand('FOLLOW_UP', detail, { reason: '上线后缺失索引', ticketId: '99' }, 'follow'),
    { action: 'FOLLOW_UP', expectedVersion: 3, requestId: 'follow', reason: '上线后缺失索引' })
})

test('证据推断、级别预警与核实恢复的含义分别展示', () => {
  assert.equal(ui.VERIFICATION.INFERRED, '间接推断')
  assert.equal(ui.NOTICE_KINDS.WARNING, '待核实预警')
  assert.equal(ui.NOTICE_KINDS.SCOPE_REVIEW, '归属核对')
  assert.equal(ui.NOTICE_KINDS.RECOVERY, '核实恢复')
})

test('条款证据保留实际核实版本，不能把旧版结论自动改成当前标准', () => {
  const source = { nature: 'FAULT', standardRevision: 9, evidenceKeys: ['task1'],
    ruleEvidence: [{ ruleId: 'P0-04', evidenceKey: 'task1', reason: '已核对当批出账结果' }] }
  const form = risk.riskDraft(source)
  assert.deepEqual(risk.riskPayload(form), source)
  form.ruleEvidence[0].evidenceKey = 'task2'
  assert.throws(() => risk.riskPayload(form), /关联本项证据/)
  form.ruleEvidence[0].evidenceKey = 'task1'
  form.ruleEvidence.push({ ...source.ruleEvidence[0] })
  assert.throws(() => risk.riskPayload(form), /重复/)
  form.ruleEvidence.pop()
  form.ruleEvidence[0].reason = ' '
  assert.throws(() => risk.riskPayload(form), /核实说明/)
  form.standardRevision = undefined
  assert.throws(() => risk.riskPayload(form), /重新读取/)
  form.ruleEvidence = []
  assert.deepEqual(risk.riskPayload(form), { nature: 'FAULT', evidenceKeys: ['task1'] })
})
