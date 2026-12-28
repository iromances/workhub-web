import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

/** 纯逻辑模块只带类型导入和一个运行时依赖（vue），由 Node 直接去掉类型后加载，沿用 mcp-personal-token.test.mjs 的做法。 */
import {
  SCHEMA_MAX_BYTES, byteSize, cardPreview, cardSkillIds, credentialRequest, credentialServiceText, credentialState, credentialTagType,
  delegationRecoverable, delegationStatusLabels, delegationStatuses, delegationSummary, delegationTagType, emptyCredentialForm,
  emptyGrantForm, emptyServiceForm, emptySkillForm, grantCreateRequest, grantFields, grantFormFromView, grantModeLabels, grantTextPending,
  grantUpdateRequest, intentKey, intentKeys, modeLabels, newRequestKey, parseSchemaText, parseServerTime, peerDelegationRequest,
  recoverRequest, recoverTaskIdError, scopeKey, scopeFromKey, serviceForm, serviceFormDirty, serviceRequest, skillCreateRequest,
  skillFields, skillFormFromView, skillIdError, skillUpdateRequest, taskDirectionLabels, taskStatusLabels, taskSummary, taskTagType,
  useOneTimeSecret,
} from '../src/views/agent/agentA2a.ts'

const view = name => readFileSync(new URL('../src/views/agent/' + name, import.meta.url), 'utf8')
const okSchema = '{"type":"object","properties":{"days":{"type":"integer"}}}'
const skill = {
  skillId: 'alert-summary', name: ' 告警汇总 ', description: ' 按业务线汇总 ', inputSchema: okSchema, outputSchema: '{"type":"object"}',
  maxInputBytes: 65536, enabled: true,
}

test('约定在保存前本地试解析：JSON 对象通过；不是 JSON、不是对象、根节点不是 object 各自给出原因', () => {
  assert.deepEqual(parseSchemaText(okSchema, '输入约定'), { ok: true, request: { type: 'object', properties: { days: { type: 'integer' } } } })
  assert.equal(parseSchemaText('{bad', '输入约定').ok, false)
  assert.match(parseSchemaText('{bad', '输入约定').error, /^输入约定不是合法的 JSON：/)
  assert.equal(parseSchemaText('', '输出约定').error, '输出约定不是合法的 JSON：Unexpected end of JSON input')
  assert.equal(parseSchemaText('[{"type":"object"}]', '输入约定').error, '输入约定须是一个 JSON 对象')
  assert.equal(parseSchemaText('null', '输入约定').error, '输入约定须是一个 JSON 对象')
  assert.equal(parseSchemaText('"object"', '输入约定').error, '输入约定须是一个 JSON 对象')
  assert.equal(parseSchemaText('{"type":"string"}', '输出约定').error, '输出约定的根节点须是 "type": "object"')
  assert.equal(parseSchemaText('{"properties":{}}', '输入约定').error, '输入约定的根节点须是 "type": "object"')
})

test('约定里出现不支持的关键字（pattern、$ref、组合关键字）被拦下并带位置，嵌套在 properties 与 items 里的也能找到', () => {
  const root = parseSchemaText('{"type":"object","pattern":"^a"}', '输入约定')
  assert.equal(root.ok, false)
  assert.equal(root.error, '输入约定含不支持的关键字 pattern（位置 $）')
  const nested = parseSchemaText('{"type":"object","properties":{"alert":{"type":"string","$ref":"#/x"}},"additionalProperties":false}', '输入约定')
  assert.equal(nested.error, '输入约定含不支持的关键字 $ref（位置 $.properties.alert）')
  const items = parseSchemaText('{"type":"object","properties":{"list":{"type":"array","items":{"oneOf":[]}}}}', '输入约定')
  assert.equal(items.error, '输入约定含不支持的关键字 oneOf（位置 $.properties.list.items）')
  // 第一个不支持的关键字先报
  const first = parseSchemaText('{"type":"object","allOf":[],"anyOf":[]}', '输出约定')
  assert.equal(first.error, '输出约定含不支持的关键字 allOf（位置 $）')
  // 组合关键字写在 properties 的位置上不算关键字，不被误拦（是否合法留给服务端）
  assert.equal(parseSchemaText('{"type":"object","properties":{"pattern":{"type":"string"}}}', '输入约定').ok, true)
})

