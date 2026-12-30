import type { McpPersonalTokenContext } from '@/types/mcp'

export function preferredClientTier(tiers: string[]): string {
  return tiers.includes('INTERNAL_CLIENT') ? 'INTERNAL_CLIENT' : tiers[0] || ''
}

export function creationBlockedReason(context: McpPersonalTokenContext): string {
  if (!context.externalMcpEnabled) return '外部 MCP 暂未开放，无法创建 MCP 令牌。'
  if (!context.patEnabled) return 'MCP 令牌功能已关闭，无法创建新令牌。'
  // 没有客户端授权也允许创建（2026-12-26 用户结论），使用时由服务端提示未授权
  return ''
}
