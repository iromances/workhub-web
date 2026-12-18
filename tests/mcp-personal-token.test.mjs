import assert from 'node:assert/strict'
import test from 'node:test'
import { ref } from 'vue'

import { useMcpSession } from '../src/stores/mcpSession.ts'
import {
  creationBlockedReason, preferredClientTier, zcodePersonalTokenTemplate,
} from '../src/views/system/mcpPersonalToken.ts'

const context = {
  externalMcpEnabled: true,
  patEnabled: true,
  hasTokens: true,
  clientTiers: ['EXTERNAL_CLOUD_AI', 'INTERNAL_CLIENT'],
  mcpEndpoint: 'https://workhub.example.com/api/mcp/runtime',
}

test('个人令牌首选已授权的内网等级，不给仅云端或无授权用户补等级', () => {
  assert.equal(preferredClientTier(context.clientTiers), 'INTERNAL_CLIENT')
  assert.equal(preferredClientTier(['EXTERNAL_CLOUD_AI']), 'EXTERNAL_CLOUD_AI')
  assert.equal(preferredClientTier([]), '')
})

test('创建需要双开关和至少一个有效等级，已有记录不改变创建资格', () => {
  assert.equal(creationBlockedReason(context), '')
  assert.equal(creationBlockedReason({ ...context, hasTokens: false }), '')
  assert.match(creationBlockedReason({ ...context, externalMcpEnabled: false }), /外部 MCP/)
  assert.match(creationBlockedReason({ ...context, patEnabled: false }), /已关闭/)
  assert.match(creationBlockedReason({ ...context, clientTiers: [] }), /授权/)
})

test('桌面端 ZCode 模板只包含实际地址和令牌占位符', () => {
  const template = JSON.parse(zcodePersonalTokenTemplate(context.mcpEndpoint))
  assert.deepEqual(template, {
    mcpServers: {
      workhub: {
        type: 'http',
        url: context.mcpEndpoint,
        headers: { Authorization: 'Bearer <个人令牌>' },
      },
    },
  })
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