test('契约 §6 列出的关键字全部放行，输出约定与输入约定分别检查', () => {
  const supported = {
    type: 'object', required: ['businessLine', 'environment', 'days'], additionalProperties: false, description: '查询条件',
    properties: {
      businessLine: { type: 'string', minLength: 1, maxLength: 32 },
      environment: { type: 'string', enum: ['DEV', 'TEST', 'PROD'] },
      days: { type: 'integer', minimum: 1, maximum: 90, description: '天数' },
      ratio: { type: 'number' }, ok: { type: 'boolean' }, none: { type: 'null' },
      flags: { type: 'array', minItems: 0, maxItems: 5, items: { type: 'string' } },
    },
  }
  assert.deepEqual(parseSchemaText(JSON.stringify(supported), '输入约定'), { ok: true, request: supported })
  const badOutput = skillFields({ ...skill, outputSchema: '{"type":"object","properties":{"a":{"format":"date"}}}' })
  assert.equal(badOutput.ok, false)
  assert.equal(badOutput.error, '输出约定含不支持的关键字 format（位置 $.properties.a）')
  const badInput = skillFields({ ...skill, inputSchema: '{"type":"object","properties":{"a":{"const":1}}}' })
  assert.equal(badInput.error, '输入约定含不支持的关键字 const（位置 $.properties.a）')
})

test('约定紧凑序列化后超过 32 KiB 被拦下；原文带缩进超过 32 KiB 而紧凑后不超限的可以通过；中文按 UTF-8 字节计', () => {
  const tooLarge = parseSchemaText(JSON.stringify({ type: 'object', description: 'x'.repeat(SCHEMA_MAX_BYTES) }), '输入约定')
  assert.equal(tooLarge.error, '输入约定序列化后超过 32 KiB')
  // 多字节字符：11000 个汉字是 33000 字节，超过 32768
  assert.equal(parseSchemaText(JSON.stringify({ type: 'object', description: '中'.repeat(11000) }), '输出约定').error, '输出约定序列化后超过 32 KiB')
  assert.equal(parseSchemaText(JSON.stringify({ type: 'object', description: '中'.repeat(10000) }), '输出约定').ok, true)
  // 页面文本框里的缩进不参与计数：与紧凑后的请求体同一口径
  const properties = Object.fromEntries(Array.from({ length: 200 }, (_, n) => [`field${n}`, { type: 'string', maxLength: 16 }]))
  const compact = JSON.stringify({ type: 'object', properties })
  const indented = JSON.stringify({ type: 'object', properties }, null, 2).replace(/\n/g, `\n${' '.repeat(200)}`)
  assert.ok(indented.length > SCHEMA_MAX_BYTES && compact.length < SCHEMA_MAX_BYTES)
  assert.equal(parseSchemaText(indented, '输入约定').ok, true)
})

test('技能标识：保留的 task 被拒，非法字符与超长被拒，合法标识通过', () => {
  assert.equal(skillIdError('alert-summary'), '')
  assert.equal(skillIdError('a'), '')
  assert.equal(skillIdError('a'.repeat(64)), '')
  assert.equal(skillIdError('task'), 'task 是文本任务的保留标识，结构化技能不能使用')
  assert.match(skillIdError('TASK'), /技能标识须由 1 到 64 位/)
  assert.match(skillIdError('Alert-Summary'), /技能标识须由 1 到 64 位/)
  assert.match(skillIdError('alert summary'), /技能标识须由 1 到 64 位/)
  assert.match(skillIdError('a'.repeat(65)), /技能标识须由 1 到 64 位/)
  assert.match(skillIdError(''), /技能标识须由 1 到 64 位/)
})

test('技能保存前的检查：新建带标识，修改以已有记录的标识为准并带版本；任一项不合规时只给原因，不给请求体', () => {
  const created = skillFields(skill)
  assert.equal(created.ok, true)
  const fields = {
    name: '告警汇总', description: '按业务线汇总', inputSchema: { type: 'object', properties: { days: { type: 'integer' } } },
    outputSchema: { type: 'object' }, maxInputBytes: 65536, enabled: true,
  }
  assert.deepEqual(created.request, fields)
  assert.deepEqual(skillCreateRequest(skill.skillId, created.request), { skillId: 'alert-summary', ...fields })
  // 修改时表单里的标识被改动也不生效，路径上的原标识才是标识
  const updated = skillFields({ ...skill, skillId: 'task', name: '改名' }, { skillId: 'alert-summary' })
  assert.equal(updated.ok, true)
  assert.deepEqual(skillUpdateRequest(3, updated.request), { expectedVersion: 3, ...fields, name: '改名' })
  assert.equal(skillCreateRequest('  alert-summary ', created.request).skillId, 'alert-summary')

  const reserved = skillFields({ ...skill, skillId: 'task' })
  assert.equal(reserved.ok, false)
  assert.equal(reserved.error, 'task 是文本任务的保留标识，结构化技能不能使用')
  assert.equal(reserved.request, undefined)
  assert.equal(skillFields({ ...skill, name: '   ' }).error, '请填写技能名称')
  assert.equal(skillFields({ ...skill, name: '名'.repeat(101) }).error, '技能名称不超过 100 字符')
  assert.equal(skillFields({ ...skill, description: '说'.repeat(1001) }).error, '技能说明不超过 1000 字符')
  assert.match(skillFields({ ...skill, maxInputBytes: 512 }).error, /输入大小上限须是 1024 到 262144 之间的整数/)
  assert.match(skillFields({ ...skill, maxInputBytes: 262145 }).error, /输入大小上限/)
  assert.match(skillFields({ ...skill, maxInputBytes: undefined }).error, /输入大小上限/)
  assert.match(skillFields({ ...skill, maxInputBytes: 2048.5 }).error, /输入大小上限/)
  // 输入约定先于输出约定检查
  assert.match(skillFields({ ...skill, inputSchema: 'x', outputSchema: 'y' }).error, /^输入约定不是合法的 JSON/)

  assert.deepEqual(emptySkillForm(), {
    skillId: '', name: '', description: '', inputSchema: '{\n  "type": "object",\n  "properties": {}\n}',
    outputSchema: '{\n  "type": "object",\n  "properties": {}\n}', maxInputBytes: 65536, enabled: true,
  })
  const fromView = skillFormFromView({
    skillId: 'alert-summary', name: '告警汇总', description: '', inputSchema: { type: 'object' }, outputSchema: { type: 'object' },
    maxInputBytes: 131072, enabled: false, version: 2,
  })
  assert.equal(fromView.inputSchema, '{\n  "type": "object"\n}')
  assert.equal(fromView.outputSchema, '{\n  "type": "object"\n}')
  assert.equal(fromView.maxInputBytes, 131072)
  assert.equal(fromView.enabled, false)
  assert.equal(byteSize(65536), '64 KiB')
  assert.equal(byteSize(262144), '256 KiB')
  assert.equal(byteSize(1024), '1 KiB')
  assert.equal(byteSize(1000), '1000 B')
})

