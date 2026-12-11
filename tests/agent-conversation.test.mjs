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

test('会话详情按后端契约解析：消息由倒序转正序，会话信息保留来源与版本号', () => {
  const ascending = conversation.ascendingMessages(detail)
  assert.deepEqual(ascending.map(item => item.ordinal), [1, 2, 3, 4])
  assert.equal(detail.messages.items[0].ordinal, 4, '不得改动接口返回的原始数组')
  // 提交过正式报告的轮次在消息上带标记（前端据此取报告并渲染卡片）
  assert.deepEqual(ascending.filter(item => item.reportAvailable).map(item => item.runId), ['r-4'])
  assert.deepEqual(conversation.conversationOf(detail), {
    id: 'c-1', agentId: 'a-1', title: '系统预警核对', source: 'SCHEDULE', version: 3,
    createdAt: '2026-12-08 10:00:00', updatedAt: '2026-12-08 10:05:00',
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
