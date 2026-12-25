import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

/** 纯逻辑模块（只有类型导入）转译后直接加载，沿用 agent-report.test.mjs 的做法，不依赖测试框架。 */
async function loadModule(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
}

const conversation = await loadModule('../src/views/agent/agentConversation.ts')
const { nextRemoteCheck, reviewChoices } = await loadModule('../src/views/agent/collaborationActions.ts')

test('仅活动订阅显示下次核对时间，终态和人工处理不显示旧时间', () => {
  const next_at = '2026-12-16T01:00:00Z'
  assert.equal(nextRemoteCheck({ watch_status: 'ACTIVE', next_at }), next_at)
  for (const watch_status of ['DONE', 'MANUAL', undefined]) {
    assert.equal(nextRemoteCheck({ watch_status, next_at }), undefined)
  }
})

test('人工裁决不接受缺失、失效或上轮的核查报告', () => {
  const item = { kind:'REMOTE_CHECK', activeArtifactId:'v2', reviewState:'PENDING', attemptState:'SUCCEEDED' }
  const report = { id:'v2', gaps:[] }
  const none = { accept:false, return:false }
  assert.deepEqual(reviewChoices(item), none)
  assert.deepEqual(reviewChoices(item, { ...report, id:'v1' }), none)
  assert.deepEqual(reviewChoices({ ...item, attemptState:'CANCELED' }, report), none)
  assert.deepEqual(reviewChoices({ ...item, reviewState:'RETURNED' }, report), none)
  assert.deepEqual(reviewChoices(item, { ...report, gaps:['A'] }), { accept:false, return:true })
  assert.deepEqual(reviewChoices(item, report), { accept:true, return:true })
  assert.equal(reviewChoices({ ...item, kind:'TEST_CHECK', reviewState:'ESCALATED' }, report).accept, true)
})

test('工单协作名称按契约区分研发、测试、上线后核查、巡检及未知阶段', () => {
  const label = conversation.ticketCollaborationLabel
  assert.equal(label('TICKET_DEV', 'DEV_REVIEW'), '研发交付')
  assert.equal(label('TICKET_ACCEPT', 'TEST_CHECK'), '测试核查')
  assert.equal(label('TICKET_VERIFY', 'TEST_CHECK'), '上线后核查')
  assert.equal(label(null, 'SCHEDULED_INSPECTION'), '巡检')
  assert.equal(label(undefined, 'SPECIAL_INSPECTION'), '巡检')
  assert.equal(label(undefined, 'TEST_CHECK'), '阶段待核对')
  assert.equal(label('FUTURE', 'SPECIAL_INSPECTION'), '阶段待核对')
  assert.equal(label('constructor', 'TEST_CHECK'), '阶段待核对')
  assert.equal(conversation.conversationSourceLabel('COLLAB'), '协作')
})
const { layoutViewKey } = await loadModule('../src/layouts/layoutViewKey.ts')

const message = (ordinal, role, extra = {}) => ({
  id: `m-${ordinal}`, conversationId: 'c-1', agentId: 'a-1', ordinal, role, content: `${role}-${ordinal}`,
  runId: null, status: null, retryAllowed: false, reportAvailable: false, errorMessage: null,
  deliverables: [], createdAt: '2026-12-08 10:00:00', ...extra,
})

// 后端 AgentConversationDetailResponse 的真实形状：会话字段平铺（含来源），messages 按 ordinal 倒序分页。
const detail = {
  id: 'c-1', agentId: 'a-1', title: '系统预警核对', source: 'SCHEDULE', version: 3,
  nativeSessionId: 'sess-1', cliType: 'ZCODE', createdBy: 'owner',
  model: 'new-provider/glm-5.4', reasoningLevel: 'high',
  createdAt: '2026-12-08 10:00:00', updatedAt: '2026-12-08 10:05:00',
  messages: {
    items: [
      message(4, 'ASSISTANT', { status: 'COMPLETED', runId: 'r-4', reportAvailable: true }),
      message(3, 'USER'),
      message(2, 'ASSISTANT', { status: 'STOPPED', retryAllowed: true }),
      message(1, 'USER'),
    ],
    hasMore: true,
  },
}