const settings = {
  operatorUser: ' zhangsan ', scope: 'BL000001/TEST', allowText: true, allowData: false, allowedTools: ['list_alerts'], blockingWaitSeconds: 25,
}

test('服务设置请求体：首次保存不带 expectedVersion，已建立时带版本；经办人与范围缺失时给出原因', () => {
  const first = serviceRequest(settings, { configured: false, version: null })
  assert.equal(first.ok, true)
  assert.deepEqual(first.request, {
    operatorUser: 'zhangsan', scope: { businessLineCode: 'BL000001', environmentCode: 'TEST' }, allowText: true, allowData: false,
    allowedTools: ['list_alerts'], blockingWaitSeconds: 25,
  })
  assert.equal('expectedVersion' in first.request, false)
  assert.equal(JSON.stringify(first.request).includes('expectedVersion'), false)
  const saved = serviceRequest(settings, { configured: true, version: 4 })
  assert.equal(saved.request.expectedVersion, 4)
  assert.equal(saved.request.operatorUser, 'zhangsan')
  // 复制一份清单，不与表单共用数组
  assert.notEqual(saved.request.allowedTools, settings.allowedTools)

  assert.deepEqual(serviceRequest({ ...settings, operatorUser: '  ' }, { configured: true, version: 4 }), { ok: false, error: '请填写经办人' })
  assert.equal(serviceRequest({ ...settings, operatorUser: 'u'.repeat(101) }, { configured: true, version: 4 }).error, '经办人不超过 100 字符')
  assert.deepEqual(serviceRequest({ ...settings, scope: '' }, { configured: false, version: null }), { ok: false, error: '请选择范围' })
  // 数字输入框清空后是 null；超出 1 到 60 同样拦下
  assert.deepEqual(serviceRequest({ ...settings, blockingWaitSeconds: null }, { configured: true, version: 4 }), { ok: false, error: '阻塞等待时限须是 1 到 60 的整数' })
  assert.deepEqual(serviceRequest({ ...settings, blockingWaitSeconds: 61 }, { configured: true, version: 4 }), { ok: false, error: '阻塞等待时限须是 1 到 60 的整数' })
  assert.equal(serviceRequest({ ...settings, blockingWaitSeconds: 60 }, { configured: true, version: 4 }).ok, true)
  assert.deepEqual(scopeKey({ businessLineCode: 'BL000001', environmentCode: 'PROD' }), 'BL000001/PROD')
  assert.deepEqual(scopeFromKey('BL000001/PROD'), { businessLineCode: 'BL000001', environmentCode: 'PROD' })
})

