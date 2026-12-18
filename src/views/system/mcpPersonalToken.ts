import type { McpPersonalTokenContext } from '@/types/mcp'

export function preferredClientTier(tiers: string[]): string {
  return tiers.includes('INTERNAL_CLIENT') ? 'INTERNAL_CLIENT' : tiers[0] || ''
}

export function creationBlockedReason(context: McpPersonalTokenContext): string {
  if (!context.externalMcpEnabled) return '外部 MCP 暂未开放，无法创建个人令牌。'
  if (!context.patEnabled) return '个人访问令牌功能已关闭，无法创建新令牌。'
  if (!context.clientTiers.length) return '当前账号没有可用的 MCP 客户端授权，无法创建个人令牌。'
  return ''
}

// 仅接收服务端点，令牌明文与可复制的配置模板始终分开。
export function zcodePersonalTokenTemplate(endpoint: string): string {
  return JSON.stringify({
    mcpServers: {
      workhub: {
        type: 'http',
        url: endpoint,
        headers: { Authorization: 'Bearer <个人令牌>' },
      },
    },
  }, null, 2)
}
