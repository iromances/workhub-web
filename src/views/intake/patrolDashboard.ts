import type { LocationQuery } from 'vue-router'
import type { IterationTicketQuery } from '@/types/iteration-ticket'
import type { TicketDashboardQuery, TicketDashboardTrendPoint } from '@/types/patrol'

/**
 * 巡检中心的纯逻辑（REQ-8537152e，v1.16 前叫问题驾驶舱）：把后端的趋势点整理成画折线用的序列，并计算页面内 SVG 的坐标。
 * 统计口径在后端；页面没有图表库，折线用 SVG 直接画。
 */

export const DASHBOARD_SEVERITIES = ['P0', 'P1', 'P2', 'P3'] as const
export type DashboardSeverity = (typeof DASHBOARD_SEVERITIES)[number]

export type TrendMetric = 'newCount' | 'closedCount' | 'openCount'

export const TREND_METRICS: { code: TrendMetric; label: string }[] = [
  { code: 'newCount', label: '每日新增' },
  { code: 'closedCount', label: '每日关闭' },
  { code: 'openCount', label: '日末未关闭' },
]

export const TREND_RANGE_OPTIONS = [30, 90]

export const SEVERITY_COLORS: Record<DashboardSeverity, string> = {
  P0: '#f56c6c',
  P1: '#e6a23c',
  P2: '#64748b',
  P3: '#148879',
}

export interface TrendSeries {
  /** 升序去重的日期。 */
  dates: string[]
  values: Record<DashboardSeverity, number[]>
}

/** 某个指标下，趋势点整理成按级别的四组序列；缺的日期与级别补零。 */
export function buildTrendSeries(points: TicketDashboardTrendPoint[] | null | undefined, metric: TrendMetric): TrendSeries {
  const valid = (points || []).filter(Boolean)
  const dates = [...new Set(valid.map(point => point.date))].sort()
  const values = { P0: [], P1: [], P2: [], P3: [] } as Record<DashboardSeverity, number[]>
  for (const severity of DASHBOARD_SEVERITIES) {
    const byDate = new Map<string, number>()
    for (const point of valid) {
      if (point.severity === severity) byDate.set(point.date, Number(point[metric]) || 0)
    }
    values[severity] = dates.map(date => byDate.get(date) || 0)
  }
  return { dates, values }
}

/** 纵轴上限：取一个不小于最大值的“整齐”数（1、2、5 乘以 10 的幂），最大值为 0 时取 1。 */
export function niceMax(values: number[]): number {
  const max = values.reduce((left, right) => Math.max(left, Number(right) || 0), 0)
  if (max <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(max))
  for (const factor of [1, 2, 5, 10]) {
    if (factor * magnitude >= max) return factor * magnitude
  }
  return magnitude * 10
}

/** 纵轴刻度：从 0 到上限等分，优先 4 格、其次 5 格、2 格，保证每格是整数；上限不到 2 时按半格画。 */
export function axisTicks(max: number): number[] {
  for (const count of [4, 5, 2]) {
    const step = max / count
    if (Number.isInteger(step)) {
      return Array.from({ length: count + 1 }, (_, index) => index * step)
    }
  }
  return [0, Number((max / 2).toFixed(2)), max]
}

/** 画图区内边距：左边留给纵轴刻度，下边留给日期。 */
export interface Inset {
  left: number
  right: number
  top: number
  bottom: number
}

/**
 * 折线路径：值域 [0, max] 映射到画布 width × height 去掉内边距后的内框。
 * 只有一个点时落在内框正中。
 */
export function linePath(values: number[], max: number, width: number, height: number, inset: Inset): string {
  if (!values.length) return ''
  const innerHeight = height - inset.top - inset.bottom
  const points = values.map((value, index) => {
    const x = pointX(index, values.length, width, inset)
    const ratio = max > 0 ? Math.min(Math.max((Number(value) || 0) / max, 0), 1) : 0
    const y = inset.top + innerHeight * (1 - ratio)
    return `${x.toFixed(1)} ${y.toFixed(1)}`
  })
  return `M ${points.join(' L ')}`
}

/** 某个值（0 到 max）对应的纵坐标。 */
export function valueY(value: number, max: number, height: number, inset: Inset): number {
  const innerHeight = height - inset.top - inset.bottom
  const ratio = max > 0 ? Math.min(Math.max(value / max, 0), 1) : 0
  return inset.top + innerHeight * (1 - ratio)
}

