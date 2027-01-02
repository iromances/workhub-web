import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

const config = await loadTsModule(new URL('../src/views/ops/patrol/patrolConfig.ts', import.meta.url))

const policy = (overrides = {}) => ({
  id: 1,
  businessLineCode: 'BL000012',
  businessLineName: '测试业务线',
  environmentCode: 'PROD',
  severity: 'P1',
  channels: ['INBOX'],
  respondMinutes: 30,
  resolveMinutes: 240,
  suppressHours: 12,
  createdBy: 'admin',
  createdAt: '2026-12-19T02:00:00',
  updatedAt: '2026-12-19T02:00:00',
  ...overrides,
})

test('环境编码统一大写，空串表示全部环境', () => {
  assert.equal(config.normalizeEnvironment(' prod '), 'PROD')
  assert.equal(config.normalizeEnvironment(''), config.ALL_ENVIRONMENTS)
  assert.equal(config.normalizeEnvironment(null), config.ALL_ENVIRONMENTS)
  assert.equal(config.environmentLabel('prod'), 'PROD')
  assert.equal(config.environmentLabel('  '), '全部环境')
  assert.equal(config.environmentLabel(null), '全部环境')
})

test('角色与渠道文案有映射，未知值原样显示', () => {
  assert.equal(config.roleLabel('PRIMARY'), '主值班')
  assert.equal(config.roleLabel('BIZ_OWNER'), '业务负责人')
  assert.match(config.roleDescription('PRIMARY'), /已确认的 P0 巡检首报和超时提醒/)
  assert.match(config.roleDescription('BACKUP'), /普通工单的响应超时升级/)
  assert.equal(config.roleLabel('UNKNOWN'), 'UNKNOWN')
  assert.equal(config.roleLabel(null), '—')
  assert.equal(config.channelLabels(['INBOX', 'WECOM']), '站内信、企微机器人')
  assert.equal(config.channelLabels([]), '—')
  assert.equal(config.channelLabels(null), '—')
  assert.deepEqual(config.ONCALL_ROLES.map(role => role.code), ['PRIMARY', 'BACKUP', 'DEV_OWNER', 'BIZ_OWNER', 'DUTY_LEAD', 'FUND_OWNER', 'DATA_OWNER'])
})

test('时限与静默期的可读写法：空表示不检查或用默认值', () => {
  assert.equal(config.minutesText(null), '不检查')
  assert.equal(config.minutesText(45), '45 分钟')
  assert.equal(config.minutesText(120), '2 小时')
  assert.equal(config.minutesText(90), '90 分钟')
  assert.equal(config.minutesText(1440), '1 天')
  assert.equal(config.minutesText(2880), '2 天')
  assert.equal(config.suppressHoursText(null, 24), '默认 24 小时')
  assert.equal(config.suppressHoursText(null, 12), '默认 12 小时')
  assert.equal(config.suppressHoursText(6), '6 小时')
  assert.equal(config.suppressHoursText(48), '2 天')
})

test('值班表表单：业务线、角色、用户缺一不可', () => {
  const form = config.emptyRosterForm('BL000012')
  assert.equal(form.environmentCode, config.ALL_ENVIRONMENTS)
  assert.equal(form.role, 'PRIMARY')
  assert.equal(form.enabled, true)
  assert.equal(config.validateRosterForm({ ...form, userName: 'alice' }), '')
  assert.equal(config.validateRosterForm({ ...form, businessLineCode: '' }), '请选择业务线')
  // v1.4：业务线可以选「全部业务线」
  assert.equal(config.validateRosterForm({ ...form, businessLineCode: config.ALL_BUSINESS_LINES, userName: 'alice' }), '')
  assert.equal(config.validateRosterForm({ ...form, role: '' }), '请选择角色')
  assert.equal(config.validateRosterForm({ ...form, userName: '  ' }), '请选择用户')
  // v1.8：业务线、环境、角色、用户是唯一键，与别的记录都相同就重复；编辑自己时不算；环境不分大小写
  const rosters = [
    { id: 1, businessLineCode: 'BL000012', environmentCode: 'PROD', role: 'PRIMARY', userName: 'alice' },
    { id: 2, businessLineCode: '*', environmentCode: '', role: 'PRIMARY', userName: 'bob' },
  ]
  const alice = { ...form, businessLineCode: 'BL000012', environmentCode: 'prod', userName: ' alice ' }
  assert.equal(config.validateRosterForm(alice, { rosters, editingId: null }), '该用户已是该业务线在PROD的主值班')
  assert.equal(config.validateRosterForm(alice, { rosters, editingId: 1 }), '', '编辑自己时不算重复')
  assert.equal(config.validateRosterForm({ ...alice, userName: 'bob' }, { rosters, editingId: null }), '', '换个人就不重复')
  assert.equal(config.validateRosterForm({ ...form, businessLineCode: '*', userName: 'bob' }, { rosters, editingId: null }),
    '该用户已是全部业务线在全部环境的主值班')
  assert.equal(config.validateRosterForm({ ...form, businessLineCode: '*', environmentCode: 'PROD', userName: 'bob' }, { rosters, editingId: null }),
    '', '全部业务线限定一个环境，与它的全部环境不是同一条')
})

