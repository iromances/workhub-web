import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

/**
 * REQ-d3447596：「我的」与「系统配置」平级，是两个页面。系统配置只有管理员有；我的所有登录用户都有，
 * 里面是个人 AI 密钥与 MCP 个人访问令牌。个人访问令牌不再从 MCP 页进入。这里核对静态结构：路由与守卫、页面与入口位置。
 */
const read = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8')

test('「我的」是独立页面：系统配置看 system:config:view，我的看 system:personal-config:view', () => {
  const router = read('../src/router/index.ts')
  assert.match(router,
    /path: 'personal',\s*name: 'personal',\s*component: \(\) => import\('@\/views\/system\/PersonalView\.vue'\),\s*meta: \{ title: '我的', activeMenu: '\/personal', permission: 'system:personal-config:view' \}/)
  // 系统配置页的守卫不变，只有管理员能进
  assert.match(router, /meta: \{ title: '系统配置', activeMenu: '\/system-config', permission: 'system:config:view' \}/)
})

test('没有资源查看权限的账号进 MCP 页时被带到「我的」，不再以令牌页签或 403 兜底', () => {
  const router = read('../src/router/index.ts')
  const guard = router.slice(router.indexOf("if (to.name === 'system-mcp-resources')"), router.indexOf('const permission = to.meta.permission'))
  assert.match(guard, /if \(mcp\.canViewResources\) return true/)
  assert.match(guard, /await mcp\.refresh\(\)/)
  assert.match(guard, /return \{ path: '\/personal' \}/)
  assert.doesNotMatch(guard, /'\/403'|mcp\.canEnter/)
})

test('MCP 管理页只剩管理功能：没有令牌页签，也没有通往「我的」的入口', () => {
  const mcpView = read('../src/views/system/McpView.vue')
  const resourceView = read('../src/views/system/McpResourceView.vue')
  assert.match(mcpView, /<template>\s*<McpResourceView \/>\s*<\/template>/)
  assert.doesNotMatch(mcpView, /McpPersonalTokenTab/)
  assert.doesNotMatch(resourceView, /McpPersonalTokenTab|name="PERSONAL"|'PERSONAL'|个人访问令牌|\/personal/)
})

test('「我的」页面由 AI 配置与 MCP 令牌两块组成；侧边栏不再补 MCP 自助入口，也不需要按查询串区分菜单', () => {
  const page = read('../src/views/system/PersonalView.vue')
  const layout = read('../src/layouts/AppLayout.vue')
  const menuTree = read('../src/layouts/menuTree.ts')
  const menuTypes = read('../src/types/menu.ts')
  assert.match(page, /<PersonalAiKeyCard \/>\s*<PersonalMcpTokensCard \/>/)
  assert.match(page.match(/\.personal-page\s*{([^}]*)}/)[1], /padding: 24px;/)
  for (const source of [layout, menuTree, menuTypes]) {
    assert.doesNotMatch(source, /MCP_MENU_PATH|injected|menuRoute|SYSTEM_CONFIG_PATH|tab=personal/, '「我的」是独立路由，侧边栏不需要特殊处理')
  }
})

test('系统配置页只多一条公共 AI 密钥的填写提示，没有「我的」的内容', () => {
  const view = read('../src/views/system/SystemConfigView.vue')
  assert.doesNotMatch(view, /PersonalAiKeyCard|PersonalMcpTokensCard|<el-tabs/)
  const hints = view.match(/<el-alert[\s\S]*?\/>/g) || []
  const keyHint = hints.find((hint) => hint.includes('v-if="canUpdate"') && hint.includes('ai / publicApiKey'))
  assert.ok(keyHint, '给管理员的公共 AI 密钥填写提示要留在系统配置页')
})

