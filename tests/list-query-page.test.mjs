import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const view = name => readFileSync(new URL(`../src/views/${name}.vue`, import.meta.url), 'utf8')
const queries = source => [...source.matchAll(/<el-button\b[^>]*@click="([^"]+)"[^>]*>查询<\/el-button>/g)].map(m => m[1])

test('信号事件各列表统一使用查询，按钮和回车直接重载所在页', () => {
  const panel = view('ops/patrol/SignalIncidentPanel')
  const actions = ['loadIncidents', 'loadBatches', 'loadTasks', 'loadFingerprints']
  assert.deepEqual(queries(panel), actions)
  for (const action of actions) {
    assert.ok(panel.includes(`@submit.prevent="${action}"`))
    assert.ok(panel.includes(`@current-change="${action}"`))
  }
  for (const action of ['loadIncidents', 'loadFingerprints']) {
    assert.ok(panel.includes(`@keydown.enter.prevent="${action}"`))
  }
  assert.doesNotMatch(panel, />刷新<|Query\.page = 1;/)
})

test('巡检中心和业务监测同一列表仅保留一个查询入口', () => {
  const patrol = view('intake/PatrolDashboardView')
  const monitor = view('ops/AccountingMonitorView')
  assert.deepEqual(queries(patrol), ['load'])
  assert.deepEqual(queries(monitor), ['loadAll', 'loadConfigRuns'])
  assert.doesNotMatch(patrol + monitor, />刷新</)
})

test('分页查询直接按原页加载，重置与更换每页条数单独处理', () => {
  const cases = [
    ['intake/IterationTicketListView', 'loadList'],
    ['project/ProjectListView', 'loadProjects'],
    ['system/UserManagementView', 'loadUsers'],
    ['system/IntegrationView', 'loadApis()'],
    ['payment/PaymentConfigView', 'loadChannels', 'loadMerchants'],
    ['ops/OpsMonitorView', 'loadLogs', 'loadMqDetail'],
    ['skill/SkillCenterView', 'load'],
    ['test/TestCaseLibraryView', 'loadCases'],
    ['test/TestReviewPanel', 'loadReviews'],
  ]
  for (const [name, ...handlers] of cases) {
    const source = view(name)
    for (const handler of handlers) assert.ok(queries(source).includes(handler), name)
    assert.doesNotMatch(source, /@(?:keyup|keydown)\.enter(?:\.prevent)?="[^"]*(?:page = 1|loadApis\(1\)|reload)"/, name)
  }
  assert.match(view('ops/SystemAlertView'), /@submit\.prevent="loadDashboard"/)
  assert.match(view('intake/IntakeListView'), /function handleSearch\(\) \{\s*loadIntakeRecords\(\)/)
  assert.match(view('intake/IterationTicketListView'), /function resetFilters\(\) \{[^}]*page\.value = 1/)
})

test('带筛选条件的列表统一展示查询，复用原有加载逻辑', () => {
  for (const [name, ...handlers] of [
    ['ops/patrol/PatrolChecklistPanel', 'load'],
    ['ops/patrol/PatrolReconcilePanel', 'load'],
    ['ops/patrol/OncallRosterPanel', 'load'],
    ['ops/patrol/NotifyPolicyPanel', 'load'],
    ['intake/IntakeRequestListView', 'refresh'],
    ['intake/IntakeBoardView', 'loadBoard'],
    ['system/JobManagementView', 'loadHistory'],
    ['system/McpApprovalPanel', 'loadList'],
    ['system/PermissionManagementView', 'loadMatrix', 'loadCatalog'],
  ]) {
    const source = view(name)
    assert.deepEqual(queries(source), handlers, name)
    assert.doesNotMatch(source, />刷新</, name)
  }
  assert.match(view('intake/IntakeRequestListView'), /v-model="status"[^>]*@change="refresh"/)
})