test('操作失败的原因：后端校验不通过时用响应体里的原因，没有才退回请求库的错误或兜底文案', () => {
  assert.equal(config.failureMessage({ response: { data: { message: '该用户已是该业务线在该环境下的主值班' } } }, '保存失败'),
    '该用户已是该业务线在该环境下的主值班')
  assert.equal(config.failureMessage(new Error('Network Error'), '保存失败'), 'Network Error')
  assert.equal(config.failureMessage({ response: { data: { message: '  ' } } }, '保存失败'), '保存失败')
  assert.equal(config.failureMessage('boom', '保存失败'), '保存失败')
  assert.equal(config.failureMessage(null, '保存失败'), '保存失败')
})

test('全部业务线与全部环境：编码、列表与下拉的文案', () => {
  assert.equal(config.ALL_BUSINESS_LINES, '*')
  assert.equal(config.businessLineLabel('*', '全部业务线'), '全部业务线')
  assert.equal(config.businessLineLabel('BL000012', '测试业务线'), '测试业务线（BL000012）')
  assert.equal(config.businessLineLabel('BL000012', 'BL000012'), 'BL000012')
  assert.equal(config.businessLineLabel('BL000012', null), 'BL000012')
  assert.equal(config.scopeLabel('*'), '全部业务线')
  assert.equal(config.scopeLabel('BL000012'), '该业务线')

  // 业务线下拉：全部业务线在第一项，其后是启用的业务线，表里已配置但后来停用的业务线也要能选到
  assert.deepEqual(config.businessLineChoices([{ code: 'BL000012', name: '测试业务线' }], [
    policy({ id: 1, businessLineCode: 'BL000099', businessLineName: null }),
    policy({ id: 2, businessLineCode: '*', businessLineName: '全部业务线', environmentCode: '' }),
  ]), [
    { value: '*', label: '全部业务线' },
    { value: 'BL000012', label: '测试业务线（BL000012）' },
    { value: 'BL000099', label: 'BL000099' },
  ])
  assert.deepEqual(config.businessLineChoices([]), [{ value: '*', label: '全部业务线' }])

  // 环境下拉：全部环境在第一项；当前值不在支持范围内时也要能显示；环境列表由调用方按 scopeEnvironments 给出，没给时只有全部环境
  assert.deepEqual(config.environmentChoices(['PROD', 'TEST'], ''), [
    { value: '', label: '全部环境' }, { value: 'PROD', label: 'PROD' }, { value: 'TEST', label: 'TEST' },
  ])
  assert.deepEqual(config.environmentChoices(['PROD'], 'UAT'), [{ value: '', label: '全部环境' }, { value: 'PROD', label: 'PROD' }, { value: 'UAT', label: 'UAT（当前值）' }])
  assert.deepEqual(config.environmentChoices(undefined, ''), [{ value: '', label: '全部环境' }])
})

