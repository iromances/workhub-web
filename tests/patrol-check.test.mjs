import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

// 纯逻辑模块连同它相对导入的依赖一起转译加载，沿用 agent-report.test.mjs 的做法，不依赖测试框架
const config = await loadTsModule(new URL('../src/views/ops/patrol/signalConfig.ts', import.meta.url))
const patrol = await loadTsModule(new URL('../src/views/ops/patrol/patrolCheck.ts', import.meta.url))

test('任务状态、缺项原因都有文案，未知值原样显示', () => {
  assert.equal(patrol.taskStatusLabel('REPORTED'), '已出报告')
  assert.equal(patrol.taskStatusLabel('CANCELLED'), '已取消')
  assert.equal(patrol.taskStatusTone('FAILED'), 'danger')
  assert.equal(patrol.taskStatusTone('RUNNING'), 'primary')
  assert.equal(patrol.taskStatusLabel('WEIRD'), 'WEIRD')
  assert.equal(patrol.taskStatusLabel(null), '—')
  assert.equal(patrol.missingReasonLabel('MISSING'), '报告没提到')
  assert.equal(patrol.missingReasonLabel('NOT_VERIFIED'), '结论未验证')
  assert.equal(patrol.missingReasonDescription('NOT_VERIFIED'), '报告里查了这一项，但结论是未验证')
  assert.equal(patrol.missingReasonLabel(null), '—')
})

test('缺项一句话按「编号 标题（原因）」拼出来，没有缺项是空串', () => {
  assert.equal(patrol.missingText(null), '')
  assert.equal(patrol.missingText([]), '')
  assert.equal(patrol.missingText([{ code: 'A', title: '检查 A', reason: 'MISSING' }]), 'A 检查 A（报告没提到）')
  assert.equal(patrol.missingText([{ code: 'A', title: '检查 A', reason: 'MISSING' }, { code: 'B', title: '检查 B', reason: 'NOT_VERIFIED' }]),
    'A 检查 A（报告没提到）、B 检查 B（结论未验证）')
})

test('回流的提议：停用且记了提议人才算待确认；启用后就是普通的检查项', () => {
  assert.equal(patrol.isPendingProposal({ enabled: false, origin: 'INCIDENT', proposedBy: 'boss-1' }), true)
  assert.equal(patrol.isPendingProposal({ enabled: true, origin: 'INCIDENT', proposedBy: 'boss-1' }), false)
  assert.equal(patrol.isPendingProposal({ enabled: false, origin: 'MANUAL', proposedBy: null }), false)
  assert.equal(patrol.isPendingProposal({ enabled: false, origin: 'INCIDENT', proposedBy: null }), false)
  assert.equal(patrol.checkStateText({ enabled: false, origin: 'INCIDENT', proposedBy: 'boss-1' }), '待确认')
  assert.equal(patrol.checkStateText({ enabled: false, origin: 'MANUAL', proposedBy: null }), '停用')
  assert.equal(patrol.checkStateText({ enabled: true, origin: 'MANUAL', proposedBy: null }), '启用')
  assert.equal(patrol.checkSourceText({ origin: 'INCIDENT', sourceTicketId: 88, proposedBy: 'boss-1' }), '工单 #88 结案后回流，boss-1 提议')
  assert.equal(patrol.checkSourceText({ origin: 'MANUAL', sourceTicketId: null, proposedBy: null }), '手工维护')
})

const lines = [{ code: 'BL000012', name: '测试线', environments: ['PROD', 'TEST'] }]
const valid = () => ({ ...patrol.emptyCheckForm('BL000012', 'PROD'), checkCode: 'xxl_job_failed', category: 'XXLJOB', title: '检查定时任务是否有失败' })

