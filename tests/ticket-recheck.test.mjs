import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

/** 纯逻辑模块（只有类型导入）转译后直接加载，沿用 ticket-sla.test.mjs 的做法，不依赖测试框架。 */
async function loadModule(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
}

const logic = await loadModule('../src/views/intake/ticketRecheck.ts')

const ticket = (overrides = {}) => ({ status: 'RELEASED', signature: 'sig-1', ...overrides })
const round = (overrides = {}) => ({
  id: 1, ticketId: 7, triggerStatus: 'PENDING_RELEASE', runId: 'run-1', agentId: 'agent-1', conversationId: 'conv-1', status: 'RESOLVED',
  summary: '原报错已清零：没有再出现', failureReason: null, startedAt: '2026-12-19T02:00:00', finishedAt: '2026-12-19T02:10:00',
  notifiedAt: null, createdAt: '2026-12-19T02:00:00', ...overrides,
})

test('复查的状态与触发点都有文案，未知值原样显示', () => {
  assert.equal(logic.recheckStatusLabel('RESOLVED'), '复查通过')
  assert.equal(logic.recheckStatusLabel('UNRESOLVED'), '未解决')
  assert.equal(logic.recheckStatusLabel('FAILED'), '没有完成')
  assert.equal(logic.recheckStatusTone('RUNNING'), 'primary')
  assert.equal(logic.recheckStatusTone('UNRESOLVED'), 'danger')
  assert.equal(logic.recheckStatusLabel('WEIRD'), 'WEIRD')
  assert.equal(logic.recheckStatusLabel(null), '—')
  assert.equal(logic.triggerLabel('PENDING_RELEASE'), '待上线')
  assert.equal(logic.triggerLabel('RELEASED'), '已上线')
  assert.equal(logic.triggerLabel('OTHER'), 'OTHER')
})

test('复查区块：带签名的巡检工单显示；已起过复查的也显示；手工建的工单不显示', () => {
  assert.equal(logic.showRecheckSection(ticket(), null), true)
  assert.equal(logic.showRecheckSection(ticket({ signature: null }), null), false)
  assert.equal(logic.showRecheckSection(ticket({ signature: null }), { count: 1, passedAt: null, recoveredAt: null, backflowProposed: false, items: [] }), true)
  assert.equal(logic.showRecheckSection(null, null), false)
})

test('复查情况的一句话：没起过、已起几轮通过几轮', () => {
  assert.equal(logic.recheckSummary(null), '尚未读取')
  assert.equal(logic.recheckSummary({ count: 0, passedAt: null, recoveredAt: null, backflowProposed: false, items: [] }),
    '还没有起过复查：进入待上线、已上线时自动各起一轮')
  const summary = logic.recheckSummary({ count: 2, passedAt: '2026-12-19T03:10:00', recoveredAt: '2026-12-19T02:10:00', backflowProposed: true,
    items: [round(), round({ id: 2, triggerStatus: 'RELEASED', status: 'UNRESOLVED', finishedAt: null })] })
  assert.ok(summary.startsWith('已起 2 轮，通过 1 轮，最近通过 '))
  assert.equal(logic.recheckSummary({ count: 1, passedAt: null, recoveredAt: null, backflowProposed: false,
    items: [round({ status: 'UNRESOLVED', finishedAt: null })] }), '已起 1 轮，通过 0 轮')
})

test('每一轮显示结论、没有完成的原因或进行中的提示', () => {
  assert.equal(logic.recheckResult(round()), '原报错已清零：没有再出现')
  assert.equal(logic.recheckResult(round({ summary: null, failureReason: '没有可用的巡检员工' })), '没有完成：没有可用的巡检员工')
  assert.equal(logic.recheckResult(round({ summary: null, failureReason: null, status: 'RUNNING' })), '复查进行中，结论出来后写回这里')
  assert.equal(logic.recheckResult(round({ summary: null, failureReason: null, status: 'QUEUED' })), '复查进行中，结论出来后写回这里')
  assert.equal(logic.recheckResult(round({ summary: null, failureReason: null, status: 'FAILED' })), '—')
})

test('能否再发起：工单在触发点上，这个触发点没起过，或上一回没起来', () => {
  const none = { count: 0, passedAt: null, recoveredAt: null, backflowProposed: false, items: [] }
  assert.equal(logic.canTriggerRecheck(ticket(), null, true), true)
  assert.equal(logic.canTriggerRecheck(ticket({ status: 'PENDING_RELEASE' }), none, true), true)
  assert.equal(logic.canTriggerRecheck(ticket(), none, false), false, '没有办理权限')
  assert.equal(logic.canTriggerRecheck(ticket({ signature: null }), none, true), false, '手工建的工单没有签名')
  assert.equal(logic.canTriggerRecheck(ticket({ status: 'CLOSED' }), none, true), false, '不在触发点上')
  const started = { ...none, count: 1, items: [round()] }
  assert.equal(logic.canTriggerRecheck(ticket({ status: 'PENDING_RELEASE' }), started, true), false, '同一触发点只起一次')
  assert.equal(logic.canTriggerRecheck(ticket(), started, true), true, '另一个触发点还没起过')
  const failedWithoutRun = { ...started, items: [round({ triggerStatus: 'RELEASED', status: 'FAILED', runId: null, summary: null })] }
  assert.equal(logic.canTriggerRecheck(ticket(), failedWithoutRun, true), true, '上一回没起来的可以再试')
  const failedWithRun = { ...started, items: [round({ triggerStatus: 'RELEASED', status: 'FAILED', summary: null })] }
  assert.equal(logic.canTriggerRecheck(ticket(), failedWithRun, true), false, '轮次失败的不重试')
})

test('能否沉淀为应检项：已上线或已关闭的巡检工单，还没起草过', () => {
  const none = { count: 0, passedAt: null, recoveredAt: null, backflowProposed: false, items: [] }
  assert.equal(logic.canProposeCheck(ticket(), none, true), true)
  assert.equal(logic.canProposeCheck(ticket({ status: 'CLOSED' }), none, true), true)
  assert.equal(logic.canProposeCheck(ticket({ status: 'PENDING_RELEASE' }), none, true), false, '还没结案')
  assert.equal(logic.canProposeCheck(ticket({ signature: null }), none, true), false)
  assert.equal(logic.canProposeCheck(ticket(), none, false), false, '没有应检清单的新增权限')
  assert.equal(logic.canProposeCheck(ticket(), { ...none, backflowProposed: true }, true), false, '起草过就不重复')
  assert.equal(logic.canProposeCheck(ticket(), null, true), true)
})
