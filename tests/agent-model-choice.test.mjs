import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadTsModule } from './load-ts-module.mjs'

/** 纯逻辑模块连同它相对导入的依赖（业务线名称函数）一起转译加载，沿用 agent-organization.test.mjs 的做法。 */
const choice = await loadTsModule(new URL('../src/views/agent/agentModelChoice.ts', import.meta.url))

const glm = { name: 'glm-5.4', reasoningLevels: ['high', 'max'], defaultReasoningLevel: 'max' }
const automatic = { name: 'auto', reasoningLevels: [], defaultReasoningLevel: null }

test('创建和配置只提供模型和推理强度两个模型相关下拉，不展示接入名称', () => {
  const view = readFileSync(new URL('../src/views/agent/AgentConfigForm.vue', import.meta.url), 'utf8')
  const labels = Array.from(view.matchAll(/<el-form-item\b[^>]*\blabel="([^"]+)"/g), match => match[1])
  assert.deepEqual(labels, ['名称', '岗位', '业务线', '描述', '模型', '推理强度'])
  assert.doesNotMatch(view, /providerName|options\.providers|AI 接入/)
})

test('选择模型时取它支持的默认强度，不支持时取第一档，无档位时切回默认', () => {
  assert.deepEqual(choice.selectModel(glm), { model: 'glm-5.4', reasoningLevel: 'max' })
  assert.equal(choice.selectModel({ ...glm, defaultReasoningLevel: 'low' }).reasoningLevel, 'high')
  assert.equal(choice.selectModel({ ...glm, defaultReasoningLevel: null }).reasoningLevel, 'high')
  assert.deepEqual(choice.selectModel(automatic), { model: 'auto', reasoningLevel: null })
})

test('目录刷新移除了已选模型或档位时原选择失效，不用其他模型的档位替代', () => {
  const selection = choice.selectModel(glm)
  assert.ok(choice.availableSelection(glm, selection))
  assert.ok(choice.availableSelection(automatic, choice.selectModel(automatic)))
  assert.equal(choice.availableSelection(undefined, selection), false)
  assert.equal(choice.availableSelection({ ...glm, name: 'other' }, selection), false)
  assert.equal(choice.availableSelection({ ...glm, reasoningLevels: ['high'] }, selection), false)
  assert.equal(choice.availableSelection(glm, { model: glm.name, reasoningLevel: null }), false)
})

test('只改其他字段保留原绑定、完整模型标识和推理强度，也保留旧员工继承默认值的行为', () => {
  const original = { providerConfigId: 31, model: 'vendor/glm-5.4', reasoningLevel: 'high' }
  assert.deepEqual(choice.modelFields(original, null), original)
  const legacy = { providerConfigId: 7, model: null }
  assert.deepEqual(JSON.parse(JSON.stringify(choice.modelFields(legacy, null))), legacy)
})

test('新建必须选模型。新建或明确选择后按展示名和强度保存，交给后端匹配', () => {
  assert.throws(() => choice.modelFields(undefined, null), /请选择模型/)
  assert.deepEqual(choice.modelFields(undefined, choice.selectModel(glm)),
    { providerConfigId: null, model: 'glm-5.4', reasoningLevel: 'max' })
  const original = { providerConfigId: 31, model: 'vendor/glm-5.4', reasoningLevel: 'high' }
  assert.deepEqual(choice.modelFields(original, choice.selectModel(glm)),
    { providerConfigId: null, model: 'glm-5.4', reasoningLevel: 'max' })
  assert.deepEqual(choice.modelFields(original, choice.selectModel(automatic)),
    { providerConfigId: null, model: 'auto', reasoningLevel: null })
})

test('岗位编码翻成名称，字典里没有的回退为编码，未设置返回空串', () => {
  const positions = [{ code: 'OPS', name: '运维' }, { code: 'TEST', name: '测试' }]
  assert.equal(choice.positionLabel('OPS', positions), '运维')
  assert.equal(choice.positionLabel(' TEST ', positions), '测试')
  // 岗位在字典里被停用或删除：显示编码，不丢信息
  assert.equal(choice.positionLabel('REMOVED', positions), 'REMOVED')
  // 旧版后端不返回岗位字典
  assert.equal(choice.positionLabel('OPS', undefined), 'OPS')
  assert.equal(choice.positionLabel(null, positions), '')
  assert.equal(choice.positionLabel('', positions), '')
  assert.equal(choice.positionLabel(undefined, undefined), '')
})

const lines = [
  { businessLineCode: 'BL000001', businessLineName: '保费分期', environments: ['PROD', 'UAT'] },
  { businessLineCode: 'BL000002', businessLineName: '', environments: ['PROD'] },
  { businessLineCode: 'BL000004', businessLineName: '消费分期', environments: ['PROD'] },
]

test('业务线下拉：启用的每条业务线的每个环境一项，值是「业务线编码/环境」，显示「名称（编码） / 环境」', () => {
  assert.deepEqual(choice.businessLineScopeOptions(lines), [
    { value: 'BL000001/PROD', label: '保费分期（BL000001） / PROD' },
    { value: 'BL000001/UAT', label: '保费分期（BL000001） / UAT' },
    // 没有名称的业务线只显示编码，不留一对空括号
    { value: 'BL000002/PROD', label: 'BL000002 / PROD' },
    { value: 'BL000004/PROD', label: '消费分期（BL000004） / PROD' },
  ])
  // 业务线列表还没加载到或旧版后端没有返回
  assert.deepEqual(choice.businessLineScopeOptions(undefined), [])
})

test('数字员工列表只展示 Agent、岗位、状态和操作', () => {
  const view = readFileSync(new URL('../src/views/agent/AgentWorkbenchView.vue', import.meta.url), 'utf8')
  const labels = Array.from(view.matchAll(/<el-table-column\b[^>]*\blabel="([^"]+)"/g), match => match[1])
  assert.deepEqual(labels, ['Agent', '岗位', '状态', '操作'])
})
