<script setup lang="ts">
import { Download } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, onMounted, ref, watch } from 'vue'

import { fetchIntakeDashboard } from '@/api/intake'
import { businessLineLabel } from '@/constants/businessLine'
import { useUiStyleStore } from '@/stores/uiStyle'
import type { DashboardDemandTypeOption, DemandTypeFilter, IntakeDashboard } from '@/types/work-item'

import {
  buildProjectProgressReportFileName,
  downloadProjectProgressReportScreenshot,
} from './dashboardReport'

const loading = ref(false)
const reportGenerating = ref(false)
const businessLineDemandType = ref<DemandTypeFilter>('ALL')
const dashboard = ref<IntakeDashboard | null>(null)
const uiStyle = useUiStyleStore()
// 枢纽风格下加载失败用页内错误面板加重试；经典风格仍是消息提示
const loadError = ref('')
let dashboardFilterRevision = 0
let dashboardRequestSequence = 0
let dashboardLoadSequence = 0
let latestAppliedDashboardRequest = 0

const businessLineDemandTypeOptions: DashboardDemandTypeOption[] = [
  { value: 'ALL', label: '所有' },
  { value: 'DEVELOPMENT', label: '研发需求' },
  { value: 'OPERATIONS', label: '数据运维需求' },
]

const demandCards = computed(() => dashboard.value?.demandCards || [])
const highlightedDemands = computed(() => dashboard.value?.highlightedDemands || [])
const businessLineRecordsCount = computed(() => dashboard.value?.businessLineRecordsCount || 0)
const businessLineStats = computed(() => dashboard.value?.businessLineStats || [])
const businessLineFilterLabel = computed(() => dashboard.value?.demandTypeLabel || '所有')
/** 枢纽风格下还没拿到过数据时（首次加载中，或首次加载失败），下面两块没有内容可显示，也不该显示成「暂无数据」 */
const hideEmptySections = computed(() => uiStyle.isHub && !dashboard.value)
/** 指标区只在首次加载失败时收起；加载中要留着放转圈 */
const hideMetricRow = computed(() => hideEmptySections.value && !loading.value)

async function loadDashboard() {
  const requestedDemandType = businessLineDemandType.value
  const filterRevision = dashboardFilterRevision
  const requestSequence = ++dashboardRequestSequence
  const loadSequence = ++dashboardLoadSequence
  loading.value = true
  try {
    const refreshedDashboard = await fetchIntakeDashboard(requestedDemandType)
    syncDashboardIfCurrent(refreshedDashboard, requestedDemandType, filterRevision, requestSequence)
  } catch (error) {
    if (filterRevision === dashboardFilterRevision && requestedDemandType === businessLineDemandType.value) {
      // 枢纽风格用页内错误面板加重试，经典风格维持消息提示
      if (uiStyle.isHub) {
        loadError.value = dashboard.value
          ? '服务暂时不可用，请稍后重试；下方仍是上一次加载的结果。'
          : '服务暂时不可用，请稍后重试。'
      } else {
        ElMessage.error('加载工作台数据失败')
      }
    }
    console.error(error)
  } finally {
    if (loadSequence === dashboardLoadSequence) {
      loading.value = false
    }
  }
}

function syncDashboardIfCurrent(
  refreshedDashboard: IntakeDashboard,
  requestedDemandType: DemandTypeFilter,
  filterRevision: number,
  requestSequence: number,
) {
  if (
    filterRevision !== dashboardFilterRevision
    || requestedDemandType !== businessLineDemandType.value
    || requestSequence < latestAppliedDashboardRequest
  ) {
    return
  }
  latestAppliedDashboardRequest = requestSequence
  dashboard.value = refreshedDashboard
  // 错误面板留到重新拿到数据时才收起，重试的过程中不会先闪一下「暂无数据」
  loadError.value = ''
}

function formatDisplayTime(value: string | null | undefined) {
  if (!value) {
    return '-'
  }
  return value.replace('T', ' ')
}

function formatDemandRatio(value: number | null | undefined) {
  if (value == null || Number.isNaN(value)) {
    return '0.00%'
  }
  return `${(value * 100).toFixed(2)}%`
}

/** 统计表与时间线里的业务线：带了编码的是「名称（编码）」，没有编码（没对上业务线）时仍是名称。 */
function formatBusinessLine(code: string | null | undefined, name: string | null | undefined) {
  return code ? businessLineLabel(code, name) : (name || '-')
}

/** 枢纽风格下指标卡底部的比例线：这张卡的需求数在当前范围全部需求里的占比 */
function metricBarWidth(value: number) {
  const total = businessLineRecordsCount.value
  if (total <= 0 || !Number.isFinite(value) || value <= 0) {
    return 0
  }
  return Math.min(100, Math.round((value / total) * 100))
}

/** 枢纽风格下时间线的节点跟着阶段变色：把阶段标签的类名映射成阶段色的类名，样式在 styles/hub/dashboard.css */
function stageToneClass(groupTagClass: string) {
  const stage = /stage-tag--(idle|developing|testing|release|paused)/.exec(groupTagClass)?.[1]
  return stage ? `ui-stage--${stage}` : ''
}