test('全部业务线可以再限定环境；编辑时停用的业务线没改就能保存', () => {
  const lines = [
    { code: 'BL000012', name: '测试业务线', environments: ['TEST', 'PROD'] },
    { code: 'BL000001', name: '账单管理', environments: ['PROD', 'UAT'] },
  ]
  // 环境候选：具体业务线用它支持的；全部业务线是各启用业务线支持环境的并集（去重、保持先后）
  assert.deepEqual(config.scopeEnvironments(lines, 'BL000012'), ['TEST', 'PROD'])
  assert.deepEqual(config.scopeEnvironments(lines, '*'), ['TEST', 'PROD', 'UAT'])
  assert.deepEqual(config.scopeEnvironments(lines, 'BL000099'), [], '不在启用列表里的业务线没有可选的环境')
  assert.deepEqual(config.environmentChoices(config.scopeEnvironments(lines, '*'), 'PROD'), [
    { value: '', label: '全部环境' }, { value: 'TEST', label: 'TEST' }, { value: 'PROD', label: 'PROD' }, { value: 'UAT', label: 'UAT' },
  ])
  // 切换业务线：新范围仍支持原环境就保留，不支持才退回全部环境
  assert.equal(config.environmentAfterLineChange(lines, '*', 'PROD'), 'PROD')
  assert.equal(config.environmentAfterLineChange(lines, '*', 'UAT'), 'UAT')
  assert.equal(config.environmentAfterLineChange(lines, 'BL000001', 'TEST'), '')
  assert.equal(config.environmentAfterLineChange(lines, 'BL000001', ''), '')

  // 编辑时这条记录原来的环境始终可选：业务线停用了、或主数据改过环境，改掉了还能选回去
  const onDisabled = { businessLineCode: 'BL000099', environmentCode: 'PROD' }
  assert.deepEqual(config.scopeEnvironments(lines, 'BL000099', onDisabled), ['PROD'])
  assert.deepEqual(config.scopeEnvironments(lines, 'BL000099', { businessLineCode: 'BL000099', environmentCode: '' }), [], '原来就是全部环境：没有要补的')
  assert.deepEqual(config.scopeEnvironments(lines, 'BL000001', onDisabled), ['PROD', 'UAT'], '换到启用的别的业务线：只给它支持的环境')
  assert.deepEqual(config.scopeEnvironments(lines, 'BL000098', onDisabled), [], '换到别的停用业务线：不带原来那条记录的环境')
  assert.deepEqual(config.scopeEnvironments(lines, 'BL000001', { businessLineCode: 'BL000001', environmentCode: 'PROD' }), ['PROD', 'UAT'],
    '原来的环境本来就在列表里：不重复')
  assert.deepEqual(config.environmentChoices(config.scopeEnvironments(lines, 'BL000099', onDisabled), ''), [
    { value: '', label: '全部环境' }, { value: 'PROD', label: 'PROD' },
  ], '改成全部环境之后，PROD 仍在下拉里')
  assert.equal(config.environmentAfterLineChange(lines, 'BL000099', 'PROD', onDisabled), 'PROD')

  // 表单的业务线下拉：全部业务线、启用的业务线；编辑时这条记录原来所在的、后来停用的业务线也在，别的停用的不给选
  const namesOf = choices => choices.map(line => [line.code, line.name])
  assert.deepEqual(namesOf(config.businessLineFormChoices(lines)), [
    ['*', '全部业务线'], ['BL000012', '测试业务线'], ['BL000001', '账单管理'],
  ])
  assert.deepEqual(namesOf(config.businessLineFormChoices(lines, policy({ id: 5, businessLineCode: 'BL000099', businessLineName: '停用业务线' }))), [
    ['*', '全部业务线'], ['BL000012', '测试业务线'], ['BL000001', '账单管理'], ['BL000099', '停用业务线'],
  ])
  assert.equal(config.businessLineFormChoices(lines, policy({ id: 5 })).length, 3, '编辑启用业务线上的记录：不重复')
  assert.deepEqual(namesOf(config.businessLineFormChoices([], policy({ id: 5, businessLineCode: 'BL000099', businessLineName: null }))), [
    ['*', '全部业务线'], ['BL000099', 'BL000099'],
  ], '没有名称时显示编码')

  // 通报策略：编辑时业务线没改就不要求它仍启用；改到别的停用业务线仍然拒绝，与后端一致
  const disabledRow = policy({ id: 5, businessLineCode: 'BL000099', businessLineName: '停用业务线', suppressHours: 6 })
  const options = { businessLineCodes: ['BL000012', 'BL000001'], policies: [disabledRow], editingId: 5 }
  const form = {
    ...config.emptyPolicyForm('BL000099'), environmentCode: disabledRow.environmentCode, severity: disabledRow.severity,
    channels: [...disabledRow.channels], suppressHours: 6,
  }
  assert.equal(config.validatePolicyForm(form, options), '', '业务线没改：停用了也能改')
  assert.equal(config.validatePolicyForm({ ...form, environmentCode: 'TEST', severity: 'P0' }, options), '', '只改环境与级别也可以')
  assert.equal(config.validatePolicyForm({ ...form, businessLineCode: 'BL000098' }, options), '该业务线不存在或未启用', '改到另一条停用的业务线：拒绝')
  assert.equal(config.validatePolicyForm({ ...form, businessLineCode: 'BL000001' }, options), '', '挪到启用的业务线：可以')
  assert.equal(config.validatePolicyForm({ ...form, businessLineCode: '*' }, options), '', '挪到全部业务线：可以')
  assert.equal(config.validatePolicyForm({ ...form, businessLineCode: 'BL000099' }, { ...options, editingId: null }), '该业务线不存在或未启用', '新增时停用的业务线不能选')
})