test('应检清单表单校验：业务线与环境、编号、内容、参数、级别与排序', () => {
  const checks = [{ id: 1, businessLineCode: 'BL000012', environmentCode: 'PROD', checkCode: 'DISK_USAGE' }]
  assert.equal(patrol.validateCheckForm(valid(), { lines, checks, editingId: null }), '')
  assert.equal(patrol.validateCheckForm({ ...valid(), businessLineCode: '' }, { lines, checks, editingId: null }), '请选择业务线')
  assert.equal(patrol.validateCheckForm({ ...valid(), businessLineCode: 'BL000099' }, { lines, checks, editingId: null }), '该业务线不存在或未启用')
  // v1.4：环境留空表示全部环境；业务线可以选全部业务线，它不绑定某一条业务线支持的环境
  assert.equal(patrol.validateCheckForm({ ...valid(), environmentCode: '' }, { lines, checks, editingId: null }), '')
  assert.equal(patrol.validateCheckForm({ ...valid(), environmentCode: 'UAT' }, { lines, checks, editingId: null }), '环境不在这条业务线支持的范围里')
  assert.equal(patrol.validateCheckForm({ ...valid(), businessLineCode: '*', environmentCode: 'UAT' }, { lines, checks, editingId: null }), '')
  // 编号不分大小写，与同范围的其他检查项不能重名；编辑自己时不算
  assert.equal(patrol.validateCheckForm({ ...valid(), checkCode: 'disk_usage' }, { lines, checks, editingId: null }), '该业务线在PROD下已有这个检查项')
  const shared = [{ id: 2, businessLineCode: '*', environmentCode: '', checkCode: 'DISK_USAGE' }]
  assert.equal(patrol.validateCheckForm({ ...valid(), checkCode: 'disk_usage' }, { lines, checks: shared, editingId: null }), '', '全部业务线的检查项不占具体业务线的位置')
  assert.equal(patrol.validateCheckForm({ ...valid(), businessLineCode: '*', environmentCode: '', checkCode: 'disk_usage' }, { lines, checks: shared, editingId: null }), '全部业务线在全部环境下已有这个检查项')
  assert.equal(patrol.validateCheckForm({ ...valid(), environmentCode: '', checkCode: 'disk_usage' }, { lines, checks: [{ id: 3, businessLineCode: 'BL000012', environmentCode: '', checkCode: 'DISK_USAGE' }], editingId: null }), '该业务线在全部环境下已有这个检查项')
  assert.equal(patrol.validateCheckForm({ ...valid(), checkCode: 'disk_usage' }, { lines, checks, editingId: 1 }), '')
  assert.equal(patrol.validateCheckForm({ ...valid(), checkCode: 'bad-code' }, { lines, checks, editingId: null }),
    '检查项编号须是 1 到 64 位的大写字母、数字或下划线，并以字母开头')
  assert.equal(patrol.validateCheckForm({ ...valid(), title: '  ' }, { lines, checks, editingId: null }), '请填写检查内容')
  assert.equal(patrol.validateCheckForm({ ...valid(), params: 'window=1h' }, { lines, checks, editingId: null }), '检查参数须是 JSON 对象，例如 {"window":"1h"}')
  assert.equal(patrol.validateCheckForm({ ...valid(), params: '["1h"]' }, { lines, checks, editingId: null }), '检查参数须是 JSON 对象，例如 {"window":"1h"}')
  assert.equal(patrol.validateCheckForm({ ...valid(), params: '{"window":"1h"}' }, { lines, checks, editingId: null }), '')
  assert.equal(patrol.validateCheckForm({ ...valid(), defaultSeverity: 'P3' }, { lines, checks, editingId: null }), '')
  assert.equal(patrol.validateCheckForm({ ...valid(), defaultSeverity: 'P4' }, { lines, checks, editingId: null }), '默认级别只能是 P0 至 P3')
  assert.equal(patrol.validateCheckForm({ ...valid(), sortOrder: 10000 }, { lines, checks, editingId: null }), '排序须是 0 到 9999 的整数')
})

