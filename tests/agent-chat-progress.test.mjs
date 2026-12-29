import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

function moduleUrl(name, replaces = {}) {
  let code = readFileSync(new URL('../src/views/agent/' + name + '.ts', import.meta.url), 'utf8')
  for (const [from, to] of Object.entries(replaces)) code = code.replaceAll(from, to)
  const { outputText } = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } })
  return 'data:text/javascript;base64,' + Buffer.from(outputText).toString('base64')
}
const url = moduleUrl('agentProcess')
const p = await import(url)
const { watchAgentTurn } = await import(moduleUrl('agentTurnStream', { './agentProcess': url }))
const { queuedAssistantMessages, firstReplyingMessage, mergeConversationTail } = await import(moduleUrl('agentConversation'))
const { subscribeAgentConversationStream } = await import(moduleUrl('../../api/agent', {
  "import http from './http'": 'const http = {}',
  "import { useAuthStore } from '@/stores/auth'": "const useAuthStore = () => ({ token: 'test-only' })",
  'import.meta.env.VITE_API_BASE_URL': "'/api'",
}))
const binding = { runId: 'r1', messageId: 'm1' }
function step(stepId, seq, status = 'RUNNING', order = seq) {
  return { ...binding, seq, stepId, order, kind: 'TOOL', source: 'WORKHUB_MCP', status, label: '检索业务日志', tool: 'search_business_logs' }
}
const begin = () => p.newProcess(binding.runId, binding.messageId)

async function receive(t, frames) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options])
    const body = new ReadableStream({
      start(controller) {
        let data = ': ping\r\n\r\n'
        for (const [event, payload] of frames) data += 'event: ' + event + '\r\ndata: ' + JSON.stringify(payload) + '\r\n\r\n'
        // 强制中文、CRLF 和事件边界跨网络分片。
        for (const byte of new TextEncoder().encode(data)) controller.enqueue(Uint8Array.of(byte))
        controller.close()
      },
    })
    return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
  })
  const events = []
  await new Promise((resolve, reject) => {
    subscribeAgentConversationStream('a/b', 'c d', { runId: 'r1', after: 7, processVersion: 2 }, {
      onEvent(event) { events.push(event) }, onDone: resolve, onFailure: reject,
    })
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], '/api/agents/a%2Fb/conversations/c%20d/stream?runId=r1&processVersion=2&after=7')
  assert.equal(calls[0][1].headers.Authorization, 'Bearer test-only')
  return events
}

test('真实 SSE 解析器按字节接收中文进展、心跳和最终游标，收尾后忽略迟到正文', async t => {
  const result = { ...step('t1', 9, 'SUCCEEDED', 8), resultSummary: '返回 3 条记录' }
  const events = await receive(t, [
    ['snapshot', { ...binding, processVersion: 2, through: 9 }],
    ['phase', { ...binding, label: '正在检索' }], ['step', result],
    ['heartbeat', { runId: 'r1', through: 9 }], ['delta', { ...binding, text: '已查到结果' }],
    ['done', { ...binding, status: 'COMPLETED', through: 9 }], ['delta', { ...binding, text: '过期' }],
  ])
  assert.deepEqual(events.map(item => item.type), ['snapshot', 'phase', 'step', 'heartbeat', 'delta', 'done'])
  assert.deepEqual(events[2].step, result)
  assert.equal(events[4].text, '已查到结果')
  assert.equal(events[5].through, 9)
})

test('旧版 SSE 的嵌套 activity 和扁平 activity 都保留活动名称与说明', async t => {
  const activity = { kind: 'TOOL', label: '检索代码', detail: '找到 4 处匹配' }
  const events = await receive(t, [['snapshot', { messageId: 'm1' }],
    ['activity', { messageId: 'm1', activity }], ['activity', { messageId: 'm1', ...activity }],
    ['done', { messageId: 'm1', status: 'COMPLETED' }]])
  assert.deepEqual(events[1].activity, activity)
  assert.deepEqual(events[2].activity, activity)
})

test('刷新尾页时保留已经翻阅的历史和请求期间刚入队的追问，接续最早的待回复消息', () => {
  const messages = [1, 2, 3, 4, 5, 6].map(ordinal => ({
    id: 'm' + ordinal, ordinal, role: ordinal % 2 === 0 ? 'ASSISTANT' : 'USER',
    status: ordinal < 4 ? 'COMPLETED' : 'REPLYING',
  }))
  const page = { messages: { hasMore: true, items: [{ ...messages[3], status: 'COMPLETED' }, messages[2]] } }
  const merged = mergeConversationTail(messages, false, page)
  assert.deepEqual(merged.items.map(row => row.ordinal), [1, 2, 3, 4, 5, 6])
  assert.equal(merged.hasMore, false)
  assert.equal(firstReplyingMessage(merged.items).id, 'm6')
  assert.equal(mergeConversationTail([], false, page).hasMore, true)
})

