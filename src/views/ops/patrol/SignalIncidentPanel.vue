<script setup lang="ts">
/**
 * 信号事件（REQ-8537152e）：平台持续监控各业务线的错误日志与监测状态，按指纹归并成事件，攒批派给巡检员工核实。
 * 运维下的独立菜单。信号事件可单独授权查看，处理动作仍校验原有操作权限。
 * 分流、攒批、去重与兜底都在后端，这里只做查询、看详情、标噪声与人工反馈。
 */
import SignalActivityTrend from './SignalActivityTrend.vue'
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  categorizeSignalFingerprint,
  createSignalMergeRule,
  deleteSignalMergeRule,
  dismissSignalIncident,
  resolveSignalIncident,
  feedbackSignalIncident,
  fetchPatrolTasks,
  fetchSignalBatch,
  fetchSignalBatches,
  fetchSignalConfigOptions,
  fetchSignalFingerprints,
  fetchSignalHistory,
  fetchSignalIncident,
  fetchSignalIncidents,
  fetchSignalMergeRules,
  updateSignalMergeRule,
} from '@/api/signal'
import { businessLineLabel } from '@/constants/businessLine'
import { useAuthStore } from '@/stores/auth'
import SeverityBadge from './SeverityBadge.vue'
import ProductionSeverityGuide from './ProductionSeverityGuide.vue'
import { signalHint } from './severityBasis'
import { fetchPatrolAssessments, fetchTicketSeverities } from '@/api/patrol'
import type { PatrolItem, TicketSeverity } from '@/types/patrol-assessment'
import PatrolAssessmentDrawer from './PatrolAssessmentDrawer.vue'
import PatrolPreviewDialog from './PatrolPreviewDialog.vue'
import { STATUSES } from './patrolAssessment'
import PatrolChecklistPanel from './PatrolChecklistPanel.vue'
import PatrolReconcilePanel from './PatrolReconcilePanel.vue'
import type {
  PatrolTask,
  SignalBatch,
  SignalCategory,
  SignalConfigOptions,
  SignalFingerprint,
  SignalIncident,
  SignalIncidentDetail,
  SignalMergeRule,
  SignalMergeRulePayload,
} from '@/types/signal'
import {
  BATCH_STATUSES,
  CATEGORIES,
  INCIDENT_FILTERS,
  defaultIncidentStatuses,
  dispositionLabel,
  batchStatusLabel,
  batchStatusTone,
  canResolveSignal,
  stopCondition,
  categoryDescription,
  categoryLabel,
  dutyGeneration,
  emptyRuleForm,
  exceptionShortName,
  firstLine,
  formatLocal,
  formatUtc,
  incidentReasonDescription,
  incidentReasonLabel,
  incidentStatusLabel,
  incidentStatusTone,
  incidentTitle,
  signalEventId,
  signalHistoryTotal,
  isTaskFailureIncident,
  ruleToForm,
  taskScopeText,
  triggerTypeLabel,
  validateExtraReplacements,
  validateRuleForm,
  verificationLabel,
  verificationTone,
  waitingText,
} from './signalConfig'
import { TASK_STATUSES, isOverdue, missingReasonDescription, missingText, taskStatusLabel, taskStatusTone } from './patrolCheck'

const auth = useAuthStore()
const canViewTickets = computed(() => auth.hasPermission('demand:ticket:view'))
const canUpdate = computed(() => auth.hasAnyPermission(['ops:system-alert:update', 'ops:system-alert:manage']))
const canCreate = computed(() => auth.hasAnyPermission(['ops:system-alert:create', 'ops:system-alert:manage']))
const canDelete = computed(() => auth.hasAnyPermission(['ops:system-alert:delete', 'ops:system-alert:manage']))

type Section = 'incidents' | 'batches' | 'tasks' | 'reconcile' | 'checks' | 'fingerprints' | 'rules'
const section = ref<Section>('incidents')

const lineOptions = ref<{ code: string; name: string; environments: string[] }[]>([])

function lineName(code: string): string {
  return lineOptions.value.find(item => item.code === code)?.name || '—'
}

function lineText(code: string): string {
  return businessLineLabel(code, lineOptions.value.find(item => item.code === code)?.name)
}

// ---- 事件列表 ----

const selectedAssessment = ref<number>()
const previewIncident = ref(false)
const assessmentByEvent = ref<Record<number, PatrolItem>>({})
const ticketsById = ref(new Map<number, TicketSeverity>())

async function loadLevels(rows: SignalIncident[]) {
  const assessments: Record<number, PatrolItem> = {}
  const tickets = new Map<number, TicketSeverity>()
  if (!rows.length) return { assessments, tickets }
  try {
    const result = await fetchPatrolAssessments({ incidentIds: rows.map(row => row.id), pageSize: 100, includeClosed: true })
    for (const item of result.items) {
      if (item.incidentId && (assessments[item.incidentId]?.id ?? 0) < item.id) assessments[item.incidentId] = item
    }
  } catch { /* 仅有信号权限时仍可查看原事件。 */ }
  // 旧流程没有判级快照。只取本页未定级事件直接关联的工单，并在展示前校验范围与指纹。
  if (canViewTickets.value) {
    const ids = rows.flatMap(row => row.relatedTicketId && !assessments[row.id]?.currentSeverity ? [row.relatedTicketId] : [])
    if (ids.length) {
      try {
        for (const ticket of await fetchTicketSeverities(ids)) tickets.set(ticket.id, ticket)
      } catch { /* 工单不可见时不影响事件和处置操作。 */ }
    }
  }
  return { assessments, tickets }
}
let incidentRequest = 0
const incidentLoading = ref(false)
const incidents = ref<SignalIncident[]>([])
const incidentTotal = ref(0)
const incidentQuery = ref({ businessLineCode: '', statuses: defaultIncidentStatuses(), keyword: '', page: 1, pageSize: 20 })

async function loadIncidents() {
  const id = ++incidentRequest
  incidentLoading.value = true
  try {
    const page = await fetchSignalIncidents({
      businessLineCode: incidentQuery.value.businessLineCode || undefined,
      status: incidentQuery.value.statuses.join(',') || undefined,
      keyword: incidentQuery.value.keyword.trim() || undefined,
      page: incidentQuery.value.page,
      pageSize: incidentQuery.value.pageSize,
    })
    if (id !== incidentRequest) return
    incidents.value = page.items
    incidentTotal.value = page.total
    assessmentByEvent.value = {}
    ticketsById.value.clear()
    const levels = await loadLevels(page.items)
    if (id !== incidentRequest) return
    assessmentByEvent.value = levels.assessments
    ticketsById.value = levels.tickets
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载信号事件失败')
  } finally {
    if (id === incidentRequest) incidentLoading.value = false
  }
}

function changeIncidentPageSize() {
  incidentQuery.value.page = 1
  void loadIncidents()
}

const detailVisible = ref(false)
const detailLoading = ref(false)
const detail = ref<SignalIncidentDetail | null>(null)
const historyLevels = ref<Awaited<ReturnType<typeof loadLevels>>>()
const detailAssessment = computed(() => {
  const id = detail.value?.incident.id
  return id ? (historyLevels.value?.assessments ?? assessmentByEvent.value)[id] : undefined
})
const detailTicket = computed(() => {
  const id = detail.value?.incident.relatedTicketId
  return id ? (historyLevels.value?.tickets ?? ticketsById.value).get(id) : undefined
})