test('应检清单：编辑时业务线与环境都没改，就不要求业务线仍启用、环境仍在支持范围内；编号怎么改都与范围无关', () => {
  const checks = [
    { id: 5, businessLineCode: 'BL000099', environmentCode: 'PROD', checkCode: 'XXL_JOB_FAILED' },
    { id: 6, businessLineCode: 'BL000012', environmentCode: 'UAT', checkCode: 'SLOW_SQL' },
  ]
  // 业务线已停用
  const disabled = { lines, checks, editingId: 5 }
  const onDisabled = { ...valid(), businessLineCode: 'BL000099', checkCode: 'xxl_job_failed' }
  assert.equal(patrol.validateCheckForm({ ...onDisabled, title: '改一下内容' }, disabled), '', '都没改：内容照常能改')
  assert.equal(patrol.validateCheckForm({ ...onDisabled, checkCode: 'RENAMED' }, disabled), '', '改编号只看写法与唯一：业务线停用了也能改')
  assert.equal(patrol.validateCheckForm({ ...onDisabled, checkCode: 'has-dash' }, disabled),
    '检查项编号须是 1 到 64 位的大写字母、数字或下划线，并以字母开头', '改编号照常校验写法')
  assert.equal(patrol.validateCheckForm({ ...onDisabled, businessLineCode: 'BL000098' }, disabled), '该业务线不存在或未启用', '改到别的停用业务线：拒绝')
  assert.equal(patrol.validateCheckForm({ ...onDisabled, environmentCode: 'TEST' }, disabled), '该业务线不存在或未启用', '改了环境就要校验业务线：停用的不行')
  assert.equal(patrol.validateCheckForm({ ...onDisabled, businessLineCode: 'BL000012', environmentCode: 'TEST' }, disabled), '', '挪到启用的业务线：可以')

  // 业务线启用，但记录里的环境已经不在它支持的范围里（主数据后来改过）
  const legacy = { lines, checks, editingId: 6 }
  const onLegacy = { ...valid(), environmentCode: 'UAT', checkCode: 'slow_sql' }
  assert.equal(patrol.validateCheckForm({ ...onLegacy, title: '改一下内容' }, legacy), '', '都没改：内容照常能改')
  assert.equal(patrol.validateCheckForm({ ...onLegacy, checkCode: 'RENAMED' }, legacy), '', '只改编号不校验环境')
  assert.equal(patrol.validateCheckForm({ ...onLegacy, environmentCode: 'UAT2' }, legacy), '环境不在这条业务线支持的范围里', '改了环境就要校验')
  assert.equal(patrol.validateCheckForm({ ...onLegacy, environmentCode: 'PROD' }, legacy), '', '改回支持的环境：可以')
})

test('参数留空表示没有，填了须是 JSON 对象', () => {
  assert.equal(patrol.validateParams(''), '')
  assert.equal(patrol.validateParams('   '), '')
  assert.equal(patrol.validateParams('{}'), '')
  assert.equal(patrol.validateParams('null'), '检查参数须是 JSON 对象，例如 {"window":"1h"}')
  assert.equal(patrol.validateParams('12'), '检查参数须是 JSON 对象，例如 {"window":"1h"}')
  assert.equal(patrol.validateParams('{broken'), '检查参数须是 JSON 对象，例如 {"window":"1h"}')
})

test('检查项与表单互转：空值落成空串，编辑时原样带回', () => {
  const check = {
    id: 5, businessLineCode: 'BL000012', environmentCode: 'PROD', checkCode: 'A', category: 'LOG', title: '检查 A',
    paramsJson: '{"window":"1h"}', evidenceRequirement: null, defaultSeverity: 'P1', enabled: true, sortOrder: 3, remark: null,
  }
  const form = patrol.checkToForm(check)
  assert.equal(form.params, '{"window":"1h"}')
  assert.equal(form.evidenceRequirement, '')
  assert.equal(form.remark, '')
  assert.equal(form.sortOrder, 3)
  assert.equal(patrol.emptyCheckForm('BL000012', 'PROD').defaultSeverity, 'P1')
  assert.equal(patrol.emptyCheckForm().enabled, true)
})

test('任务超时：过了截止时间没交报告，或交了报告但缺项没补', () => {
  const now = Date.parse('2026-12-19T03:00:00Z')
  const due = '2026-12-19T02:30:00'
  assert.equal(patrol.isOverdue({ status: 'QUEUED', dueAt: due, missing: null }, now), true)
  assert.equal(patrol.isOverdue({ status: 'RUNNING', dueAt: due, missing: null }, now), true)
  assert.equal(patrol.isOverdue({ status: 'REPORTED', dueAt: due, missing: null }, now), false, '交了报告且没有缺项：不算超时')
  assert.equal(patrol.isOverdue({ status: 'REPORTED', dueAt: due, missing: [{ code: 'A', title: 'A', reason: 'MISSING' }] }, now), true)
  assert.equal(patrol.isOverdue({ status: 'FAILED', dueAt: due, missing: null }, now), false, '失败的轮次走即时回报，不按超时')
  assert.equal(patrol.isOverdue({ status: 'QUEUED', dueAt: '2026-12-19T04:30:00', missing: null }, now), false, '还没到截止时间')
  assert.equal(patrol.isOverdue({ status: 'QUEUED', dueAt: null, missing: null }, now), false)
  assert.equal(patrol.isOverdue({ status: 'QUEUED', dueAt: '2026-12-19T04:30:00+08:00', missing: null }, now), true, '带时区的时间按它算')
})

