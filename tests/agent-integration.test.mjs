import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadTsModule } from './load-ts-module.mjs'

/**
 * REQ-f28567e3 一期前端：IM 接入的纯逻辑（agentIntegration.ts）与页面、路由的静态结构。
 * agentIntegration.ts、agentConversation.ts 只有类型导入，转译后直接加载，沿用 agent-organization.test.mjs 的做法。
 */
const read = relative => readFileSync(new URL(relative, import.meta.url), 'utf8')
const im = await loadTsModule(new URL('../src/views/agent/agentIntegration.ts', import.meta.url))
const { conversationSourceLabel, groupConversations } = await loadTsModule(new URL('../src/views/agent/agentConversation.ts', import.meta.url))

test('运行方式、绑定状态、任务状态与对应来源的文案覆盖全部取值，未知状态原样显示', () => {
  assert.deepEqual(im.imRunModeLabels, { SERVER: '服务器运行', LOCAL: '本机运行' })
  assert.deepEqual(im.imBindingStatusLabels, { ACTIVE: '正常', TOKEN_INVALID: '密钥失效', REMOVED: '已移除' })
  assert.deepEqual(im.imTaskStatusLabels, {
    RECEIVED: '已收到', ACCEPTED: '已接单', QUEUED: '处理中',
    COMPLETED: '已完成', FAILED: '运行失败', EXPIRED: '已过期',
    REPORTED: '已答复', REPORT_FAILED: '答复失败', REPORT_ABANDONED: '答复已放弃',
    REJECTED: '已拒绝', DUPLICATE: '重复任务',
  })
  assert.deepEqual(im.imIdentitySourceLabels, { CREATE: '新建分身', ADMIN: '管理员对应', AUTO: '自动对应' })
  assert.equal(im.imStatusLabel(im.imTaskStatusLabels, 'REPORTED'), '已答复')
  // 后端新增而前端还不认识的状态：原样显示编码，不显示成空
  assert.equal(im.imStatusLabel(im.imTaskStatusLabels, 'FUTURE_STATUS'), 'FUTURE_STATUS')
  assert.equal(im.imStatusLabel(im.imTaskStatusLabels, ''), '—')
  assert.equal(im.imStatusLabel(im.imTaskStatusLabels, null), '—')
})

test('标签颜色：任务在进行中为警示、已答复为成功、拒绝失败过期为危险；绑定正常为成功、密钥失效为危险', () => {
  for (const status of ['RECEIVED', 'ACCEPTED', 'QUEUED', 'COMPLETED']) assert.equal(im.imTaskTagType(status), 'warning', status)
  assert.equal(im.imTaskTagType('REPORTED'), 'success')
  for (const status of ['REJECTED', 'FAILED', 'EXPIRED', 'REPORT_FAILED', 'REPORT_ABANDONED']) assert.equal(im.imTaskTagType(status), 'danger', status)
  for (const status of ['DUPLICATE', 'FUTURE_STATUS', null, undefined]) assert.equal(im.imTaskTagType(status), 'info', String(status))
  assert.equal(im.imBindingTagType('ACTIVE'), 'success')
  assert.equal(im.imBindingTagType('TOKEN_INVALID'), 'danger')
  assert.equal(im.imBindingTagType('REMOVED'), 'info')
  assert.equal(im.imBindingTagType(null), 'info')
})

test('在线状态只有服务器运行才显示，本机运行的不显示在线与否', () => {
  assert.equal(im.imOnlineText('SERVER', true), '在线')
  assert.equal(im.imOnlineText('SERVER', false), '离线')
  assert.equal(im.imOnlineText('LOCAL', true), '—')
  assert.equal(im.imOnlineText(null, false), '—')
})

test('所在群、IM 用户、账号与任务发起人的展示文字', () => {
  assert.equal(im.imGroupsText([{ id: 'g1', name: '项目群' }, { id: 'g2', name: '需求群' }]), '项目群、需求群')
  assert.equal(im.imGroupsText([]), '')
  assert.equal(im.imGroupsText(null), '')
  assert.equal(im.imUserLabel('张三', 'zhangsan'), '张三')
  assert.equal(im.imUserLabel(null, 'zhangsan'), 'zhangsan')
  assert.equal(im.imUserLabel('  ', undefined), '—')
  assert.equal(im.imAccountLabel('张三', 'zhangsan'), '张三（zhangsan）')
  assert.equal(im.imAccountLabel('zhangsan', 'zhangsan'), 'zhangsan')
  assert.equal(im.imAccountLabel('', 'zhangsan'), 'zhangsan')
  assert.equal(im.imAccountLabel(undefined, null), '—')
  assert.equal(im.imRequesterText({ requesterUserName: 'zhangsan', requesterDisplayName: '张三' }), '张三')
  // 发起人没对应上 WorkHub 账号的任务
  assert.equal(im.imRequesterText({ requesterUserName: null, requesterDisplayName: null }), '未对应账号')
  assert.equal(im.imTaskFailureText({ failureCode: 'AGENT_FAILED', failureMessage: '模型调用失败' }), '模型调用失败')
  assert.equal(im.imTaskFailureText({ failureCode: 'AGENT_FAILED', failureMessage: null }), 'AGENT_FAILED')
  assert.equal(im.imTaskFailureText({ failureCode: null, failureMessage: '' }), '')
})