const historyPageSize = 20
const historyPage = ref(1)
const historyTotal = ref(0)
const historyLoading = ref(false)
let detailRequest = 0
let historyRequest = 0
async function loadHistory(page: number) {
  const current = detail.value
  if (!current || page === historyPage.value) return
  const request = ++historyRequest
  historyLoading.value = true
  try {
    const next = await fetchSignalHistory(current.incident.id, page)
    if (request !== historyRequest || current !== detail.value) return
    current.history = next.items
    historyTotal.value = next.total
    historyPage.value = page
  } catch (err) {
    if (request === historyRequest) ElMessage.error(err instanceof Error ? err.message : '加载发生历史失败')
  } finally {
    if (request === historyRequest) historyLoading.value = false
  }
}

async function openDetail(row: { id: number }) {
  const request = ++detailRequest
  historyRequest += 1
  historyLoading.value = false
  historyPage.value = 1
  historyTotal.value = 0
  detailVisible.value = true
  detailLoading.value = true
  detail.value = null
  try {
    const next = await fetchSignalIncident(row.id)
    if (request === detailRequest) {
      detail.value = next
      historyTotal.value = signalHistoryTotal(next)
      historyLevels.value = undefined
      // 从历史轮次进入时可能没有本页数据，独立读取该轮，不套用最新一轮的级别。
      if (!incidents.value.some(item => item.id === next.incident.id)) {
        const levels = await loadLevels([next.incident])
        if (request !== detailRequest) return
        historyLevels.value = levels
      }
    }
  } catch (err) {
    if (request === detailRequest) ElMessage.error(err instanceof Error ? err.message : '加载事件详情失败')
  } finally {
    if (request === detailRequest) detailLoading.value = false
  }
}

async function reloadDetail() {
  if (detail.value) await openDetail(detail.value.incident)
}

const resolving = ref<number | null>(null)

async function resolveIncident(row: SignalIncident) {
  if (!canUpdate.value || !canResolveSignal(row) || resolving.value !== null) return
  let reason: string
  try {
    const result = await ElMessageBox.prompt(
      `将事件 #${signalEventId(row)} 的当前轮次 #${row.id} 标为已处理，并撤销本轮待派。关联工单保留，后续同一异常将标记为复现。`,
      '确认已解决',
      {
        inputType: 'textarea',
        inputPlaceholder: '填写解决方式和验证依据',
        inputValidator: value => !!value?.trim() && value.trim().length <= 1000 || '请填写 1 至 1000 字的解决说明',
        confirmButtonText: '确认已解决',
        cancelButtonText: '取消',
      },
    )
    reason = result.value.trim()
  } catch {
    return
  }
  resolving.value = row.id
  try {
    await resolveSignalIncident(row.id, reason)
    ElMessage.success('本轮事件已处理')
    await Promise.all([loadIncidents(), detailVisible.value && detail.value?.incident.id === row.id ? reloadDetail() : undefined])
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '确认解决失败')
  } finally {
    resolving.value = null
  }
}

async function dismiss(row: SignalIncident) {
  let reason: string
  try {
    const result = await ElMessageBox.prompt(
      `把事件 #${signalEventId(row)}「${incidentTitle(row)}」标为噪声后，同一业务线、同一环境下同一指纹的新信号不再生成事件，也不再派给巡检员工。请说明原因。`,
      '标为噪声',
      { type: 'warning', confirmButtonText: '标为噪声', cancelButtonText: '取消', inputPlaceholder: '例如：业务校验报错，不是故障' },
    )
    reason = (result.value || '').trim()
  } catch {
    return
  }
  try {
    await dismissSignalIncident(row.id, reason)
    ElMessage.success('已标为噪声')
    await Promise.all([loadIncidents(), reloadDetail()])
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败')
  }
}

const feedbackVisible = ref(false)
const feedbackSubmitting = ref(false)
const feedbackTarget = ref<SignalIncident | null>(null)
const feedback = ref({ action: 'MERGE' as 'MERGE' | 'SPLIT', targetIncidentId: null as number | null, note: '' })

function openFeedback(row: SignalIncident) {
  feedbackTarget.value = row
  feedback.value = { action: 'MERGE', targetIncidentId: null, note: '' }
  feedbackVisible.value = true
}

async function submitFeedback() {
  if (!feedbackTarget.value) return
  if (feedback.value.targetIncidentId == null) {
    ElMessage.warning('请填写对照轮次的编号')
    return
  }
  if (feedback.value.targetIncidentId === feedbackTarget.value.id) {
    ElMessage.warning('请选择另一条记录')
    return
  }
  feedbackSubmitting.value = true
  try {
    const rule = await feedbackSignalIncident(feedbackTarget.value.id, feedback.value.action, feedback.value.targetIncidentId, feedback.value.note)
    ElMessage.success(feedback.value.action === 'MERGE' ? '已生成合并特例，之后的新信号按它归并' : `已生成一条停用的特例 #${rule.id}，请到「归并特例」里调整替换规则后启用`)
    feedbackVisible.value = false
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '反馈失败')
  } finally {
    feedbackSubmitting.value = false
  }
}

// ---- 批次 ----

const batchLoading = ref(false)
const batches = ref<SignalBatch[]>([])
const batchTotal = ref(0)
const batchQuery = ref({ businessLineCode: '', status: '', page: 1, pageSize: 20 })

async function loadBatches() {
  batchLoading.value = true
  try {
    const page = await fetchSignalBatches({
      businessLineCode: batchQuery.value.businessLineCode || undefined,
      status: batchQuery.value.status || undefined,
      page: batchQuery.value.page,
      pageSize: batchQuery.value.pageSize,
    })
    batches.value = page.items
    batchTotal.value = page.total
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载批次失败')
  } finally {
    batchLoading.value = false
  }
}

const batchVisible = ref(false)
const batchLoadingOne = ref(false)
const batch = ref<SignalBatch | null>(null)

async function openBatch(id: number) {
  batchVisible.value = true
  batchLoadingOne.value = true
  batch.value = null
  try {
    batch.value = await fetchSignalBatch(id)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载批次失败')
  } finally {
    batchLoadingOne.value = false
  }
}

// ---- 任务 ----

const taskLoading = ref(false)
const tasks = ref<PatrolTask[]>([])
const taskTotal = ref(0)
const taskQuery = ref({ triggerType: '', status: '', page: 1, pageSize: 20 })

async function loadTasks() {
  taskLoading.value = true
  try {
    const page = await fetchPatrolTasks({
      triggerType: taskQuery.value.triggerType || undefined,
      status: taskQuery.value.status || undefined,
      page: taskQuery.value.page,
      pageSize: taskQuery.value.pageSize,
    })
    tasks.value = page.items
    taskTotal.value = page.total
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载巡检任务失败')
  } finally {
    taskLoading.value = false
  }
}

// ---- 指纹字典 ----

const fingerprintLoading = ref(false)
const fingerprints = ref<SignalFingerprint[]>([])
const fingerprintTotal = ref(0)
const fingerprintQuery = ref({ businessLineCode: '', category: '', keyword: '', page: 1, pageSize: 20 })

async function loadFingerprints() {
  fingerprintLoading.value = true
  try {
    const page = await fetchSignalFingerprints({
      businessLineCode: fingerprintQuery.value.businessLineCode || undefined,
      category: fingerprintQuery.value.category || undefined,
      keyword: fingerprintQuery.value.keyword.trim() || undefined,
      page: fingerprintQuery.value.page,
      pageSize: fingerprintQuery.value.pageSize,
    })
    fingerprints.value = page.items
    fingerprintTotal.value = page.total
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载指纹字典失败')
  } finally {
    fingerprintLoading.value = false
  }
}

const categoryVisible = ref(false)
const categorySubmitting = ref(false)
const categoryTarget = ref<SignalFingerprint | null>(null)
const categoryForm = ref<{ category: SignalCategory; handlingNote: string }>({ category: 'UNKNOWN', handlingNote: '' })

function openCategory(row: SignalFingerprint) {
  categoryTarget.value = row
  categoryForm.value = { category: row.category, handlingNote: row.handlingNote || '' }
  categoryVisible.value = true
}

