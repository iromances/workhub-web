import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

/** 纯逻辑模块（只有类型导入）转译后直接加载，沿用 agent-conversation.test.mjs 的做法。 */
async function loadModule(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
}

const organization = await loadModule('../src/views/agent/agentOrganization.ts')
const conversation = await loadModule('../src/views/agent/agentConversation.ts')

const options = { scopes: [
  { businessLineCode: 'BL000012', businessLineName: '保费分期', environments: ['TEST', 'PROD'] },
  { businessLineCode: 'BL000013', businessLineName: '研发平台', environments: ['PROD'] },
] }
const employee = (id, name, scopes, enabled = true) => ({ id, enabled, configuration: { name, scopes } })

test('业务线选项只列所选员工授权范围内的启用业务线，未限定授权范围时全部可选', () => {
  const lines = organization.businessLineOptions(employee('a', '甲', [{ businessLineCode: 'BL000012', environmentCode: 'TEST' }]), options)
  assert.deepEqual(lines, [{ code: 'BL000012', name: '保费分期' }])
  // 授权范围里有已停用的业务线时不会出现在选项里
  const stale = organization.businessLineOptions(employee('a', '甲', [
    { businessLineCode: 'BL000012', environmentCode: 'PROD' }, { businessLineCode: 'BL000099', environmentCode: 'PROD' },
  ]), options)
  assert.deepEqual(stale.map(line => line.code), ['BL000012'])
  const all = organization.businessLineOptions(employee('a', '甲', []), options)
  assert.deepEqual(all, [{ code: 'BL000012', name: '保费分期' }, { code: 'BL000013', name: '研发平台' }])
})

test('候选下属排除员工自己，可按名称筛选', () => {
  const agents = [employee('lead', '巡检负责人', []), employee('w1', '保费巡检员', []), employee('w2', '研发巡检员', []), employee('w3', 'Test 巡检员', [])]
  assert.deepEqual(organization.subordinateCandidates(agents, 'lead').map(item => item.id), ['w1', 'w2', 'w3'])
  assert.deepEqual(organization.subordinateCandidates(agents, 'w1').map(item => item.id), ['lead', 'w2', 'w3'])
  assert.deepEqual(organization.subordinateCandidates(agents, 'lead', '巡检').map(item => item.id), ['w1', 'w2', 'w3'])
  assert.deepEqual(organization.subordinateCandidates(agents, 'lead', ' test ').map(item => item.id), ['w3'])
  assert.deepEqual(organization.subordinateCandidates(agents, 'lead', '不存在'), [])
})

test('添加下属的请求体去掉首尾空白，留空表示不限业务线、不填职责', () => {
  assert.deepEqual(organization.subordinateRequest('w1', ' BL000012 ', ' 复查其巡检报告 '), { agentId: 'w1', businessLineCode: 'BL000012', duty: '复查其巡检报告' })
  assert.deepEqual(organization.subordinateRequest('w1', '', '   '), { agentId: 'w1', businessLineCode: null, duty: null })
  assert.deepEqual(organization.subordinateRequest('w1', null, undefined), { agentId: 'w1', businessLineCode: null, duty: null })
})

test('关系范围文案区分限定业务线、不限业务线与已不在授权范围内', () => {
  const scopes = [{ businessLineCode: 'BL000012', environmentCode: 'TEST' }, { businessLineCode: 'BL000012', environmentCode: 'PROD' }]
  assert.equal(organization.relationScopeText({ businessLineCode: 'BL000012', scopes, unrestricted: false }), 'BL000012/TEST、BL000012/PROD')
  assert.equal(organization.relationScopeText({ businessLineCode: 'BL000012', scopes: [], unrestricted: false }), 'BL000012')
  assert.equal(organization.relationScopeText({ businessLineCode: null, scopes, unrestricted: false }), '不限业务线（BL000012/TEST、BL000012/PROD）')
  assert.equal(organization.relationScopeText({ businessLineCode: null, scopes, unrestricted: true }), '不限业务线')
  assert.equal(organization.relationScopeText({ businessLineCode: null, scopes: [], unrestricted: false }), '不限业务线')
  assert.equal(organization.relationScopeUnavailable({ businessLineCode: 'BL000012', scopeAvailable: false }), true)
  assert.equal(organization.relationScopeUnavailable({ businessLineCode: 'BL000012', scopeAvailable: true }), false)
  assert.equal(organization.relationScopeUnavailable({ businessLineCode: null, scopeAvailable: false }), false)
})

test('组织任务的方向、类型与状态文案覆盖全部取值', () => {
  assert.equal(organization.orgTaskSubject({ direction: 'SENT', kind: 'ASSIGN' }), '派出的任务')
  assert.equal(organization.orgTaskSubject({ direction: 'RECEIVED', kind: 'ASSIGN' }), '收到的任务')
  assert.equal(organization.orgTaskSubject({ direction: 'SENT', kind: 'REPORT' }), '派出的汇报')
  assert.equal(organization.orgTaskSubject({ direction: 'RECEIVED', kind: 'REPORT' }), '收到的汇报')
  assert.deepEqual(organization.orgTaskStatusLabels, { OPEN: '进行中', SUCCEEDED: '已完成', FAILED: '失败', CANCELLED: '已停止' })
  assert.deepEqual(organization.orgTaskDirectionLabels, { SENT: '派出', RECEIVED: '收到' })
})

test('上级派发与下属汇报两种会话来源有文案并归入系统会话', () => {
  assert.equal(conversation.conversationSourceLabel('ORG_TASK'), '上级派发')
  assert.equal(conversation.conversationSourceLabel('ORG_REPORT'), '下属汇报')
  assert.equal(conversation.conversationSourceLabel('USER'), '对话')
  const item = (id, source) => ({ id, agentId: 'a-1', title: id, source, version: 0, createdAt: '', updatedAt: '', lastSummary: null, running: false, runId: null })
  const groups = conversation.groupConversations([item('u', 'USER'), item('t', 'ORG_TASK'), item('r', 'ORG_REPORT')])
  assert.deepEqual(groups.map(group => [group.label, group.items.map(entry => entry.id)]), [['对话', ['u']], ['系统会话', ['t', 'r']]])
})

test('组织关系页先展示地址里的员工，它不在可见列表里或没带时取第一个，没有员工时为空', () => {
  const agents = [employee('lead', '巡检负责人', []), employee('w1', '保费巡检员', []), employee('w2', '研发巡检员', [], false)]
  assert.equal(organization.initialOrganizationAgent(agents, 'w2'), 'w2', '已停用的员工仍在列表里，照样可以选中')
  assert.equal(organization.initialOrganizationAgent(agents, 'gone'), 'lead', '地址里的员工不在可见列表里（已删除或无权查看）')
  assert.equal(organization.initialOrganizationAgent(agents, ''), 'lead')
  assert.equal(organization.initialOrganizationAgent(agents), 'lead')
  assert.equal(organization.initialOrganizationAgent(agents, null), 'lead')
  assert.equal(organization.initialOrganizationAgent([], 'w1'), '')
})