test('AI 配置卡片：明文只留在输入框里，保存或离开即清空，页面上只显示掩码', () => {
  const card = read('../src/views/system/PersonalAiKeyCard.vue')
  const input = card.slice(card.indexOf('v-model="apiKey"'))
  assert.match(input.slice(0, input.indexOf('/>')), /type="password"/)
  assert.match(input.slice(0, input.indexOf('/>')), /autocomplete="new-password"/)
  assert.match(input.slice(0, input.indexOf('/>')), /:maxlength="512"/)
  // 状态里只展示掩码，没有任何把明文写进本地存储的代码
  assert.doesNotMatch(card, /localStorage|sessionStorage|console\./)
  assert.match(card, /<code>\{\{ context\.mask \}\}<\/code>/)
  // 离开页面、卸载或切换账号都清空输入框
  assert.match(card, /onDeactivated\(reset\)/)
  assert.match(card, /onBeforeUnmount\(reset\)/)
  assert.match(card, /watch\(\[\(\) => auth\.token, \(\) => auth\.userName\], reset, \{ flush: 'sync' \}\)/)
  // 保存成功后清空输入框
  assert.match(card, /context\.value = await savePersonalAiKey\(key\)\s*clearInput\(\)/)
})

test('AI 配置卡片：个人 AI 密钥没有总开关，载入后即可登记与验证；替换与删除前列出受影响的私有数字员工', () => {
  const card = read('../src/views/system/PersonalAiKeyCard.vue')
  const api = read('../src/api/personal-ai-key.ts')
  // 个人 AI 密钥没有总开关：接口不返回 featureEnabled，卡片也没有「功能未启用」的提示与禁用
  assert.doesNotMatch(card, /featureEnabled|AI_KEY_FEATURE_DISABLED|功能未启用/)
  assert.doesNotMatch(api, /featureEnabled/)
  assert.match(card, /const writable = computed\(\(\) => context\.value !== null && !busy\.value && Boolean\(apiKey\.value\.trim\(\)\)\)/)
  assert.match(card, /:maxlength="512"\s+:disabled="busy"/)
  assert.match(card, /<el-button type="danger" plain :disabled="busy" @click="remove">删除<\/el-button>/)
  // 文案叫 AIServer Key；没有副标题
  assert.match(card, /:label="configured \? '新密钥' : 'AIServer Key'"/)
  assert.doesNotMatch(card, /只用于你名下的私有数字员工/)
  // 私有员工未登记密钥（NONE）显示无法执行，而不是“当前用某密钥”
  assert.match(card, /NONE: '未登记个人密钥，无法执行'/)
  assert.match(card, /if \(item\.aiKeySource === 'NONE'\) return \[item\.enabled \? '' : '已停用', '未登记 AIServer Key，无法执行'\]/)
  // 公共密钥提示按权限给说法；管理员在「我的」里直接填写公共密钥（写回 ai / publicApiKey），系统配置页保持原样
  assert.match(card, /<el-alert\s+v-if="!context\.publicKeyConfigured"\s+type="info"[\s\S]*?title="公共 AI 密钥尚未填写"\s+:description="publicKeyAlert"/)
  assert.match(card, /可在下方直接填写。'/)
  assert.match(card, /请联系管理员填写。'/)
  assert.match(card, /const canManagePublic = computed\(\(\) => auth\.hasAnyPermission\(\['system:config:update', 'system:config:manage'\]\)\)/)
  assert.match(card, /import \{ fetchSystemConfigs, updateSystemConfig \} from '@\/api\/system-config'/)
  assert.match(card, /<template v-if="canManagePublic">[\s\S]*?<h4>公共 AI 密钥（管理员）<\/h4>/)
  assert.match(card, /await updateSystemConfig\(row\.id, \{[\s\S]*?configKey: 'publicApiKey',[\s\S]*?valueType: 'SECRET',/)
  assert.match(card, /await ElMessageBox\.confirm\('保存后平台数字员工在 ZCode 通道将使用这把密钥。', '保存公共 AI 密钥'/)
  // 公共密钥也能先验证：与个人密钥共用「向 AIServer 发最小请求」的通道，保存前确认可用
  // 已保存的密钥在页面上回显掩码，不用重新粘贴就能验证库里那把；明文仍不出接口（2026-12-26 用户要求「配置好的回显下」）
  assert.match(card, /<p v-if="context\.publicKeyConfigured" class="public-key-saved">已保存：<code>\{\{ context\.publicKeyMask \}\}<\/code><\/p>/)
  assert.match(card, /<el-button :disabled="busy \|\| !\(publicKeyValue\.trim\(\) \|\| context\.publicKeyConfigured\)" :loading="publicKeyTesting" @click="runPublicKeyTest">验证<\/el-button>/)
  assert.match(card, /if \(busy\.value \|\| publicKeyTesting\.value \|\| \(!key && !context\.value\?\.publicKeyConfigured\)\) return/)
  assert.match(card, /publicKeyTestResult\.value = key \? await testPersonalAiKey\(key\) : await testSavedPublicKey\(\)/)
  assert.match(card, /publicKeyTestTarget\.value === 'saved' \? '已保存的密钥：' : ''/)
  assert.match(card, /\{\{ publicTestSummary \}\}/)
  // 清单始终列名下全部私有员工并注明各自当前的密钥来源；会改变来源的员工：保存后是全部，替换或删除时是正在用它的
  assert.match(card, /const usingThisKey = computed\(\(\) => employees\.value\.filter\(item => item\.aiKeySource === 'OWNER'\)\)/)
  assert.match(card, /const affected = computed\(\(\) => \(configured\.value \? usingThisKey\.value : employees\.value\)\)/)
  assert.match(card, /<ul v-if="employees\.length">/)
  // 员工清单不带标题行与空态提示（确认弹窗里仍会说明影响范围，那是交互文案）
  const cardTemplate = card.slice(card.indexOf('<template>'))
  assert.doesNotMatch(cardTemplate, /你名下没有私有员工|正在使用这把密钥的私有数字员工|保存后将使用这把密钥的私有数字员工/)
  assert.match(card, /await confirmLines\(configured\.value \? '替换个人 AI 密钥' : '保存个人 AI 密钥', '保存后将使用这把密钥'\)/)
  assert.match(card, /await confirmLines\('删除个人 AI 密钥', '删除后名下的私有数字员工将无法执行，直到重新登记'\)/)
  // 公共 AI 密钥未填写只是一个说明，不是接口返回的失败原因
  assert.match(card, /<el-alert\s+v-if="!context\.publicKeyConfigured"\s+type="info"[\s\S]*?title="公共 AI 密钥尚未填写"/)
  assert.doesNotMatch(card, /AI_KEY_NOT_CONFIGURED/)
})

test('个人 AI 密钥接口只操作本人的密钥：读取、登记或替换、删除、验证，路径固定', () => {
  const api = read('../src/api/personal-ai-key.ts')
  assert.match(api, /const base = '\/ai\/personal-key'/)
  assert.match(api, /http\.get<ApiResponse<PersonalAiKeyContext>>\(base\)/)
  assert.match(api, /http\.put<ApiResponse<PersonalAiKeyContext>>\(base, \{ apiKey \}\)/)
  assert.match(api, /http\.delete<ApiResponse<\{ affectedCount: number \}>>\(base\)/)
  assert.match(api, /http\.post<ApiResponse<PersonalAiKeyTestResult>>\(`\$\{base\}\/test`, \{ apiKey \}\)/)
  // 验证已保存的公共密钥不带请求体：服务端直接用库里那把
  assert.match(api, /export const testSavedPublicKey = \(\) => unwrap\(http\.post<ApiResponse<PersonalAiKeyTestResult>>\(`\$\{base\}\/public-key\/test`\)\)/)
  // 公共密钥在响应里只有「是否已填写」与掩码
  assert.match(api, /publicKeyConfigured: boolean\n  \/\*\*[^\n]*\*\/\n  publicKeyMask: string \| null/)
  // 响应类型里没有密钥明文字段
  const responses = api.slice(api.indexOf('export interface PersonalAiKeyContext'), api.indexOf('async function unwrap'))
  assert.doesNotMatch(responses, /\b(apiKey|plainKey|secret|encrypted)\??:/)
})

test('「我的」里的 MCP 令牌块复用原有面板：自助账号不再经过 MCP 页的守卫，本人令牌资格在这里取', () => {
  const tokensCard = read('../src/views/system/PersonalMcpTokensCard.vue')
  assert.match(tokensCard, /<McpPersonalTokenTab \/>/)
  assert.match(tokensCard, /onMounted\(refresh\)/)
  // 标题下不再有说明文字
  assert.doesNotMatch(tokensCard, /管理你自己的 MCP 访问令牌|subtitle/)
  assert.match(tokensCard, /onActivated\(refresh\)/)
})