async function submitCategory() {
  if (!categoryTarget.value) return
  categorySubmitting.value = true
  try {
    await categorizeSignalFingerprint(categoryTarget.value.id, categoryForm.value.category, categoryForm.value.handlingNote.trim())
    ElMessage.success('已保存')
    categoryVisible.value = false
    await loadFingerprints()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    categorySubmitting.value = false
  }
}

// ---- 归并特例 ----

const ruleLoading = ref(false)
const rules = ref<SignalMergeRule[]>([])
const ruleVisible = ref(false)
const ruleSubmitting = ref(false)
const editingRuleId = ref<number | null>(null)
const ruleForm = ref<SignalMergeRulePayload>(emptyRuleForm())

async function loadRules() {
  ruleLoading.value = true
  try {
    rules.value = await fetchSignalMergeRules()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载归并特例失败')
  } finally {
    ruleLoading.value = false
  }
}

function openCreateRule() {
  editingRuleId.value = null
  ruleForm.value = emptyRuleForm()
  ruleVisible.value = true
}

function openEditRule(rule: SignalMergeRule) {
  editingRuleId.value = rule.id
  ruleForm.value = ruleToForm(rule)
  ruleVisible.value = true
}

async function submitRule() {
  const error = validateRuleForm(ruleForm.value)
  if (error) {
    ElMessage.warning(error)
    return
  }
  ruleSubmitting.value = true
  try {
    const payload = {
      ...ruleForm.value,
      matchType: ruleForm.value.matchType as 'LOGGER' | 'EXCEPTION',
      matchValue: ruleForm.value.matchValue.trim(),
      extraReplacements: ruleForm.value.extraReplacements.trim(),
      fixedTemplate: ruleForm.value.fixedTemplate.trim(),
      remark: ruleForm.value.remark.trim(),
    }
    if (editingRuleId.value == null) {
      await createSignalMergeRule(payload)
      ElMessage.success('已新增归并特例')
    } else {
      await updateSignalMergeRule(editingRuleId.value, payload)
      ElMessage.success('已保存')
    }
    ruleVisible.value = false
    await loadRules()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    ruleSubmitting.value = false
  }
}