async function generateProgressReportScreenshot() {
  if (reportGenerating.value) {
    return
  }
  reportGenerating.value = true
  try {
    const requestedDemandType = businessLineDemandType.value
    const filterRevision = dashboardFilterRevision
    const requestSequence = ++dashboardRequestSequence
    const generatedAt = new Date()
    const refreshedDashboard = await fetchIntakeDashboard(requestedDemandType)
    await downloadProjectProgressReportScreenshot(refreshedDashboard.progressReport, buildProjectProgressReportFileName(generatedAt))
    syncDashboardIfCurrent(refreshedDashboard, requestedDemandType, filterRevision, requestSequence)
    ElMessage.success('项目进度报告截图已生成')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '生成报告截图失败')
    console.error(error)
  } finally {
    reportGenerating.value = false
  }
}

onMounted(loadDashboard)
watch(businessLineDemandType, () => {
  dashboardFilterRevision += 1
  loadDashboard()
})
</script>

<template>
  <div class="dashboard-page">
    <div class="page-header">
      <div>
        <!-- 页标题只在枢纽风格下显示 -->
        <h1 v-if="uiStyle.isHub" class="ui-page-title">工作台</h1>
      </div>
      <el-button
        type="primary"
        :icon="Download"
        :loading="reportGenerating"
        @click="generateProgressReportScreenshot"
      >
        生成报告截图
      </el-button>
    </div>

    <!-- 枢纽风格：加载失败用页内错误面板加重试，不弹消息提示 -->
    <div v-if="uiStyle.isHub && loadError" class="ui-load-error" role="alert">
      <span class="ui-load-error__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false"><path d="M12 6.5v6M12 16.4v.1" /></svg>
      </span>
      <div class="ui-load-error__body">
        <p class="ui-load-error__title">工作台数据加载失败</p>
        <p class="ui-load-error__text">{{ loadError }}</p>
      </div>
      <el-button type="primary" :loading="loading" @click="loadDashboard">重试</el-button>
    </div>

    <!-- 首次加载时指标区还没有卡片，留出高度让转圈居中；「加载中…」文字只在枢纽风格下传给 v-loading -->
    <div
      v-show="!hideMetricRow"
      v-loading="loading"
      class="metric-card-row"
      :class="{ 'metric-card-row--first-load': uiStyle.isHub && loading && !dashboard }"
      :element-loading-text="uiStyle.isHub ? '加载中…' : undefined"
    >
      <div
        v-for="card in demandCards"
        :key="card.key"
        class="page-card metric-card"
        :class="card.className"
      >
        <div class="metric-label">{{ card.label }}</div>
        <div class="metric-value">{{ card.value }}</div>
        <div class="metric-note">{{ card.note }}</div>
        <div class="metric-statuses">{{ card.statuses.join(' / ') }}</div>
        <div v-if="uiStyle.isHub" class="metric-bar" aria-hidden="true">
          <span :style="{ width: `${metricBarWidth(card.value)}%` }" />
        </div>
      </div>
    </div>

    <el-row v-show="!hideEmptySections" :gutter="18" class="dashboard-section">
      <el-col :span="24">
        <div class="page-card content-card">
          <div class="section-header">
            <div>
              <h3>需求统计</h3>
              <span>当前范围：{{ businessLineFilterLabel }}，共 {{ businessLineRecordsCount }} 个需求；待上线包含待验收和待上线；已暂停单独统计</span>
            </div>
            <el-radio-group v-model="businessLineDemandType" class="stats-filter" size="small">
              <el-radio-button
                v-for="option in businessLineDemandTypeOptions"
                :key="option.value"
                :label="option.value"
              >
                {{ option.label }}
              </el-radio-button>
            </el-radio-group>
          </div>
          <el-table :data="businessLineStats" border stripe>
            <el-table-column label="业务线" min-width="180">
              <template #default="{ row }">
                {{ formatBusinessLine(row.businessLineCode, row.businessLine) }}
              </template>
            </el-table-column>
            <el-table-column prop="notStartedCount" label="未启动" width="100" align="right" />
            <el-table-column prop="developingCount" label="开发中" width="100" align="right" />
            <el-table-column prop="testingCount" label="测试中" width="100" align="right" />
            <el-table-column prop="pendingReleaseCount" label="待上线" width="100" align="right" />
            <el-table-column prop="pausedCount" label="已暂停" width="100" align="right" />
            <el-table-column prop="totalCount" label="阶段合计" width="110" align="right" />
            <el-table-column prop="demandCount" label="需求数" width="100" align="right" />
            <el-table-column label="需求占比" width="110" align="right">
              <template #default="{ row }">
                {{ formatDemandRatio(row.demandRatio) }}
              </template>
            </el-table-column>
          </el-table>
        </div>
      </el-col>
    </el-row>

    <el-row v-show="!hideEmptySections" :gutter="18" class="dashboard-section">
      <el-col :span="24">
        <div class="page-card content-card">
          <h3>阶段性实施基线</h3>
          <el-timeline v-if="highlightedDemands.length">
            <el-timeline-item
              v-for="item in highlightedDemands"
              :key="`${item.groupLabel}-${item.id}`"
              :timestamp="formatDisplayTime(item.receivedAt)"
              :class="uiStyle.isHub ? stageToneClass(item.groupTagClass) : ''"
            >
              <div class="demand-heading">
                <div class="demand-title">{{ item.title }}</div>
                <div class="demand-tags">
                  <span class="stage-tag" :class="item.groupTagClass">{{ item.groupLabel }}</span>
                  <span class="stage-tag stage-tag--status">{{ item.demandStatus || '-' }}</span>
                </div>
              </div>
              <div class="demand-meta">
                <span>审批编号：{{ item.approvalCode || '-' }}</span>
                <span>提出人：{{ item.proposerName || '-' }}</span>
                <span>需求类型：{{ item.requirementType || '-' }}</span>
                <span>业务线：{{ formatBusinessLine(item.businessLineCode, item.businessLine) }}</span>
              </div>
              <div class="demand-note">{{ item.note }}</div>
            </el-timeline-item>
          </el-timeline>
          <el-empty v-else description="当前没有待推进的需求" />
        </div>
      </el-col>
    </el-row>
  </div>
