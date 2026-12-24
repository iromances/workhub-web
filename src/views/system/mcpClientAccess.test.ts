import type { McpAccess } from '../../types/mcp'
import { ACCESS_CLIENTS, buildAccessEndpoint, buildAuthorizationHeader, buildClientSnippet, type AccessClientKey } from './mcpClientAccess'

let checks = 0
function equal(actual: unknown, expected: unknown, message: string) {
  checks += 1
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message}: ${JSON.stringify(actual)}`)
}

const access: McpAccess = { path: '/api/mcp/runtime', publicBaseUrl: null, tokenConfigured: true, token: 'secret' }
const client = (key: AccessClientKey) => ACCESS_CLIENTS.find((item) => item.key === key) ?? ACCESS_CLIENTS[0]

equal(buildAccessEndpoint(access, 'http://10.0.0.8:8080'), 'http://10.0.0.8:8080/api/mcp/runtime', '未配置对外基地址时用页面访问地址')
equal(buildAccessEndpoint({ ...access, publicBaseUrl: 'https://workhub.example.com/' }, 'http://10.0.0.8:8080'),
  'https://workhub.example.com/api/mcp/runtime', '配置了对外基地址时优先，并去掉末尾斜杠')
equal(ACCESS_CLIENTS.map((item) => item.key), ['zcode', 'claudeCode', 'codex', 'vscode', 'cursor', 'generic'], '六个客户端')

equal(JSON.parse(client('zcode').build('http://h/mcp', 'secret')),
  { mcp: { servers: { workhub: { type: 'http', url: 'http://h/mcp', headers: { Authorization: 'Bearer secret' } } } } }, 'ZCode 配置')
equal(client('claudeCode').build('http://h/mcp', 'secret'),
  'claude mcp add --transport http workhub http://h/mcp --header "Authorization: Bearer secret"', 'Claude Code 命令')
equal(client('codex').build('http://h/mcp', 'secret'),
  'codex mcp add workhub --url http://h/mcp --bearer-token-env-var WORKHUB_MCP_TOKEN', 'Codex 命令不带 Token')
equal(JSON.parse(client('vscode').build('http://h/mcp', 'secret')),
  { mcpServers: { workhub: { type: 'http', url: 'http://h/mcp', headers: { Authorization: 'Bearer secret' } } } }, 'VS Code 配置')
equal(JSON.parse(client('cursor').build('http://h/mcp', 'secret')),
  { mcpServers: { workhub: { url: 'http://h/mcp', headers: { Authorization: 'Bearer secret' } } } }, 'Cursor 配置')
equal(client('cursor').verification, 'unverified', 'Cursor 写法未经官方文档核对')
equal(ACCESS_CLIENTS.filter((item) => item.verification !== 'verified').map((item) => item.key), ['codex', 'cursor'],
  '未核对或只核对本机版本的客户端')
equal(buildClientSnippet(client('claudeCode'), 'http://h/mcp', null),
  'claude mcp add --transport http workhub http://h/mcp --header "Authorization: Bearer <TOKEN>"', '没有 Token 明文时用占位符')
equal(buildAuthorizationHeader(null), 'Authorization: Bearer <TOKEN>', '没有令牌时请求头用占位符')
equal(buildAuthorizationHeader('secret'), 'Authorization: Bearer secret', '请求头带令牌')

console.log(`mcpClientAccess checks passed: ${checks}`)
