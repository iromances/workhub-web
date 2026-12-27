import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

const config = await loadTsModule(new URL('../src/views/ops/patrol/signalConfig.ts', import.meta.url))

test('趋势坐标和登记时间用同一时区，兼容带时区时间与无时区 UTC', () => {
  const instant = Date.UTC(2026, 11, 27, 11, 5, 7)
  for (const value of ['2026-12-27T11:05:07', '2026-12-27T11:05:07Z', '2026-12-27T19:05:07+08:00']) {
    assert.equal(config.utcMillis(value), instant)
    assert.equal(config.formatUtc(value), config.formatUtc(new Date(instant).toISOString()))
  }
  assert.ok(Number.isNaN(config.utcMillis(null)))
  assert.equal(config.formatUtc(undefined), '')
})

test('事件筛选只保留生命周期，标噪声范围限定到业务线与环境', () => {
  assert.deepEqual(config.INCIDENT_FILTERS.map(item => [item.code, item.label]), [
    ['DISCOVERED', '新增'], ['RECURRENT', '复现'], ['LIVE', '活跃'],
    ['SPIKE', '激增'], ['FALLING', '回落'], ['STOPPED', '已处理'],
  ])
  assert.deepEqual(config.defaultIncidentStatuses(), ['DISCOVERED', 'RECURRENT', 'LIVE', 'SPIKE', 'FALLING'])
  assert.equal(config.incidentStatusLabel('STOPPED'), '已处理')
  assert.match(config.categoryDescription('NOISE'), /同一业务线、同一环境/)
})

test('事件的状态、原因、核实结论与批次状态都有文案，未知值原样显示', () => {
  assert.equal(config.incidentStatusLabel('ACTIVE'), '活跃')
  assert.equal(config.dispositionLabel('NOISE'), '已标噪声')
  assert.equal(config.incidentStatusTone('ACTIVE'), 'warning')
  assert.equal(config.incidentReasonLabel('HARD_SIGNAL'), '硬信号')
  assert.equal(config.incidentReasonLabel('STEADY'), '慢性')
  assert.equal(config.incidentReasonDescription('KNOWN'), '已有未关闭的工单或归为已知问题，不派人')
  assert.equal(config.incidentReasonLabel('WHATEVER'), 'WHATEVER')
  assert.equal(config.incidentReasonLabel(null), '—')
  assert.equal(config.verificationLabel('RESOLVED'), '已解决')
  assert.equal(config.verificationLabel(null), '未核实')
  assert.equal(config.batchStatusLabel('REPORTED'), '已出报告')
  assert.equal(config.batchStatusTone('FAILED'), 'danger')
  assert.equal(config.categoryLabel('KNOWN_ISSUE'), '已知问题')
  assert.equal(config.signalTypeLabel('STATE'), '状态类')
  assert.equal(config.collectModeLabel('PUSH'), '实时推送')
  assert.equal(config.triggerTypeLabel('SIGNAL'), '信号核实')
  assert.equal(config.triggerTypeLabel('SOMETHING'), 'SOMETHING')
})

test('事件标题：状态类取监测类型与对象，日志类依次取消息模板、代表日志的第一行、异常类、logger', () => {
  const base = { signalType: 'LOG', monitorType: null, objectKey: null, exceptionClass: null, messageTemplate: null, representativeMessage: null, loggerName: null }
  assert.equal(config.incidentTitle({ ...base, signalType: 'STATE', monitorType: 'XXL_JOB', objectKey: 'job-1' }), 'XXL_JOB job-1')
  // 有模板时用模板：异常类常常是 BizException 这种看不出内容的
  assert.equal(config.incidentTitle({ ...base, exceptionClass: 'com.demo.BizException', messageTemplate: '银行卡未签约/签约状态异常' }), '银行卡未签约/签约状态异常')
  // 模板是 MyBatis 的包装头时，只留最里层异常的说明
  assert.equal(
    config.incidentTitle({ ...base, exceptionClass: 'com.mysql.cj.jdbc.exceptions.MysqlDataTruncation', messageTemplate: "### Error updating database. Cause: com.mysql.cj.jdbc.exceptions.MysqlDataTruncation: Data truncation: Data too long for column 'ch_serial_no' at row <N>" }),
    "Data truncation: Data too long for column 'ch_serial_no' at row <N>",
  )
  // 没有模板才退到代表日志的第一行，再去掉日志占位符剩下的 {}
  assert.equal(config.incidentTitle({ ...base, exceptionClass: 'com.demo.WxErrorException', representativeMessage: '微信服务号消息推送异常：{}' }), '微信服务号消息推送异常')
  assert.equal(config.incidentTitle({ ...base, exceptionClass: 'java.lang.IllegalStateException' }), 'IllegalStateException')
  assert.equal(config.incidentTitle({ ...base, messageTemplate: '订单 <N> 扣款失败' }), '订单 <N> 扣款失败')
  assert.equal(config.incidentTitle({ ...base, loggerName: 'cn.demo.PayService' }), 'cn.demo.PayService')
  assert.equal(config.incidentTitle({ ...base, representativeMessage: '\n  第一行  \n第二行' }), '第一行')
  assert.equal(config.incidentTitle(null), '—')
  assert.equal(config.exceptionShortName('java.lang.IllegalStateException'), 'IllegalStateException')
  assert.equal(config.exceptionShortName(null), '')
  assert.equal(config.firstLine(''), '')
  assert.equal(config.firstLine(null), '')
})