test('只有接口不存在（404）才算后端没升级，其余失败照常显示原因', () => {
  assert.equal(im.isImUnsupported({ response: { status: 404 } }), true)
  for (const error of [{ response: { status: 403 } }, { response: { status: 500 } }, new Error('Network Error'), null, undefined, '失败']) {
    assert.equal(im.isImUnsupported(error), false, String(error))
  }
})

test('手工绑定：接入地址与密钥都必填，地址须以 http(s) 开头，请求体去掉首尾空白', () => {
  assert.equal(im.validateManualBind('', ''), '请输入接入地址')
  assert.equal(im.validateManualBind('  ', 'secret'), '请输入接入地址')
  assert.equal(im.validateManualBind('10.10.117.251:11010/agent/v1', 'secret'), '接入地址须以 http:// 或 https:// 开头，且不含空格')
  assert.equal(im.validateManualBind('http://a b/agent/v1', 'secret'), '接入地址须以 http:// 或 https:// 开头，且不含空格')
  assert.equal(im.validateManualBind('http://10.10.117.251:11010/agent/v1', ''), '请输入接入密钥')
  assert.equal(im.validateManualBind('http://10.10.117.251:11010/agent/v1', '  '), '请输入接入密钥')
  assert.equal(im.validateManualBind(' http://10.10.117.251:11010/agent/v1 ', ' secret\n'), '')
  assert.equal(im.validateManualBind('https://im.example.com/agent/v1', 'secret'), '')
  assert.deepEqual(im.manualBindRequest(' http://10.10.117.251:11010/agent/v1\n', ' secret\n'), { gateway: 'http://10.10.117.251:11010/agent/v1', token: 'secret' })
})

test('手工绑定失败的提示不回显密钥：4xx 显示服务端原因，5xx 或原因里带着密钥时用兜底文案', () => {
  const token = 'sk-test-secret'
  assert.equal(im.manualBindFailure({ response: { status: 422, data: { message: '接入密钥无效' } } }, token, '兜底'), '接入密钥无效')
  assert.equal(im.manualBindFailure({ response: { status: 409, data: { message: '这个数字员工已经绑过' } } }, token, '兜底'), '这个数字员工已经绑过')
  assert.equal(im.manualBindFailure({ response: { status: 400, data: { message: '' } } }, token, '兜底'), '兜底')
  assert.equal(im.manualBindFailure({ response: { status: 400, data: { message: { code: 'X' } } } }, token, '兜底'), '兜底')
  assert.equal(im.manualBindFailure({ response: { status: 500, data: { message: '内部错误' } } }, token, '兜底'), '兜底')
  assert.equal(im.manualBindFailure({ response: { status: 502 } }, token, '兜底'), '兜底')
  // 服务端把请求内容原样回显了
  assert.equal(im.manualBindFailure({ response: { status: 400, data: { message: `密钥 ${token} 无效` } } }, token, '兜底'), '兜底')
  assert.equal(im.manualBindFailure(new Error('Network Error'), token, '兜底'), '兜底')
  assert.equal(im.manualBindFailure(null, token, '兜底'), '兜底')
})

test('绑定列表按关键字与状态筛选，关键字不分大小写', () => {
  const items = [
    { agentId: 'a1', agentName: '巡检助手', ownerUserName: 'shihao', ownerDisplayName: '石浩', imAgentName: '巡检分身', imAgentId: 'AG-1', status: 'ACTIVE' },
    { agentId: 'a2', agentName: 'Test 助手', ownerUserName: 'lisi', ownerDisplayName: '李四', imAgentName: 'abc', imAgentId: 'AG-2', status: 'TOKEN_INVALID' },
  ]
  const ids = (keyword, status) => im.filterImBindings(items, keyword, status).map(item => item.agentId)
  assert.deepEqual(ids('', ''), ['a1', 'a2'])
  assert.deepEqual(ids(' Shihao ', ''), ['a1'], '匹配归属人账号名')
  assert.deepEqual(ids('石浩', ''), ['a1'], '匹配归属人显示名')
  assert.deepEqual(ids('分身', ''), ['a1'], '匹配 IM 分身名')
  assert.deepEqual(ids('ag-2', ''), ['a2'], '匹配 IM 分身编号')
  assert.deepEqual(ids('test', ''), ['a2'], '匹配数字员工名')
  assert.deepEqual(ids('', 'ACTIVE'), ['a1'])
  assert.deepEqual(ids('石浩', 'TOKEN_INVALID'), [], '关键字与状态同时生效')
  assert.deepEqual(ids('不存在', ''), [])
})