const line = (overrides = {}) => ({
  businessLineCode: 'BL000012', environmentCode: 'PROD', subordinateAgentId: 'agent-1', subordinateName: '巡检员工甲',
  requiredChecks: [{ code: 'A', title: '检查 A', severity: 'P1' }], schedule: 'CRON 0 * * * * ?', scheduledTasks: 3, reportedTasks: 2,
  missing: [], failedOrOverdue: [], activeIncidents: 4, pendingIncidents: 1, unfinishedBatches: 0, openTickets: 2, backlog: false, ...overrides,
})
const brief = (id, status, triggerType = 'SCHEDULE') => ({ id, taskNo: `PT20261219-000${id}`, triggerType, status, dueAt: '2026-12-19T02:30:00', endedAt: null, missing: null, exceptionReportedAt: null })

test('对账的紧急程度：没交报告的超时、失败与事件积压最紧急，缺项次之，都没有是正常', () => {
  assert.equal(patrol.reconcileTone(line()), 'success')
  assert.equal(patrol.reconcileTone(line({ missing: [brief(1, 'REPORTED')] })), 'warning', '已交报告但有缺项')
  assert.equal(patrol.reconcileTone(line({ failedOrOverdue: [brief(1, 'REPORTED')], missing: [brief(1, 'REPORTED')] })), 'warning')
  assert.equal(patrol.reconcileTone(line({ failedOrOverdue: [brief(2, 'QUEUED')] })), 'danger', '过了截止时间还没交报告')
  assert.equal(patrol.reconcileTone(line({ failedOrOverdue: [brief(3, 'FAILED')] })), 'danger')
  assert.equal(patrol.reconcileTone(line({ backlog: true })), 'danger')
  assert.equal(patrol.RECONCILE_TONE_TEXT.danger, '需要处理')
})

test('对账摘要列出应交、已交、缺项、失败或超时、未结束的事件与工单', () => {
  const summary = patrol.reconcileSummary(line({ backlog: true }))
  assert.equal(summary, '应交检查 1 项；定时 3 次；已交报告 2 次；缺项 0 次；失败或超时 0 次；未结束事件 4（待派 1）；未结束批次 0；未关闭工单 2；事件积压已超过阈值')
  assert.ok(!patrol.reconcileSummary(line()).includes('事件积压'))
})

test('对账里的任务：两边都出现的只列一次，情形与回报情况说得清楚', () => {
  const reported = { ...brief(1, 'REPORTED'), missing: [{ code: 'A', title: '检查 A', reason: 'MISSING' }] }
  const late = brief(2, 'QUEUED')
  const tasks = patrol.reconcileTasks(line({ failedOrOverdue: [late, reported], missing: [reported] }))
  assert.deepEqual(tasks.map(task => task.id), [2, 1])
  assert.equal(patrol.briefText(reported), '定时巡检，状态 已出报告，缺项 A 检查 A（报告没提到）')
  // 截止时间按浏览器时区显示（后端给的是 UTC）
  const dueText = config.formatUtc('2026-12-19T02:30:00')
  assert.notEqual(dueText, '')
  assert.equal(patrol.briefText({ ...brief(3, 'QUEUED', 'MANUAL') }), `即时派发，状态 排队中，截止 ${dueText}`)
  assert.equal(patrol.briefText({ ...brief(3, 'QUEUED', 'MANUAL'), dueAt: null }), '即时派发，状态 排队中')
  assert.equal(patrol.briefReportText(reported), '未回报')
  assert.equal(patrol.briefReportText({ ...reported, exceptionReportedAt: '2026-12-19T02:31:00' }),
    `已回报 ${config.formatUtc('2026-12-19T02:31:00')}`)
  assert.equal(patrol.briefReportText(brief(3, 'QUEUED', 'MANUAL')), '不另回报')
  assert.equal(config.triggerTypeLabel('MANUAL'), '即时派发')
})
