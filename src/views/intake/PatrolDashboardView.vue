<script setup lang="ts">
/**
 * 巡检中心（REQ-8537152e）：四个级别的当前问题数、超时提示与历史趋势。
 * 统计口径是迭代工单，聚合在后端实时完成；页面只做筛选、展示与下钻。
 * 「Agent团队」下的独立菜单（/agents/patrol-center，agent:patrol-center:view），点级别卡片下钻到工单中心。项目没有图表库，趋势用页面内 SVG 画。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { fetchTicketDashboardOptions, fetchTicketDashboardOverview, fetchTicketDashboardTrend } from '@/api/patrol'
import { businessLineLabel } from '@/constants/businessLine'
import { useAuthStore } from '@/stores/auth'
import type {
  TicketDashboardOptions,
  TicketDashboardOverview,
  TicketDashboardQuery,
  TicketDashboardSeverityCount,
  TicketDashboardTrend,
} from '@/types/patrol'
import { localTime } from '@/views/agent/agentPresentation'
import PatrolQueue from '@/views/ops/patrol/PatrolQueue.vue'
import PatrolPreviewDialog from '@/views/ops/patrol/PatrolPreviewDialog.vue'
import { NATURES, STATUSES } from '@/views/ops/patrol/patrolAssessment'
import { TICKET_SOURCE_LABELS } from './iterationTicket'
import {
  DASHBOARD_SEVERITIES,
  SEVERITY_COLORS,
  TREND_METRICS,
  TREND_RANGE_OPTIONS,
  axisTicks,
  buildTrendSeries,
  drillQuery,
  linePath,
  nearestIndex,
  niceMax,
  pointX,
  severityTone,
  svgOffsetX,
  valueY,
  xAxisLabels,
  type DashboardSeverity,
  type Inset,
  type TrendMetric,
} from './patrolDashboard'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const canDrill = computed(() => auth.hasPermission('demand:ticket:view'))

const canQueue = computed(() => auth.hasAnyPermission(['demand:ticket:view', 'ops:system-alert:view', 'ops:system-alert:manage', 'agent:signal-incident:view']))
const view = ref('tickets')
const viewChosen = ref(false)
const queue = ref<InstanceType<typeof PatrolQueue>>()
const trial = ref(false)
const filters = ref({ businessLineCode: '', environmentCode: '', sourceType: '', nature: '', handlingStatus: '', overdue: false, includeReleased: false })
const days = ref(30)
const metric = ref<TrendMetric>('openCount')
const loading = ref(false)
const overview = ref<TicketDashboardOverview | null>(null)
const trend = ref<TicketDashboardTrend | null>(null)
const options = ref<TicketDashboardOptions>({ businessLines: [] })

/** 当前卡片和下钻共用同一份查询。趋势沿用同一个截止时刻。 */
const query = computed<TicketDashboardQuery>(() => ({
  businessLineCode: filters.value.businessLineCode || undefined,
  environmentCode: filters.value.environmentCode || undefined,
  sourceType: filters.value.sourceType || undefined,
  includeReleased: filters.value.includeReleased,
  nature: filters.value.nature || undefined,
  handlingStatus: filters.value.handlingStatus || undefined,
  overdue: filters.value.overdue || undefined,
}))

const sourceChoices = Object.entries(TICKET_SOURCE_LABELS).map(([value, label]) => ({ value, label }))

/** 环境下拉：选了业务线就是它支持的环境，没选是所有业务线环境的并集。 */
const environmentChoices = computed(() => {
  const lines = filters.value.businessLineCode
    ? options.value.businessLines.filter(line => line.code === filters.value.businessLineCode)
    : options.value.businessLines
  return [...new Set(lines.flatMap(line => line.environments).filter(Boolean))]
})

const asOfText = computed(() => (overview.value ? localTime(overview.value.asOf) : '—'))

/** 当前口径下是否把「已上线」也算作未关闭。 */
const openScopeText = computed(() => (filters.value.includeReleased
  ? '含已上线、未关闭的工单'
  : '不含已关闭与已上线的工单'))

function severityCount(severity: string): TicketDashboardSeverityCount | null {
  return overview.value?.severities.find(item => item.severity === severity) || null
}

