import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTsModule } from './load-ts-module.mjs'

const { signalHint, workOrderHint, ruleNames, explainHit } = await loadTsModule(new URL('../src/views/ops/patrol/severityBasis.ts', import.meta.url))
const signal = { id: 15, relatedTicketId: 21, businessLineCode: 'BL', environmentCode: 'PROD', fingerprint: 'disk' }
const basis = { severity: 'P1', hits: [{ rule: 'A01', severity: 'P1', basis: '实际影响 严重' }] }
const item = { incidentId: 15, ticketId: 21, id: 8, currentSeverity: 'P1', alertSeverity: 'P0', severityBasis: basis }
const legacy = { id: 21, severity: 'P2', businessLineCode: 'BL', environmentCode: 'PROD', signature: 'disk',
  sourceType: 'AGENT_PATROL', problemSummary: '磁盘使用超过阈值' }
const order = { ...legacy, severity: 'P1', sla: { assessmentId: 8 } }

test('本轮确认高于关联工单展示优先级，预警、上一轮及试算结果均不用于定级', () => {
  assert.deepEqual(signalHint(signal, item, legacy), { severity: 'P1', basis })
  assert.equal(signalHint(signal, { ...item, incidentId: 12 }).severity, undefined)
  assert.match(signalHint(signal, { ...item, currentSeverity: null }).note, /预警为 P0/)
  assert.match(signalHint(signal, { incidentId: 15, handlingStatus: 'OBSERVED' }).note, /正常观察/)
})

test('信号只取同业务线、环境、指纹的直接关联工单，并显式标明来源', () => {
  const hint = signalHint(signal, undefined, legacy)
  assert.equal(hint.ticketId, 21)
  assert.equal(hint.summary, legacy.problemSummary)
  assert.match(hint.note, /巡检报告/)
  for (const diff of [{ id: 4 }, { signature: 'cpu' }, { businessLineCode: 'other' }, { environmentCode: 'TEST' }]) {
    assert.equal(signalHint(signal, undefined, { ...legacy, ...diff }).severity, undefined)
  }
})

test('工单列表和详情共用当前生效级别，后继工单、升级前快照和无权记录均不借用', () => {
  const row = { ...order, assessmentId: 8, severityBasis: basis }
  assert.deepEqual(workOrderHint(order, item), workOrderHint(order, row))
  assert.deepEqual(workOrderHint(order, item).basis, basis)
  for (const mismatch of [undefined, { ...item, ticketId: 2 }, { ...row, assessmentId: 9 },
    { ...item, currentSeverity: 'P2' }, { ...row, severityBasis: { ...basis, severity: 'P0' } }]) {
    assert.equal(workOrderHint(order, mismatch).basis, undefined)
  }
})

test('规则说明保留证据编号、耗时和未知判级事实，不重新计算级别', () => {
  assert.equal(explainHit('A01', '实际影响 严重'), '已造成严重影响')
  assert.match(explainHit('F02', '资金损失 / e1'), /资金损失，证据编号 e1/)
  assert.match(explainHit('T01', '扣除 10 + 5 + 2 分钟，剩余 -20 秒'), /处置 10 分钟、验证 5 分钟和缓冲 2 分钟，剩余 -20 秒/)
  assert.equal(explainHit('NEW', '新规则依据'), '新规则依据')
})

test('非自动来源与历史调整不伪造命中', () => {
  assert.match(workOrderHint({ ...legacy, sourceType: 'MANUAL' }).note, /人工/)
  assert.match(workOrderHint({ ...legacy, sourceType: 'AGENT_CHAT' }).note, /会话/)
  const changed = workOrderHint({ ...legacy, sla: { initialSeverity: 'P3' } })
  assert.match(changed.note, /P3.*P2/)
  assert.equal(changed.summary, undefined)
  assert.equal(workOrderHint({ ...legacy, problemSummary: '词'.repeat(250) }).summary.length, 180)
  assert.equal(workOrderHint({ ...legacy, problemSummary: 'run_readonly_query / db-prod.demo.logs：磁盘使用超过阈值' }).summary, '磁盘使用超过阈值')
  for (const code of ['A01', 'F01', 'F02', 'M01', 'T01', 'V2', 'I01']) assert.ok(ruleNames[code])
})