test('会话详情按后端契约解析：消息由倒序转正序，会话信息保留来源、版本号与模型覆盖', () => {
  const ascending = conversation.ascendingMessages(detail)
  assert.deepEqual(ascending.map(item => item.ordinal), [1, 2, 3, 4])
  assert.equal(detail.messages.items[0].ordinal, 4, '不得改动接口返回的原始数组')
  // 提交过正式报告的轮次在消息上带标记（前端据此取报告并渲染卡片）
  assert.deepEqual(ascending.filter(item => item.reportAvailable).map(item => item.runId), ['r-4'])
  assert.deepEqual(conversation.conversationOf(detail), {
    id: 'c-1', agentId: 'a-1', title: '系统预警核对', source: 'SCHEDULE', version: 3,
    createdAt: '2026-12-08 10:00:00', updatedAt: '2026-12-08 10:05:00',
    model: 'new-provider/glm-5.4', reasoningLevel: 'high',
  })
  const item = conversation.conversationListItem(detail)
  assert.equal(item.source, 'SCHEDULE')
  assert.equal(item.version, 3)
  assert.equal(item.running, false)
  assert.equal(item.runId, null)
  assert.equal(item.lastSummary, null)
})

test('会话来源文案：系统发起的会话标出来源，人工对话与缺失来源都按对话处理', () => {
  assert.equal(conversation.conversationSourceLabel('SCHEDULE'), '定时')
  assert.equal(conversation.conversationSourceLabel('INTAKE_DEV'), '需求开发')
  assert.equal(conversation.conversationSourceLabel('ISSUE_FIX'), '问题修复')
  // REQ-8537152e：平台把信号事件攒批派给巡检员工的值班会话、工单待上线与已上线后的复查
  assert.equal(conversation.conversationSourceLabel('SIGNAL'), '信号核实')
  assert.equal(conversation.conversationSourceLabel('TICKET_RECHECK'), '工单复查')
  assert.equal(conversation.conversationSourceLabel('ORG_TASK'), '上级派发')
  // REQ-f28567e3：会话成员在接入平台里 @ 数字员工的分身
  assert.equal(conversation.conversationSourceLabel('AGENT_TASK'), '平台任务')
  assert.equal(conversation.ticketCollaborationLabel('TICKET_RECHECK', 'AGENT_PATROL'), '阶段待核对', '工单复查不是工单流转的交接阶段')
  assert.equal(conversation.ticketCollaborationLabel('TICKET_VERIFY', 'AGENT_PATROL'), '上线后核查')
  assert.equal(conversation.conversationSourceLabel('USER'), '对话')
  assert.equal(conversation.conversationSourceLabel(null), '对话')
  assert.equal(conversation.conversationSourceLabel(undefined), '对话')
})

test('员工消息状态词表与后端一致：REPLYING 进行中，STOPPED/INTERRUPTED 有对应文案', () => {
  for (const status of ['QUEUED', 'RUNNING', 'CANCELLING', 'REPLYING']) assert.equal(conversation.isReplyingStatus(status), true, status)
  for (const status of ['COMPLETED', 'FAILED', 'CANCELLED', 'STOPPED', 'INTERRUPTED', 'WAITING_RESOURCE', '', null, undefined]) {
    assert.equal(conversation.isReplyingStatus(status), false, String(status))
  }
  assert.equal(conversation.messageStatusLabel('REPLYING'), '回复中')
  assert.equal(conversation.messageStatusLabel('STOPPED'), '已停止')
  assert.equal(conversation.messageStatusLabel('INTERRUPTED'), '已中断，待处理')
  assert.equal(conversation.messageStatusLabel('COMPLETED'), '完成')
  assert.equal(conversation.messageStatusLabel('UNKNOWN'), '已中断，待处理')
})

test('已中断只看既非回复中也非正常终态的消息', () => {
  assert.equal(conversation.isInterruptedStatus('INTERRUPTED'), true)
  assert.equal(conversation.isInterruptedStatus('WAITING_RESOURCE'), true)
  assert.equal(conversation.isInterruptedStatus('REPLYING'), false)
  assert.equal(conversation.isInterruptedStatus('COMPLETED'), false)
  assert.equal(conversation.isInterruptedStatus('STOPPED'), false)
  assert.equal(conversation.isInterruptedStatus(''), false)
})

const conversationItem = (id, source, extra = {}) => ({
  id, agentId: 'a-1', title: `会话 ${id}`, source, version: 1, createdAt: '2026-12-11 01:00:00', updatedAt: '2026-12-11 01:05:00',
  lastSummary: null, running: false, runId: null, ...extra,
})