test('服务设置表单：未建立时是服务端给出的默认值并以当前登录人为经办人；保存后没有差异，改动后才判定为未保存', () => {
  const unconfigured = {
    configured: false, enabled: false, operatorUser: null, scope: null, allowText: false, allowData: false, allowedTools: [],
    blockingWaitSeconds: 25,
  }
  assert.deepEqual(serviceForm(unconfigured, 'zhangsan'), emptyServiceForm('zhangsan'))
  assert.deepEqual(emptyServiceForm('zhangsan'), {
    operatorUser: 'zhangsan', scope: '', allowText: false, allowData: false, allowedTools: [], blockingWaitSeconds: 25,
  })
  // 旧版后端没给阻塞等待时限时取默认 25 秒；已有经办人时不换成当前登录人
  assert.equal(serviceForm({ ...unconfigured, blockingWaitSeconds: 0, operatorUser: 'lisi' }, 'zhangsan').blockingWaitSeconds, 25)
  assert.equal(serviceForm({ ...unconfigured, operatorUser: 'lisi' }, 'zhangsan').operatorUser, 'lisi')

  const configured = {
    ...unconfigured, configured: true, version: 2, operatorUser: 'lisi', scope: { businessLineCode: 'BL000001', environmentCode: 'PROD' },
    allowText: true, allowedTools: ['t1', 't2'], blockingWaitSeconds: 30,
  }
  const saved = serviceForm(configured, 'zhangsan')
  assert.equal(saved.operatorUser, 'lisi')
  assert.equal(saved.scope, 'BL000001/PROD')
  assert.equal(serviceFormDirty(saved, configured, 'zhangsan'), false)
  // 多选清单的先后不算差异；经办人首尾空白不算差异
  assert.equal(serviceFormDirty({ ...saved, allowedTools: ['t2', 't1'] }, configured, 'zhangsan'), false)
  assert.equal(serviceFormDirty({ ...saved, operatorUser: ' lisi ' }, configured, 'zhangsan'), false)
  assert.equal(serviceFormDirty({ ...saved, allowedTools: ['t1'] }, configured, 'zhangsan'), true)
  assert.equal(serviceFormDirty({ ...saved, allowData: true }, configured, 'zhangsan'), true)
  assert.equal(serviceFormDirty({ ...saved, blockingWaitSeconds: 25 }, configured, 'zhangsan'), true)
  assert.equal(serviceFormDirty({ ...saved, scope: 'BL000002/PROD' }, configured, 'zhangsan'), true)
})

test('调用凭据请求体：名称去空白、服务去重去空白；缺项时给出原因', () => {
  const draft = credentialRequest({ name: ' 巡检系统 ', expireDays: 90, dailyQuota: 100, serviceIds: [' svc-1 ', 'svc-1', ''] })
  assert.deepEqual(draft, { ok: true, request: { name: '巡检系统', expireDays: 90, dailyQuota: 100, serviceIds: ['svc-1'] } })
  assert.deepEqual(emptyCredentialForm('svc-1'), { name: '', expireDays: 90, dailyQuota: 100, serviceIds: ['svc-1'] })
  assert.deepEqual(emptyCredentialForm(null).serviceIds, [])
  assert.deepEqual(emptyCredentialForm(undefined).serviceIds, [])
  const form = { name: 'x', expireDays: 90, dailyQuota: 100, serviceIds: ['svc-1'] }
  assert.deepEqual(credentialRequest({ ...form, name: '  ' }), { ok: false, error: '请填写凭据名称' })
  assert.equal(credentialRequest({ ...form, name: 'n'.repeat(101) }).error, '凭据名称不超过 100 字符')
  assert.equal(credentialRequest({ ...form, expireDays: 0 }).error, '有效期须是 1 到 365 天的整数')
  assert.equal(credentialRequest({ ...form, expireDays: 366 }).error, '有效期须是 1 到 365 天的整数')
  assert.equal(credentialRequest({ ...form, expireDays: undefined }).error, '有效期须是 1 到 365 天的整数')
  assert.equal(credentialRequest({ ...form, dailyQuota: 0 }).error, '每日任务配额须是 1 到 10000 的整数')
  assert.equal(credentialRequest({ ...form, dailyQuota: 10001 }).error, '每日任务配额须是 1 到 10000 的整数')
  assert.equal(credentialRequest({ ...form, dailyQuota: 10.5 }).error, '每日任务配额须是 1 到 10000 的整数')
  assert.deepEqual(credentialRequest({ ...form, serviceIds: [] }), { ok: false, error: '可访问的服务至少选一个' })
  assert.deepEqual(credentialRequest({ ...form, serviceIds: ['  '] }), { ok: false, error: '可访问的服务至少选一个' })
  // 边界值通过
  assert.equal(credentialRequest({ ...form, expireDays: 1, dailyQuota: 10000 }).ok, true)
  assert.equal(credentialRequest({ ...form, expireDays: 365, dailyQuota: 1 }).ok, true)
})

test('凭据状态：已吊销优先于已过期；服务端时间不带时区时按 UTC 解析', () => {
  const now = new Date('2026-12-24T12:00:00Z')
  assert.equal(credentialState({ revokedAt: '2026-12-01T00:00:00', expiresAt: '2026-11-01T00:00:00' }, now), 'REVOKED')
  assert.equal(credentialState({ revokedAt: null, expiresAt: '2026-12-24T12:00:00' }, now), 'EXPIRED')
  assert.equal(credentialState({ revokedAt: null, expiresAt: '2026-12-24T12:00:01' }, now), 'ACTIVE')
  // 带偏移的时间原样解析：UTC 12:00 即 +08:00 的 20:00
  assert.equal(credentialState({ revokedAt: null, expiresAt: '2026-12-24T20:00:00+08:00' }, now), 'EXPIRED')
  assert.deepEqual(
    ['2026-12-24T12:00:00', '2026-12-24T12:00:00Z', '2026-12-24T20:00:00+08:00', 'bad', '', null, undefined].map(value => {
      const date = parseServerTime(value)
      return date ? date.toISOString() : date
    }),
    ['2026-12-24T12:00:00.000Z', '2026-12-24T12:00:00.000Z', '2026-12-24T12:00:00.000Z', null, null, null, null],
  )
  assert.equal(credentialTagType('ACTIVE'), 'success')
  assert.equal(credentialTagType('REVOKED'), 'info')
  assert.equal(credentialTagType('EXPIRED'), 'danger')
})

