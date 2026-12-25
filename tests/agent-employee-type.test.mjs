import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

/**
 * REQ-d3447596：数字员工分为私有员工与平台数字员工。平台数字员工对所有用户开放使用，
 * 消耗落在公共 AI 密钥上；只有管理员能创建。身份在创建时决定，之后不能修改。
 * 模型与推理强度谁都可以在自己的会话里切换。这里核对页面上的静态结构与提交内容。
 */
const read = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8')

test('员工类型与轮次的密钥来源进入类型定义，保存员工时带上类型', () => {
  const types = read('../src/types/agent.ts')
  const api = read('../src/api/agent.ts')
  assert.match(types, /export type AgentEmployeeType = 'PRIVATE' \| 'PLATFORM'/)
  assert.match(types, /employeeType\?: AgentEmployeeType/)
  assert.match(types, /scheduleEnabled\?: boolean/)
  assert.match(types, /export interface AgentRunAiKey \{\s*source: 'PUBLIC' \| 'OWNER' \| 'HOST' \| 'PROVIDER' \| 'NONE'\s*label: string\s*\}/)
  assert.match(types, /aiKey: AgentRunAiKey \| null/)
  assert.match(api, /export const saveAgent = \(id: string \| null, expectedVersion: number \| null, configuration: AgentConfigurationInput,\s*employeeType\?: AgentDefinition\['employeeType'\]\)/)
  assert.match(api, /\{ expectedVersion, configuration, employeeType \}\)\)/)
  assert.match(api, /http\.post<ApiResponse<AgentDefinition>>\('\/agents', \{ expectedVersion, configuration, employeeType \}\)/)
})

test('创建表单：「更多设置」只在创建时、且只对管理员显示，勾选即平台数字员工；非管理员创建时不带类型', () => {
  const form = read('../src/views/agent/AgentConfigForm.vue')
  assert.match(form, /const showEmployeeType = computed\(\(\) => !props\.agent && auth\.hasPermission\('agent:manage'\)\)/)
  assert.match(form, /<el-collapse v-if="showEmployeeType" class="more-settings">/)
  assert.match(form, /<el-collapse-item name="type" title="更多设置">/)
  assert.match(form, /<el-checkbox v-model="platform">平台数字员工<\/el-checkbox>/)
  assert.match(form, /平台数字员工对所有用户开放使用，在 ZCode 通道使用公共 AI 密钥。私有员工使用归属人登记的个人 AI 密钥。身份创建后不能再修改。/)
  // 创建私有员工时提醒密钥规则：归属人不登记个人密钥，员工无法执行
  assert.match(form, /v-if="!props\.agent" class="setting-hint private-key-reminder">私有数字员工使用归属人在「我的」的 AI 配置里登记的 AIServer Key；归属人未登记时，这个员工无法执行。/)
  // 打开已有员工的配置时不带着上一次的选择
  assert.match(form, /platform\.value = false\n/)
  assert.match(form, /const employeeType = showEmployeeType\.value \? \(platform\.value \? 'PLATFORM' : 'PRIVATE'\) : undefined/)
  assert.match(form, /\}, employeeType\)/)
})

test('身份创建后不能修改：配置页没有改类型的入口，也没有改回私有员工的确认', () => {
  const form = read('../src/views/agent/AgentConfigForm.vue')
  assert.doesNotMatch(form, /ElMessageBox|改回私有员工|其他用户将失去这个员工/)
  assert.match(form, /import \{ ElMessage \} from 'element-plus'/)
})

test('员工列表：平台数字员工带「平台」标签，有定时任务时提示执行名额全员共用', () => {
  const view = read('../src/views/agent/AgentWorkbenchView.vue')
  assert.match(view, /<el-tag v-if="row\.employeeType === 'PLATFORM'" size="small" type="warning" effect="plain">平台<\/el-tag>/)
  assert.match(view, /<p v-if="row\.employeeType === 'PLATFORM' && row\.scheduleEnabled" class="queue-hint">该数字员工对全员开放，所有人共用它的执行名额，同时进行的对话多了需要排队<\/p>/)
})

test('对话页：模型与推理强度谁都可以切换，有定时任务的平台数字员工提示执行名额全员共用', () => {
  const view = read('../src/views/agent/AgentChatView.vue')
  assert.match(view, /const canSelectModel = computed\(\(\) => canOperate\.value && isCliAgent\.value\)/)
  assert.doesNotMatch(view, /canSwitchModel/, '不再按归属人限制模型切换')
  assert.match(view,
    /const sharedQueue = computed\(\(\) => agent\.value\?\.employeeType === 'PLATFORM' && agent\.value\?\.scheduleEnabled === true\)/)
  assert.match(view, /<p v-if="sharedQueue" class="chat-hint" role="status">该数字员工对全员开放，所有人共用它的执行名额，同时进行的对话多了需要排队<\/p>/)
  // 提示所在的容器不能只在出错时才渲染
  assert.match(view, /<div v-if="convError \|\| convCreateError \|\| sharedQueue" class="chat-notices">/)
})

test('对话页：每轮实际使用的密钥来源随过程明细取回，切换会话时清空，在过程面板里显示', () => {
  const view = read('../src/views/agent/AgentChatView.vue')
  const messages = read('../src/views/agent/AgentChatMessages.vue')
  const panel = read('../src/views/agent/AgentChatActivityPanel.vue')
  const presentation = read('../src/views/agent/agentPresentation.ts')
  assert.match(view, /const processKeys = ref<Record<string, AgentRunAiKey \| null>>\(\{\}\)/)
  assert.match(view, /processKeys\.value\[runId\] = detail\.aiKey/)
  assert.match(view, /processes\.value = \{\}\s*processEvents\.value = \{\}\s*processKeys\.value = \{\}/)
  assert.match(view, /:events="processEvents" :events-loading="processLoading" :ai-keys="processKeys"/)
  assert.match(messages, /aiKeys\?: Record<string, AgentRunAiKey \| null>/)
  assert.match(messages, /:ai-key="message\.runId \? \(aiKeys\?\.\[message\.runId\] \?\? null\) : null"/)
  assert.match(panel, /aiKey\?: AgentRunAiKey \| null/)
  assert.match(panel, /本轮密钥：\{\{ aiKey\.label \}\}/)
  assert.match(presentation, /AI_KEY_RESOLVED: '确定本轮密钥'/)
})
