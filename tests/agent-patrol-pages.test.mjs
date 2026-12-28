import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

/**
 * REQ-8537152e v1.4：数字员工巡检团队的四个页面在「Agent团队」下各有独立路由，不再挂在系统预警页的页签里。
 * REQ-8537152e v1.16：巡检中心（原问题驾驶舱）从工单中心页头的入口移到「Agent团队」下，旧地址跳过去。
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

test('v1.16：巡检中心是 Agent团队下的独立菜单，旧地址跳过去，工单中心不再放入口', () => {
  const employee = router.indexOf("path: 'agents/:agentId'")
  const at = router.indexOf("path: 'agents/patrol-center'")
  assert.ok(at > 0, '缺少路由 /agents/patrol-center')
  assert.ok(at < employee, '/agents/patrol-center 必须写在 agents/:agentId 之前，否则会被当成员工 ID')
  const route = router.slice(at, router.indexOf('},', at))
  assert.ok(route.includes("import('@/views/intake/PatrolDashboardView.vue')"), '巡检中心复用原来的页面')
  assert.ok(route.includes("permission: 'agent:patrol-center:view'"), '巡检中心的菜单权限码')
  assert.ok(route.includes("activeMenu: '/agents/patrol-center'"), '巡检中心高亮自己')
  assert.ok(route.includes("title: '巡检中心'"), '巡检中心的路由标题')
  assert.ok(router.indexOf("path: 'agents/patrol-center'") > router.indexOf("path: 'agents/signal-config'"), '巡检中心排在信号配置之后')

  const old = router.indexOf("path: 'demands/tickets/dashboard'")
  assert.ok(old > 0, '旧地址保留')
  const redirect = router.slice(old, router.indexOf('},', old))
  assert.ok(redirect.includes("redirect: '/agents/patrol-center'"), '旧地址跳到巡检中心')
  assert.ok(!redirect.includes('component:'), '旧地址不再挂页面')
  assert.ok(!router.includes("name: 'demands-ticket-dashboard'"), '旧路由名不再存在')

  const page = read('../src/views/intake/PatrolDashboardView.vue')
  assert.ok(!page.includes('<h2>巡检中心</h2>'), '页面标题由顶部导航栏显示，页面里不再重复')
  assert.ok(page.includes("router.push({ name: 'demands-tickets', query: drillQuery({ ...query.value, asOf: overview.value.asOf }, severity) })"), '点卡片仍下钻到工单中心')
  for (const gone of ['问题驾驶舱', '驾驶舱', '返回工单中心']) {
    assert.ok(!page.includes(gone), `巡检中心页面不应再有「${gone}」`)
  }
  const tickets = read('../src/views/intake/IterationTicketListView.vue')
  assert.ok(!tickets.includes('问题驾驶舱'), '工单中心不再有驾驶舱入口')
  assert.ok(!tickets.includes('demands-ticket-dashboard'), '工单中心不再跳旧路由')
})

test('信号事件的事件列表不再整行点击弹出详情，只有详情按钮弹出', () => {
  const panel = read('../src/views/ops/patrol/SignalIncidentPanel.vue')
  const tableTag = /<el-table v-loading="incidentLoading"[^>]*>/.exec(panel)[0]
  assert.ok(!tableTag.includes('@row-click'), '事件列表不再绑整行点击，详情只从「详情」按钮进入')
  const start = panel.indexOf('v-loading="incidentLoading"')
  const incidentsTable = panel.slice(start, panel.indexOf('</el-table>', start))
  assert.ok(!incidentsTable.includes('@click.stop'), '行点击取消后，列表内的处置按钮、工单链接和操作按钮不再需要 stop 修饰')
  assert.match(panel, /@click="openDetail\(row\)">详情<\/el-button>/, '详情按钮弹出详情')
})

test('信号事件的工单链接更醒目，工单中心按地址栏 ticketId 过滤列表', () => {
  const panel = read('../src/views/ops/patrol/SignalIncidentPanel.vue')
  assert.match(panel, /class="ticket-link"[^>]*>#\{\{ row\.relatedTicketId \}\}<\/router-link>/, '列表的工单链接加粗下划线')
  assert.match(panel, /class="ticket-link"[^>]*>#\{\{ detail\.incident\.relatedTicketId \}\}<\/router-link>/, '详情里的工单链接同样醒目')
  const view = read('../src/views/intake/IterationTicketListView.vue')
  assert.match(view, /ticketId: routeTicketId\.value \|\| undefined/, '工单列表查询带上地址栏 ticketId')
  assert.match(view, /<el-tag v-if="routeTicketId" closable @close="clearTicketFilter">工单 #\{\{ routeTicketId \}\}<\/el-tag>/, '过滤显示成可一键移除的标签')
})

test('信号事件：xxl-job 任务失败的副行只留系统名，详情里 logger 一项标成「任务」', () => {
  const panel = read('../src/views/ops/patrol/SignalIncidentPanel.vue')
  assert.match(panel, /row\.exceptionClass && !isTaskFailureIncident\(row\)/, '标题行已经是「任务名 · 事件描述」，副行不再重复异常类')
  assert.match(panel, /:label="isTaskFailureIncident\(detail\.incident\) \? '任务' : 'logger'"/, '任务失败事件在详情里把 logger 一项叫作「任务」')
  assert.match(panel, /'任务' : 'logger'" :span="2"><span class="mono">\{\{ detail\.incident\.loggerName \|\| '—' \}\}/, '任务一项显示后端给的 job#ID 与中文名，不截掉编号')
})

test('信号事件支持状态多选，列表省略环境和复现次数', () => {
  const panel = read('../src/views/ops/patrol/SignalIncidentPanel.vue')
  assert.match(panel, /statuses: defaultIncidentStatuses\(\)/)
  assert.match(panel, /v-model="incidentQuery.statuses"[^>]*multiple/)
  assert.ok(panel.includes("status: incidentQuery.value.statuses.join(',') || undefined"))
  assert.match(panel, /detail\.incident\.recurrenceCount/)
  assert.doesNotMatch(panel, /incidentQuery(?:\.value)?\.reason/)
  const start = panel.indexOf('v-loading="incidentLoading"')
  const table = panel.slice(start, panel.indexOf('</el-table>', start))
  assert.match(table, /label="业务线"/)
  const columns = table.split('<el-table-column ')
  const column = label => columns.find(item => item.startsWith(`label="${label}"`))
  assert.match(column('处置'), /dispositionLabel\(row.disposition\)[\s\S]*handlingStatus/)
  assert.doesNotMatch(column('处置'), /relatedTicketId/)
  assert.match(column('处置'), /当前巡检处置进度.*最终处置方式/)
  assert.match(column('核实安排'), /巡检数字员工[\s\S]*incidentReasonLabel[\s\S]*dispatchCount/)
  assert.doesNotMatch(column('核实安排'), /verificationResult/)
  assert.match(column('核实 / 工单'), /verificationResult[\s\S]*canViewTickets && row.relatedTicketId/)
  // 环境仅供级别提示选择适用标准，不能作为列表内容展示。
  assert.match(column('级别'), /<SeverityBadge :environment="row\.environmentCode"/)
  assert.doesNotMatch(table.replace('<SeverityBadge :environment="row.environmentCode"', '<SeverityBadge'), /row\.(environmentCode|recurrenceCount)/)
})

test('工单中心移除阶段统计和刷新，查询、重置和受权限控制的新建工单在同一组', () => {
  const list = read('../src/views/intake/IterationTicketListView.vue')
  assert.doesNotMatch(list, /status-strip|status-pill|statusTabs|selectStatusTab|statusCounts|filter\.value\.status\b|>刷新<|右上角手工新建/)
  const actions = list.match(/<div class="filter-bar">[\s\S]*?<div class="filter-actions">([\s\S]*?)<\/div>/)?.[1]
  assert.ok(actions)
  assert.deepEqual([...actions.matchAll(/>([^<>]+)<\/el-button>/g)].map(match => match[1]), ['查询', '重置', '新建工单'])
  assert.match(actions, /<el-button[^>]*v-if="canCreate"[^>]*@click="openCreateDialog">新建工单/)
  assert.equal(list.match(/@click="openCreateDialog"/g)?.length, 1)
  assert.match(list, /v-model="filter.handlingStatus"/)
  assert.match(list, /<el-table-column label="当前阶段"/)
})

test('工单中心默认本人未关闭，分析置顶，详情分五个标签', () => {
  const list = read('../src/views/intake/IterationTicketListView.vue')
  assert.match(list, /openOnly: true, includeReleased: true, .*developer: auth.userName/)
  assert.doesNotMatch(list, /v-model="filter\.(environmentCode|sourceType|overdue)"/)
  const source = list.split('label="来源"')[1].split('</el-table-column>')[0]
  assert.match(source, /ticketSourceText/)
  assert.doesNotMatch(source, /environmentCode/)
  const detail = read('../src/views/intake/IterationTicketDetailDrawer.vue')
  assert.ok(detail.indexOf('<h4>问题与分析') < detail.indexOf('<el-tabs'))
  const analysis = detail.split('<h4>问题与分析</h4>')[1].split('</section>')[0]
  assert.doesNotMatch(analysis, /<details|<summary|展开全文|收起全文|item\.preview|item\.long/)
  assert.match(analysis, /class="analysis-body">{{ item\.body }}/)
  assert.match(analysis, /暂无可展示的分析内容/)
  assert.match(detail, /evidenceSummary: t\.evidenceSummary \|\| ''/, '编辑态读取原始证据')
  assert.doesNotMatch(detail, /editForm\.impactSummary|impactSummary:\s*t\./, '巡检影响只读，不跟随编辑表单回写')
  assert.deepEqual([...detail.matchAll(/<el-tab-pane label="([^"]+)"/g)].map(m => m[1]),
    ['时限与升级', '复查', '巡检与负责人', '开发测试验收上线明细', '流转记录'])
})

test('活跃趋势按需加载，派发等待不挤占状态列', () => {
  const panel = read('../src/views/ops/patrol/SignalIncidentPanel.vue')
  assert.match(panel, /<SignalActivityTrend .*:id="detail.incident.id"/)
  assert.match(panel, /:missing-stop-time="detail.incident.status === 'STOPPED' && !detail.incident.stoppedAt"/)
  const trend = read('../src/views/ops/patrol/SignalActivityTrend.vue')
  assert.match(trend, /beforeRegistration.*首批信号早于事件登记/)
  assert.match(trend, /missingStopTime.*统计截至本轮最后一次出现/)
  assert.doesNotMatch(panel, /硬信号直通|等重派/)
  assert.doesNotMatch(panel.split('label="状态"')[1].split('</el-table-column>')[0], /waitingText/)
})
