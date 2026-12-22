import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

async function loadModule(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext },
  }).outputText
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
}

const dash = await loadModule('../src/views/intake/patrolDashboard.ts')

const point = (date, severity, newCount, closedCount, openCount) => ({ date, severity, newCount, closedCount, openCount })
const INSET = { left: 40, right: 20, top: 10, bottom: 20 }

test('趋势点整理成按级别的四组序列，缺的日期与级别补零', () => {
  const points = [
    point('2026-12-19', 'P0', 2, 1, 4),
    point('2026-12-17', 'P1', 1, 0, 1),
    point('2026-12-18', 'P0', 0, 2, 2),
    point('2026-12-18', 'P2', 3, 3, 0),
  ]
  const series = dash.buildTrendSeries(points, 'openCount')
  assert.deepEqual(series.dates, ['2026-12-17', '2026-12-18', '2026-12-19'])
  assert.deepEqual(series.values.P0, [0, 2, 4])
  assert.deepEqual(series.values.P1, [1, 0, 0])
  assert.deepEqual(series.values.P2, [0, 0, 0])
  assert.deepEqual(dash.buildTrendSeries(points, 'newCount').values.P2, [0, 3, 0])
  assert.deepEqual(dash.buildTrendSeries(points, 'closedCount').values.P0, [0, 2, 1])
  assert.deepEqual(dash.buildTrendSeries(null, 'openCount'), { dates: [], values: { P0: [], P1: [], P2: [], P3: [] } })
})

test('纵轴上限取整齐数，刻度等分且每格是整数', () => {
  assert.equal(dash.niceMax([]), 1)
  assert.equal(dash.niceMax([0, 0]), 1)
  assert.equal(dash.niceMax([3]), 5)
  assert.equal(dash.niceMax([7]), 10)
  assert.equal(dash.niceMax([12]), 20)
  assert.equal(dash.niceMax([41]), 50)
  assert.equal(dash.niceMax([137]), 200)
  assert.deepEqual(dash.axisTicks(20), [0, 5, 10, 15, 20])
  assert.deepEqual(dash.axisTicks(100), [0, 25, 50, 75, 100])
  assert.deepEqual(dash.axisTicks(5), [0, 1, 2, 3, 4, 5])
  assert.deepEqual(dash.axisTicks(10), [0, 2, 4, 6, 8, 10])
  assert.deepEqual(dash.axisTicks(50), [0, 10, 20, 30, 40, 50])
  assert.deepEqual(dash.axisTicks(2), [0, 1, 2])
  assert.deepEqual(dash.axisTicks(1), [0, 0.5, 1])
})

test('折线路径：值越大越靠上，首尾贴着内框左右边，单点落在正中', () => {
  const path = dash.linePath([0, 10, 5], 10, 300, 200, INSET)
  assert.equal(path, 'M 40.0 180.0 L 160.0 10.0 L 280.0 95.0')
  assert.equal(dash.linePath([3], 10, 300, 200, INSET), 'M 160.0 129.0')
  assert.equal(dash.linePath([], 10, 300, 200, INSET), '')
  // 超出上限的值被压在上边界，不画到框外
  assert.equal(dash.linePath([99], 10, 300, 200, INSET), 'M 160.0 10.0')
  assert.equal(dash.valueY(0, 10, 200, INSET), 180)
  assert.equal(dash.valueY(5, 10, 200, INSET), 95)
})

test('横坐标：下标换算与鼠标取最近点', () => {
  assert.equal(dash.pointX(0, 3, 300, INSET), 40)
  assert.equal(dash.pointX(2, 3, 300, INSET), 280)
  assert.equal(dash.pointX(0, 1, 300, INSET), 160)
  assert.equal(dash.nearestIndex(40, 3, 300, INSET), 0)
  assert.equal(dash.nearestIndex(110, 3, 300, INSET), 1)
  assert.equal(dash.nearestIndex(300, 3, 300, INSET), 2)
  assert.equal(dash.nearestIndex(-50, 3, 300, INSET), 0)
  assert.equal(dash.nearestIndex(999, 1, 300, INSET), 0)
  // SVG 被浏览器等比缩放后，鼠标位置要换算回画布坐标
  assert.equal(dash.svgOffsetX(100, 0, 760, 760), 100)
  assert.equal(dash.svgOffsetX(50, 0, 380, 760), 100)
  assert.equal(dash.svgOffsetX(190, 100, 380, 760), 180)
})

test('横轴日期：短格式，只标首、中、末；长区间多标两个', () => {
  assert.equal(dash.shortDate('2026-12-19'), '12-19')
  assert.deepEqual(dash.xAxisLabels([]), [])
  assert.deepEqual(dash.xAxisLabels(['2026-12-19', '2026-12-20']), [
    { index: 0, label: '12-19' }, { index: 1, label: '12-20' },
  ])
  const month = Array.from({ length: 30 }, (_, index) => `2026-11-${String(index + 1).padStart(2, '0')}`)
  assert.deepEqual(dash.xAxisLabels(month).map(item => item.index), [0, 14, 29])
  const quarter = Array.from({ length: 90 }, (_, index) => `d${index}`)
  assert.deepEqual(dash.xAxisLabels(quarter).map(item => item.index), [0, 22, 44, 66, 89])
})