test('凭据的可访问服务：本服务写「本服务」，其余服务写标识；不知道本服务时全部写标识', () => {
  assert.equal(credentialServiceText(['svc-1', 'svc-2', 'svc-1'], 'svc-1'), '本服务、svc-2、本服务')
  assert.equal(credentialServiceText(['svc-1', 'svc-2'], null), 'svc-1、svc-2')
  assert.equal(credentialServiceText(['svc-1'], undefined), 'svc-1')
  assert.equal(credentialServiceText([], 'svc-1'), '')
})

test('状态文案：入站任务与员工委派的状态、模式、方向都有中文文案，标签色区分完成、失败、进行中与待核对', () => {
  assert.deepEqual(Object.keys(taskStatusLabels), ['SUBMITTED', 'WORKING', 'COMPLETED', 'FAILED', 'CANCELED'])
  assert.equal(taskStatusLabels.WORKING, '处理中')
  assert.equal(taskStatusLabels.CANCELED, '已取消')
  assert.deepEqual(delegationStatuses, ['SENDING', 'SENT', 'INPUT_REQUIRED', 'COMPLETED', 'FAILED', 'CANCELED', 'REJECTED', 'UNKNOWN', 'MANUAL'])
  for (const status of delegationStatuses) assert.equal(typeof delegationStatusLabels[status], 'string')
  assert.equal(delegationStatusLabels.UNKNOWN, '结果未知')
  assert.equal(delegationStatusLabels.MANUAL, '人工核对')
  assert.deepEqual(modeLabels, { TEXT: '文本', DATA: '结构化' })
  assert.deepEqual(taskDirectionLabels, { INBOUND: '入站' })
  assert.deepEqual(
    delegationStatuses.map(delegationTagType),
    ['primary', 'primary', 'warning', 'success', 'danger', 'info', 'danger', 'warning', 'warning'],
  )
  assert.deepEqual(['SUBMITTED', 'WORKING', 'COMPLETED', 'FAILED', 'CANCELED'].map(taskTagType), ['info', 'warning', 'success', 'danger', 'info'])
})

test('结果摘要只转述服务端给的内容：任务取结果，失败时取脱敏后的错误或原因；委派取结果或错误', () => {
  assert.equal(taskSummary({ status: 'COMPLETED', result: '上周共处理告警 12 条', errorText: null, errorReason: null }), '上周共处理告警 12 条')
  assert.equal(taskSummary({ status: 'FAILED', result: null, errorText: '执行超时', errorReason: 'TIMEOUT' }), '执行超时')
  assert.equal(taskSummary({ status: 'FAILED', result: null, errorText: null, errorReason: 'INVALID_RESULT' }), '结果不符合约定')
  assert.equal(taskSummary({ status: 'FAILED', result: null, errorText: null, errorReason: 'SERVICE_DISABLED' }), '服务已停用')
  // 服务端新增的原因代码原样显示
  assert.equal(taskSummary({ status: 'FAILED', result: null, errorText: null, errorReason: 'SOMETHING_NEW' }), 'SOMETHING_NEW')
  assert.equal(taskSummary({ status: 'FAILED', result: null, errorText: null, errorReason: null }), '失败，未返回错误详情')
  assert.equal(taskSummary({ status: 'WORKING', result: null, errorText: null, errorReason: null }), '')
  assert.equal(taskSummary({ status: 'CANCELED', result: null, errorText: null, errorReason: null }), '')
  assert.equal(delegationSummary({ result: '对端的结果', errorText: null }), '对端的结果')
  assert.equal(delegationSummary({ result: null, errorText: '对端拒绝' }), '对端拒绝')
  assert.equal(delegationSummary({ result: null, errorText: null }), '')
})

test('委派记录：只有结果未知与人工核对两种状态可以核对；核对请求体去掉首尾空白，空值与超长被拦', () => {
  assert.deepEqual(delegationStatuses.filter(delegationRecoverable), ['UNKNOWN', 'MANUAL'])
  // 已送达到对端的委派在回查中，不能核对；已结束的委派也不能
  assert.equal(delegationRecoverable('SENT'), false)
  assert.equal(delegationRecoverable('INPUT_REQUIRED'), false)
  assert.deepEqual(recoverRequest('  8f3a-1  '), { taskId: '8f3a-1' })
  assert.equal(recoverTaskIdError('   '), '请填写对端的任务号')
  assert.equal(recoverTaskIdError('x'.repeat(101)), '任务号不超过 100 字符')
  assert.equal(recoverTaskIdError('x'.repeat(100)), '')
  assert.equal(recoverTaskIdError(' 8f3a-1 '), '')
})

