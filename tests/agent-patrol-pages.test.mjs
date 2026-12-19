import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

/**
 * REQ-8537152e v1.4：数字员工巡检团队的四个页面在「Agent团队」下各有独立路由，不再挂在系统预警页的页签里。
 * 这里核对路由表与页面的静态结构：路径、页面组件、菜单权限码一一对应，顺序不会被 agents/:agentId 抢走。
 */
const read = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8')
const router = read('../src/router/index.ts')
const PAGES = [
  ['/agents/oncall', 'AgentOncallView', 'OncallRosterPanel', 'agent:oncall:view'],
  ['/agents/notify-policy', 'AgentNotifyPolicyView', 'NotifyPolicyPanel', 'agent:notify-policy:view'],
  ['/agents/signal-incidents', 'AgentSignalIncidentView', 'SignalIncidentPanel', 'agent:signal-incident:view'],
  ['/agents/signal-config', 'AgentSignalConfigView', 'SignalConfigPanel', 'agent:signal-config:view'],
]

test('四个页面各有一条路由：路径、页面组件与菜单权限码对应，且都排在 agents/:agentId 之前', () => {
  const employee = router.indexOf("path: 'agents/:agentId'")
  assert.ok(employee > 0, '数字员工工位的路由还在')
  for (const [path, view, panel, permission] of PAGES) {
    const at = router.indexOf(`path: '${path.slice(1)}'`)
    assert.ok(at > 0, `缺少路由 ${path}`)
    assert.ok(at < employee, `${path} 必须写在 agents/:agentId 之前，否则会被当成员工 ID`)
    const route = router.slice(at, router.indexOf('},', at))
    assert.ok(route.includes(`@/views/agent/${view}.vue`), `${path} 的页面组件`)
    assert.ok(route.includes(`permission: '${permission}'`), `${path} 的菜单权限码`)
    assert.ok(route.includes(`activeMenu: '${path}'`), `${path} 高亮自己`)
    const page = read(`../src/views/agent/${view}.vue`)
    assert.ok(page.includes(`import ${panel} from '@/views/ops/patrol/${panel}.vue'`), `${view} 复用原来的面板`)
    assert.ok(page.includes(`<${panel} />`), `${view} 渲染面板`)
  }
})

test('系统预警页不再有这四个页签与面板，工单详情抽屉的指引改指 Agent团队', () => {
  const systemAlert = read('../src/views/ops/SystemAlertView.vue')
  for (const label of ['值班与责任表', '通报策略', '信号事件', '信号配置']) {
    assert.ok(!systemAlert.includes(`label="${label}"`), `系统预警页不应再有「${label}」页签`)
  }
  for (const panel of ['OncallRosterPanel', 'NotifyPolicyPanel', 'SignalIncidentPanel', 'SignalConfigPanel']) {
    assert.ok(!systemAlert.includes(panel), `系统预警页不应再引用 ${panel}`)
  }
  for (const kept of ['最近系统异常事件', '慢 SQL', '关注业务线', '过滤规则']) {
    assert.ok(systemAlert.includes(`label="${kept}"`), `系统预警页保留「${kept}」页签`)
  }
  const drawer = read('../src/views/intake/IterationTicketDetailDrawer.vue')
  assert.ok(drawer.includes('「Agent团队 → 信号事件 → 应检清单」'))
  assert.ok(!drawer.includes('「系统预警 → 信号事件'))
})
