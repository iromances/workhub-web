/** 安装指令里令牌明文拿不到时（不是本次页面停留期间创建的令牌）用的占位符。 */
export const TOKEN_PLACEHOLDER = '<你的 MCP 令牌>'

/**
 * 给用户 AI 客户端的一段话：带上 MCP 地址和令牌，让 AI 自己完成配置。
 * token 为空时放占位符，由用户换成自己保存的令牌。
 */
export function buildMcpInstallInstruction(endpoint: string, token: string | null): string {
  return [
    '请帮我把下面这个 MCP 服务配置到我正在用的 AI 客户端里，配置完确认能连上。',
    '',
    '- 服务名：workhub',
    '- 连接方式：Streamable HTTP',
    `- 地址：${endpoint}`,
    `- 认证：请求头 Authorization: Bearer ${token || TOKEN_PLACEHOLDER}`,
    '',
    '要求：',
    '1. 按你所在客户端的 MCP 配置方式写入，例如 ZCode 写在 ~/.zcode/cli/config.json 的 mcp.servers。',
    '2. 这是我的 MCP 令牌，只写进我这台电脑的客户端配置，不要写进任何项目仓库，也不要发给其他人。',
    '3. 配置后新开一个会话，列出 workhub 的工具，确认连接成功。',
  ].join('\n')
}
