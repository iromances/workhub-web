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

test('趋势点整理成按级别的三组序列，缺的日期与级别补零', () => {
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
  assert.deepEqual(dash.buildTrendSeries(null, 'openCount'), { dates: [], values: { P0: [], P1: [], P2: [] } })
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

test('下钻带上筛选与级别；列表没有环境筛选，所以环境不带给工单中心', () => {
  assert.deepEqual(dash.drillQuery({}, 'P0'), { severity: 'P0' })
  assert.deepEqual(dash.drillQuery({ businessLineCode: 'BL000012', environmentCode: 'PROD', sourceType: 'AGENT_PATROL' }, 'P1'),
    { severity: 'P1', businessLineCode: 'BL000012', sourceType: 'AGENT_PATROL' })
  assert.deepEqual(dash.drillQuery({ businessLineCode: undefined, environmentCode: '', sourceType: undefined }, 'P2'), { severity: 'P2' })
})

test('级别色调与折线颜色固定：P0 红、P1 橙、P2 灰', () => {
  assert.deepEqual([dash.severityTone('P0'), dash.severityTone('P1'), dash.severityTone('P2')], ['danger', 'warning', 'info'])
  assert.deepEqual(Object.keys(dash.SEVERITY_COLORS), ['P0', 'P1', 'P2'])
  assert.deepEqual(dash.TREND_METRICS.map(item => item.code), ['newCount', 'closedCount', 'openCount'])
  assert.deepEqual(dash.TREND_RANGE_OPTIONS, [30, 90])
})
