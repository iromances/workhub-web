import assert from 'node:assert/strict'
import test from 'node:test'

import { buildSidebarMenus, directoryLandingPath, flattenMenuLeaves } from '../src/layouts/menuTree.ts'

// 超管拿到的菜单树：REQ-7d8d38e3 之后与改造前写死的侧边栏一一对应，系统管理多出「权限管理」；
// REQ-16c4487d 起数字员工不再是顶层菜单，和组织关系并列挂在「Agent团队」目录下；
// REQ-a146f2e2 将巡检五页迁至运维，保留原 /agents/ 路由。
// 工作项（work-item:view）不进侧边栏，后端在下发时已经去掉。
const PATROL_MENUS = ['agent:oncall:view', 'agent:notify-policy:view', 'agent:signal-incident:view', 'agent:signal-config:view']
const PATROL_PATHS = ['/agents/oncall', '/agents/notify-policy', '/agents/signal-incidents', '/agents/signal-config']
const PATROL_CENTER = 'agent:patrol-center:view'
const PATROL_CENTER_PATH = '/agents/patrol-center'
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
    menu('agent:oncall:view', '值班与责任表', '/agents/oncall'),
    menu('agent:notify-policy:view', '通报策略', '/agents/notify-policy'),
    menu('agent:signal-incident:view', '信号事件', '/agents/signal-incidents'),
    menu('agent:signal-config:view', '信号配置', '/agents/signal-config'),
    menu(PATROL_CENTER, '巡检中心', PATROL_CENTER_PATH),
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

test('巡检五页挂在运维下，Agent团队保留数字员工和组织关系', () => {
  const sidebar = buildSidebarMenus(migratedTree, (path) => knownPaths.has(path))
  assert.deepEqual(labels(sidebar), [
    '工作台',
    ['Agent团队', ['数字员工', '组织关系']],
    ['需求管理', ['需求清单', '需求看板', '工单中心']],
    ['运维', ['服务监测', '业务监测', '系统预警', '值班与责任表', '通报策略', '信号事件', '信号配置', '巡检中心']],
    ['项目管理', ['项目列表', '业务线', '中台系统管理', '团队', '支付配置']],
    ['系统管理', ['系统配置', 'AI配置', '账号管理', '权限管理', '角色管理', '权限审计', '系统集成', 'Job 管理', 'MCP', 'Function Call']],
  ])
  assert.deepEqual(
    flattenMenuLeaves(sidebar).map((item) => item.path),
    flattenMenuLeaves(migratedTree).map((item) => item.path),
  )
})

test('前端没有对应路由的菜单不显示，空目录随之去掉', () => {
  const hasRoute = (path) => knownPaths.has(path) && !path.startsWith('/ops/') && !PATROL_PATHS.includes(path) && path !== PATROL_CENTER_PATH
  const sidebar = buildSidebarMenus(migratedTree, hasRoute)
  assert.deepEqual(labels(sidebar), [
    '工作台',
    ['Agent团队', ['数字员工', '组织关系']],
    ['需求管理', ['需求清单', '需求看板', '工单中心']],
    ['项目管理', ['项目列表', '业务线', '中台系统管理', '团队', '支付配置']],
    ['系统管理', ['系统配置', 'AI配置', '账号管理', '权限管理', '角色管理', '权限审计', '系统集成', 'Job 管理', 'MCP', 'Function Call']],
  ])
})

test('组织关系未授权时后端不下发它，Agent团队目录下其余菜单照常，目录仍然保留', () => {
  const agentsOnly = migratedTree.map((item) => item.key !== 'agent-team:view' ? item
    : { ...item, children: item.children.filter((child) => child.key !== 'agent:org:view') })
  assert.deepEqual(labels(buildSidebarMenus(agentsOnly, anything))[1],
    ['Agent团队', ['数字员工']])
})

test('只有巡检中心或其他巡检菜单时，旧前端没有对应路由就不留空目录', () => {
  for (const allowed of [[PATROL_CENTER], PATROL_MENUS]) {
    const tree = migratedTree.map((item) => item.key !== 'ops:view' ? item
      : { ...item, children: item.children.filter((child) => allowed.includes(child.key)) })
    const ops = buildSidebarMenus(tree, anything).find((menu) => menu.key === 'ops:view')
    assert.deepEqual(ops.children.map((child) => child.key), allowed)
    const beforeFrontend = (path) => !PATROL_PATHS.includes(path) && path !== PATROL_CENTER_PATH
    assert.ok(!buildSidebarMenus(tree, beforeFrontend).some((item) => item.key === 'ops:view'))
    assert.equal(directoryLandingPath(tree, 'ops:view', beforeFrontend), '/403')
  }
})

test('研发查看角色从目录进入有权限的页面，监测预警与其他需求菜单不出现', () => {
  const grants = new Set(['agent:view', 'agent:org:view', 'demand:ticket:view', ...PATROL_MENUS, PATROL_CENTER])
  const tree = migratedTree.map((item) => ({ ...item, children: item.children.filter((child) => grants.has(child.key)) }))
  assert.deepEqual(labels(buildSidebarMenus(tree, anything)), [
    '工作台',
    ['Agent团队', ['数字员工', '组织关系']],
    ['需求管理', ['工单中心']],
    ['运维', ['值班与责任表', '通报策略', '信号事件', '信号配置', '巡检中心']],
  ])
  assert.equal(directoryLandingPath(tree, 'ops:view', anything), '/agents/oncall')
  assert.equal(directoryLandingPath(tree, 'intake:view', anything), '/demands/tickets')
  assert.equal(directoryLandingPath(tree, 'ops:view', (path) => path === PATROL_CENTER_PATH), PATROL_CENTER_PATH)
  assert.equal(directoryLandingPath([], 'ops:view', anything), '/403')
  assert.equal(directoryLandingPath(migratedTree, 'ops:view', anything), '/ops/monitors')
  assert.equal(directoryLandingPath(migratedTree, 'intake:view', anything), '/demands/list')
})

test('「我的」与「系统管理」平级：它是顶级菜单，没有系统管理权限的账号侧边栏里只有工作台和它', () => {
  const mineOnly = [
    menu('dashboard:view', '工作台', '/dashboard'),
    menu('system:personal-config:view', '我的', '/personal'),
  ]
  assert.deepEqual(labels(buildSidebarMenus(mineOnly, anything)), ['工作台', '我的'])
  // 前端还没有这个路由时不显示
  assert.deepEqual(labels(buildSidebarMenus(mineOnly, (path) => path !== '/personal')), ['工作台'])
})

test('menus 缺失、不是数组或节点残缺时侧边栏为空且不抛错', () => {
  for (const value of [undefined, null, 'x', {}, 42]) {
    assert.deepEqual(buildSidebarMenus(value, anything), [])
  }
  assert.deepEqual(buildSidebarMenus([null, 1, { label: '没有 key' }, { key: 'k' }], anything), [])
  assert.deepEqual(buildSidebarMenus([{ key: 'k', label: '没有路由的目录', children: [{ key: 'c', label: '子项' }] }], anything), [])
})

test('目录下还有目录时保留层级', () => {
  const nested = [menu('a', '外层', null, [menu('b', '内层', null, [menu('c', '页面', '/c')])])]
  assert.deepEqual(labels(buildSidebarMenus(nested, anything)), [['外层', [['内层', ['页面']]]]])
})
