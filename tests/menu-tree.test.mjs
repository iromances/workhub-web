import assert from 'node:assert/strict'
import test from 'node:test'

import { MCP_MENU_PATH, buildSidebarMenus, flattenMenuLeaves } from '../src/layouts/menuTree.ts'

// 超管拿到的菜单树：REQ-7d8d38e3 之后与改造前写死的侧边栏一一对应，系统管理多出「权限管理」；
// REQ-16c4487d 起数字员工不再是顶层菜单，和组织关系并列挂在「Agent团队」目录下。
// 工作项（work-item:view）不进侧边栏，后端在下发时已经去掉。
const anything = () => true
const menu = (key, label, path, children) => ({ key, label, ...(path ? { path } : {}), children: children ?? [] })
const migratedTree = [
  menu('dashboard:view', '工作台', '/dashboard'),
  menu('agent-team:view', 'Agent团队', null, [
    menu('agent:view', '数字员工', '/agents'),
    menu('agent:org:view', '组织关系', '/agents/organization'),
  ]),
  menu('intake:view', '需求管理', null, [
    menu('intake:record:view', '需求清单', '/demands/list'),
    menu('intake:board:view', '需求看板', '/demands/board'),
    menu('demand:ticket:view', '工单中心', '/demands/tickets'),
  ]),
  menu('ops:view', '运维', null, [
    menu('ops:monitor:view', '服务监测', '/ops/monitors'),
    menu('ops:accounting:view', '业务监测', '/ops/accounting'),
    menu('ops:system-alert:view', '系统预警', '/ops/system-alerts'),
  ]),
  menu('project:view', '项目管理', null, [
    menu('project:project:view', '项目列表', '/projects/list'),
    menu('project:business-line:view', '业务线', '/projects/business-lines'),
    menu('project:system:view', '中台系统管理', '/projects/systems'),
    menu('project:developer:view', '团队', '/projects/developers'),
    menu('payment:config:view', '支付配置', '/payment-config'),
  ]),
  menu('system:view', '系统管理', null, [
    menu('system:config:view', '系统配置', '/system-config'),
    menu('system:ai-config:view', 'AI配置', '/system/ai-config'),
    menu('system:user:view', '账号管理', '/system/users'),
    menu('system:permission:view', '权限管理', '/system/permissions'),
    menu('system:role:view', '角色管理', '/system/roles'),
    menu('system:audit:view', '权限审计', '/system/audits'),
    menu('system:integration:view', '系统集成', '/system/integrations'),
    menu('ops:job:view', 'Job 管理', '/system/jobs'),
    menu('ops:mcp-resource:view', 'MCP', '/system/mcp-resources'),
    menu('ops:function-call:view', 'Function Call', '/system/function-call'),
  ]),
]

const knownPaths = new Set(flattenMenuLeaves(migratedTree).map((item) => item.path))

function labels(items) {
  return items.map((item) => item.children?.length ? [item.label, labels(item.children)] : item.label)
}

test('迁移后的菜单树与改造前的侧边栏一一对应，数字员工与组织关系挂在 Agent团队下，系统管理多出权限管理', () => {
  const sidebar = buildSidebarMenus(migratedTree, (path) => knownPaths.has(path), false)
  assert.deepEqual(labels(sidebar), [
    '工作台',
    ['Agent团队', ['数字员工', '组织关系']],
    ['需求管理', ['需求清单', '需求看板', '工单中心']],
    ['运维', ['服务监测', '业务监测', '系统预警']],
    ['项目管理', ['项目列表', '业务线', '中台系统管理', '团队', '支付配置']],
    ['系统管理', ['系统配置', 'AI配置', '账号管理', '权限管理', '角色管理', '权限审计', '系统集成', 'Job 管理', 'MCP', 'Function Call']],
  ])
  assert.deepEqual(
    flattenMenuLeaves(sidebar).map((item) => item.path),
    flattenMenuLeaves(migratedTree).map((item) => item.path),
  )
})

test('前端没有对应路由的菜单不显示，空目录随之去掉', () => {
  const hasRoute = (path) => knownPaths.has(path) && !path.startsWith('/ops/')
  const sidebar = buildSidebarMenus(migratedTree, hasRoute, false)
  assert.deepEqual(labels(sidebar), [
    '工作台',
    ['Agent团队', ['数字员工', '组织关系']],
    ['需求管理', ['需求清单', '需求看板', '工单中心']],
    ['项目管理', ['项目列表', '业务线', '中台系统管理', '团队', '支付配置']],
    ['系统管理', ['系统配置', 'AI配置', '账号管理', '权限管理', '角色管理', '权限审计', '系统集成', 'Job 管理', 'MCP', 'Function Call']],
  ])
})

test('组织关系未授权时后端不下发它，Agent团队目录下只剩数字员工，目录仍然保留', () => {
  const agentsOnly = migratedTree.map((item) => item.key !== 'agent-team:view' ? item
    : { ...item, children: item.children.filter((child) => child.key !== 'agent:org:view') })
  assert.deepEqual(labels(buildSidebarMenus(agentsOnly, anything, false))[1], ['Agent团队', ['数字员工']])
})

test('只有 MCP 自助资格时补 MCP 入口，树里已有 MCP 时不重复', () => {
  const withoutMcp = migratedTree
    .filter((item) => item.key !== 'ops:mcp-resource:view')
    .map((item) => ({ ...item, children: item.children.filter((child) => child.key !== 'ops:mcp-resource:view') }))
  const injected = buildSidebarMenus(withoutMcp, (path) => knownPaths.has(path), true)
  assert.equal(injected.at(-1).label, '系统管理')
  assert.equal(injected.at(-1).children.at(-1).path, MCP_MENU_PATH)
  assert.equal(injected.at(-1).children.at(-1).injected, true)
  assert.equal(injected.at(-1).children.at(-2).label, 'Function Call')

  const already = buildSidebarMenus(migratedTree, (path) => knownPaths.has(path), true)
  assert.deepEqual(labels(already), labels(buildSidebarMenus(migratedTree, (path) => knownPaths.has(path), false)))

  const noSystem = buildSidebarMenus([menu('dashboard:view', '工作台', '/dashboard')], () => true, true)
  assert.deepEqual(noSystem.map((item) => item.path ?? item.label), ['/dashboard', MCP_MENU_PATH])
})

test('menus 缺失、不是数组或节点残缺时侧边栏为空且不抛错', () => {
  for (const value of [undefined, null, 'x', {}, 42]) {
    assert.deepEqual(buildSidebarMenus(value, anything, false), [])
  }
  assert.deepEqual(buildSidebarMenus([null, 1, { label: '没有 key' }, { key: 'k' }], anything, false), [])
  assert.deepEqual(buildSidebarMenus([{ key: 'k', label: '没有路由的目录', children: [{ key: 'c', label: '子项' }] }], anything, false), [])
})

test('目录下还有目录时保留层级', () => {
  const nested = [menu('a', '外层', null, [menu('b', '内层', null, [menu('c', '页面', '/c')])])]
  assert.deepEqual(labels(buildSidebarMenus(nested, anything, false)), [['外层', [['内层', ['页面']]]]])
})