async function removeRule(rule: SignalMergeRule) {
  try {
    await ElMessageBox.confirm(`确定删除「${rule.matchType} ${rule.matchValue}」这条归并特例吗？之后的新信号不再按它归并，已有的指纹与事件不变。`, '删除归并特例',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' })
  } catch {
    return
  }
  try {
    await deleteSignalMergeRule(rule.id)
    ElMessage.success('已删除')
    await loadRules()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

const extraReplacementsError = computed(() => validateExtraReplacements(ruleForm.value.extraReplacements))

// ---- 装配 ----

// 对账与应检清单两块是独立的组件，各自挂载时加载；切换过去时这里没有事要做
const nothing = () => Promise.resolve()
const loaders: Record<Section, () => Promise<void>> = {
  incidents: loadIncidents,
  batches: loadBatches,
  tasks: loadTasks,
  reconcile: nothing,
  checks: nothing,
  fingerprints: loadFingerprints,
  rules: loadRules,
}
const loaded = ref<Partial<Record<Section, boolean>>>({})

async function handleSectionChange(name: string | number) {
  const target = name as Section
  if (loaded.value[target]) return
  loaded.value[target] = true
  await loaders[target]()
}

onMounted(async () => {
  try {
    lineOptions.value = (await fetchSignalConfigOptions()).businessLines
  } catch { /* 下拉加载失败不阻塞列表 */ }
  loaded.value.incidents = true
  await loadIncidents()
})
</script>

<template>
  <div class="signal-panel">
    <el-tabs v-model="section" class="section-tabs" @tab-change="handleSectionChange">
      <el-tab-pane label="事件" name="incidents" />
      <el-tab-pane label="批次" name="batches" />
      <el-tab-pane label="任务" name="tasks" />
      <el-tab-pane label="对账" name="reconcile" />
      <el-tab-pane label="应检清单" name="checks" />
      <el-tab-pane label="指纹字典" name="fingerprints" />
      <el-tab-pane label="归并特例" name="rules" />
    </el-tabs>

    <!-- 事件 -->
    <template v-if="section === 'incidents'">
      <el-form inline class="filter-form" @submit.prevent="loadIncidents">
        <el-form-item label="业务线">
          <el-select v-model="incidentQuery.businessLineCode" placeholder="全部业务线" clearable filterable class="line-select">
            <el-option v-for="line in lineOptions" :key="line.code" :label="lineText(line.code)" :value="line.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="incidentQuery.statuses" placeholder="全部" multiple collapse-tags collapse-tags-tooltip :max-collapse-tags="2" clearable class="phase-select">
            <el-option v-for="item in INCIDENT_FILTERS" :key="item.code" :label="item.label" :value="item.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="关键字">
          <el-input v-model="incidentQuery.keyword" placeholder="指纹前缀、异常类或代表性日志" clearable class="keyword-input" @keydown.enter.prevent="loadIncidents" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="loadIncidents">查询</el-button>
          <ProductionSeverityGuide />
        </el-form-item>
      </el-form>

      <!-- 事件详情只从「详情」按钮进入：不再整行点击弹出，行内的处置按钮、工单链接可以直接点 -->
      <el-table v-loading="incidentLoading" class="incident-table" :data="incidents" row-key="id">
        <el-table-column label="事件" min-width="220">
          <template #default="{ row }">
            <div class="incident-title">
              <el-tag v-if="row.reason === 'HARD_SIGNAL'" type="danger" size="small" effect="dark">硬</el-tag>
              <span class="incident-headline" :title="incidentTitle(row)">{{ incidentTitle(row) }}</span>
            </div>
            <!-- xxl-job 任务失败：标题行已经是「任务名 · 事件描述」，副行只留系统名（执行器），不重复描述 -->
            <div class="incident-sub">
              #{{ signalEventId(row) }} · {{ row.serviceName }}<span v-if="row.monitorType"> · {{ row.monitorType }}</span><span v-if="row.exceptionClass && !isTaskFailureIncident(row)"> · {{ exceptionShortName(row.exceptionClass) }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="业务线" width="120">
          <template #default="{ row }">
            <div class="incident-line" :title="lineText(row.businessLineCode)">{{ lineOptions.find(item => item.code === row.businessLineCode)?.name || row.businessLineCode }}</div>
          </template>
        </el-table-column>
        <el-table-column label="级别" width="90">
          <template #default="{ row }">
            <SeverityBadge :environment="row.environmentCode" :hint="signalHint(row, assessmentByEvent[row.id], canViewTickets ? ticketsById.get(row.relatedTicketId) : undefined)" />
          </template>
        </el-table-column>
        <el-table-column label="状态" width="98">
          <template #default="{ row }">
            <el-tag :type="incidentStatusTone(row.phase || row.status)" size="small">{{ incidentStatusLabel(row.phase || row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="次数 / 峰值" width="120">
          <template #default="{ row }">
            <div :title="'本轮 ' + row.signalCount + ' 次'">{{ row.summary ? '累计 ' + row.summary.totalSignalCount : row.signalCount }} 次</div>
            <div class="incident-sub" :title="`本轮峰值 ${row.peakPerMinute} 次/分`">峰值 {{ row.peakPerMinute }} 次/分</div>
          </template>
        </el-table-column>
        <el-table-column label="最近出现" width="110">
          <template #default="{ row }">
            <div>{{ formatUtc(row.lastSeenAt).slice(0, 10) }}</div>
            <div class="incident-sub">{{ formatUtc(row.lastSeenAt).slice(11) }}</div>
          </template>
        </el-table-column>
        <el-table-column label="处置" width="116">
          <template #header>
            <el-tooltip content="未结束时显示当前巡检处置进度，已处理后显示最终处置方式。"><span>处置 ⓘ</span></el-tooltip>
          </template>
          <template #default="{ row }">
            <span v-if="row.status === 'STOPPED'" :title="row.stopReason || ''">{{ dispositionLabel(row.disposition) }}</span>
            <div v-else-if="assessmentByEvent[row.id]">
              <el-button link type="primary" size="small" @click="selectedAssessment = assessmentByEvent[row.id].id">
                {{ STATUSES[assessmentByEvent[row.id].handlingStatus] }}
              </el-button>
            </div>
            <span v-else class="muted" title="暂无可见的巡检处置记录">—</span>
          </template>
        </el-table-column>
        <el-table-column label="核实安排" width="122">
          <template #header>
            <el-tooltip content="系统安排巡检数字员工核实异常，次数只统计本轮。"><span>核实安排 ⓘ</span></el-tooltip>
          </template>
          <template #default="{ row }">
            <el-tooltip :content="incidentReasonDescription(row.reason)" placement="top">
              <span>{{ incidentReasonLabel(row.reason) }}</span>
            </el-tooltip>
            <div v-if="row.dispatchCount" class="incident-sub">已安排 {{ row.dispatchCount }} 次</div>
            <div v-else-if="!waitingText(row)" class="incident-sub">尚未安排</div>
            <el-tooltip v-if="waitingText(row)" :content="waitingText(row)">
              <span class="incident-sub">{{ row.nextDispatchAt ? '等待再次核实' : '等待安排核实' }}</span>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column label="核实 / 工单" width="120">
          <template #default="{ row }">
            <div v-if="row.verificationResult" :title="row.verificationSummary">
              <el-tag :type="verificationTone(row.verificationResult)" size="small">{{ verificationLabel(row.verificationResult) }}</el-tag>
            </div>
            <div v-else class="incident-sub">{{ row.dispatchCount ? '暂无结论' : '尚未核实' }}</div>
            <router-link v-if="canViewTickets && row.relatedTicketId" class="ticket-link" :to="{ path: '/demands/tickets', query: { ticketId: row.relatedTicketId } }">#{{ row.relatedTicketId }}</router-link>
          </template>
        </el-table-column>
        <el-table-column label="操作" :width="canUpdate ? 220 : 76" fixed="right">
          <template #default="{ row }">
            <div class="incident-actions">
              <el-button link type="primary" size="small" @click="openDetail(row)">详情</el-button>
              <el-button v-if="canUpdate && canResolveSignal(row)" link type="success" size="small" :loading="resolving === row.id" @click="resolveIncident(row)">已解决</el-button>
              <el-button v-if="canUpdate && row.status === 'ACTIVE'" link type="danger" size="small" @click="dismiss(row)">标噪声</el-button>
              <el-button v-if="canUpdate" link size="small" @click="openFeedback(row)">纠正归并</el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        v-model:current-page="incidentQuery.page"
        v-model:page-size="incidentQuery.pageSize"
        :total="incidentTotal"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next"
        class="pager"
        @current-change="loadIncidents"
        @size-change="changeIncidentPageSize"
      />
    </template>

    <!-- 批次 -->
    <template v-else-if="section === 'batches'">
      <el-form inline class="filter-form" @submit.prevent="loadBatches">
        <el-form-item label="业务线">
          <el-select v-model="batchQuery.businessLineCode" placeholder="全部业务线" clearable filterable class="line-select" @change="loadBatches">
            <el-option v-for="line in lineOptions" :key="line.code" :label="lineText(line.code)" :value="line.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="batchQuery.status" placeholder="全部" clearable class="small-select" @change="loadBatches">
            <el-option v-for="item in BATCH_STATUSES" :key="item.code" :label="item.label" :value="item.code" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="loadBatches">查询</el-button>
        </el-form-item>
      </el-form>

      <el-table v-loading="batchLoading" :data="batches" row-key="id" @row-click="(row: SignalBatch) => openBatch(row.id)">
        <el-table-column label="批次" width="80">
          <template #default="{ row }">#{{ row.id }}</template>
        </el-table-column>
        <el-table-column label="业务线 / 环境" min-width="170" show-overflow-tooltip>
          <template #default="{ row }">{{ lineText(row.businessLineCode) }} / {{ row.environmentCode }}</template>
        </el-table-column>
        <el-table-column label="巡检员工" min-width="130" show-overflow-tooltip>
          <template #default="{ row }">
            <router-link v-if="row.conversationId" :to="{ path: `/agents/${row.agentId}/conversations/${row.conversationId}` }" @click.stop>{{ row.agentName || row.agentId }}</router-link>
            <span v-else>{{ row.agentName || row.agentId }}</span>
          </template>
        </el-table-column>
        <el-table-column label="值班会话" width="200" show-overflow-tooltip>
          <template #default="{ row }">
            {{ dutyGeneration(row.sourceRef) }}
            <div class="incident-sub">{{ row.sourceRef }}</div>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="110">
          <template #default="{ row }">
            <el-tag :type="batchStatusTone(row.status)" size="small">{{ batchStatusLabel(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="事件数" width="90">
          <template #default="{ row }">{{ row.incidentCount }}<span v-if="row.hasHardSignal" class="hard">（含硬信号）</span></template>
        </el-table-column>
        <el-table-column label="创建 / 结束" width="230">
          <template #default="{ row }">
            {{ formatUtc(row.createdAt) }}
            <div class="incident-sub">{{ formatUtc(row.endedAt) || '未结束' }}</div>
          </template>
        </el-table-column>
        <el-table-column label="结果" min-width="240" show-overflow-tooltip>
          <template #default="{ row }">
            <span v-if="row.failureReason" class="failure">{{ row.failureReason }}</span>
            <span v-else>{{ row.resultSummary }}</span>
            <el-tag v-if="row.fallbackNotifiedAt" type="warning" size="small" class="tag-gap">已记录兜底</el-tag>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        v-model:current-page="batchQuery.page"
        v-model:page-size="batchQuery.pageSize"
        :total="batchTotal"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next"
        class="pager"
        @current-change="loadBatches"
        @size-change="loadBatches"
      />
    </template>

    <!-- 任务 -->
    <template v-else-if="section === 'tasks'">
      <el-form inline class="filter-form" @submit.prevent="loadTasks">
        <el-form-item label="触发方式">
          <el-select v-model="taskQuery.triggerType" placeholder="全部" clearable class="reason-select" @change="loadTasks">
            <el-option v-for="code in ['SIGNAL', 'SCHEDULE', 'MANUAL']" :key="code" :label="triggerTypeLabel(code)" :value="code" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="taskQuery.status" placeholder="全部" clearable class="reason-select" @change="loadTasks">
            <el-option v-for="item in TASK_STATUSES" :key="item.code" :label="item.label" :value="item.code" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="loadTasks">查询</el-button>
        </el-form-item>
      </el-form>

      <el-table v-loading="taskLoading" :data="tasks" row-key="id">
        <el-table-column label="任务号" width="150">
          <template #default="{ row }">{{ row.taskNo }}</template>
        </el-table-column>
        <el-table-column label="触发方式" width="110">
          <template #default="{ row }">{{ triggerTypeLabel(row.triggerType) }}</template>
        </el-table-column>
        <el-table-column label="业务线 / 环境" min-width="170" show-overflow-tooltip>
          <template #default="{ row }">{{ lineText(row.businessLineCode) }} / {{ row.environmentCode }}</template>
        </el-table-column>
        <el-table-column label="巡检员工" min-width="110" show-overflow-tooltip>
          <template #default="{ row }">{{ row.agentName || row.agentId || '—' }}</template>
        </el-table-column>
        <el-table-column label="范围" min-width="190" show-overflow-tooltip>
          <template #default="{ row }">{{ taskScopeText(row) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="150">
          <template #default="{ row }">
            <el-tag :type="taskStatusTone(row.status)" size="small">{{ taskStatusLabel(row.status) }}</el-tag>
            <el-tag v-if="isOverdue(row)" type="danger" size="small" effect="plain" class="tag-gap">超时</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="应检 / 缺项" min-width="220">
          <template #default="{ row }">
            <span v-if="row.requiredChecks.length === 0" class="muted">没有应检项</span>
            <template v-else-if="row.status !== 'REPORTED'">
              应检 {{ row.requiredChecks.length }} 项<span v-if="row.status === 'FAILED'" class="muted">，未交报告</span>
            </template>
            <template v-else-if="row.missing">
              <el-tooltip v-for="item in row.missing" :key="item.code" :content="`${item.title}：${missingReasonDescription(item.reason)}`" placement="top">
                <el-tag :type="item.reason === 'NOT_VERIFIED' ? 'warning' : 'danger'" size="small" effect="plain" class="tag-gap">{{ item.code }}</el-tag>
              </el-tooltip>
              <div class="incident-sub">{{ missingText(row.missing) }}</div>
            </template>
            <span v-else class="muted">应检 {{ row.requiredChecks.length }} 项，无缺项</span>
          </template>
        </el-table-column>
        <el-table-column label="截止" width="165">
          <template #default="{ row }">{{ formatUtc(row.dueAt) }}</template>
        </el-table-column>
        <el-table-column label="创建 / 结束" width="230">
          <template #default="{ row }">
            {{ formatUtc(row.createdAt) }}
            <div class="incident-sub">{{ formatUtc(row.endedAt) || '未结束' }}</div>
          </template>
        </el-table-column>
        <el-table-column label="轮次 / 报告" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ row.runId || '—' }}<span v-if="row.reportId"> / {{ row.reportId }}</span></template>
        </el-table-column>
        <el-table-column label="例外回报" width="175">
          <template #default="{ row }">
            <span v-if="row.exceptionReportedAt">{{ formatUtc(row.exceptionReportedAt) }}</span>
            <span v-else-if="row.triggerType === 'MANUAL'" class="muted">不另回报</span>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        v-model:current-page="taskQuery.page"
        v-model:page-size="taskQuery.pageSize"
        :total="taskTotal"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next"
        class="pager"
        @current-change="loadTasks"
        @size-change="loadTasks"
      />
    </template>

    <!-- 对账 -->
    <PatrolReconcilePanel v-else-if="section === 'reconcile'" :lines="lineOptions" />

    <!-- 应检清单 -->
    <PatrolChecklistPanel v-else-if="section === 'checks'" :lines="lineOptions" />

    <!-- 指纹字典 -->
    <template v-else-if="section === 'fingerprints'">
      <el-form inline class="filter-form" @submit.prevent="loadFingerprints">
        <el-form-item label="业务线">
          <el-select v-model="fingerprintQuery.businessLineCode" placeholder="全部业务线" clearable filterable class="line-select" @change="loadFingerprints">
            <el-option v-for="line in lineOptions" :key="line.code" :label="lineText(line.code)" :value="line.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="归类">
          <el-select v-model="fingerprintQuery.category" placeholder="全部" clearable class="reason-select" @change="loadFingerprints">
            <el-option v-for="item in CATEGORIES" :key="item.code" :label="item.label" :value="item.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="关键字">
          <el-input v-model="fingerprintQuery.keyword" placeholder="服务名、异常类或消息模板" clearable class="keyword-input" @keydown.enter.prevent="loadFingerprints" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="loadFingerprints">查询</el-button>
        </el-form-item>
      </el-form>

      <el-table v-loading="fingerprintLoading" :data="fingerprints" row-key="id">
        <el-table-column label="指纹" min-width="240" show-overflow-tooltip>
          <template #default="{ row }">
            <div class="mono">{{ row.fingerprint }}</div>
            <div class="incident-sub">{{ row.serviceName }}<span v-if="row.degraded"> · 已降级（按异常与应用帧归并）</span></div>
          </template>
        </el-table-column>
        <el-table-column label="业务线 / 环境" min-width="170" show-overflow-tooltip>
          <template #default="{ row }">{{ lineText(row.businessLineCode) }} / {{ row.environmentCode }}</template>
        </el-table-column>
        <el-table-column label="消息模板" min-width="260" show-overflow-tooltip>
          <template #default="{ row }">{{ row.messageTemplate || firstLine(row.representativeMessage) || '—' }}</template>
        </el-table-column>
        <el-table-column label="异常 / 应用帧" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ row.exceptionClass || row.loggerName || '—' }}<div class="incident-sub">{{ row.appFrame }}</div></template>
        </el-table-column>
        <el-table-column label="归类" width="110">
          <template #default="{ row }">
            <el-tooltip :content="categoryDescription(row.category)" placement="top">
              <el-tag :type="row.category === 'NOISE' ? 'success' : row.category === 'KNOWN_ISSUE' ? 'warning' : 'info'" size="small">{{ categoryLabel(row.category) }}</el-tag>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column label="处置说明" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.handlingNote || '—' }}</template>
        </el-table-column>
        <el-table-column label="总次数 / 天数" width="120">
          <template #default="{ row }">{{ row.totalCount }} / {{ row.seenDays }}</template>
        </el-table-column>
        <el-table-column label="核实" width="70">
          <template #default="{ row }">{{ row.verifiedCount }} 次</template>
        </el-table-column>
        <el-table-column label="最近出现" width="165">
          <template #default="{ row }">{{ formatUtc(row.lastSeenAt) }}</template>
        </el-table-column>
        <el-table-column v-if="canUpdate" label="操作" width="110" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openCategory(row)">改归类</el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        v-model:current-page="fingerprintQuery.page"
        v-model:page-size="fingerprintQuery.pageSize"
        :total="fingerprintTotal"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next"
        class="pager"
        @current-change="loadFingerprints"
        @size-change="loadFingerprints"
      />
    </template>

    <!-- 归并特例 -->
    <template v-else-if="section === 'rules'">
      <div class="toolbar">
        <span class="muted">对指定 logger 或异常类的消息追加一组替换，或直接指定消息模板；追加替换写成 [[正则, 替换], ...]，作用在原文上、先于内置替换执行。</span>
        <el-button v-if="canCreate" type="primary" @click="openCreateRule">新增归并特例</el-button>
      </div>
      <el-table v-loading="ruleLoading" :data="rules" row-key="id">
        <el-table-column label="匹配" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ row.matchType === 'LOGGER' ? 'logger' : '异常类' }} {{ row.matchValue }}</template>
        </el-table-column>
        <el-table-column label="追加替换" min-width="260" show-overflow-tooltip>
          <template #default="{ row }"><span class="mono">{{ row.extraReplacements || '—' }}</span></template>
        </el-table-column>
        <el-table-column label="固定模板" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.fixedTemplate || '—' }}</template>
        </el-table-column>
        <el-table-column label="启用" width="70">
          <template #default="{ row }">
            <el-tag :type="row.enabled ? 'success' : 'info'" size="small">{{ row.enabled ? '启用' : '停用' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="来源" width="90">
          <template #default="{ row }">{{ row.origin === 'FEEDBACK' ? '人工反馈' : '手工维护' }}</template>
        </el-table-column>
        <el-table-column label="备注" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ row.remark || '—' }}</template>
        </el-table-column>
        <el-table-column v-if="canUpdate || canDelete" label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <el-button v-if="canUpdate" link type="primary" size="small" @click="openEditRule(row)">编辑</el-button>
            <el-button v-if="canDelete" link type="danger" size="small" @click="removeRule(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </template>

    <PatrolAssessmentDrawer v-model="selectedAssessment" @changed="loadIncidents" />
    <PatrolPreviewDialog v-model="previewIncident" :lines="lineOptions" :incident-id="detail?.incident.id" />
    <!-- 事件详情 -->
    <el-drawer v-model="detailVisible" :title="detail ? '事件 #' + signalEventId(detail.incident) : '事件详情'" size="min(1160px, 96vw)">
      <div v-loading="detailLoading" class="drawer-body incident-detail">
        <template v-if="detail">
          <div v-if="detail.incident.summary" class="event-overview">
            <div>
              <strong>{{ detail.incident.summary.roundCount }} 轮 · 累计 {{ detail.incident.summary.totalSignalCount }} 次</strong>
              <span v-if="detail.incident.summary.mergedCount"> · 已并入 {{ detail.incident.summary.mergedCount }} 条记录</span>
              <span v-if="canViewTickets && detail.incident.summary.ticketCount"> · {{ detail.incident.summary.ticketCount }} 张工单</span>
              <div class="event-origin">首次登记 {{ formatUtc(detail.incident.summary.firstSeenAt) }}</div>
            </div>
            <el-button v-if="detail.incident.summary.latestIncidentId !== detail.incident.id" link type="primary" @click="openDetail({ id: detail.incident.summary.latestIncidentId })">返回最新一轮 #{{ detail.incident.summary.latestIncidentId }}</el-button>
          </div>
          <div class="section-title">
            {{ detail.incident.status === 'MERGED' ? '已并入记录' : detail.incident.summary && detail.incident.summary.latestIncidentId !== detail.incident.id ? '历史轮次' : '本轮' }} #{{ detail.incident.id }}
          </div>
          <el-descriptions :column="2" border size="small">
            <el-descriptions-item v-if="detail.incident.status !== 'MERGED'" label="巡检处置" :span="2">
              <SeverityBadge :environment="detail.incident.environmentCode" :hint="signalHint(detail.incident, detailAssessment, canViewTickets ? detailTicket : undefined)" />
              <el-button v-if="detailAssessment" link type="primary" @click="selectedAssessment = detailAssessment.id">
                {{ STATUSES[detailAssessment.handlingStatus] }} · 查看证据与处置
              </el-button>
              <el-button link type="primary" @click="previewIncident = true">补充事实试算</el-button>
              <div v-if="detailAssessment?.reason">{{ detailAssessment.reason }}</div>
            </el-descriptions-item>
            <el-descriptions-item label="事件" :span="2">{{ incidentTitle(detail.incident) }}</el-descriptions-item>
            <el-descriptions-item label="业务线">{{ lineName(detail.incident.businessLineCode) }}</el-descriptions-item>
            <el-descriptions-item label="服务">{{ detail.incident.serviceName }}</el-descriptions-item>
            <el-descriptions-item label="类型">{{ detail.incident.signalType === 'STATE' ? `状态类 · ${detail.incident.monitorType} · ${detail.incident.objectKey}` : '日志类' }}</el-descriptions-item>
            <el-descriptions-item label="来源">{{ detail.incident.sourceCode || '—' }}</el-descriptions-item>
            <el-descriptions-item label="状态">
              <el-tag :type="incidentStatusTone(detail.incident.phase || detail.incident.status)" size="small">{{ incidentStatusLabel(detail.incident.phase || detail.incident.status) }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="核实原因">
              <el-tooltip :content="incidentReasonDescription(detail.incident.reason)" placement="top">
                <span>{{ incidentReasonLabel(detail.incident.reason) }}</span>
              </el-tooltip>
            </el-descriptions-item>
            <el-descriptions-item label="次数 / 峰值">{{ detail.incident.signalCount }} 次，每分钟峰值 {{ detail.incident.peakPerMinute }}</el-descriptions-item>
            <el-descriptions-item label="核实安排">
              巡检数字员工
              <span v-if="detail.incident.dispatchCount"> · 已安排 {{ detail.incident.dispatchCount }} 次</span>
              <span v-if="waitingText(detail.incident, detail.currentBatch)"> · {{ waitingText(detail.incident, detail.currentBatch) }}</span>
              <span v-else-if="!detail.incident.dispatchCount"> · 尚未安排</span>
            </el-descriptions-item>
            <el-descriptions-item label="本轮首见">{{ formatUtc(detail.incident.firstSeenAt) }}</el-descriptions-item>
            <el-descriptions-item label="最近出现">{{ formatUtc(detail.incident.lastSeenAt) }}</el-descriptions-item>
            <el-descriptions-item v-if="detail.incident.recurrenceCount" label="复现记录" :span="2">
              第 {{ detail.incident.recurrenceCount }} 次复现
              <el-button v-if="detail.incident.previousIncidentId" class="gap" link type="primary" @click="openDetail({ id: detail.incident.previousIncidentId })">上一轮 #{{ detail.incident.previousIncidentId }}</el-button>
            </el-descriptions-item>
            <el-descriptions-item label="活跃变化" :span="2">
              <SignalActivityTrend :key="detail.incident.id" :id="detail.incident.id"
                :recorded-at="detail.incident.summary?.firstSeenAt ?? detail.incident.firstSeenAt"
                :missing-stop-time="detail.incident.status === 'STOPPED' && !detail.incident.stoppedAt" />
              <span v-if="detail.incident.spikeCount" class="gap">激增 {{ detail.incident.spikeCount }} 次</span>
              <span v-if="detail.incident.spikedAt" class="gap">最近激增 {{ formatUtc(detail.incident.spikedAt) }}</span>
              <span v-if="detail.incident.fellAt" class="gap">最近回落 {{ formatUtc(detail.incident.fellAt) }}</span>
            </el-descriptions-item>
            <el-descriptions-item v-if="detail.incident.status === 'ACTIVE'" label="处理条件" :span="2">
              {{ stopCondition(detail.incident) }}
            </el-descriptions-item>
            <template v-if="detail.incident.status === 'STOPPED'">
              <el-descriptions-item label="处置方式">{{ dispositionLabel(detail.incident.disposition) }}</el-descriptions-item>
              <el-descriptions-item label="处理时间">{{ formatUtc(detail.incident.stoppedAt) || '未记录' }}</el-descriptions-item>
              <el-descriptions-item label="操作人">{{ detail.incident.stoppedBy || '—' }}</el-descriptions-item>
              <el-descriptions-item label="处置依据" :span="2">{{ detail.incident.stopReason || '历史事件未记录' }}</el-descriptions-item>
            </template>
            <el-descriptions-item label="异常类" :span="2"><span class="mono">{{ detail.incident.exceptionClass || '—' }}</span></el-descriptions-item>
            <el-descriptions-item label="应用帧" :span="2"><span class="mono">{{ detail.incident.appFrame || '—' }}</span></el-descriptions-item>
            <el-descriptions-item :label="isTaskFailureIncident(detail.incident) ? '任务' : 'logger'" :span="2"><span class="mono">{{ detail.incident.loggerName || '—' }}</span></el-descriptions-item>
            <el-descriptions-item label="消息模板" :span="2"><span class="mono">{{ detail.incident.messageTemplate || '—' }}</span></el-descriptions-item>
            <el-descriptions-item label="指纹" :span="2"><span class="mono">{{ detail.incident.fingerprint }}</span></el-descriptions-item>
            <el-descriptions-item label="工单">
              <router-link v-if="canViewTickets && detail.incident.relatedTicketId" class="ticket-link" :to="{ path: '/demands/tickets', query: { ticketId: detail.incident.relatedTicketId } }">#{{ detail.incident.relatedTicketId }}</router-link>
              <span v-else class="muted">{{ detail.incident.relatedTicketId ? '无工单查看权限' : '未建单' }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="核实结论" :span="2">
              <template v-if="detail.incident.verificationResult">
                <el-tag :type="verificationTone(detail.incident.verificationResult)" size="small">{{ verificationLabel(detail.incident.verificationResult) }}</el-tag>
                <span class="gap">{{ detail.incident.verificationSummary }}</span>
                <span v-if="detail.incident.verifiedAt" class="muted">（{{ formatUtc(detail.incident.verifiedAt) }}）</span>
              </template>
              <span v-else class="muted">{{ detail.incident.dispatchCount ? '派过，报告没有覆盖这个事件' : '尚未核实' }}</span>
            </el-descriptions-item>
            <el-descriptions-item v-if="detail.currentBatch" label="当前批次">
              <el-button link type="primary" @click="openBatch(detail.currentBatch!.id)">批次 #{{ detail.currentBatch.id }} · {{ batchStatusLabel(detail.currentBatch.status) }}</el-button>
            </el-descriptions-item>
          </el-descriptions>

          <div v-if="canUpdate && detail.incident.status !== 'MERGED'" class="actions">
            <el-button v-if="canResolveSignal(detail.incident)" type="primary" :loading="resolving === detail.incident.id" @click="resolveIncident(detail.incident)">已解决</el-button>
            <el-button v-if="detail.incident.status === 'ACTIVE'" type="danger" plain @click="dismiss(detail.incident)">标为噪声</el-button>
            <el-button @click="openFeedback(detail.incident)">纠正归并规则</el-button>
          </div>

          <section v-if="historyTotal" class="signal-history">
            <div class="history-heading">
              <span class="section-title">发生历史</span>
              <span class="muted">此前 {{ historyTotal }} 条记录，最近的在前</span>
            </div>
            <el-table v-loading="historyLoading" :data="detail.history" row-key="id" size="small" max-height="252">
              <el-table-column label="记录" width="74">
                <template #default="{ row }">
                  <el-button link type="primary" size="small" @click="openDetail(row)">#{{ row.id }}</el-button>
                </template>
              </el-table-column>
              <el-table-column label="状态" width="80">
                <template #default="{ row }">
                  <el-tag size="small" :type="incidentStatusTone(row.phase || row.status)">{{ incidentStatusLabel(row.phase || row.status) }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="首次 / 最近出现" min-width="150">
                <template #default="{ row }">
                  <div>{{ formatUtc(row.firstSeenAt) }}</div>
                  <div class="muted">{{ formatUtc(row.lastSeenAt) }}</div>
                </template>
              </el-table-column>
              <el-table-column label="次数" prop="signalCount" width="64" />
              <el-table-column label="处理时间 / 处理人" min-width="152">
                <template #default="{ row }">
                  <template v-if="row.status === 'STOPPED'">
                    <div>{{ row.stoppedAt ? formatUtc(row.stoppedAt) : '时间未记录' }}</div>
                    <div class="muted" :title="row.stopReason">{{ row.stoppedBy || '处理人未记录' }}</div>
                  </template>
                  <span v-else class="muted">{{ row.status === 'MERGED' ? '保留原始证据' : '—' }}</span>
                </template>
              </el-table-column>
              <el-table-column v-if="canViewTickets" label="工单" width="74">
                <template #default="{ row }">
                  <router-link v-if="row.relatedTicketId" class="ticket-link" :to="{ path: '/demands/tickets', query: { ticketId: row.relatedTicketId } }">#{{ row.relatedTicketId }}</router-link>
                  <span v-else class="muted">—</span>
                </template>
              </el-table-column>
              <el-table-column label="核实结论" min-width="130" show-overflow-tooltip>
                <template #default="{ row }">{{ row.verificationResult ? [verificationLabel(row.verificationResult), row.verificationSummary].filter(Boolean).join(' · ') : '未核实' }}</template>
              </el-table-column>
            </el-table>
            <el-pagination
              v-if="historyTotal > historyPageSize" class="pager" size="small" layout="prev, pager, next"
              :current-page="historyPage" :page-size="historyPageSize" :total="historyTotal" :disabled="historyLoading"
              @current-change="loadHistory"
            />
          </section>

          <div class="section-title">代表性日志</div>
          <pre class="log-block">{{ detail.incident.representativeMessage || '—' }}</pre>

          <div class="section-title">本轮原始信号<span class="muted">（最近 {{ detail.signals.length }} 行，时间为采集时的本地时间）</span></div>
          <el-table :data="detail.signals" size="small" max-height="320">
            <el-table-column label="发生时间" width="165">
              <template #default="{ row }">{{ formatLocal(row.occurredAt) }}</template>
            </el-table-column>
            <el-table-column prop="sourceType" label="来源" width="90" />
            <el-table-column prop="traceId" label="TraceId" width="150" show-overflow-tooltip />
            <el-table-column prop="message" label="消息" show-overflow-tooltip />
          </el-table>

          <template v-if="detail.otherLines.length">
            <div class="section-title">同指纹在其他业务线</div>
            <el-table :data="detail.otherLines" size="small">
              <el-table-column label="业务线" min-width="170">
                <template #default="{ row }">{{ lineName(row.businessLineCode) }}</template>
              </el-table-column>
              <el-table-column label="服务" prop="serviceName" min-width="130" />
              <el-table-column label="状态" width="100">
                <template #default="{ row }">{{ incidentStatusLabel(row.phase || row.status) }}</template>
              </el-table-column>
              <el-table-column label="次数" width="80">
                <template #default="{ row }">{{ row.signalCount }}</template>
              </el-table-column>
              <el-table-column label="最近出现" width="165">
                <template #default="{ row }">{{ formatUtc(row.lastSeenAt) }}</template>
              </el-table-column>
            </el-table>
          </template>
        </template>
      </div>
    </el-drawer>

    <!-- 批次详情 -->
    <el-drawer v-model="batchVisible" :title="`批次 #${batch?.id ?? ''}`" size="640px">
      <div v-loading="batchLoadingOne" class="drawer-body">
        <template v-if="batch">
          <el-descriptions :column="2" border size="small">
            <el-descriptions-item label="业务线 / 环境">{{ lineText(batch.businessLineCode) }} / {{ batch.environmentCode }}</el-descriptions-item>
            <el-descriptions-item label="巡检员工">{{ batch.agentName || batch.agentId }}</el-descriptions-item>
            <el-descriptions-item label="状态">
              <el-tag :type="batchStatusTone(batch.status)" size="small">{{ batchStatusLabel(batch.status) }}</el-tag>
              <el-tag v-if="batch.hasHardSignal" type="danger" size="small" class="gap">含硬信号</el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="值班会话">{{ batch.sourceRef }} {{ dutyGeneration(batch.sourceRef) }}</el-descriptions-item>
            <el-descriptions-item label="创建">{{ formatUtc(batch.createdAt) }}</el-descriptions-item>
            <el-descriptions-item label="开始 / 结束">{{ formatUtc(batch.startedAt) || '—' }} / {{ formatUtc(batch.endedAt) || '未结束' }}</el-descriptions-item>
            <el-descriptions-item label="会话">
              <router-link v-if="batch.conversationId" :to="{ path: `/agents/${batch.agentId}/conversations/${batch.conversationId}` }">打开值班会话</router-link>
              <span v-else class="muted">未起轮次</span>
            </el-descriptions-item>
            <el-descriptions-item label="轮次">{{ batch.runId || '—' }}</el-descriptions-item>
            <el-descriptions-item v-if="batch.resultSummary" label="报告摘要" :span="2">{{ batch.resultSummary }}</el-descriptions-item>
            <el-descriptions-item v-if="batch.failureReason" label="失败原因" :span="2"><span class="failure">{{ batch.failureReason }}</span></el-descriptions-item>
            <el-descriptions-item v-if="batch.fallbackNotifiedAt" label="兜底记录" :span="2">{{ formatUtc(batch.fallbackNotifiedAt) }}：{{ batch.fallbackReason }}</el-descriptions-item>
          </el-descriptions>

          <div class="section-title">事件与结论</div>
          <el-table :data="batch.items" size="small">
            <el-table-column label="序" width="60">
              <template #default="{ row }">{{ row.findingKey || row.position }}</template>
            </el-table-column>
            <el-table-column label="事件" min-width="200" show-overflow-tooltip>
              <template #default="{ row }">
                <el-button link type="primary" @click="openDetail({ id: row.incidentId })">{{ row.serviceName }}</el-button>
              </template>
            </el-table-column>
            <el-table-column label="事件状态" width="100">
              <template #default="{ row }">{{ incidentStatusLabel(row.phase || row.status) }}</template>
            </el-table-column>
            <el-table-column label="结论" min-width="220" show-overflow-tooltip>
              <template #default="{ row }">
                <el-tag v-if="row.verificationResult" :type="verificationTone(row.verificationResult)" size="small">{{ verificationLabel(row.verificationResult) }}</el-tag>
                {{ row.summary || '报告没有覆盖这个事件' }}
              </template>
            </el-table-column>
          </el-table>
        </template>
      </div>
    </el-drawer>

    <!-- 人工反馈 -->
    <el-dialog v-model="feedbackVisible" title="纠正归并规则" width="560px" destroy-on-close>
      <p class="dialog-desc">
        合并会按对照事件的模板归并后续信号，已有记录不变。
        拆分只创建停用的规则，需调整匹配条件后再启用。
      </p>
      <el-form label-width="120px">
        <el-form-item label="当前记录">{{ feedbackTarget ? `#${feedbackTarget.id} · ${incidentTitle(feedbackTarget)}` : '' }}</el-form-item>
        <el-form-item label="反馈类型">
          <el-radio-group v-model="feedback.action">
            <el-radio value="MERGE">合并同类问题</el-radio>
            <el-radio value="SPLIT">拆分不同问题</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="feedback.action === 'MERGE'" label="对照轮次编号" required>
          <el-input-number v-model="feedback.targetIncidentId" :min="1" :controls="false" placeholder="详情中的轮次号" />
          <span class="field-hint">填写详情中“本轮”或“历史轮次”后的编号。异常、应用帧和服务需相同。</span>
        </el-form-item>
        <el-form-item v-else label="对照轮次编号" required>
          <el-input-number v-model="feedback.targetIncidentId" :min="1" :controls="false" placeholder="详情中的轮次号" />
        </el-form-item>
        <el-form-item label="说明">
          <el-input v-model="feedback.note" type="textarea" :rows="3" maxlength="300" placeholder="可选，写进特例的备注" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="feedbackVisible = false">取消</el-button>
        <el-button type="primary" :loading="feedbackSubmitting" @click="submitFeedback">提交</el-button>
      </template>
    </el-dialog>

    <!-- 改归类 -->
    <el-dialog v-model="categoryVisible" title="改归类" width="560px" destroy-on-close>
      <el-form label-width="100px">
        <el-form-item label="归类">
          <el-radio-group v-model="categoryForm.category">
            <el-radio v-for="item in CATEGORIES" :key="item.code" :value="item.code">{{ item.label }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <p class="dialog-desc">{{ categoryDescription(categoryForm.category) }}</p>
        <el-form-item label="处置说明">
          <el-input v-model="categoryForm.handlingNote" type="textarea" :rows="3" maxlength="500" placeholder="例如：已知的导入报错，下个版本修" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="categoryVisible = false">取消</el-button>
        <el-button type="primary" :loading="categorySubmitting" @click="submitCategory">保存</el-button>
      </template>
    </el-dialog>

    <!-- 归并特例 -->
    <el-dialog v-model="ruleVisible" :title="editingRuleId == null ? '新增归并特例' : '编辑归并特例'" width="640px" destroy-on-close>
      <el-form label-width="110px">
        <el-form-item label="匹配类型" required>
          <el-radio-group v-model="ruleForm.matchType">
            <el-radio value="LOGGER">logger</el-radio>
            <el-radio value="EXCEPTION">异常类</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="匹配值" required>
          <el-input v-model="ruleForm.matchValue" maxlength="255" placeholder="logger 名或异常类的全名" />
        </el-form-item>
        <el-form-item label="追加替换">
          <el-input v-model="ruleForm.extraReplacements" type="textarea" :rows="3" class="mono" placeholder='[["\\d+", "<N>"], ["(?<=订单)\\w+", ""]]' />
          <span v-if="extraReplacementsError" class="field-error">{{ extraReplacementsError }}</span>
        </el-form-item>
        <el-form-item label="固定模板">
          <el-input v-model="ruleForm.fixedTemplate" maxlength="500" placeholder="留空表示不指定；填了就不再做内置替换" />
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="ruleForm.enabled" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="ruleForm.remark" maxlength="500" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="ruleVisible = false">取消</el-button>
        <el-button type="primary" :loading="ruleSubmitting" @click="submitRule">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.signal-panel { display: flex; flex-direction: column; gap: 12px; }
.section-tabs :deep(.el-tabs__header) { margin-bottom: 4px; }
.filter-form { margin-bottom: 0; }
.line-select { width: 240px; }
.small-select { width: 120px; }
.phase-select { width: 230px; }
.incident-table :deep(.el-table__header th .cell) { white-space: nowrap; }
.reason-select { width: 150px; }
.keyword-input { width: 260px; }
.toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.pager { justify-content: flex-end; }
.incident-title { display: flex; align-items: center; gap: 6px; }
/* 主行是消息模板，可能很长：单行省略，完整内容放在 title 里 */
.incident-headline { flex: 1; min-width: 0; }
.incident-headline, .incident-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.incident-sub { color: var(--el-text-color-secondary); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.muted { color: var(--el-text-color-secondary); font-size: 12px; }
/* 工单跳转链接：加粗加下划线，一眼看出可点 */
.ticket-link { color: var(--el-color-primary); font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }
.ticket-link:hover { color: var(--el-color-primary-dark-2); }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.incident-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.incident-actions .el-button + .el-button { margin-left: 0; }
.hard { color: var(--el-color-danger); font-size: 12px; }
.failure { color: var(--el-color-danger); }
.tag-gap, .gap { margin-left: 6px; }
.event-overview { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; background: var(--el-fill-color-light); border-radius: 6px; padding: 12px 14px; font-size: 14px; }
.event-origin { margin-top: 4px; font-size: 12px; color: var(--el-text-color-regular); }
.signal-history { display: grid; gap: 10px; min-width: 0; grid-template-columns: minmax(0, 1fr); }
.history-heading { display: flex; align-items: baseline; gap: 8px; }
.drawer-body { display: flex; flex-direction: column; gap: 14px; min-height: 120px; }
.incident-detail :deep(.el-descriptions__label) { white-space: nowrap; }
.incident-detail :deep(.el-descriptions__content) { overflow-wrap: anywhere; }
.incident-detail .mono { white-space: pre-wrap; }
.actions { display: flex; gap: 8px; }
.section-title { font-weight: 600; margin-top: 4px; }
.log-block { margin: 0; padding: 10px 12px; background: var(--el-fill-color-light); border-radius: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.6; white-space: pre-wrap; word-break: break-all; }
.dialog-desc { margin: 0 0 12px; color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.7; }
.field-hint { margin-left: 10px; color: var(--el-text-color-secondary); font-size: 12px; }
.field-error { color: var(--el-color-danger); font-size: 12px; }
</style>