function onLineChange() {
  if (filters.value.environmentCode && !environmentChoices.value.includes(filters.value.environmentCode)) {
    filters.value.environmentCode = ''
  }
}

async function loadOptions() {
  try {
    options.value = await fetchTicketDashboardOptions()
    if (!viewChosen.value && canQueue.value && options.value.queueDefault) view.value = 'queue'
  } catch { /* 下拉加载失败不阻塞统计 */ }
}

let requestId = 0
async function load() {
  const id = ++requestId
  loading.value = true
  try {
    const params = query.value
    const overviewData = await fetchTicketDashboardOverview(params)
    if (id !== requestId) return
    const trendData = await fetchTicketDashboardTrend({ ...params, asOf: overviewData.asOf }, days.value)
    if (id !== requestId) return
    overview.value = overviewData
    trend.value = trendData
    hoverIndex.value = null
  } catch (err) {
    if (id !== requestId) return
    overview.value = null
    trend.value = null
    ElMessage.error(err instanceof Error ? err.message : '加载巡检中心数据失败')
  } finally {
    if (id === requestId) loading.value = false
  }
}

/** 下钻：带着当前筛选与点击的级别去工单中心。 */
function goToTickets(severity: string) {
  if (!canDrill.value || loading.value || !overview.value) return
  void router.push({ name: 'demands-tickets', query: drillQuery({ ...query.value, asOf: overview.value.asOf }, severity) })
}

// ---- 趋势图：页面内 SVG，画布按 viewBox 等比缩放 ----
const CHART = { width: 760, height: 280 }
const INSET: Inset = { left: 44, right: 16, top: 16, bottom: 28 }

const series = computed(() => buildTrendSeries(trend.value?.points, metric.value))
const chartMax = computed(() => niceMax(DASHBOARD_SEVERITIES.flatMap(severity => series.value.values[severity])))
const ticks = computed(() => axisTicks(chartMax.value))
const xLabels = computed(() => xAxisLabels(series.value.dates))
const paths = computed(() => {
  const result = {} as Record<DashboardSeverity, string>
  for (const severity of DASHBOARD_SEVERITIES) {
    result[severity] = linePath(series.value.values[severity], chartMax.value, CHART.width, CHART.height, INSET)
  }
  return result
})
const metricLabel = computed(() => TREND_METRICS.find(item => item.code === metric.value)?.label || '')

const hoverIndex = ref<number | null>(null)
const hoverPoint = computed(() => {
  if (hoverIndex.value == null || !series.value.dates.length) return null
  const index = Math.min(hoverIndex.value, series.value.dates.length - 1)
  return {
    x: pointX(index, series.value.dates.length, CHART.width, INSET),
    date: series.value.dates[index],
    values: series.value.values,
  }
})
const hoverOnRight = computed(() => (hoverPoint.value?.x || 0) > CHART.width / 2)

function onChartMove(event: MouseEvent) {
  if (!series.value.dates.length) return
  const box = (event.currentTarget as SVGElement).getBoundingClientRect()
  const offsetX = svgOffsetX(event.clientX, box.left, box.width, CHART.width)
  hoverIndex.value = nearestIndex(offsetX, series.value.dates.length, CHART.width, INSET)
}

onMounted(loadOptions)
// KeepAlive 返回时保留原筛选并刷新数据，离开页面时不监听其他页面的查询参数。
watch(() => route.name === 'agent-patrol-center' && (view.value === 'tickets' || !canQueue.value) ? [query.value, days.value] : null, active => {
  if (active) void load()
  else requestId++
}, { immediate: true })
</script>

