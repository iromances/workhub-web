import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

async function loadModule(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext },
  }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
}

const sla = await loadModule('../src/views/intake/ticketSla.ts')

// 后端时间是 UTC 且不带时区标记；基准“现在”取 2026-12-19T02:00:00Z
const NOW = Date.parse('2026-12-19T02:00:00Z')
const at = minutes => new Date(NOW + minutes * 60000).toISOString().slice(0, 19)

test('未设时限的巡检工单也显示首见、初始和历史最高级别，旧数据说明估算与统计起点', () => {
  const current = { firstSeenAt: at(-20), firstSeenSource: 'SIGNAL', initialSeverity: 'P2', peakSeverity: 'P0' }
  assert.equal(sla.showSlaSection({ status: 'PENDING_DEV', sla: current }), true)
  assert.equal(sla.firstSeenSourceLabel(current.firstSeenSource), '信号')
  assert.equal(sla.firstSeenSourceLabel('REPORT'), '报告')
  assert.match(sla.firstSeenSourceLabel('CREATED_AT'), /建单时间估算/)
  assert.equal(sla.severityHistory(current), '初始 P2，历史最高 P0')
  assert.equal(sla.severityHistory({ initialSeverity: null, peakSeverity: 'P1' }), '初始未知，切换后最高 P1')
  assert.equal(sla.severityHistory({}), '')
})

test('巡检工单不提供降级选项，手工与会话工单保留四级选择', () => {
  const ticket = { sourceType: 'AGENT_PATROL', severity: 'P1', signature: 'disk', businessLineCode: 'BL000012', environmentCode: 'PROD' }
  assert.deepEqual(sla.editableSeverities({ ...ticket, signature: '' }, true), ['P0', 'P1', 'P2', 'P3'])
  assert.deepEqual(sla.editableSeverities(ticket), ['P0', 'P1'])
  assert.deepEqual(sla.editableSeverities({ ...ticket, severity: 'P0' }), ['P0'])
  for (const sourceType of ['MANUAL', 'AGENT_CHAT']) {
    assert.deepEqual(sla.editableSeverities({ ...ticket, sourceType }, true), ['P0', 'P1', 'P2', 'P3'])
  }
})

test('没有策略的工单不显示时限状态', () => {
  assert.deepEqual(sla.slaState({ status: 'DEVELOPING', sla: null }, NOW), { state: 'none', label: '未设计划时限', tagType: 'info' })
  assert.equal(sla.showSlaSection({ status: 'DEVELOPING', sla: null }), false)
  const empty = { acknowledgedAt: null, acknowledgedBy: null, respondDueAt: null, resolveDueAt: null, escalationLevel: 0, lastEscalatedAt: null, closedAt: null }
  assert.equal(sla.slaState({ status: 'DEVELOPING', sla: empty }, NOW).state, 'none')
  assert.equal(sla.showSlaSection({ status: 'DEVELOPING', sla: empty }), false)
  // 没有时限的工单也可以确认
  assert.equal(sla.canAcknowledge({ status: 'DEVELOPING', sla: empty }), true)
})

test('响应超时：到期仍未确认', () => {
  const ticket = { status: 'DEVELOPING', sla: { acknowledgedAt: null, respondDueAt: at(-30), resolveDueAt: at(120) } }
  assert.deepEqual(sla.slaState(ticket, NOW), { state: 'respondOverdue', label: '已超过响应时限，仍未确认', tagType: 'danger' })
  assert.equal(sla.canAcknowledge(ticket), true)
})

test('已确认后不再算响应超时；解决到期算解决超时', () => {
  const acknowledged = { acknowledgedAt: at(-40), acknowledgedBy: 'alice', respondDueAt: at(-30), resolveDueAt: at(120) }
  assert.deepEqual(sla.slaState({ status: 'DEVELOPING', sla: acknowledged }, NOW), { state: 'acknowledged', label: '已确认', tagType: 'success' })
  assert.equal(sla.canAcknowledge({ status: 'DEVELOPING', sla: acknowledged }), false, '确认过就不能再确认')

  const overdue = { ...acknowledged, resolveDueAt: at(-5) }
  assert.deepEqual(sla.slaState({ status: 'DEVELOPING', sla: overdue }, NOW), { state: 'resolveOverdue', label: '已超过解决时限', tagType: 'danger' })
  // 解决超时优先于响应超时显示
  const both = { acknowledgedAt: null, acknowledgedBy: null, respondDueAt: at(-30), resolveDueAt: at(-5) }
  assert.equal(sla.slaState({ status: 'DEVELOPING', sla: both }, NOW).state, 'resolveOverdue')
})