test('会话列表分组：人工对话在前、系统会话在后，各组保持传入顺序，空组不返回', () => {
  const mixed = [conversationItem('u2', 'USER'), conversationItem('s1', 'SCHEDULE'), conversationItem('u1', 'USER'), conversationItem('s3', 'ISSUE_FIX'), conversationItem('s2', 'INTAKE_DEV')]
  const groups = conversation.groupConversations(mixed)
  assert.deepEqual(groups.map(group => [group.key, group.label, group.items.map(item => item.id)]), [
    ['USER', '对话', ['u2', 'u1']],
    ['SYSTEM', '系统会话', ['s1', 's3', 's2']],
  ])
  assert.deepEqual(conversation.groupConversations([conversationItem('u1', 'USER')]).map(group => group.key), ['USER'])
  assert.deepEqual(conversation.groupConversations([conversationItem('s1', 'SCHEDULE')]).map(group => [group.key, group.label]), [['SYSTEM', '系统会话']])
  assert.deepEqual(conversation.groupConversations([]), [])
})

test('会话相对时间：按 UTC 解析不带时区的后端时间，边界为 1 分钟、1 小时、24 小时', () => {
  const now = Date.UTC(2026, 11, 11, 0, 0, 0)
  const label = utc => conversation.relativeTime(utc, now)
  assert.equal(label('2026-12-11 00:00:30'), '刚刚')
  assert.equal(label('2026-12-11 00:00:00'), '刚刚')
  assert.equal(label('2026-12-10 23:59:00'), '1 分')
  assert.equal(label('2026-12-10 23:00:01'), '59 分')
  assert.equal(label('2026-12-10 23:00:00'), '1 小时')
  assert.equal(label('2026-12-10 01:00:00'), '23 小时')
  // 带偏移的时间原样解析；比当前还晚的时间（时钟偏差）按刚刚显示
  assert.equal(conversation.relativeTime('2026-12-11T00:00:20Z', now), '刚刚')
  assert.equal(conversation.relativeTime('2026-12-11T00:01:00Z', now), '刚刚')
  assert.equal(conversation.relativeTime('', now), '')
  assert.equal(conversation.relativeTime(null, now), '')
  assert.equal(conversation.relativeTime(undefined, now), '')
  assert.equal(conversation.relativeTime('不是时间', now), '')
})

test('会话相对时间：满 24 小时后按日历日显示昨天、当年与跨年日期', () => {
  // 两个时间都取正午（UTC），在东十二区到西十二区里落在同一个日历日，断言不依赖本机时区
  const now = Date.UTC(2026, 11, 11, 12, 0, 0)
  assert.match(conversation.relativeTime('2026-12-10 12:00:00', now), /^昨天 \d{2}:\d{2}$/)
  assert.equal(conversation.relativeTime('2026-12-09 12:00:00', now), '12-09')
  assert.equal(conversation.relativeTime('2026-06-01 12:00:00', now), '06-01')
  assert.equal(conversation.relativeTime('2025-12-25 12:00:00', now), '2025-12-25')
})

