import type { McpAccess } from '../../types/mcp'

export type AccessClientKey = 'zcode' | 'claudeCode' | 'codex' | 'vscode' | 'cursor' | 'generic'

/** verified：已对照官方资料；version：只对照过本机安装的 CLI 版本；unverified：未能对照官方文档。 */
export type AccessClientVerification = 'verified' | 'version' | 'unverified'

export interface AccessClient {
  key: AccessClientKey
  label: string
  /** 配置写在哪里，或要执行的命令 */
  target: string
  source: string
  sourceUrl?: string
  verification: AccessClientVerification
  build: (endpoint: string, token: string) => string
}

/** Codex 的 Token 不写在命令里，而是从这个环境变量读取。 */
export const CODEX_TOKEN_VARIABLE = 'WORKHUB_MCP_TOKEN'

const TOKEN_PLACEHOLDER = '<TOKEN>'

function remoteServer(endpoint: string, token: string) {
  return { type: 'http', url: endpoint, headers: { Authorization: `Bearer ${token}` } }
}

export const ACCESS_CLIENTS: AccessClient[] = [
  {
    key: 'zcode',
    label: 'ZCode',
    target: '~/.zcode/cli/config.json',
    source: 'ZCode 配置指引',
    verification: 'verified',
    build: (endpoint, token) => JSON.stringify({ mcp: { servers: { workhub: remoteServer(endpoint, token) } } }, null, 2),
  },
  {
    key: 'claudeCode',
    label: 'Claude Code',
    target: '终端执行',
    source: 'Claude Code 官方文档',
    sourceUrl: 'https://code.claude.com/docs/en/mcp',
    verification: 'verified',
    build: (endpoint, token) => `claude mcp add --transport http workhub ${endpoint} --header "Authorization: Bearer ${token}"`,
  },
  {
    key: 'codex',
    label: 'Codex',
    target: `终端执行，并把 Token 设置为环境变量 ${CODEX_TOKEN_VARIABLE}`,
    source: 'Codex CLI 0.80.0 的 codex mcp add --help',
    sourceUrl: 'https://developers.openai.com/codex/mcp',
    verification: 'version',
    build: (endpoint) => `codex mcp add workhub --url ${endpoint} --bearer-token-env-var ${CODEX_TOKEN_VARIABLE}`,
  },
  {
    key: 'vscode',
    label: 'VS Code',
    target: '~/.copilot/mcp-config.json',
    source: 'VS Code 官方 MCP 配置参考',
    sourceUrl: 'https://code.visualstudio.com/docs/agents/reference/mcp-configuration',
    verification: 'verified',
    build: (endpoint, token) => JSON.stringify({ mcpServers: { workhub: remoteServer(endpoint, token) } }, null, 2),
  },
  {
    key: 'cursor',
    label: 'Cursor',
    target: '~/.cursor/mcp.json',
    source: '非官方资料，官方文档未能访问',
    sourceUrl: 'https://cursor.com/docs/context/mcp',
    verification: 'unverified',
    build: (endpoint, token) => JSON.stringify({ mcpServers: { workhub: { url: endpoint, headers: { Authorization: `Bearer ${token}` } } } }, null, 2),
  },
  {
    key: 'generic',
    label: '通用 JSON',
    target: '支持 type: http 的 MCP 客户端',
    source: '与 Claude Code、VS Code 的写法同形',
    verification: 'verified',
    build: (endpoint, token) => JSON.stringify({ mcpServers: { workhub: remoteServer(endpoint, token) } }, null, 2),
  },
]

/** 接入地址：后端配置了对外基地址就用它，否则用页面访问地址。 */
export function buildAccessEndpoint(access: McpAccess, origin: string): string {
  const base = access.publicBaseUrl ? access.publicBaseUrl.replace(/\/+$/, '') : origin
  return `${base}${access.path}`
}

/** 没有 Token 明文时用占位符，提示向管理员索取。 */
export function buildClientSnippet(client: AccessClient, endpoint: string, token: string | null): string {
  return client.build(endpoint, token || TOKEN_PLACEHOLDER)
}

/** 请求头 Authorization 的整行写法；没有令牌明文时用占位符。 */
export function buildAuthorizationHeader(token: string | null): string {
  return `Authorization: Bearer ${token || TOKEN_PLACEHOLDER}`
}
