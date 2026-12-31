/**
 * 安装指令里认证请求头的占位符。这段话要粘给 AI，令牌明文不能出现在里面，由用户本人填进客户端配置。
 * 只用 ASCII：原样留在配置里时也是一个合法的请求头值，客户端只会收到 401，不会因为非法字符报别的错。
 * 不要改成带 token、password 等字样的尖括号写法：WorkHub 给外部 AI 的输出要过一道脱敏，那种写法会被当成没闭合的
 * XML 密钥标签，把它后面的内容整段抹掉。
 */
export const TOKEN_PLACEHOLDER = '<YOUR_MCP_KEY>'

/**
 * 给用户 AI 客户端的一段话：只带 MCP 地址，让 AI 把配置写好。
 * 令牌不放进这段话：它会作为消息发给模型服务商并留在会话记录里，所以认证处留占位符，由用户自己填。
 */
export function buildMcpInstallInstruction(endpoint: string): string {
  return [
    '请帮我把下面这个 MCP 服务配置到我正在用的 AI 客户端里。',
    '',
    '- 服务名：workhub',
    '- 连接方式：Streamable HTTP',
    `- 地址：${endpoint}`,
    `- 认证：请求头 Authorization: Bearer ${TOKEN_PLACEHOLDER}`,
    '',
    '要求：',
    '1. 按你所在客户端的 MCP 配置方式写入，例如 ZCode 写在 ~/.zcode/cli/config.json 的 mcp.servers。',
    `2. 令牌我不发给你，也不要向我索要：认证请求头照上面的写，占位符 ${TOKEN_PLACEHOLDER} 原样保留，由我自己填。`,
    '3. 只写进我这台电脑的客户端配置，不要写进任何项目仓库。',
    '4. 写完告诉我改了哪个文件、令牌填在哪一处。我填好后会新开一个会话，列出 workhub 的工具确认连接。',
  ].join('\n')
}
