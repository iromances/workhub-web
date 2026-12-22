import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadTsModule } from './load-ts-module.mjs'

/** 纯逻辑模块连同它相对导入的依赖（业务线名称函数）一起转译加载，沿用 agent-organization.test.mjs 的做法。 */
const choice = await loadTsModule(new URL('../src/views/agent/agentModelChoice.ts', import.meta.url))

const provider = (id, name, defaultModel, enabled = true) => ({ id, code: `code-${id}`, name, channelType: 'CLI', defaultModel, enabled })

test('模型选项与接入配置一一对应，按后端顺序，主文案是默认模型、次要文案是接入配置名称', () => {
  const providers = [
    provider(1, 'Codex CLI通道', 'gpt-5.6-sol'),
    provider(3, '先行通-GLM CLI通道', 'glm-5.4'),
    provider(4, '本机 Windows ZCode（黑盒测试） CLI通道', 'new-provider/glm-5.3'),
  ]
  assert.deepEqual(choice.modelChoices(providers), [
    { value: 1, model: 'gpt-5.6-sol', providerName: 'Codex CLI通道', enabled: true, selectable: true },
    { value: 3, model: 'glm-5.4', providerName: '先行通-GLM CLI通道', enabled: true, selectable: true },
    { value: 4, model: 'new-provider/glm-5.3', providerName: '本机 Windows ZCode（黑盒测试） CLI通道', enabled: true, selectable: true },
  ])
  // 顺序跟随入参，不自行排序
  assert.deepEqual(choice.modelChoices([providers[2], providers[0]]).map(item => item.value), [4, 1])
})

test('停用或没配默认模型的接入配置保留在选项里但不可选', () => {
  const items = choice.modelChoices([
    provider(1, '已停用的通道', 'gpt-5.6-sol', false),
    provider(2, '没配默认模型', null),
    provider(3, '默认模型是空白', '   '),
    provider(4, '默认模型带首尾空白', '  glm-5.4  '),
  ])
  assert.deepEqual(items.map(item => item.selectable), [false, false, false, true])
  // 停用的那条本身是配好默认模型的，只是接入配置停用了
  assert.deepEqual(items.map(item => item.enabled), [false, true, true, true])
  assert.deepEqual(items.map(item => item.model), ['gpt-5.6-sol', '', '', 'glm-5.4'])
})

test('接入配置还没加载到或旧版后端没有返回时，选项为空数组而不是报错', () => {
  assert.deepEqual(choice.modelChoices(undefined), [])
  assert.deepEqual(choice.modelChoices([]), [])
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