</template>

<style scoped>
.metric-card,
.content-card {
  padding: 24px;
}

.metric-card-row {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
}

.metric-card {
  flex: 1 1 0;
  min-width: 180px;
  padding: 14px 16px;
  border: 1px solid transparent;
  overflow: hidden;
  position: relative;
  box-shadow: 0 12px 24px rgb(15 23 42 / 8%);
}

.metric-card::after {
  content: '';
  position: absolute;
  right: -26px;
  top: -28px;
  width: 88px;
  height: 88px;
  border-radius: 999px;
  opacity: 0.18;
}

.metric-card--idle {
  background: linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%);
  border-color: #cbd5e1;
}

.metric-card--idle::after {
  background: #64748b;
}

.metric-card--developing {
  background: linear-gradient(135deg, #eff6ff 0%, #bfdbfe 100%);
  border-color: #93c5fd;
}

.metric-card--developing::after {
  background: #2563eb;
}

.metric-card--testing {
  background: linear-gradient(135deg, #ecfeff 0%, #99f6e4 100%);
  border-color: #5eead4;
}

.metric-card--testing::after {
  background: #0f766e;
}

.metric-card--release {
  background: linear-gradient(135deg, #fff7ed 0%, #fed7aa 100%);
  border-color: #fdba74;
}

.metric-card--release::after {
  background: #f97316;
}

.metric-card--paused {
  background: linear-gradient(135deg, #f5f3ff 0%, #ddd6fe 100%);
  border-color: #c4b5fd;
}

.metric-card--paused::after {
  background: #7c3aed;
}

.metric-label {
  color: #475569;
  font-size: 13px;
  font-weight: 700;
}

.metric-value {
  margin-top: 6px;
  font-size: 30px;
  font-weight: 900;
  color: #0f172a;
  line-height: 1;
}

.metric-note {
  margin-top: 8px;
  color: #475569;
  font-size: 12px;
  line-height: 1.5;
}

.metric-statuses {
  margin-top: 6px;
  color: #64748b;
  font-size: 11px;
}

.dashboard-section {
  margin-top: 18px;
}

h3 {
  margin-top: 0;
}

.section-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}

.stats-filter {
  flex-shrink: 0;
}

.section-header h3 {
  margin-bottom: 0;
}

.section-header span {
  color: #64748b;
  font-size: 13px;
  line-height: 1.7;
}

.demand-heading {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  flex-wrap: wrap;
  gap: 10px;
}

.demand-title {
  font-size: 16px;
  font-weight: 800;
  color: #0f172a;
}

.demand-tags {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.stage-tag {
  display: inline-flex;
  align-items: center;
  min-height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
}

.stage-tag--idle {
  color: #334155;
  background: #e2e8f0;
  border-color: #cbd5e1;
}

.stage-tag--developing {
  color: #1d4ed8;
  background: #dbeafe;
  border-color: #93c5fd;
}

.stage-tag--testing {
  color: #0f766e;
  background: #ccfbf1;
  border-color: #5eead4;
}

.stage-tag--release {
  color: #c2410c;
  background: #ffedd5;
  border-color: #fdba74;
}

.stage-tag--paused {
  color: #6d28d9;
  background: #ede9fe;
  border-color: #c4b5fd;
}

.stage-tag--status {
  color: #64748b;
  background: #f8fafc;
  border-color: #e2e8f0;
}

.demand-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 10px;
  color: #475569;
  font-size: 13px;
}

.demand-note {
  margin-top: 10px;
  color: #334155;
  line-height: 1.7;
}
</style>