test('事件标题：xxl-job 任务失败显示「任务名 · 事件描述」，任务名不带编号；其他来源不变', () => {
  const description = 'Cannot invoke "Order.getId()" because "order" is null'
  const base = { signalType: 'LOG', monitorType: null, objectKey: null, exceptionClass: 'java.lang.NullPointerException', messageTemplate: description, representativeMessage: null, loggerName: 'job#23 日终对账' }
  assert.equal(config.incidentTitle({ ...base, sourceCode: 'XXL_JOB_TASK' }), `日终对账 · ${description}`)
  // 描述为空，或和任务名一样时，只显示任务名
  assert.equal(config.incidentTitle({ ...base, sourceCode: 'XXL_JOB_TASK', exceptionClass: null, messageTemplate: null }), '日终对账')
  assert.equal(config.incidentTitle({ ...base, sourceCode: 'XXL_JOB_TASK', messageTemplate: '日终对账' }), '日终对账')
  // logger 位不是任务（为空或没有中文名）时退回通用显示
  assert.equal(config.incidentTitle({ ...base, sourceCode: 'XXL_JOB_TASK', loggerName: null }), description)
  assert.equal(config.incidentTitle({ ...base, sourceCode: 'XXL_JOB_TASK', loggerName: 'job#23' }), description)
  // 静默任务太多时合成的整库事件：标题不是任务格式，原样当作任务名
  assert.equal(config.incidentTitle({ ...base, sourceCode: 'XXL_JOB_TASK', loggerName: '整库任务' }), `整库任务 · ${description}`)
  // ELK 等其他来源的标题与改动前一致
  assert.equal(config.incidentTitle({ ...base, sourceCode: 'ELK' }), description)
  assert.equal(config.incidentTitle({ ...base, sourceCode: null }), description)
  assert.equal(config.taskName('job#23 日终对账'), '日终对账')
  assert.equal(config.taskName(' job#23   '), '')
  assert.equal(config.taskName('cn.demo.PayService'), 'cn.demo.PayService')
  assert.equal(config.taskName(null), '')
  assert.equal(config.isTaskFailureIncident({ sourceCode: 'XXL_JOB_TASK' }), true)
  assert.equal(config.isTaskFailureIncident({ sourceCode: 'XXL_JOB' }), false)
  assert.equal(config.isTaskFailureIncident(null), false)
})

test('事件标题：正文里的 Cause: 与 ### 不动，只有 MyBatis 包装头才拆', () => {
  assert.equal(config.headlineText('下单失败，Cause: 余额不足'), '下单失败，Cause: 余额不足')
  assert.equal(config.headlineText('### 绑卡申请异常,{}'), '绑卡申请异常')
  assert.equal(config.headlineText('### Error querying database. Cause: java.lang.NullPointerException'), 'NullPointerException')
  assert.equal(config.headlineText("### Error updating database. Cause: com.demo.LockedException: 账户已锁定，稍后再试\n### The error may exist in file [X]"), '账户已锁定，稍后再试')
  // 服务端把多行拼成一行时，后面的定位段落不进标题
  assert.equal(
    config.headlineText("### Error updating database. Cause: com.mysql.cj.jdbc.exceptions.MysqlDataTruncation: Data too long for column 'ch_serial_no' at row <N> ### The error may exist in <PATH> (best guess) ### SQL: INSERT INTO t (a) VALUES (?)"),
    "Data too long for column 'ch_serial_no' at row <N>",
  )
  assert.equal(config.headlineText(null), '')
})

