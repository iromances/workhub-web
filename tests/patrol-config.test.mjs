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
  assert.equal(config.roleDescription('BACKUP'), '工单响应超时后升级给他')
  assert.equal(config.roleLabel('UNKNOWN'), 'UNKNOWN')
  assert.equal(config.roleLabel(null), '—')
  assert.equal(config.channelLabels(['INBOX', 'WECOM']), '站内信、企微机器人')
  assert.equal(config.channelLabels([]), '—')
  assert.equal(config.channelLabels(null), '—')
  assert.deepEqual(config.ONCALL_ROLES.map(role => role.code), ['PRIMARY', 'BACKUP', 'DEV_OWNER', 'BIZ_OWNER'])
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

  // 环境下拉：全部环境在第一项；当前值不在支持范围内时也要能显示；没选业务线或选的是全部业务线时只有全部环境
  assert.deepEqual(config.environmentChoices(['PROD', 'TEST'], ''), [
    { value: '', label: '全部环境' }, { value: 'PROD', label: 'PROD' }, { value: 'TEST', label: 'TEST' },
  ])
  assert.deepEqual(config.environmentChoices(['PROD'], 'UAT'), [{ value: '', label: '全部环境' }, { value: 'PROD', label: 'PROD' }, { value: 'UAT', label: 'UAT（当前值）' }])
  assert.deepEqual(config.environmentChoices(undefined, ''), [{ value: '', label: '全部环境' }])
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
  assert.equal(config.nextPolicySeverity(full, 'BL000012', 'PROD'), 'P1')
})
