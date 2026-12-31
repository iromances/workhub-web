import assert from 'node:assert/strict'
import test from 'node:test'
import { ref } from 'vue'

import { useMcpSession } from '../src/stores/mcpSession.ts'
import { buildMcpInstallInstruction, TOKEN_PLACEHOLDER } from '../src/views/system/mcpInstallInstruction.ts'
import { creationBlockedReason, preferredClientTier } from '../src/views/system/mcpPersonalToken.ts'

const context = {
  externalMcpEnabled: true,
  patEnabled: true,
  hasTokens: true,
  clientTiers: ['EXTERNAL_CLOUD_AI', 'INTERNAL_CLIENT'],
  mcpEndpoint: 'https://workhub.example.com/api/mcp/runtime',
}

test('MCP 令牌首选已授权的内网等级，不给仅云端或无授权用户补等级', () => {
  assert.equal(preferredClientTier(context.clientTiers), 'INTERNAL_CLIENT')
  assert.equal(preferredClientTier(['EXTERNAL_CLOUD_AI']), 'EXTERNAL_CLOUD_AI')
  assert.equal(preferredClientTier([]), '')
})

test('创建只需要双开关：没有客户端授权也允许创建，使用时由服务端提示（2026-12-26 用户结论）', () => {
  assert.equal(creationBlockedReason(context), '')
  assert.equal(creationBlockedReason({ ...context, hasTokens: false }), '')
  assert.match(creationBlockedReason({ ...context, externalMcpEnabled: false }), /外部 MCP/)
  assert.match(creationBlockedReason({ ...context, patEnabled: false }), /已关闭/)
  assert.equal(creationBlockedReason({ ...context, clientTiers: [] }), '')
})

test('仅自助账号无需资源查看权限，关闭功能后仍能管理本人历史记录', async () => {
  let state = { ...context, hasTokens: false }
  const resources = ref(false)
  const mcp = useMcpSession(ref('session'), resources, async () => state)
  assert.equal(mcp.canEnter, false)
  await mcp.refresh()
  assert.equal(mcp.canEnter, true)
  assert.equal(mcp.canViewResources, false)
  state = { ...context, clientTiers: [], patEnabled: false }
  await mcp.refresh()
  assert.equal(mcp.canEnter, true)
  state = { ...state, hasTokens: false }
  await mcp.refresh()
  assert.equal(mcp.canEnter, false)
  resources.value = true
  assert.equal(mcp.canEnter, true)
})

test('菜单与路由共用查询，登录会话变化后丢弃迟到响应', async () => {
  const session = ref('first')
  const resolvers = []
  const mcp = useMcpSession(session, ref(false), () => new Promise(resolve => resolvers.push(resolve)))
  const first = mcp.refresh()
  assert.equal(first, mcp.refresh())
  session.value = 'second'
  const second = mcp.refresh()
  assert.equal(resolvers.length, 2)
  resolvers[1]({ ...context, hasTokens: false, clientTiers: [] })
  await second
  resolvers[0](context)
  await first
  assert.equal(mcp.canEnter, false)
  session.value = ''
  await mcp.refresh()
  assert.equal(mcp.context, null)
  assert.equal(resolvers.length, 2)
})

test('本人状态请求失败不授予资源权限，可重试且局部刷新失败不会清除现有面板', async () => {
  let fail = true
  const mcp = useMcpSession(ref('user'), ref(false), async () => {
    if (fail) throw new Error('状态不可用')
    return context
  })
  await mcp.refresh()
  assert.equal(mcp.failed, true)
  assert.equal(mcp.canEnter, false)
  fail = false
  await mcp.refresh()
  assert.equal(mcp.failed, false)
  assert.equal(mcp.canEnter, true)
  fail = true
  await mcp.refresh()
  assert.equal(mcp.context, context)
  assert.equal(mcp.canViewResources, false)
})

test('MCP 安装指令带上地址但不带令牌：令牌由用户自己填，不让 AI 索要', () => {
  const text = buildMcpInstallInstruction('http://10.0.0.8:8080/api/mcp/runtime')
  assert.match(text, /地址：http:\/\/10\.0\.0\.8:8080\/api\/mcp\/runtime/)
  assert.match(text, /Authorization: Bearer <YOUR_MCP_KEY>/)
  // 这段话会粘给 AI，任何 WorkHub 令牌都不能出现在里面
  assert.doesNotMatch(text, /wh_(pat|at|agent_v1)_[A-Za-z0-9_-]*/)
  assert.match(text, /不要向我索要/)
  assert.match(text, /不要写进任何项目仓库/)
})

test('安装指令的占位符只用 ASCII，原样留在配置里也是合法的请求头值', () => {
  assert.match(TOKEN_PLACEHOLDER, /^<[A-Z_]+>$/)
  assert.equal(buildMcpInstallInstruction('http://10.0.0.8:8080/api/mcp/runtime').includes(TOKEN_PLACEHOLDER), true)
})