test('通报策略表单：范围、渠道、时限范围与解决不短于响应', () => {
  const options = { businessLineCodes: ['BL000012'], policies: [] }
  const form = config.emptyPolicyForm('BL000012')
  assert.equal(form.channels[0], 'INBOX')
  assert.equal(form.suppressHours, null)
  assert.equal(config.validatePolicyForm(form, options), '')
  assert.equal(config.validatePolicyForm({ ...form, businessLineCode: 'BL000099' }, options), '该业务线不存在或未启用')
  assert.equal(config.validatePolicyForm({ ...form, businessLineCode: '' }, options), '请选择业务线')
  assert.equal(config.validatePolicyForm(config.emptyPolicyForm('*'), options), '', '业务线可以选全部业务线，不在启用列表里也行')
  assert.equal(config.validatePolicyForm({ ...form, severity: '' }, options), '请选择级别')
  assert.equal(config.validatePolicyForm({ ...form, channels: [] }, options), '请至少选择一个通报渠道')
  assert.equal(config.validatePolicyForm({ ...form, respondMinutes: 0 }, options), '响应时限须为 1 到 44640 分钟的整数，留空表示不检查')
  assert.equal(config.validatePolicyForm({ ...form, resolveMinutes: 44641 }, options), '解决时限须为 1 到 44640 分钟的整数，留空表示不检查')
  assert.equal(config.validatePolicyForm({ ...form, respondMinutes: 1.5 }, options), '响应时限须为 1 到 44640 分钟的整数，留空表示不检查')
  assert.equal(config.validatePolicyForm({ ...form, suppressHours: 0 }, options), '静默期须为 1 到 2160 小时的整数，留空用默认值')
  assert.equal(config.validatePolicyForm({ ...form, respondMinutes: 60, resolveMinutes: 30 }, options), '解决时限不应短于响应时限')
  // 时限留空都合法：表示不检查
  assert.equal(config.validatePolicyForm({ ...form, respondMinutes: null, resolveMinutes: null, suppressHours: 2160 }, options), '')
})

test('通报策略的唯一键：业务线、环境（大小写不敏感）、级别；编辑时排除自己', () => {
  const key = config.policyScopeKey
  assert.equal(key('BL000012', 'prod', 'P1'), 'BL000012|PROD|P1')
  assert.equal(key('BL000012', '', 'P1'), 'BL000012||P1')
  assert.equal(key('BL000012', null, 'P1'), 'BL000012||P1')

  const existing = [policy({ id: 7, environmentCode: 'prod', severity: 'P1' })]
  const options = { businessLineCodes: ['BL000012'], policies: existing, editingId: null }
  const prodForm = { ...config.emptyPolicyForm('BL000012'), environmentCode: 'prod' }
  assert.equal(config.validatePolicyForm(prodForm, options), '该业务线在PROD下已配置此级别的通报策略')
  // 全部业务线是一条独立的记录：与具体业务线、与全部业务线的别的环境都不算重复，只和同范围同级别重复
  const withShared = { ...options, policies: [...existing, policy({ id: 8, businessLineCode: '*', environmentCode: '' })] }
  assert.equal(config.validatePolicyForm(prodForm, withShared), '该业务线在PROD下已配置此级别的通报策略', '全部业务线的策略不占具体业务线的位置')
  assert.equal(config.validatePolicyForm({ ...prodForm, environmentCode: 'TEST' }, withShared), '')
  assert.equal(config.validatePolicyForm(config.emptyPolicyForm('*'), withShared), '全部业务线在全部环境下已配置此级别的通报策略')
  assert.equal(config.validatePolicyForm({ ...config.emptyPolicyForm('*'), environmentCode: 'PROD' }, withShared), '')
  assert.equal(config.validatePolicyForm({ ...config.emptyPolicyForm('*'), severity: 'P0' }, withShared), '')
  // 同一业务线、同一级别，但环境不同（全部环境、测试环境）不算重复
  assert.equal(config.validatePolicyForm(config.emptyPolicyForm('BL000012'), options), '')
  assert.equal(config.validatePolicyForm({ ...prodForm, environmentCode: 'TEST' }, options), '')
  // 同一环境不同级别不算重复
  assert.equal(config.validatePolicyForm({ ...prodForm, severity: 'P0' }, options), '')
  // 编辑自己时不算重复
  assert.equal(config.validatePolicyForm(prodForm, { ...options, editingId: 7 }), '')
})