test('时间：后端 UTC 时间按浏览器时区显示，采集时的本地时间原样显示', () => {
  const utc = config.formatUtc('2026-12-19T02:00:00')
  assert.equal(utc, config.formatUtc('2026-12-19T02:00:00Z'), '不带时区按 UTC 解析')
  assert.match(utc, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  assert.equal(config.formatUtc(''), '')
  assert.equal(config.formatUtc(null), '')
  assert.equal(config.formatUtc('不是时间'), '')
  assert.equal(config.formatLocal('2026-12-19T10:00:00'), '2026-12-19 10:00:00')
  assert.equal(config.formatLocal(null), '')
})

test('来源引用与等待状态', () => {
  assert.equal(config.dutyGeneration('SIGNAL:BL000012:PROD:20806:3'), '第 3 代')
  assert.equal(config.dutyGeneration('SIGNAL:BL000012:PROD'), '')
  assert.equal(config.dutyGeneration(null), '')
  const incident = { status: 'ACTIVE', pendingDispatch: true, nextDispatchAt: null }
  assert.equal(config.waitingText(incident), '等待安排核实')
  assert.match(config.waitingText({ ...incident, nextDispatchAt: '2026-12-19T03:00:00' }), /^.+ 后可再次安排核实$/)
  assert.equal(config.waitingText(incident, { status: 'QUEUED' }), '排队等巡检员工')
  assert.equal(config.waitingText(incident, { status: 'RUNNING' }), '巡检员工核实中')
  assert.equal(config.waitingText({ ...incident, status: 'STOPPED' }), '')
  assert.equal(config.waitingText({ ...incident, pendingDispatch: false }), '')
})

test('信号配置表单：范围、重复、员工、硬信号类型与参数范围', () => {
  const options = { businessLineCodes: ['BL000012'], configs: [], editingId: null, agentIds: ['agent-1'] }
  const form = { ...config.emptySignalConfigForm('BL000012'), environmentCode: 'PROD' }
  assert.equal(form.enabled, true)
  assert.equal(form.directNotifyEnabled, true)
  assert.equal(form.batchSize, null)
  assert.equal(Object.keys(form).length, 22)
  assert.equal(config.validateSignalConfigForm(form, options), '')
  assert.equal(config.validateSignalConfigForm({ ...form, businessLineCode: '' }, options), '请选择业务线')
  assert.equal(config.validateSignalConfigForm({ ...form, businessLineCode: 'BL000099' }, options), '该业务线不存在或未启用')
  // v1.4：环境留空表示全部环境，业务线可以选全部业务线
  assert.equal(config.validateSignalConfigForm({ ...form, environmentCode: '' }, options), '')
  assert.equal(config.validateSignalConfigForm({ ...form, businessLineCode: '*' }, options), '', '全部业务线不在启用列表里也行')
  assert.equal(config.validateSignalConfigForm(form, { ...options, configs: [{ id: 9, businessLineCode: 'BL000012', environmentCode: 'PROD' }] }), '该业务线在PROD下已有信号配置')
  assert.equal(config.validateSignalConfigForm({ ...form, environmentCode: '' }, { ...options, configs: [{ id: 9, businessLineCode: 'BL000012', environmentCode: '' }] }), '该业务线在全部环境下已有信号配置')
  const shared = { id: 9, businessLineCode: '*', environmentCode: '' }
  assert.equal(config.validateSignalConfigForm({ ...form, businessLineCode: '*', environmentCode: '' }, { ...options, configs: [shared] }), '全部业务线在全部环境下已有信号配置')
  assert.equal(config.validateSignalConfigForm(form, { ...options, configs: [shared] }), '', '全部业务线的配置不占具体业务线的位置')
  assert.equal(config.validateSignalConfigForm({ ...form, businessLineCode: '*', environmentCode: 'PROD' }, { ...options, configs: [shared] }), '')
  assert.equal(config.validateSignalConfigForm(form, { ...options, configs: [{ id: 9, businessLineCode: 'BL000012', environmentCode: 'PROD' }], editingId: 9 }), '')
  // 员工可以不指定：留空时取组织关系里负责该线的下属
  assert.equal(config.validateSignalConfigForm({ ...form, agentId: null }, options), '')
  assert.equal(config.validateSignalConfigForm({ ...form, agentId: 'agent-x' }, options), '所选巡检员工不存在或已停用')
  assert.equal(config.validateSignalConfigForm({ ...form, hardSignalTypes: 'xxl_job, MQ' }, options), '')
  assert.equal(config.validateSignalConfigForm({ ...form, hardSignalTypes: '不合法的类型' }, options), '硬信号类型只能是监测类型的编码，用逗号分隔')
  assert.equal(config.validateSignalConfigForm({ ...form, batchSize: 21 }, options), '批大小上限须为 1 到 20 个的整数，留空用默认值')
  assert.equal(config.validateSignalConfigForm({ ...form, lineSlots: 0 }, options), '每线会话位须为 1 到 3 个的整数，留空用默认值')
  assert.equal(config.validateSignalConfigForm({ ...form, batchWindowSeconds: 1.5 }, options), '攒批窗口须为 10 到 3600 秒的整数，留空用默认值')
  assert.equal(config.validateSignalConfigForm({ ...form, remark: '长'.repeat(501) }, options), '备注不能超过 500 个字符')
  assert.equal(config.normalizeTypeList(' xxl_job，Mq xxl_job '), 'XXL_JOB,MQ')
})

test('信号配置：编辑时业务线与环境都没改就不要求业务线仍启用；改了范围才校验，与后端一致', () => {
  const row = { id: 5, businessLineCode: 'BL000099', environmentCode: 'PROD' }
  const options = { businessLineCodes: ['BL000012'], configs: [row], editingId: 5, agentIds: ['agent-1'] }
  const form = { ...config.emptySignalConfigForm('BL000099', 'PROD') }
  assert.equal(config.validateSignalConfigForm({ ...form, spikeThreshold: 1 }, options), '', '范围没改：参数照常能改')
  assert.equal(config.validateSignalConfigForm({ ...form, environmentCode: 'TEST' }, options), '该业务线不存在或未启用', '改了环境就要校验业务线：停用的不行')
  assert.equal(config.validateSignalConfigForm({ ...form, businessLineCode: 'BL000012' }, options), '', '挪到启用的业务线：可以')
  assert.equal(config.validateSignalConfigForm({ ...form, businessLineCode: 'BL000099' }, { ...options, editingId: null }), '该业务线不存在或未启用', '新增时停用的业务线不能选')
})

test('配置行转表单：空值保持为空，表示沿用默认值', () => {
  const row = { id: 1, businessLineCode: 'BL000012', environmentCode: 'PROD', enabled: false, agentId: null, directNotifyEnabled: true, hardSignalTypes: null,
    newWindowHours: null, spikeWindowMinutes: null, spikeThreshold: 20, recurrentQuietDays: null, chronicDays: null, chronicStableRatio: null, stopMinutes: null,
    batchWindowSeconds: null, batchSize: null, lineSlots: null, redispatchMinutes: null, shiftHours: null, shiftMaxBatches: null, backlogThreshold: null, fallbackMinutes: null, remark: null }
  const form = config.configToForm(row)
  assert.equal(form.agentId, '')
  assert.equal(form.hardSignalTypes, '')
  assert.equal(form.spikeThreshold, 20)
  assert.equal(form.enabled, false)
  assert.equal(config.validateSignalConfigForm(form, { businessLineCodes: ['BL000012'], configs: [{ ...row, id: 2 }], editingId: 1, agentIds: [] }), '该业务线在PROD下已有信号配置')
})

test('信号源表单：编码、名称、形态、采集方式与周期', () => {
  const form = { ...config.emptySourceForm(), sourceName: '测试来源' }
  assert.equal(config.validateSourceForm('SENTRY_WEB', form), '')
  assert.equal(config.validateSourceForm('sentry_web', form), '', '编码大小写不敏感，提交前统一大写')
  assert.equal(config.validateSourceForm('1BAD', form), '来源编码须是 1 到 32 位的大写字母、数字或下划线，并以字母开头')
  assert.equal(config.validateSourceForm('A'.repeat(33), form), '来源编码须是 1 到 32 位的大写字母、数字或下划线，并以字母开头')
  assert.equal(config.validateSourceForm('NEW', { ...form, sourceName: ' ' }), '信号源名称长度须在 1 到 64 之间')
  assert.equal(config.validateSourceForm('NEW', { ...form, signalType: '' }), '请选择信号形态')
  assert.equal(config.validateSourceForm('NEW', { ...form, collectMode: 'REALTIME' }), '请选择采集方式')
  assert.equal(config.validateSourceForm('NEW', { ...form, defaultIntervalSeconds: null }), '定时采集的信号源必须填写采集周期（秒）')
  assert.equal(config.validateSourceForm('NEW', { ...form, collectMode: 'PUSH', defaultIntervalSeconds: null }), '')
  assert.equal(config.validateSourceForm('NEW', { ...form, collectMode: 'PUSH', defaultIntervalSeconds: -1 }), '采集周期须是正整数（秒）')
  assert.deepEqual(config.BUILT_IN_SOURCES, ['ELK', 'ELK_SLOW_SQL', 'XXL_JOB', 'XXL_JOB_TASK'], 'xxl-job 任务失败也是平台已有来源：不能删除，只能停用')
})

test('归并特例：追加替换的 JSON 形态与正则可编译', () => {
  const form = config.emptyRuleForm()
  assert.equal(config.validateRuleForm(form), '匹配值不能为空')
  assert.equal(config.validateRuleForm({ ...form, matchValue: 'cn.demo.A' }), '')
  assert.equal(config.validateRuleForm({ ...form, matchType: 'MESSAGE', matchValue: 'x' }), '匹配类型只能是 LOGGER 或 EXCEPTION')
  assert.equal(config.validateExtraReplacements('not json'), '追加替换必须是 [[正则, 替换], ...] 形式的 JSON')
  assert.equal(config.validateExtraReplacements('{}'), '追加替换必须是 [[正则, 替换], ...] 形式的 JSON')
  assert.equal(config.validateExtraReplacements('["a"]'), '追加替换的每一项都要是 [正则, 替换] 两个元素')
  assert.equal(config.validateExtraReplacements('[["only-one"]]'), '追加替换的每一项都要是 [正则, 替换] 两个元素')
  assert.equal(config.validateExtraReplacements('[["[", "x"]]'), '正则无效：[')
  assert.equal(config.validateExtraReplacements('[["\\\\d+", "<N>"]]'), '')
  assert.equal(config.validateExtraReplacements(''), '')
  assert.equal(config.ruleToForm({ matchType: 'LOGGER', matchValue: 'a', extraReplacements: null, fixedTemplate: 'x', enabled: false, remark: null }).fixedTemplate, 'x')
})

test('巡检任务的范围文案', () => {
  assert.equal(config.taskScopeText({ batchId: 7, windowStart: null, windowEnd: null, serviceName: null }), '批次 #7')
  assert.match(config.taskScopeText({ batchId: null, windowStart: '2026-12-19T01:00:00', windowEnd: '2026-12-19T02:00:00', serviceName: null }), / 至 /)
  assert.equal(config.taskScopeText({ batchId: null, windowStart: null, windowEnd: null, serviceName: 'demo-pay' }), 'demo-pay')
})

test('事件阶段由服务端返回，激增和回落属于活跃，复现不需要安静期', () => {
  assert.equal(config.incidentStatusLabel('DISCOVERED'), '新增')
  assert.equal(config.incidentStatusLabel('SPIKE'), '激增')
  assert.equal(config.incidentStatusLabel('FALLING'), '回落')
  assert.equal(config.incidentStatusLabel('RECURRENT'), '复现')
  assert.equal(config.SIGNAL_PARAM_FIELDS.some(item => item.key === 'recurrentQuietDays'), false)
  assert.equal(config.canResolveSignal({ status: 'ACTIVE', sourceCode: 'ELK' }), true)
  assert.equal(config.canResolveSignal({ status: 'STOPPED', sourceCode: 'ELK' }), false)
  assert.equal(config.canResolveSignal({ status: 'ACTIVE', sourceCode: 'XXL_JOB_TASK' }), false)
  assert.match(config.stopCondition({ status: 'ACTIVE', sourceCode: 'ELK' }), /确认已解决/)
  assert.match(config.stopCondition({ status: 'ACTIVE', sourceCode: 'XXL_JOB_TASK', representativeMessage: '调度失败：失败' }), /后续调度成功/)
})

test('事件编号跨轮次不变，历史含并入记录，兼容原接口，已并入不作为处置阶段', () => {
  const incident = { id: 25, summary: { eventId: 3, latestIncidentId: 25, roundCount: 20, mergedCount: 2 } }
  assert.equal(config.signalEventId(incident), 3)
  assert.equal(config.signalEventId({ id: 25 }), 25)
  assert.equal(config.signalHistoryTotal({ incident, historyTotal: 21, history: [] }), 21)
  assert.equal(config.signalHistoryTotal({ incident: { id: 25 }, history: [{ id: 1 }] }), 1)
  assert.equal(config.incidentStatusLabel('MERGED'), '已并入')
  assert.equal(config.INCIDENT_FILTERS.some(row => row.code === 'MERGED'), false)
  assert.equal(config.canResolveSignal({ status: 'MERGED', sourceCode: 'ELK' }), false)
})
