<script setup lang="ts">
import { computed, onActivated, onDeactivated, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { fetchPatrolAssessments } from '@/api/patrol'
import { businessLineLabel } from '@/constants/businessLine'
import type { PatrolAction, PatrolItem, PatrolMetrics, PatrolPage, PatrolQuery } from '@/types/patrol-assessment'
import type { TicketDashboardOptions } from '@/types/patrol'
import { localTime } from '@/views/agent/agentPresentation'
import { DASHBOARD_SEVERITIES, severityTone } from '@/views/intake/patrolDashboard'
import { ACTIONS, MODES, NATURES, STATUSES, errorMessage, mainAction, remaining } from './patrolAssessment'
import PatrolMetricsDialog from './PatrolMetricsDialog.vue'
import PatrolAssessmentDrawer from './PatrolAssessmentDrawer.vue'

const props = defineProps<{ lines: TicketDashboardOptions['businessLines']; active: boolean }>()
const route = useRoute()
const lanes = [
  { value: '', label: '全部', count: 'total' },
  { value: 'IMMEDIATE', label: '立即行动', count: 'immediate' },
  { value: 'PENDING', label: '待核实', count: 'pending' },
  { value: 'UNCLAIMED', label: '无人接手', count: 'unclaimed' },
  { value: 'DUE_SOON', label: '一小时内到期', count: 'dueSoon' },
  { value: 'OVERDUE', label: '曾超时', count: 'overdue' },
  { value: 'RECHECK', label: '待复查与确认', count: 'rechecks' },
  { value: 'UNSCHEDULED', label: '改进待排期', count: 'unscheduled' },
] as const
const lane = ref('')
const metrics = ref(false)
function receipts(row: PatrolMetrics) {
  filters.value = { businessLineCode: row.businessLineCode, environmentCode: row.environmentCode, includeClosed: true }
  lane.value = 'UNDELIVERED'
}
const filters = ref<PatrolQuery>({})
const page = ref(1)
const size = ref(20)
const data = ref<PatrolPage>()
const busy = ref(false)
const error = ref('')
const selected = ref<number>()
const initialAction = ref<PatrolAction>()
const lineName = ref('')
const now = ref(Date.now())
let clockOffset = 0
let timer: ReturnType<typeof setInterval> | undefined
function start() {
  if (!timer) timer = setInterval(() => { now.value = Date.now() + clockOffset }, 30000)
}
function stop() { clearInterval(timer); timer = undefined }
onActivated(start)
onDeactivated(stop)
onUnmounted(stop)
const environments = computed(() => [...new Set(props.lines
  .filter(line => !filters.value.businessLineCode || filters.value.businessLineCode === line.code)
  .flatMap(line => line.environments).filter(Boolean))])
const names = computed(() => new Map(props.lines.map(line => [line.code, line.name])))
let revision = 0
async function load() {
  if (!props.active || route.name !== 'agent-patrol-center') return
  const id = ++revision
  busy.value = true
  error.value = ''
  try {
    const value = await fetchPatrolAssessments({ ...filters.value, lane: lane.value || undefined, page: page.value, pageSize: size.value })
    if (id !== revision) return
    if (page.value > 1 && !value.items.length) {
      page.value = Math.max(1, Math.ceil(value.total / size.value))
      return
    }
    data.value = value
    now.value = Date.parse(value.asOf)
    clockOffset = now.value - Date.now()
    start()
  } catch (err) {
    if (id !== revision) return
    data.value = undefined
    error.value = errorMessage(err, '待处理事项加载失败')
  } finally { if (id === revision) busy.value = false }
}
watch([filters, lane, size], () => { page.value = 1 }, { deep: true, flush: 'sync' })
watch([filters, page, lane, size, () => props.active, () => route.name], () => {
  if (props.active && route.name === 'agent-patrol-center') void load()
  else { revision++; stop() }
}, { deep: true, immediate: true })
function open(row: PatrolItem, action?: PatrolAction) {
  lineName.value = names.value.get(row.businessLineCode) || ''
  initialAction.value = action
  selected.value = row.id
}
function reset() {
  filters.value = {}
  lane.value = ''
}
defineExpose({ load })
</script>

<template>
  <div class="queue">
    <div v-if="data" class="queue-info">
      <span>按处置记录计数，包含未转工单的发现
        <el-button link type="primary" @click="metrics = true">运行指标</el-button></span>
      <span>{{ MODES[data.mode] }} · 规则 {{ data.ruleVersion }} · {{ localTime(data.asOf) }}</span>
    </div>
    <div class="lanes" aria-label="待办分类">
      <button v-for="item in lanes" :key="item.value" type="button" :aria-pressed="lane === item.value"
        :class="{ selected: lane === item.value, urgent: item.value === 'IMMEDIATE' && data?.counts.immediate }"
        @click="lane = item.value; if (item.value) filters.includeClosed = false">
        {{ item.label }} <b>{{ data?.counts[item.count] ?? '—' }}</b>
      </button>
    </div>
    <el-tag v-if="lane === 'UNDELIVERED'" closable @close="lane = ''">有未送达通知的处置</el-tag>
    <div class="queue-filters">
      <el-select v-model="filters.businessLineCode" filterable clearable placeholder="全部业务线" class="line"
        @change="filters.environmentCode = undefined">
        <el-option v-for="l in lines" :key="l.code" :value="l.code" :label="businessLineLabel(l.code, l.name)" />
      </el-select>
      <el-select v-model="filters.environmentCode" clearable placeholder="全部环境">
        <el-option v-for="env in environments" :key="env" :value="env" />
      </el-select>
      <el-select v-model="filters.nature" clearable placeholder="全部性质">
        <el-option v-for="(text, key) in NATURES" :key="key" :value="key" :label="text" />
      </el-select>
      <el-select v-model="filters.severity" clearable placeholder="全部级别">
        <el-option v-for="code in DASHBOARD_SEVERITIES" :key="code" :value="code" />
      </el-select>
      <el-select v-model="filters.handlingStatus" clearable placeholder="处置状态" class="status"
        @change="(value: string) => { if (['CLOSED', 'OBSERVED', 'TERMINATED'].includes(value)) { lane = ''; filters.includeClosed = true } }">
        <el-option v-for="(text, key) in STATUSES" :key="key" :value="key" :label="text" />
      </el-select>
      <el-checkbox v-model="filters.mine">我负责的</el-checkbox>
      <el-checkbox v-model="filters.includeClosed" @change="(value: unknown) => { if (value) lane = '' }">含已结束</el-checkbox>
      <el-button link @click="reset">重置</el-button>
    </div>
    <el-alert v-if="error" :title="error" type="warning" :closable="false" />
    <el-table v-else v-loading="busy" :data="data?.items || []" row-key="id" :empty-text="busy ? '正在加载…' : '当前范围没有匹配的处置记录'">
      <el-table-column label="级别 / 性质" width="116">
        <template #default="{ row }">
          <el-tag v-if="row.currentSeverity" size="small" :type="severityTone(row.currentSeverity)" effect="dark">{{ row.currentSeverity }}</el-tag>
          <span v-else>未定级</span>
          <small v-if="row.alertSeverity" class="warning">预警 {{ row.alertSeverity }}</small>
          <small>{{ NATURES[row.nature] || (row.currentSeverity ? '性质未记录' : '待核实') }}</small>
        </template>
      </el-table-column>
      <el-table-column label="对象与依据" min-width="270">
        <template #default="{ row }">
          <button class="object-link" type="button" @click="open(row)">{{ row.title }}</button>
          <small>{{ row.businessLineCode ? businessLineLabel(row.businessLineCode, names.get(row.businessLineCode)) : '归属待核对' }} · {{ row.environmentCode || '待定' }} · #{{ row.id }}</small>
          <div class="reason" :title="row.reason">{{ row.reason || '等待核实证据' }}</div>
        </template>
      </el-table-column>
      <el-table-column label="处置 / 接手人" width="150">
        <template #default="{ row }">
          {{ STATUSES[row.handlingStatus] || row.handlingStatus }}
          <small v-if="row.needsVerification && row.handlingStatus !== 'UNVERIFIED'" class="warning">需补证</small>
          <small>{{ row.owner || '未接手' }}</small>
        </template>
      </el-table-column>
      <el-table-column label="下一步与时限" min-width="216">
        <template #default="{ row }">
          <div class="reason" :title="row.nextAction">{{ row.nextAction || '—' }}</div>
          <span :class="{ warning: row.nextDueAt && Date.parse(row.nextDueAt) <= now }">{{ remaining(row.nextDueAt, now) }}</span>
          <small v-if="row.nextDueAt">{{ localTime(row.nextDueAt) }}</small>
        </template>
      </el-table-column>
      <el-table-column label="操作" fixed="right" width="174">
        <template #default="{ row }">
          <el-button v-if="mainAction(row)" type="primary" link @click="open(row, mainAction(row))">{{ ACTIONS[mainAction(row)!] }}</el-button>
          <el-button link @click="open(row)">详情</el-button>
        </template>
      </el-table-column>
    </el-table>
    <el-pagination v-if="data?.total" v-model:current-page="page" v-model:page-size="size" :total="data.total"
      :page-sizes="[20, 50, 100]" layout="total, sizes, prev, pager, next" />
    <PatrolMetricsDialog v-model="metrics" :line="filters.businessLineCode" :env="filters.environmentCode" @receipts="receipts" />
    <PatrolAssessmentDrawer v-model="selected" :initial-action="initialAction" :line-name="lineName" @changed="load" />
  </div>
</template>

<style scoped>
.queue-info { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; font-size: 13px; color: var(--el-text-color-secondary); }
.lanes, .queue-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 16px 0; }
.lanes button { display: inline-flex; gap: 9px; align-items: center; padding: 7px 12px; border: 1px solid var(--el-border-color);
  background: var(--el-bg-color); color: var(--el-text-color-regular); border-radius: 6px; font-size: 13px; cursor: pointer; }
.lanes b { font-size: 16px; font-variant-numeric: tabular-nums; }
.lanes .urgent b, .warning { color: #b53926; }
.lanes .selected, .lanes button:hover { color: var(--el-color-primary); border-color: var(--el-color-primary-light-5); background: var(--el-color-primary-light-9); }
.queue-filters .el-select { width: 110px; }
.queue-filters .line { width: 182px; }
.queue-filters .status { width: 134px; }
.queue-filters .el-checkbox { margin-right: 6px; }
.object-link { background: none; color: var(--el-color-primary); border: none; text-align: left; cursor: pointer; font: inherit; font-weight: 600; padding: 0; }
small { display: block; color: var(--el-text-color-secondary); font-size: 12px; }
.reason { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 13px; }
.el-pagination { justify-content: flex-end; margin-top: 16px; }
</style>