test('手工绑定的员工选项把地址里指定的员工排在最前，它不在可见列表里时也包含它', () => {
  const agents = [{ id: 'a1' }, { id: 'a2' }]
  assert.deepEqual(im.manualBindAgents(agents, null), agents)
  assert.deepEqual(im.manualBindAgents(agents, { id: 'a2' }).map(item => item.id), ['a2', 'a1'])
  assert.deepEqual(im.manualBindAgents(agents, { id: 'a9' }).map(item => item.id), ['a9', 'a1', 'a2'])
  assert.deepEqual(im.manualBindAgents([], { id: 'a9' }).map(item => item.id), ['a9'])
})

test('IM 接入管理页：路由 /agents/im-admin 用 agent:im:manage，排在 agents/:agentId 之前', () => {
  const router = read('../src/router/index.ts')
  const employee = router.indexOf("path: 'agents/:agentId'")
  const at = router.indexOf("path: 'agents/im-admin'")
  assert.ok(employee > 0, '数字员工工位的路由还在')
  assert.ok(at > 0, '缺少路由 /agents/im-admin')
  assert.ok(at < employee, '/agents/im-admin 必须写在 agents/:agentId 之前，否则会被当成员工 ID')
  const route = router.slice(at, router.indexOf('},', at))
  assert.ok(route.includes("import('@/views/agent/AgentIntegrationAdminView.vue')"), '页面组件')
  assert.ok(route.includes("permission: 'agent:im:manage'"), '菜单权限码')
  assert.ok(route.includes("activeMenu: '/agents/im-admin'"), '高亮自己')
})

test('配置页的第四个分区渲染 AgentImBindingPanel：接口 404 时显示「暂不可用」，未绑定时显示引导文案', () => {
  const settings = read('../src/views/agent/AgentSettingsView.vue')
  assert.ok(settings.includes('<h3>IM 接入</h3>'), '分区标题')
  assert.ok(settings.indexOf('<h3>IM 接入</h3>') > settings.indexOf('<h3>组织关系</h3>'), '排在组织关系之后')
  assert.ok(settings.includes('<AgentImBindingPanel ref="imPanel" :agent-id="agentId" />'), '分区正文由面板渲染')
  const panel = read('../src/views/agent/AgentIntegrationBindingPanel.vue')
  assert.ok(panel.includes('isImUnsupported(cause)'), '按接口 404 判定后端没升级')
  assert.ok(panel.includes('暂不可用'), '后端没升级时显示暂不可用')
  assert.ok(panel.includes('由员工在 IM 新建分身后自动接入。'), '未绑定时的引导文案')
  for (const label of ['IM 分身', '在线状态', '最后心跳', '所在群', '运行方式', '最近任务', '开放到 IM']) {
    assert.ok(panel.includes(label), `面板缺少「${label}」`)
  }
})

test('管理页与对话页：权限按 agent:im:manage 控制，密钥输入提交后清空且不回显，IM 来源标「IM 群聊」', () => {
  const admin = read('../src/views/agent/AgentIntegrationAdminView.vue')
  assert.ok(admin.includes("auth.hasPermission('agent:im:manage')"), '页面内按 agent:im:manage 控制')
  assert.ok(admin.includes('v-model="manualToken" type="password"'), '密钥输入框是密码框')
  assert.equal(admin.includes('show-password'), false, '密钥输入框不提供显示明文')
  assert.equal(/\{\{[^}]*manualToken/.test(admin), false, '页面上不渲染密钥')
  assert.ok(admin.includes("manualToken.value = ''"), '提交后清空密钥')
  assert.ok(admin.includes('manualBindFailure(cause'), '失败提示经过不回显密钥的处理')
  for (const label of ['绑定', '账号对应', '待对应的 IM 用户', '已对应', '手工绑定', '接入地址', '接入密钥']) {
    assert.ok(admin.includes(label), `管理页缺少「${label}」`)
  }
  assert.equal(conversationSourceLabel('IM_TASK'), 'IM 群聊')
  // IM 群聊是系统发起的会话，在会话列表里归入「系统会话」
  const item = { id: 'c-im', agentId: 'a-1', title: '群聊', source: 'IM_TASK', version: 1, createdAt: '', updatedAt: '', lastSummary: null, running: false, runId: null }
  assert.deepEqual(groupConversations([item]).map(group => [group.key, group.items.map(entry => entry.source)]), [['SYSTEM', ['IM_TASK']]])
})