test('同名并行、先返回的第二次调用、迟到和重复版本只更新各自一行', () => {
  const state = begin()
  const summary = { ...step('s', 5, 'SUCCEEDED'), kind: 'SUMMARY', source: 'MODEL', label: '核对查询范围' }
  for (const event of [summary, step('a', 8), step('b', 10), step('b', 12, 'SUCCEEDED', 10),
    step('a', 16, 'FAILED', 8), step('a', 8), step('b', 12, 'SUCCEEDED', 10), step('a', 17, 'RUNNING', 8)]) {
    p.mergeStep(state, event)
  }
  const rows = p.orderedSteps(state, true)
  assert.deepEqual(rows.map(item => [item.stepId, item.status]), [['s', 'SUCCEEDED'], ['a', 'FAILED'], ['b', 'SUCCEEDED']])
  assert.equal(p.countCalls(rows), 2)
  assert.equal(rows.filter(p.issue).length, 1)
  assert.equal(state.after, 17)
  assert.equal(p.mergeStep(state, { ...step('old', 33), runId: 'old' }), false)
  assert.equal(p.mergeStep(state, { ...step('old', 34), messageId: 'another' }), false)
  assert.equal(state.after, 17)
})

test('长链保留进行中与异常，结束后缺少回执只显示未确认，排队和拒绝不计次', () => {
  const state = begin()
  for (const row of [step('a', 1), step('b', 2, 'DENIED'), step('c', 3, 'QUEUED'), { ...step('d', 4), kind: 'PHASE' },
    ...Array.from({ length: 200 }, (_, i) => step('s' + i, 5 + i, 'SUCCEEDED'))]) p.mergeStep(state, row)
  const live = p.orderedSteps(state, true)
  assert.equal(p.countCalls(live), 201)
  assert.equal(p.recentSteps(live).length, 8)
  assert.equal(p.recentSteps(live, 5, new Set(['s0'])).length, 9)
  assert.equal(p.orderedSteps(state, false)[0].status, 'UNKNOWN')
  assert.equal(p.orderedSteps(state, true)[0].status, 'RUNNING')
})

test('完成自动折叠，异常保持展开，手动折叠或展开优先于后续状态', () => {
  assert.equal(p.defaultExpanded(null, true, false), true)
  assert.equal(p.defaultExpanded(null, false, false), false)
  assert.equal(p.defaultExpanded(null, false, true), true)
  assert.equal(p.defaultExpanded(false, true, true), false)
  assert.equal(p.defaultExpanded(true, false, false), true)
})

test('分页固定上界，允许跳号，页内不完整有标记，连接恢复时不覆盖新结果', async () => {
  const state = begin()
  const argumentsSeen = []
  await p.catchUp(state, async (after, through) => {
    argumentsSeen.push([after, through])
    if (!after) return { ...binding, through: 18, nextAfter: 8, hasMore: true, steps: [step('a', 8)], incomplete: true, elapsedMillis: 15 }
    p.mergeStep(state, step('a', 23, 'SUCCEEDED', 8))
    return { ...binding, through: 18, nextAfter: 18, hasMore: false, steps: [step('b', 12), step('a', 17, 'RUNNING', 8)], elapsedMillis: 22 }
  }, () => true)
  assert.deepEqual(argumentsSeen, [[0, undefined], [8, 18]])
  assert.equal(state.after, 23)
  assert.equal(state.incomplete, true)
  assert.equal(state.rows.get('a').status, 'SUCCEEDED')
  assert.equal(state.rows.size, 2)
  await assert.rejects(p.catchUp(state, async () => ({ ...binding, through: 30, nextAfter: 23, hasMore: true, steps: [] }), () => true))
})

test('会话切换后忽略旧分页，错配的消息不能推进游标', async () => {
  let current = true
  const state = begin()
  const page = { ...binding, through: 6, nextAfter: 6, hasMore: false, steps: [step('a', 4)] }
  await p.catchUp(state, async () => { current = false; return page }, () => current)
  assert.equal(state.after, 0)
  await assert.rejects(p.catchUp(state, async () => ({ ...page, messageId: 'm2' }), () => true))
  assert.equal(state.rows.size, 0)
})

function fixture(t) {
  const timers = new Map()
  let counter = 0
  const add = (fn, ms) => { timers.set(++counter, { fn, ms }); return counter }
  const cancel = id => timers.delete(id)
  globalThis.window = { setTimeout: add, setInterval: add, clearInterval: cancel, clearTimeout: cancel }
  t.after(() => { delete globalThis.window })
  const events = []
  const listeners = []
  const turn = watchAgentTurn({
    ...binding,
    connect(listener) { listeners.push(listener); return { close() {} } },
    apply(event) { events.push(event.type) },
    async onDone(through) { events.push('done-' + through) },
    async poll(current) { await Promise.resolve(); if (current()) events.push('poll') },
    onDenied() { events.push('denied') },
    reset() { events.push('reset') },
  })
  const fire = ms => {
    const entry = [...timers.entries()].find(([, item]) => item.ms === ms)
    assert.ok(entry)
    timers.delete(entry[0])
    entry[1].fn()
  }
  return { turn, events, listeners, timers, fire }
}