test('新建策略默认带上该业务线该环境下还没配置的级别', () => {
  const policies = [
    policy({ id: 1, environmentCode: '', severity: 'P0' }),
    policy({ id: 2, environmentCode: 'PROD', severity: 'P0' }),
    policy({ id: 3, environmentCode: 'PROD', severity: 'P1' }),
  ]
  assert.equal(config.nextPolicySeverity(policies, 'BL000012', 'prod'), 'P2')
  assert.equal(config.nextPolicySeverity(policies, 'BL000012', ''), 'P1')
  assert.equal(config.nextPolicySeverity(policies, 'BL000013', ''), 'P0')
  assert.equal(config.nextPolicySeverity(policies, 'BL000012', 'TEST'), 'P0')
  // 三个级别都配过：退回 P1，由后端的唯一键兜底
  const full = ['P0', 'P1', 'P2'].map((severity, index) => policy({ id: index, environmentCode: 'PROD', severity }))
  assert.equal(config.nextPolicySeverity(full, 'BL000012', 'PROD'), 'P3')
  assert.equal(config.nextPolicySeverity([...full, policy({ severity: 'P3' })], 'BL000012', 'PROD'), 'P1')
})

test('只有 P0 可以设置超时提醒，留空默认 60 分钟，独立于进展周期与旧静默期', () => {
  const options = { businessLineCodes: ['BL000012'], policies: [] }
  const form = { ...config.emptyPolicyForm('BL000012'), severity: 'P0', progressMinutes: 15, suppressHours: 48 }
  assert.equal(config.patrolReminderText(form), '默认 60 分钟')
  assert.equal(config.patrolReminderText(policy({ severity: 'P0' })), '默认 60 分钟')
  for (const overdueReminderMinutes of [1, 30, 60, 1440, null]) {
    const data = { ...form, overdueReminderMinutes }
    assert.equal(config.validatePolicyForm(data, options), '')
    assert.equal(config.policyPayload(data).overdueReminderMinutes, overdueReminderMinutes)
    assert.equal(config.policyPayload(data).progressMinutes, 15)
    assert.equal(config.policyPayload(data).suppressHours, 48)
  }
  for (const overdueReminderMinutes of [0, -1, 0.5, 1441, '30']) {
    assert.match(config.validatePolicyForm({ ...form, overdueReminderMinutes }, options), /超时提醒间隔/)
  }
  assert.equal(config.patrolReminderText({ ...form, overdueReminderMinutes: 30 }), '30 分钟')
  for (const severity of ['P1', 'P2', 'P3']) {
    const lower = { ...form, severity, overdueReminderMinutes: 30, channels: ['INBOX', 'WECOM'] }
    assert.equal(config.patrolReminderText(lower), '—')
    assert.equal(config.policyPayload(lower).overdueReminderMinutes, null)
    assert.deepEqual(config.policyPayload(lower).channels, lower.channels)
  }
})

test('保留普通工单的 P3 渠道校验及目标、工作日历和进度周期校验', () => {
  const options = { businessLineCodes: ['BL000012'], policies: [] }
  const form = policy({ severity: 'P3', targetType: 'PLAN', calendarVersion: 'CN-2026' })
  assert.equal(config.validatePolicyForm(form, options), '')
  assert.match(config.validatePolicyForm({ ...form, channels: ['WECOM'] }, options), /站内信/)
  assert.match(config.validatePolicyForm({ ...form, progressMinutes: -1 }, options), /周期/)
  assert.match(config.validatePolicyForm({ ...form, targetType: 'CLOSE' }, options), /目标/)
  assert.match(config.validatePolicyForm({ ...form, calendarVersion: 'UNKNOWN' }, options), /日历/)
})
