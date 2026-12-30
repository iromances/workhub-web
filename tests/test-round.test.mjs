import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

const logic = await loadTsModule(new URL('../src/views/test/roundLogic.ts', import.meta.url))

test('通过率只算通过和失败：执行出错、阻塞、跳过不进分母，分母为 0 时为空', () => {
  assert.equal(logic.passRate(3, 1), 75)
  assert.equal(logic.passRate(1, 2), 33.3)
  assert.equal(logic.passRate(2, 0), 100)
  assert.equal(logic.passRate(0, 0), null, '一条通过和失败都没有时不显示 0%')
  assert.equal(logic.passRateText(0, 0), '—')
  assert.equal(logic.passRateText(4, 1), '80%')
})

test('只有失败和阻塞的用例能提缺陷；执行出错不行；提过一次、轮次关了、没权限都不行', () => {
  assert.equal(logic.canReportDefect({ result: 'FAIL', ticketId: null }, 'OPEN', true), true)
  assert.equal(logic.canReportDefect({ result: 'BLOCKED', ticketId: null }, 'OPEN', true), true)
  assert.equal(logic.canReportDefect({ result: 'ERROR', ticketId: null }, 'OPEN', true), false)
  assert.equal(logic.canReportDefect({ result: 'PASS', ticketId: null }, 'OPEN', true), false)
  assert.equal(logic.canReportDefect({ result: 'FAIL', ticketId: 77 }, 'OPEN', true), false)
  assert.equal(logic.canReportDefect({ result: 'FAIL', ticketId: null }, 'CLOSED', true), false)
  assert.equal(logic.canReportDefect({ result: 'FAIL', ticketId: null }, 'OPEN', false), false)
})

test('轮次关闭后不能再记结果；进行中要有操作权限', () => {
  assert.equal(logic.canSetResult('OPEN', true), true)
  assert.equal(logic.canSetResult('OPEN', false), false)
  assert.equal(logic.canSetResult('CLOSED', true), false)
})

test('执行状态：只有执行中要继续轮询，没启动过和三种终态都停', () => {
  assert.equal(logic.isExecuteTerminal('RUNNING'), false)
  for (const status of ['COMPLETED', 'FAILED', 'CANCELLED', null]) {
    assert.equal(logic.isExecuteTerminal(status), true, String(status))
  }
})

test('执行进度和结果文案', () => {
  assert.equal(logic.executeProgressText({ executeStatus: null, reportedCount: 0, pendingCount: 0, summary: null }), '还没启动过')
  assert.equal(
    logic.executeProgressText({ executeStatus: 'RUNNING', reportedCount: 3, pendingCount: 2, summary: null }),
    '执行中：已回写 3 条，还有 2 条没回写',
  )
  assert.equal(
    logic.executeProgressText({ executeStatus: 'FAILED', reportedCount: 3, pendingCount: 2, summary: '员工运行异常结束' }),
    '异常结束：已回写 3 条，员工运行异常结束',
  )
  assert.equal(logic.RESULT_LABELS.ERROR, '执行出错')
  assert.equal(logic.EXECUTE_STATUS_LABELS.COMPLETED, '已完成')
  assert.deepEqual(logic.resultTagType('PASS'), 'success')
  assert.deepEqual(logic.resultTagType('ERROR'), 'warning')
  assert.deepEqual(logic.resultTagType('PENDING'), 'info')
})

test('截图：最多 6 张，单张不超过 20MB，只收图片', () => {
  const image = (size) => ({ size, type: 'image/png' })
  assert.equal(logic.validateEvidence(image(1024), 0), null)
  assert.equal(logic.validateEvidence(image(21 * 1024 * 1024), 0), '单张截图不超过 20MB')
  assert.equal(logic.validateEvidence(image(1024), 6), '一条用例最多 6 张截图')
  assert.equal(logic.validateEvidence({ size: 1024, type: 'application/pdf' }, 0), '只支持图片')
})

test('报告总结和门禁文案', () => {
  const report = {
    total: 10, pass: 5, fail: 3, blocked: 0, skipped: 0, error: 1, notRun: 1, passRate: 62.5,
    tickets: { total: 2, open: 1, bySeverity: { P1: 2 } },
  }
  assert.equal(logic.reportSummaryText(report), '共 10 条用例：通过 5、失败 3，通过率 62.5%（执行出错 1 条、未执行 1 条）；提出缺陷 2 张，其中 1 张未关闭。')
  assert.equal(logic.reportSummaryText({ ...report, passRate: null, error: 0, notRun: 0, tickets: { total: 0, open: 0, bySeverity: {} } }), '共 10 条用例：通过 5、失败 3，没有可计算的通过率。')

  assert.equal(logic.gateText({ allowed: true, waiverAllowed: false, reasons: [], blockingTickets: [], roundCount: 2 }), '可以点「测试通过」')
  assert.equal(logic.gateText({ allowed: true, waiverAllowed: false, reasons: [], blockingTickets: [], roundCount: 0 }), '还没建过测试轮次，「测试通过」不受限制')
  assert.equal(
    logic.gateText({ allowed: false, waiverAllowed: true, reasons: ['有 2 张 P0/P1 测试缺陷没关闭'], blockingTickets: ['IT-1', 'IT-2'] }),
    '有 2 张 P0/P1 测试缺陷没关闭（IT-1、IT-2）。填理由（至少 5 个字）可以通过',
  )
  assert.equal(
    logic.gateText({ allowed: false, waiverAllowed: false, reasons: ['最近一轮还没结束'], blockingTickets: [] }),
    '最近一轮还没结束',
  )

  assert.equal(logic.decideGate({ allowed: true, waiverAllowed: false }), 'ALLOWED')
  assert.equal(logic.decideGate({ allowed: false, waiverAllowed: true }), 'ASK_WAIVER')
  assert.equal(logic.decideGate({ allowed: false, waiverAllowed: false }), 'STOPPED')
  assert.equal(logic.waiverReasonError('  线上已有同样问题  '), '')
  assert.equal(logic.waiverReasonError('  同意  '), '理由至少 5 个字')
})

test('按结果计数', () => {
  assert.deepEqual(logic.countResults([{ result: 'PASS' }, { result: 'PASS' }, { result: 'ERROR' }]), {
    PENDING: 0, PASS: 2, FAIL: 0, BLOCKED: 0, SKIPPED: 0, ERROR: 1,
  })
})

test('报告可以写成 Markdown 下载', () => {
  const report = {
    roundNo: 'TR2026120003', title: '回归', roundType: 'REGRESSION', environmentCode: 'TEST', startedAt: '2026-12-25 10:00', closedAt: '2026-12-25 12:00',
    total: 10, pass: 5, fail: 3, blocked: 0, skipped: 0, error: 1, notRun: 1, passRate: 62.5,
    tickets: { total: 2, open: 1, bySeverity: { P1: 2 } },
    failures: [{ caseNo: 'TC1', title: '登录', remark: '验证码不刷新' }],
    errors: [{ caseNo: 'TC7', title: '导出', reason: '测试环境连不上' }],
  }
  const text = logic.buildReportMarkdown(report)
  assert.equal(text.split('\n')[0], '# TR2026120003 回归 · 测试报告')
  assert.ok(text.includes('| 10 | 5 | 3 | 0 | 0 | 1 | 1 | 62.5% |'))
  assert.ok(text.includes('- TC1 登录：验证码不刷新'))
  assert.ok(text.includes('- TC7 导出：测试环境连不上'))
  assert.ok(text.includes('共提出 2 张，未关闭 1 张。'))
})