const snapshot = { ...binding, type: 'snapshot', processVersion: 2, through: 20 }
test('断流后补查并重连，恢复后旧帧、旧 done 和迟到的轮询响应无效', async t => {
  const { listeners, events, timers, turn, fire } = fixture(t)
  listeners[0].onEvent(snapshot)
  listeners[0].onFailure(new Error('offline'))
  fire(1000)
  listeners[1].onEvent(snapshot)
  listeners[0].onEvent({ ...binding, type: 'delta' })
  listeners[0].onDone()
  await Promise.resolve()
  listeners[1].onEvent({ type: 'step', step: step('a', 8) })
  listeners[1].onEvent({ ...binding, type: 'done', through: 12 })
  listeners[1].onDone()
  assert.deepEqual(events, ['snapshot', 'snapshot', 'step', 'done', 'done-12'])
  assert.equal(timers.size, 0)
  turn.close()
})

test('心跳刷新看门狗，越界游标重建，授权失效后不再轮询或重连', async t => {
  const { listeners, events, timers, fire } = fixture(t)
  listeners[0].onEvent(snapshot)
  listeners[0].onEvent({ type: 'heartbeat', runId: 'r1', through: 18 })
  fire(19000)
  await Promise.resolve()
  fire(1000)
  listeners[1].onFailure({ status: 400 })
  fire(2000)
  listeners[2].onFailure({ response: { status: 403 } })
  assert.deepEqual(events, ['snapshot', 'heartbeat', 'poll', 'reset', 'denied'])
  assert.equal(timers.size, 0)
})

test('旧服务沿用原事件，切换和重发后迟到回调失效，队列按最早一轮接续', t => {
  const { turn, events, listeners, timers } = fixture(t)
  listeners[0].onEvent({ messageId: 'm1', type: 'snapshot' })
  listeners[0].onEvent({ messageId: 'm1', type: 'activity' })
  listeners[0].onEvent({ type: 'step', step: step('a', 2) })
  turn.close()
  listeners[0].onDone()
  listeners[0].onFailure({ status: 401 })
  assert.equal(timers.size, 0)
  assert.deepEqual(events, ['snapshot', 'activity'])
  const messages = ['m1', 'm2', 'm3'].map(id => ({ id, role: 'ASSISTANT', status: 'REPLYING' }))
  assert.equal(queuedAssistantMessages(messages, 'm1').length, 2)
  messages[0].status = 'STOPPED'
  assert.equal(firstReplyingMessage(messages).id, 'm2')
})

test('执行器回执先于模型接收，旧回执不会让界面回退', () => {
  const update = status => ({ inputs: [{ id: 'i', ordinal: 1, status }] })
  const current = p.mergeFeedback(update('SENDING'), update('ACCEPTED'))
  assert.equal(p.inputLabel(current.inputs[0].status, true), '执行器已收到，等待当前工具返回')
  assert.equal(p.inputLabel(current.inputs[0].status), '执行器已收到，等待交给模型')
  assert.equal(p.mergeFeedback(current, update('RECEIVED')).inputs[0].status, 'ACCEPTED')
  assert.equal(p.mergeFeedback(current, update('UNCONFIRMED')).inputs[0].status, 'UNCONFIRMED')
  assert.equal(p.mergeFeedback(update('DELIVERED'), current).inputs[0].status, 'DELIVERED')
})

test('补充与原步骤按发生顺序显示，迟到发送回执不能降级已送达或清除受阻结果', () => {
  const input = { id: 'i', runId: 'r1', ordinal: 1, content: '改查三', status: 'DELIVERED', createdAt: '2026-12-29T10:00:01' }
  const merged = p.mergeFeedback({ inputs: [input], outcome: 'BLOCKED', notice: '停止' },
    { inputs: [{ ...input, status: 'RECEIVED' }] })
  assert.equal(merged.outcome, 'BLOCKED')
  assert.equal(merged.inputs.length, 1)
  assert.equal(p.inputLabel(merged.inputs[0].status), '本轮已接收')
  const rows = p.timeline([{ ...step('a', 1), startedAt: '2026-12-29T10:00:00Z' },
    { ...step('b', 2), startedAt: '2026-12-29T10:00:02Z' }], merged.inputs)
  assert.deepEqual(rows.map(row => row.key), ['a', 'input-i', 'b'])
})

test('补充回执与受阻结果可以跨 SSE 分片恢复，不接受其他会话的输入', async t => {
  const frames = [
    ['snapshot', { ...binding, processVersion: 2, through: 9 }],
    ['feedback', { ...binding, feedback: { outcome: 'BLOCKED', inputs: [{ id: 'i', runId: 'r1', status: 'UNCONFIRMED' }] } }],
    ['done', { ...binding, status: 'FAILED', through: 9 }],
  ]
  const events = await receive(t, frames)
  assert.equal(events[1].feedback.outcome, 'BLOCKED')
  assert.equal(events[1].feedback.inputs[0].status, 'UNCONFIRMED')
})

test('拒绝补充回执里的跨轮输入', async t => {
  await assert.rejects(receive(t, [
    ['snapshot', { ...binding, processVersion: 2, through: 9 }],
    ['feedback', { ...binding, feedback: { inputs: [{ runId: 'another' }] } }],
  ]), /补充消息与轮次不匹配/)
})