test('从级别卡片下钻到清单保留环境与未关闭口径，含已上线开关可往返', () => {
  const scope = { businessLineCode: 'BL000012', environmentCode: 'PROD', sourceType: 'AGENT_PATROL' }
  for (const includeReleased of [false, true]) {
    const query = dash.drillQuery({ ...scope, includeReleased }, 'P1')
    assert.deepEqual(query, { ...scope, severity: 'P1', openOnly: 'true', includeReleased: String(includeReleased) })
    const filter = dash.readDrillFilters(query)
    assert.deepEqual(filter, { ...scope, severity: 'P1', openOnly: true, includeReleased, nature: '', handlingStatus: '', overdue: false, asOf: '' })
    assert.deepEqual(dash.ticketScopeParams(filter), { ...scope, severity: 'P1', openOnly: true, includeReleased })
    assert.equal(dash.statusInScope('RELEASED', filter), includeReleased)
    assert.equal(dash.statusInScope('CLOSED', filter), false)
    assert.equal(dash.statusInScope('PENDING_DEV', filter), true)
  }
  assert.deepEqual(dash.drillQuery({ environmentCode: '' }, 'P2'), { severity: 'P2', openOnly: 'true', includeReleased: 'false' })
})

test('旧链接保留全部状态，不把字符串 false 当真；清空条件后返回页面不会带回上次下钻', () => {
  const legacy = dash.readDrillFilters({ severity: ['P0'], openOnly: 'false', includeReleased: 'true' })
  assert.equal(legacy.openOnly, false)
  assert.equal(legacy.includeReleased, false)
  assert.equal(dash.statusInScope('CLOSED', legacy), true)
  assert.deepEqual(dash.ticketScopeParams(legacy), { severity: 'P0' })
  const drill = { ...dash.drillQuery({ environmentCode: 'PROD', includeReleased: true }, 'P0'), ticketId: '7' }
  const test = dash.replaceDrillQuery(drill, { ...dash.readDrillFilters(drill), environmentCode: 'TEST', includeReleased: false })
  assert.deepEqual(test, { ...drill, environmentCode: 'TEST', includeReleased: 'false' })
  const cleared = dash.replaceDrillQuery(test, dash.readDrillFilters({}))
  assert.deepEqual(cleared, { ticketId: '7' })
  assert.deepEqual(dash.ticketScopeParams(dash.readDrillFilters(cleared)), {})
  assert.equal(dash.readDrillFilters({ severity: 'P3' }).severity, 'P3')
  assert.equal(dash.readDrillFilters({ severity: 'P4' }).severity, '')
})

test('只有巡检中心查看权限时禁用下钻，不调用需要工单权限的选项接口', () => {
  const page = readFileSync(new URL('../src/views/intake/PatrolDashboardView.vue', import.meta.url), 'utf8')
  assert.ok(page.includes("auth.hasPermission('demand:ticket:view')"))
  assert.match(page, /:disabled="!canDrill/)
  assert.match(page, /function goToTickets[^}]*if \(!canDrill\.value/)
  assert.ok(!page.includes('fetchIterationTicketOptions'))
})

test('级别色调与折线颜色固定：P0 红、P1 橙、P2 灰', () => {
  assert.deepEqual([dash.severityTone('P0'), dash.severityTone('P1'), dash.severityTone('P2')], ['danger', 'warning', 'info'])
  assert.deepEqual(Object.keys(dash.SEVERITY_COLORS), ['P0', 'P1', 'P2', 'P3'])
  assert.deepEqual(dash.TREND_METRICS.map(item => item.code), ['newCount', 'closedCount', 'openCount'])
  assert.deepEqual(dash.TREND_RANGE_OPTIONS, [30, 90])
})

test('巡检处置筛选与统计时刻完整下钻，清空时移除', () => {
  const filter = { businessLineCode: 'BL000012', environmentCode: 'PROD', nature: 'IMPROVEMENT',
    handlingStatus: 'IMPROVEMENT', sourceType: 'AGENT_PATROL', overdue: true, asOf: '2026-12-21T01:00:00.123456',
    openOnly: true, includeReleased: true, severity: 'P3' }
  const route = dash.drillQuery(filter, 'P3')
  assert.deepEqual(dash.ticketScopeParams(dash.readDrillFilters(route)), filter)
  assert.deepEqual(dash.replaceDrillQuery(route, {}), {})
  assert.equal(dash.readDrillFilters({ asOf: 'bad' }).asOf, '')
  assert.deepEqual(dash.buildTrendSeries([point('2026-12-21', 'P3', 1, 0, 3)], 'openCount').values.P3, [3])
})