/** 某个下标对应的横坐标。 */
export function pointX(index: number, count: number, width: number, inset: Inset): number {
  const innerWidth = width - inset.left - inset.right
  if (count <= 1) return inset.left + innerWidth / 2
  return inset.left + (index * innerWidth) / (count - 1)
}

/** 鼠标在画布上的横坐标对应的下标：取最近的点。 */
export function nearestIndex(offsetX: number, count: number, width: number, inset: Inset): number {
  if (count <= 1) return 0
  const innerWidth = width - inset.left - inset.right
  const ratio = Math.min(Math.max((offsetX - inset.left) / innerWidth, 0), 1)
  return Math.round(ratio * (count - 1))
}

/** 鼠标在页面上的位置换算成画布坐标（SVG 按宽度等比缩放）。 */
export function svgOffsetX(clientX: number, boundingLeft: number, boundingWidth: number, width: number): number {
  if (boundingWidth <= 0) return 0
  return ((clientX - boundingLeft) * width) / boundingWidth
}

/** '2026-12-19' → '12-19'。 */
export function shortDate(date: string): string {
  return date.length >= 10 ? date.slice(5) : date
}

/** 横轴只标首日、中间、末日（30 天以上多标两个）。 */
export function xAxisLabels(dates: string[]): { index: number; label: string }[] {
  if (!dates.length) return []
  if (dates.length <= 2) return dates.map((date, index) => ({ index, label: shortDate(date) }))
  if (dates.length <= 31) {
    const middle = Math.floor((dates.length - 1) / 2)
    return [0, middle, dates.length - 1].map(index => ({ index, label: shortDate(dates[index]) }))
  }
  const step = Math.floor((dates.length - 1) / 4)
  return [0, step, step * 2, step * 3, dates.length - 1].map(index => ({ index, label: shortDate(dates[index]) }))
}

const scopeFields = ['businessLineCode', 'environmentCode', 'sourceType', 'severity', 'nature', 'handlingStatus', 'asOf'] as const

/** 旧链接没有 openOnly，仍查看全部状态。只接受明确的 true，避免把字符串 false 当作真。 */
export function readDrillFilters(query: LocationQuery) {
  function param(key: string) {
    const raw = query[key]
    return ((Array.isArray(raw) ? raw[0] : raw) || '').trim()
  }
  const openOnly = param('openOnly') === 'true'
  return {
    businessLineCode: param('businessLineCode'),
    environmentCode: param('environmentCode'),
    sourceType: param('sourceType'),
    nature: param('nature'),
    handlingStatus: param('handlingStatus'),
    overdue: param('overdue') === 'true',
    asOf: /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,9})?)?$/.test(param('asOf')) ? param('asOf') : '',
    severity: DASHBOARD_SEVERITIES.find(level => level === param('severity')) || '',
    openOnly,
    includeReleased: openOnly && param('includeReleased') === 'true',
  }
}

/** 清单查询和地址栏共用筛选范围，空条件不传。 */
export function ticketScopeParams(filter: IterationTicketQuery): IterationTicketQuery {
  const params: IterationTicketQuery = {}
  for (const key of scopeFields) {
    if (filter[key]) params[key] = filter[key]
  }
  if (filter.overdue) params.overdue = true
  if (filter.openOnly) {
    params.openOnly = true
    params.includeReleased = !!filter.includeReleased
  }
  return params
}

function scopeQuery(filter: IterationTicketQuery): Record<string, string> {
  return Object.fromEntries(Object.entries(ticketScopeParams(filter)).map(([key, value]) => [key, String(value)]))
}

/** 下钻到工单中心：带上当前筛选、点击的级别与未关闭口径。 */
export function drillQuery(query: TicketDashboardQuery, severity: string): Record<string, string> {
  return scopeQuery({ ...query, severity, openOnly: true })
}

/** 删除失效的下钻字段并保留 ticketId 等无关深链参数。 */
export function replaceDrillQuery(query: LocationQuery, filter: IterationTicketQuery): LocationQuery {
  const next = { ...query }
  for (const key of [...scopeFields, 'openOnly', 'includeReleased', 'overdue']) delete next[key]
  return { ...next, ...scopeQuery(filter) }
}

export function statusInScope(status: string, filter: IterationTicketQuery): boolean {
  return !filter.openOnly || (status !== 'CLOSED' && (status !== 'RELEASED' || !!filter.includeReleased))
}

export function severityTone(severity: string): 'danger' | 'warning' | 'info' | 'success' {
  if (severity === 'P0') return 'danger'
  if (severity === 'P1') return 'warning'
  if (severity === 'P3') return 'success'
  return 'info'
}