test('输入框的模型名与推理强度：会话覆盖优先于员工配置与接入默认，档位切换自动校正', () => {
  const providers = [
    { id: 1, code: 'a', name: '接入 A', channelType: 'CLI', defaultModel: 'glm-4.6', defaultReasoningLevel: 'medium', enabled: true },
    { id: 2, code: 'b', name: '接入 B', channelType: 'CLI', defaultModel: '  ', enabled: true },
  ]
  assert.equal(conversation.chatModelLabel({ providerConfigId: 1, model: 'glm-5.4' }, providers, 'new-provider/glm-5.3'), 'new-provider/glm-5.3')
  assert.equal(conversation.chatModelLabel({ providerConfigId: 1, model: 'glm-5.4' }, providers, '  '), 'glm-5.4')
  assert.equal(conversation.chatModelLabel({ providerConfigId: 1, model: '  glm-5.4  ' }, providers), 'glm-5.4')
  assert.equal(conversation.chatModelLabel({ providerConfigId: 1, model: null }, providers), 'glm-4.6')
  assert.equal(conversation.chatModelLabel({ providerConfigId: 2, model: null }, providers), '默认模型')
  assert.equal(conversation.chatModelLabel({ providerConfigId: 9, model: null }, providers), '默认模型')

  assert.equal(conversation.shortModelName('new-provider/glm-5.4'), 'glm-5.4')
  assert.equal(conversation.shortModelName('glm-5.4'), 'glm-5.4')
  assert.equal(conversation.shortModelName(''), '默认模型')

  assert.equal(conversation.reasoningEffortLabel('low'), '低')
  assert.equal(conversation.reasoningEffortLabel('medium'), '中')
  assert.equal(conversation.reasoningEffortLabel('high'), '高')
  assert.equal(conversation.reasoningEffortLabel('xhigh'), '极高')
  assert.equal(conversation.reasoningEffortLabel('disabled'), '关闭')
  assert.equal(conversation.reasoningEffortLabel('custom'), 'custom')
  assert.equal(conversation.reasoningEffortLabel('  '), '')

  const option = {
    defaultReasoningEffort: 'medium',
    supportedReasoningEfforts: [{ value: 'low', label: '低' }, { value: 'medium', label: '中' }],
  }
  assert.equal(conversation.reconcileReasoningEffort(option, 'low'), 'low')
  assert.equal(conversation.reconcileReasoningEffort(option, 'xhigh'), 'medium')
  assert.equal(conversation.reconcileReasoningEffort({ defaultReasoningEffort: null, supportedReasoningEfforts: [{ value: 'enabled', label: '开启' }] }, 'high'), 'enabled')
})

test('多轮排队消息识别：首条进行中消息用于流式跟踪，其余进行中消息作为排队列表', () => {
  const stream = [
    message(1, 'USER'),
    message(2, 'ASSISTANT', { status: 'COMPLETED', runId: 'r-1' }),
    message(3, 'USER'),
    message(4, 'ASSISTANT', { status: 'REPLYING', runId: 'r-2' }),
    message(5, 'USER'),
    message(6, 'ASSISTANT', { status: 'REPLYING', runId: 'r-3' }),
    message(7, 'USER'),
    message(8, 'ASSISTANT', { status: 'QUEUED', runId: 'r-4' }),
  ]
  const first = conversation.firstReplyingMessage(stream)
  assert.equal(first?.id, 'm-4')
  assert.deepEqual(conversation.queuedAssistantMessages(stream, first.id).map(item => item.id), ['m-6', 'm-8'])
  assert.equal(conversation.firstReplyingMessage(stream.slice(0, 2)), null)
})

test('思维链折叠标题文案：思考中与已结束按毫秒数格式化，无耗时显示思考过程', () => {
  assert.equal(conversation.thinkingDurationLabel(0, true), '思考中…')
  assert.equal(conversation.thinkingDurationLabel(800, true), '思考中…')
  assert.equal(conversation.thinkingDurationLabel(4200, true), '思考中 · 4 秒')
  assert.equal(conversation.thinkingDurationLabel(75000, true), '思考中 · 1 分 15 秒')
  assert.equal(conversation.thinkingDurationLabel(0, false), '思考过程')
  assert.equal(conversation.thinkingDurationLabel(null, false), '思考过程')
  assert.equal(conversation.thinkingDurationLabel(300, false), '思考 持续了 1 秒')
  assert.equal(conversation.thinkingDurationLabel(6400, false), '思考 持续了 6 秒')
  assert.equal(conversation.thinkingDurationLabel(60000, false), '思考 持续了 1 分')
  assert.equal(conversation.thinkingDurationLabel(125000, false), '思考 持续了 2 分 5 秒')
})

test('KeepAlive 缓存键区分同一菜单下的不同页面组件，其余页面与菜单路径一致', () => {
  const layout = { path: '/' }
  const listKey = layoutViewKey([layout, { path: '/agents' }], '/agents')
  const workspaceKey = layoutViewKey([layout, { path: '/agents/:agentId' }, { path: '/agents/:agentId/conversations/:conversationId?' }], '/agents')
  assert.equal(listKey, '/agents')
  assert.equal(workspaceKey, '/agents/:agentId')
  assert.notEqual(listKey, workspaceKey)
  assert.equal(layoutViewKey([layout, { path: '/dashboard' }], '/dashboard'), '/dashboard')
  assert.equal(layoutViewKey([layout, { path: '/demands/list' }], '/demands/list'), '/demands/list')
  assert.equal(layoutViewKey([], '/fallback'), '/fallback')
})