<template>
  <section class="page-card patrol-center">
    <div class="page-header">
      <div>
        <h2>巡检中心</h2>
        <p class="subtitle">{{ canQueue && view === 'queue' ? '按风险和时限跟进巡检发现' : '按工单统计未关闭、超时和历史变化' + (overview ? ' · ' + asOfText : '') }}</p>
      </div>
      <div class="header-actions">
        <el-button v-if="canQueue" @click="trial = true">分级试算</el-button>
        <el-button @click="canQueue && view === 'queue' ? queue?.load() : load()">刷新</el-button>
      </div>
    </div>

    <el-radio-group v-if="canQueue" v-model="view" aria-label="巡检视图" @change="viewChosen = true">
      <el-radio-button value="queue">待处理</el-radio-button>
      <el-radio-button value="tickets">工单统计</el-radio-button>
    </el-radio-group>
    <PatrolQueue v-if="canQueue" v-show="view === 'queue'" ref="queue" :active="view === 'queue'" :lines="options.businessLines" />
    <PatrolPreviewDialog v-if="canQueue" v-model="trial" :lines="options.businessLines" :line="filters.businessLineCode" :env="filters.environmentCode" />

    <template v-if="!canQueue || view === 'tickets'">
    <el-form inline class="filter-form" @submit.prevent="load">
      <el-form-item label="业务线">
        <el-select v-model="filters.businessLineCode" placeholder="全部业务线" clearable filterable class="filter-select" @change="onLineChange">
          <el-option
            v-for="line in options.businessLines"
            :key="line.code"
            :label="businessLineLabel(line.code, line.name)"
            :value="line.code"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="环境">
        <el-select v-model="filters.environmentCode" placeholder="全部环境" clearable class="filter-select-narrow">
          <el-option v-for="code in environmentChoices" :key="code" :label="code" :value="code" />
        </el-select>
      </el-form-item>
      <el-form-item label="来源">
        <el-select v-model="filters.sourceType" placeholder="全部来源" clearable class="filter-select-narrow">
          <el-option v-for="item in sourceChoices" :key="item.value" :label="item.label" :value="item.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="性质">
        <el-select v-model="filters.nature" placeholder="全部性质" clearable class="filter-select-narrow">
          <el-option v-for="(label, key) in NATURES" :key="key" :label="label" :value="key" />
        </el-select>
      </el-form-item>
      <el-form-item label="处置状态">
        <el-select v-model="filters.handlingStatus" placeholder="全部状态" clearable class="filter-select-narrow">
          <el-option v-for="(label, key) in STATUSES" :key="key" :label="label" :value="key" />
        </el-select>
      </el-form-item>
      <el-form-item><el-checkbox v-model="filters.overdue">处置曾超时</el-checkbox></el-form-item>
      <el-form-item>
        <el-checkbox v-model="filters.includeReleased">已上线也算未关闭</el-checkbox>
      </el-form-item>
      <el-form-item>
        <el-button @click="load">查询</el-button>
      </el-form-item>
    </el-form>

    <!-- 当前问题：四张级别卡片，点击下钻到工单中心 -->
    <div v-loading="loading" class="severity-cards">
      <button
        v-for="severity in DASHBOARD_SEVERITIES"
        :key="severity"
        type="button"
        class="severity-card"
        :disabled="!canDrill || loading || !overview"
        :style="{ '--tone': SEVERITY_COLORS[severity] }"
        @click="goToTickets(severity)"
      >
        <div class="card-head">
          <el-tag :type="severityTone(severity)" effect="dark" size="small">{{ severity }}</el-tag>
          <span class="card-title">{{ severity }} 级问题</span>
        </div>
        <div class="card-count">{{ severityCount(severity)?.openCount ?? '—' }}</div>
        <div class="card-sub">
          <span :class="{ hot: (severityCount(severity)?.respondOverdue ?? 0) > 0 }">响应超时 {{ severityCount(severity)?.respondOverdue ?? 0 }}</span>
          <span :class="{ hot: (severityCount(severity)?.resolveOverdue ?? 0) > 0 }">解决超时 {{ severityCount(severity)?.resolveOverdue ?? 0 }}</span>
        </div>
        <div class="card-hint">{{ canDrill ? '查看该级别的未关闭工单' : '无工单查看权限' }}</div>
      </button>
      <button type="button" class="severity-card summary-card" :disabled="!canDrill || loading || !overview" @click="goToTickets('')">
        <div class="card-head">
          <span class="card-title">合计</span>
        </div>
        <div class="card-count">{{ overview?.openTotal ?? '—' }}</div>
        <div class="card-sub">
          <span :class="{ hot: (overview?.respondOverdueTotal ?? 0) > 0 }">响应超时 {{ overview?.respondOverdueTotal ?? 0 }}</span>
          <span :class="{ hot: (overview?.resolveOverdueTotal ?? 0) > 0 }">解决超时 {{ overview?.resolveOverdueTotal ?? 0 }}</span>
        </div>
        <div class="card-hint">{{ openScopeText }}</div>
      </button>
    </div>

    <!-- 历史趋势：四条级别折线 -->
    <div class="trend-card">
      <div class="trend-head">
        <div>
          <h3>历史趋势</h3>
          <p class="muted">
            近 {{ days }} 天<template v-if="trend">（{{ trend.fromDate }} 至 {{ trend.toDate }}）</template>，按 {{ trend?.timeZone || 'Asia/Shanghai' }} 自然日统计。
            日末存量{{ openScopeText }}，按当日等级还原。
            <template v-if="trend?.legacyHistory">{{ trend.cutoverDate ? trend.cutoverDate + ' 切换前' : '部分旧工单' }}缺少历史快照，按可查记录估算。</template>
          </p>
        </div>
        <div class="trend-controls">
          <el-radio-group v-model="days" size="small">
            <el-radio-button v-for="option in TREND_RANGE_OPTIONS" :key="option" :value="option">{{ option }} 天</el-radio-button>
          </el-radio-group>
          <el-radio-group v-model="metric" size="small">
            <el-radio-button v-for="item in TREND_METRICS" :key="item.code" :value="item.code">{{ item.label }}</el-radio-button>
          </el-radio-group>
        </div>
      </div>

      <div class="chart-wrap">
        <svg
          v-if="series.dates.length"
          :viewBox="`0 0 ${CHART.width} ${CHART.height}`"
          class="trend-chart"
          role="img"
          :aria-label="`近 ${days} 天${metricLabel}趋势`"
          @mousemove="onChartMove"
          @mouseleave="hoverIndex = null"
        >
          <g>
            <line
              v-for="tick in ticks"
              :key="tick"
              :x1="INSET.left"
              :x2="CHART.width - INSET.right"
              :y1="valueY(tick, chartMax, CHART.height, INSET)"
              :y2="valueY(tick, chartMax, CHART.height, INSET)"
              :class="['grid-line', { zero: tick === 0 }]"
            />
            <text
              v-for="tick in ticks"
              :key="`label-${tick}`"
              :x="INSET.left - 8"
              :y="valueY(tick, chartMax, CHART.height, INSET) + 4"
              text-anchor="end"
              class="tick-label"
            >{{ tick }}</text>
          </g>
          <text
            v-for="item in xLabels"
            :key="`x-${item.index}`"
            :x="pointX(item.index, series.dates.length, CHART.width, INSET)"
            :y="CHART.height - 8"
            text-anchor="middle"
            class="tick-label"
          >{{ item.label }}</text>
          <path
            v-for="severity in DASHBOARD_SEVERITIES"
            :key="severity"
            :d="paths[severity]"
            fill="none"
            :stroke="SEVERITY_COLORS[severity]"
            stroke-width="2"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <g v-if="hoverPoint">
            <line
              :x1="hoverPoint.x"
              :x2="hoverPoint.x"
              :y1="INSET.top"
              :y2="CHART.height - INSET.bottom"
              class="hover-line"
            />
            <circle
              v-for="severity in DASHBOARD_SEVERITIES"
              :key="severity"
              :cx="hoverPoint.x"
              :cy="valueY(hoverPoint.values[severity][Math.min(hoverIndex ?? 0, series.dates.length - 1)], chartMax, CHART.height, INSET)"
              r="4"
              :fill="SEVERITY_COLORS[severity]"
            />
          </g>
        </svg>
        <div v-else class="chart-empty">{{ loading ? '正在加载…' : '所选范围内没有工单数据' }}</div>

        <div v-if="hoverPoint" class="chart-tooltip" :class="{ onRight: hoverOnRight }">
          <strong>{{ hoverPoint.date }}</strong>
          <div v-for="severity in DASHBOARD_SEVERITIES" :key="severity" class="tooltip-row">
            <i :style="{ background: SEVERITY_COLORS[severity] }" />
            <span>{{ severity }}</span>
            <b>{{ hoverPoint.values[severity][Math.min(hoverIndex ?? 0, series.dates.length - 1)] }}</b>
          </div>
          <div class="tooltip-foot">{{ metricLabel }}</div>
        </div>

        <div class="legend">
          <span v-for="severity in DASHBOARD_SEVERITIES" :key="severity" class="legend-item">
            <i :style="{ background: SEVERITY_COLORS[severity] }" />{{ severity }}
          </span>
        </div>
      </div>
    </div>
    </template>
  </section>