const grant = {
  agentId: ' agent-1 ', allowText: true, allowData: true, skills: ['task', ' task ', 'alert-summary', ''], dailyLimit: 20,
  validUntil: new Date('2027-01-31T08:00:00Z'), enabled: true, reason: ' 试点 ',
}

test('委派授权请求体：建立不带版本，修改带授权的当前版本；员工去空白，技能去空白去重，有效截止转成 ISO 时刻', () => {
  const draft = grantFields(grant)
  assert.deepEqual(draft, {
    ok: true,
    request: {
      agentId: 'agent-1', allowText: true, allowData: true, skills: ['task', 'alert-summary'], dailyLimit: 20,
      validUntil: '2027-01-31T08:00:00.000Z', enabled: true, reason: '试点',
    },
  })
  const create = grantCreateRequest(draft.request)
  assert.equal('expectedVersion' in create, false)
  assert.deepEqual(grantUpdateRequest(4, draft.request), { expectedVersion: 4, ...create })
  // 理由留空时不进请求体
  const blankReason = grantFields({ ...grant, reason: '   ' }).request
  assert.equal(blankReason.reason, undefined)
  assert.equal(JSON.stringify(blankReason).includes('reason'), false)

  const form = { ...grant, agentId: 'agent-1', skills: ['task'] }
  assert.deepEqual(grantFields({ ...form, agentId: '' }), { ok: false, error: '请填写员工 ID' })
  assert.equal(grantFields({ ...form, agentId: 'a'.repeat(65) }).error, '员工 ID 不超过 64 字符')
  assert.equal(grantFields({ ...form, dailyLimit: 0 }).error, '每日上限须是 1 到 1000 的整数')
  assert.equal(grantFields({ ...form, dailyLimit: 1001 }).error, '每日上限须是 1 到 1000 的整数')
  assert.equal(grantFields({ ...form, dailyLimit: undefined }).error, '每日上限须是 1 到 1000 的整数')
  assert.deepEqual(grantFields({ ...form, validUntil: undefined }), { ok: false, error: '请选择有效截止时间' })
  assert.deepEqual(grantFields({ ...form, validUntil: new Date('bad') }), { ok: false, error: '请选择有效截止时间' })
  assert.equal(grantFields({ ...form, skills: ['x'.repeat(65)] }).error, '技能标识不超过 64 字符')
  assert.equal(grantFields({ ...form, dailyLimit: 1000 }).ok, true)
})

test('授权表单的默认值与回填：每日上限默认 100，员工用标识输入；回填时有效截止按 UTC 解析', () => {
  assert.deepEqual(emptyGrantForm(), {
    agentId: '', allowText: false, allowData: false, skills: [], dailyLimit: 100, validUntil: undefined, enabled: true, reason: '',
  })
  const fromView = grantFormFromView({
    agentId: 'agent-1', allowText: true, allowData: false, skills: ['task'], dailyLimit: 5, validUntil: '2027-01-31T08:00:00', enabled: false,
  })
  assert.equal(fromView.agentId, 'agent-1')
  assert.deepEqual(fromView.skills, ['task'])
  assert.equal(fromView.validUntil.toISOString(), '2027-01-31T08:00:00.000Z')
  assert.equal(fromView.enabled, false)
  assert.equal(fromView.reason, '')
  const source = { agentId: 'agent-1', allowText: false, allowData: true, skills: ['alert-summary'], dailyLimit: 5, enabled: true }
  assert.equal(grantFormFromView({ ...source, validUntil: 'bad' }).validUntil, undefined)
  assert.deepEqual(grantModeLabels({ allowText: true, allowData: true }), ['文本', '结构化'])
  assert.deepEqual(grantModeLabels({ allowText: false, allowData: true }), ['结构化'])
  assert.deepEqual(grantModeLabels({ allowText: false, allowData: false }), [])
})

test('治理开启时，允许文本但还没确认的授权标「待确认」；治理关闭、不允许文本或已确认时不标', () => {
  assert.equal(grantTextPending({ allowText: true, textConfirmed: false }, true), true)
  assert.equal(grantTextPending({ allowText: true, textConfirmed: false }, false), false)
  assert.equal(grantTextPending({ allowText: true, textConfirmed: true }, true), false)
  assert.equal(grantTextPending({ allowText: false, textConfirmed: false }, true), false)
  assert.equal(grantTextPending({ allowText: false, textConfirmed: false }, false), false)
})