test('未到期：有待确认的响应时限用警示色，没有响应时限用普通色', () => {
  const pending = { acknowledgedAt: null, acknowledgedBy: null, respondDueAt: at(20), resolveDueAt: at(200) }
  assert.deepEqual(sla.slaState({ status: 'PENDING_DEV', sla: pending }, NOW), { state: 'pending', label: '待确认', tagType: 'warning' })
  const onlyResolve = { ...pending, respondDueAt: null }
  assert.deepEqual(sla.slaState({ status: 'PENDING_DEV', sla: onlyResolve }, NOW), { state: 'pending', label: '待确认', tagType: 'info' })
})

test('已关闭的工单一律显示已关闭，且不能确认', () => {
  const closed = { acknowledgedAt: null, acknowledgedBy: null, respondDueAt: at(-30), resolveDueAt: at(-5) }
  assert.deepEqual(sla.slaState({ status: 'CLOSED', sla: closed }, NOW), { state: 'none', label: '已关闭', tagType: 'info' })
  assert.equal(sla.canAcknowledge({ status: 'CLOSED', sla: closed }), false)
  assert.equal(sla.canAcknowledge(null), false)
})

test('升级记录文案：级别 1 升到备值班与业务负责人，级别 2 升到平台负责人', () => {
  const base = { acknowledgedAt: null, acknowledgedBy: null, respondDueAt: null, resolveDueAt: null, lastEscalatedAt: null, closedAt: null }
  assert.equal(sla.escalationText({ ...base, escalationLevel: 0 }), '')
  assert.equal(sla.escalationText(null), '')
  assert.equal(sla.escalationText({ ...base, escalationLevel: 1 }), '已升级到备值班与业务负责人')
  assert.equal(sla.escalationText({ ...base, escalationLevel: 1 }, 'AGENT_PATROL'), '已记录响应超时升级')
  assert.equal(sla.escalationText({ ...base, escalationLevel: 2, assessmentId: 9 }), '已记录解决超时升级')
  assert.equal(sla.escalationText({ ...base, escalationLevel: 2 }, 'MANUAL'), '已升级到平台负责人')
  assert.equal(sla.escalationText({ ...base, escalationLevel: 2, lastEscalatedAt: '2026-12-19T01:00:00' }), '已升级到平台负责人（2026/12/19 09:00:00）')
  // 只有升级记录也要显示时限区块
  assert.equal(sla.showSlaSection({ status: 'DEVELOPING', sla: { ...base, escalationLevel: 2 } }), true)
})

test('剩余时间：按分钟取整，未到期写剩、已到期写已超', () => {
  assert.equal(sla.remainingText(null, NOW), '—')
  assert.equal(sla.remainingText(at(90), NOW), '剩 1 小时 30 分钟')
  assert.equal(sla.remainingText(at(120), NOW), '剩 2 小时')
  assert.equal(sla.remainingText(at(1440), NOW), '剩 1 天')
  assert.equal(sla.remainingText(at(1500), NOW), '剩 1 天 1 小时')
  assert.equal(sla.remainingText(at(-45), NOW), '已超 45 分钟')
  assert.equal(sla.remainingText(at(-2880), NOW), '已超 2 天')
  assert.equal(sla.remainingText(at(0), NOW), '已超 不足 1 分钟')
  assert.equal(sla.remainingText('not-a-time', NOW), 'not-a-time')
})

test('受管工单只能在处置入口接手与改级', () => {
  const managed = { status: 'DEVELOPING', sourceType: 'AGENT_PATROL', severity: 'P3', sla: { assessmentId: 27 } }
  assert.equal(sla.canAcknowledge(managed), false)
  assert.deepEqual(sla.editableSeverities(managed), ['P3'])
})

test('P3 只允许已启用的业务线和环境新增，停用后保留原等级', () => {
  const lines = [{ code: 'BL000012', environments: ['PROD', 'TEST'], p3Environments: ['TEST'] }]
  assert.equal(sla.canWriteP3(lines, 'BL000012', ' test '), true)
  assert.equal(sla.canWriteP3(lines, 'BL000012', 'PROD'), false)
  assert.equal(sla.canWriteP3(lines, 'BL000099', 'TEST'), false)
  assert.equal(sla.canWriteP3([{ code: 'BL000012' }], 'BL000012', 'TEST'), false)
  assert.deepEqual(sla.editableSeverities({ sourceType: 'MANUAL', severity: 'P1' }), ['P0', 'P1', 'P2'])
  assert.deepEqual(sla.editableSeverities({ sourceType: 'MANUAL', severity: 'P3' }), ['P0', 'P1', 'P2', 'P3'])
})