</template>

<style scoped>
.patrol-center { display: flex; flex-direction: column; gap: 16px; padding: clamp(14px, 1.55vw, 24px); min-width: 0; }
.page-header { margin-bottom: 0; flex-wrap: wrap; gap: 12px; }
.page-header h2 { margin: 0; line-height: 1.4; font-size: 20px; }
.subtitle { margin: 4px 0 0; font-size: 13px; color: var(--el-text-color-secondary); line-height: 1.6; }
.header-actions { display: flex; gap: 8px; }
.filter-form { margin-bottom: 0; }
.filter-select { width: 240px; }
.filter-select-narrow { width: 140px; }
.muted { margin: 4px 0 0; color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.6; }

.severity-cards { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
.severity-card {
  display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; text-align: left;
  background: var(--el-bg-color); border: 1px solid var(--el-border-color-lighter); border-top: 3px solid var(--tone, var(--el-border-color));
  border-radius: 6px; font: inherit; color: inherit; cursor: pointer; transition: box-shadow 0.15s ease, transform 0.15s ease;
}
.severity-card:disabled { cursor: default; }
.severity-card:enabled:hover { box-shadow: var(--el-box-shadow-light); transform: translateY(-1px); }
.severity-card:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
.card-head { display: flex; align-items: center; gap: 8px; color: var(--el-text-color-regular); font-size: 14px; }
.card-title { font-weight: 600; }
.card-count { font-size: 32px; font-weight: 600; line-height: 1.1; font-variant-numeric: tabular-nums; }
.card-sub { display: flex; gap: 14px; color: var(--el-text-color-secondary); font-size: 13px; }
.card-sub .hot { color: var(--el-color-danger); font-weight: 600; }
.card-hint { color: var(--el-text-color-placeholder); font-size: 12px; }

.trend-card { padding: 14px 16px 10px; background: var(--el-bg-color); border: 1px solid var(--el-border-color-lighter); border-radius: 6px; }
.trend-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.trend-head h3 { margin: 0; font-size: 15px; }
.trend-controls { display: flex; gap: 8px; flex-wrap: wrap; }
.chart-wrap { position: relative; margin-top: 8px; }
.trend-chart { display: block; width: 100%; height: auto; }
.grid-line { stroke: var(--el-border-color-lighter); stroke-width: 1; }
.grid-line.zero { stroke: var(--el-border-color); }
.tick-label { fill: var(--el-text-color-secondary); font-size: 11px; }
.hover-line { stroke: var(--el-border-color-darker); stroke-dasharray: 4 3; }
.chart-empty { display: flex; align-items: center; justify-content: center; height: 220px; color: var(--el-text-color-secondary); font-size: 13px; }
.chart-tooltip {
  position: absolute; top: 4px; left: 56px; z-index: 1; min-width: 132px; padding: 8px 10px;
  background: var(--el-bg-color-overlay); border: 1px solid var(--el-border-color-lighter); border-radius: 4px;
  box-shadow: var(--el-box-shadow-light); font-size: 12px; pointer-events: none;
}
.chart-tooltip.onRight { left: auto; right: 24px; }
.tooltip-row { display: flex; align-items: center; gap: 6px; margin-top: 4px; color: var(--el-text-color-regular); }
.tooltip-row i { width: 10px; height: 2px; border-radius: 1px; }
.tooltip-row b { margin-left: auto; font-variant-numeric: tabular-nums; }
.tooltip-foot { margin-top: 4px; color: var(--el-text-color-secondary); }
.legend { display: flex; gap: 16px; margin: 4px 0 0 44px; color: var(--el-text-color-secondary); font-size: 12px; }
.legend-item { display: inline-flex; align-items: center; gap: 6px; }
.legend-item i { width: 16px; height: 2px; border-radius: 1px; }

@media (max-width: 1100px) {
  .severity-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