test('对端的「允许数字员工委派」：沿用原保存请求的字段，只翻转这一项', () => {
  const peer = { id: 'peer-1', version: 3, teamId: 'team-1', alias: 'demo', enabled: true }
  assert.deepEqual(peerDelegationRequest(peer, true), { expectedVersion: 3, teamId: 'team-1', alias: 'demo', enabled: true, delegationEnabled: true })
  assert.deepEqual(peerDelegationRequest({ ...peer, enabled: false }, false), {
    expectedVersion: 3, teamId: 'team-1', alias: 'demo', enabled: false, delegationEnabled: false,
  })
})

test('请求键：新的业务意图取新键，内容不变的重试沿用原键，内容变化后换键，写入成功后清除', () => {
  let n = 0
  const next = () => `key-${++n}`
  const first = intentKey(null, { name: 'a' }, next)
  assert.equal(first.key, 'key-1')
  // 网络失败后原样重试：不取新键，服务端据此去重
  assert.equal(intentKey(first, { name: 'a' }, next), first)
  assert.equal(n, 1)
  assert.equal(intentKey(undefined, { name: 'a' }, next).key, 'key-2')
  const second = intentKey(first, { name: 'b' }, next)
  assert.equal(second.key, 'key-3')
  assert.notEqual(second.fingerprint, first.fingerprint)
  // 请求体由拼装函数按固定顺序生成：同一份表单两次拼装是同一个意图，重试才能沿用原键
  const fields = skillFields(skill).request
  const built = () => skillCreateRequest(skill.skillId, fields)
  assert.equal(intentKey(null, built(), next).fingerprint, intentKey(null, built(), next).fingerprint)

  const keys = intentKeys()
  const saved = keys.key('save', { x: 1 })
  assert.equal(keys.key('save', { x: 1 }), saved)
  keys.done('save')
  assert.notEqual(keys.key('save', { x: 1 }), saved)
  // 不同动作各自取键，互不影响
  assert.notEqual(keys.key('save', { x: 1 }), keys.key('other', { x: 1 }))
  // 默认取随机 UUID，与协作写接口同一做法
  assert.match(newRequestKey(), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  assert.notEqual(newRequestKey(), newRequestKey())
})

test('一次性明文：创建后展示，关闭即清除；清除之后迟到的创建响应不再填回', () => {
  const secret = useOneTimeSecret()
  assert.equal(secret.issued.value, null)
  const created = { credential: { id: 'c1', name: '巡检系统', tokenPrefix: 'wh_a2a_AAAA...' }, token: 'wh_a2a_plaintext' }
  const ticket = secret.ticket()
  assert.equal(secret.reveal(created, ticket), true)
  assert.equal(secret.issued.value.token, 'wh_a2a_plaintext')
  secret.dismiss()
  assert.equal(secret.issued.value, null)
  // 发起创建后页面离开或切换账号：响应回来时不再展示明文
  const stale = secret.ticket()
  secret.dismiss()
  assert.equal(secret.reveal(created, stale), false)
  assert.equal(secret.issued.value, null)
  // 清除对空状态无副作用，之后新的创建照常展示
  secret.dismiss()
  assert.equal(secret.reveal(created, secret.ticket()), true)
  assert.equal(secret.issued.value.credential.id, 'c1')
})

test('Agent Card 预览：没有卡片时为空；有卡片时按顺序列出技能标识并格式化原文', () => {
  assert.equal(cardPreview(null), '')
  assert.equal(cardPreview(undefined), '')
  assert.deepEqual(cardSkillIds(null), [])
  assert.deepEqual(cardSkillIds({ name: '巡检助手' }), [])
  assert.deepEqual(cardSkillIds({ skills: 'task' }), [])
  const card = {
    name: '巡检助手', version: '3',
    skills: [{ id: 'task', name: '任务' }, { id: 'alert-summary', name: '告警汇总' }, { name: '没有标识' }, 'x', null],
  }
  assert.deepEqual(cardSkillIds(card), ['task', 'alert-summary'])
  assert.equal(cardPreview(card), JSON.stringify(card, null, 2))
})

test('员工配置保留已有 Agent 接入，仅管理者加载 A2A 服务', () => {
  const settings = view('AgentSettingsView.vue')
  const titles = Array.from(settings.matchAll(/<h3>([^<]+)<\/h3>/g), match => match[1])
  assert.deepEqual(titles, ['基本配置', '定时', '组织关系', 'Agent 接入', 'A2A 服务'])
  assert.match(settings, /<AgentA2AView v-if="agent && canEdit" :agent="agent" :line-scopes="options\.scopes" :disabled="!canEdit" \/>/)
})

test('A2A 区块：入口未打开时提示；服务地址只在开启后显示并可复制；约定不合规时不发请求；吊销要确认', () => {
  const a2a = view('AgentA2AView.vue')
  assert.match(a2a, /v-if="!service\.options\.entryEnabled" title="对外入口未打开，服务暂不可访问"/)
  assert.match(a2a, /v-if="service\.enabled && service\.serviceUrl" class="inline">/)
  assert.match(a2a, /copy\(service\.serviceUrl, '服务地址已复制'\)/)
  // 保存技能先过本地检查，不通过时只显示原因
  assert.match(a2a, /const draft = skillFields\(skillForm\.value, existing \?\? undefined\)\n\s+if \(!draft\.ok\) \{ skillError\.value = draft\.error; return \}/)
  // 开启与停用、删除技能、吊销凭据都带版本号或经过确认
  assert.match(a2a, /await ElMessageBox\.confirm\(`吊销「\$\{row\.name\}」（\$\{row\.tokenPrefix\}）后/)
  assert.match(a2a, /await ElMessageBox\.confirm\(`删除技能「\$\{skill\.name\}」/)
  assert.match(a2a, /'停用后服务地址与 Agent Card 立即不可访问/)
  // 近期任务：入站方向、模式、状态、时间与结果摘要
  for (const label of ['方向', '模式', '技能', '状态', '时间', '结果摘要']) assert.ok(a2a.includes(`label="${label}"`), label)
  assert.match(a2a, /fetchAgentA2aTasks\(props\.agent\.id, \{ page, size: TASK_PAGE_SIZE \}\)/)
})

test('凭据明文只在一次性对话框里出现：关闭即清除，清单里只显示前缀，离开页面与切换账号也清除', () => {
  const a2a = view('AgentA2AView.vue')
  // 明文在模板里只出现在一次性对话框内（展示与复制各一次）
  assert.equal((a2a.match(/secret\.issued\.value\.token\b/g) ?? []).length, 2)
  const dialog = a2a.slice(a2a.indexOf('title="调用凭据已创建"'))
  assert.equal((dialog.match(/secret\.issued\.value\.token\b/g) ?? []).length, 2)
  assert.ok(dialog.indexOf('secret.issued.value.token') < dialog.indexOf('</el-dialog>'))
  assert.match(a2a, /v-if="secret\.issued\.value" :model-value="true" title="调用凭据已创建"/)
  assert.match(a2a, /:close-on-click-modal="false" :close-on-press-escape="false" :show-close="false" @close="secret\.dismiss\(\)"/)
  assert.match(a2a, /<el-button type="primary" @click="secret\.dismiss\(\)">我已保存，关闭<\/el-button>/)
  assert.match(a2a, /title="明文凭据只显示这一次，关闭后不会再出现，平台只保留前缀。请立即复制并妥善保存。"/)
  // 清单列只有前缀，没有明文列
  assert.match(a2a, /<el-table-column prop="tokenPrefix" label="凭据前缀" width="160" \/>/)
  assert.doesNotMatch(a2a, /prop="token"/)
  assert.match(a2a, /onDeactivated\(\(\) => \{ dormant = true; epoch\+\+; secret\.dismiss\(\) \}\)/)
  assert.match(a2a, /onBeforeUnmount\(\(\) => \{ epoch\+\+; secret\.dismiss\(\) \}\)/)
  assert.match(a2a, /watch\(\[\(\) => auth\.token, \(\) => auth\.userName\], \(\) => secret\.dismiss\(\), \{ flush: 'sync' \}\)/)
})

test('对端页：结果未知的委派只提供「核对」、不提供重发；对端带「允许数字员工委派」，未确认的文本权限有确认入口', () => {
  const controls = view('CollaborationControls.vue')
  assert.match(controls, /<el-button v-if="delegationRecoverable\(row\.status\)" link type="primary" :disabled="busy" @click="openRecover\(row\)">核对<\/el-button>/)
  assert.doesNotMatch(controls, />[^<]*重发[^<]*<\/el-button>/)
  assert.doesNotMatch(controls, /resend/i)
  assert.match(controls, /'a2a\/delegations\/'\+encodeURIComponent\(row\.id\)\+'\/recover'/)
  assert.match(controls, /v-if="grantTextPending\(row, !!cap\.governance\)" type="warning" size="small" class="a2a-tag">待确认<\/el-tag>/)
  assert.match(controls, /v-if="grantTextPending\(row, !!cap\.governance\)" link type="warning" :disabled="busy" @click="confirmGrantText\(row\)">确认文本权限<\/el-button>/)
  assert.match(controls, /\+'\/confirm',\{requestKey:keys\.key\(action,\{\}\)\}\)/)
  assert.match(controls, /<span>允许数字员工委派<\/span>\s*<el-switch :model-value="!!p\.delegationEnabled"/)
  assert.match(controls, /await write\('peers\/'\+encodeURIComponent\(p\.id\),\{\.\.\.peerDelegationRequest\(p,next\),requestKey:newRequestKey\(\)\},'put'\)/)
  // 委派记录列出状态、员工、对端与时间
  for (const label of ['状态', '员工', '对端', '创建时间', '结束时间']) assert.ok(controls.includes(`label="${label}"`), label)
  // 协作工作台把 capabilities 交给对端页，治理是否开启取自 cap.governance
  assert.match(view('CollaborationView.vue'), /<CollaborationControls [^>]*:cap="cap" @saved="load"\/>/)
})
