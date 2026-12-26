<script setup lang="ts">
import { canWriteP3 } from './ticketSla'
import { NATURES, STATUSES } from '@/views/ops/patrol/patrolAssessment'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  createIterationTicket,
  fetchIterationTicketDetail,
  fetchIterationTicketOptions,
  fetchIterationTickets,
} from '@/api/iteration-ticket'
import { businessLineLabel } from '@/constants/businessLine'
import { useAuthStore } from '@/stores/auth'
import type {
  IterationTicket,
  IterationTicketAction,
  IterationTicketCreatePayload,
  IterationTicketOptions,
  IterationTicketStatus,
} from '@/types/iteration-ticket'
import { localTime } from '@/views/agent/agentPresentation'
import { readDrillFilters, replaceDrillQuery, statusInScope, ticketScopeParams } from './patrolDashboard'
import IterationTicketDetailDrawer from './IterationTicketDetailDrawer.vue'
import IterationTicketTransitionDialog from './IterationTicketTransitionDialog.vue'
import {
  developerFilterOptions,
  developerFilterParams,
  developerOwnerText,
  occurrenceText,
  ticketSourceText,
  reconcileSystemName,
  selectableSystems,
  severityTagType,
  statusTagType,
  systemFilterOptions,
  TICKET_ACTION_LABELS,
  TICKET_SOURCE_LABELS,
  TICKET_STATUS_META,
} from './iterationTicket'

/**
 * 需求管理 · 工单中心（REQ-2c66af44）：
 * 统一承接数字员工巡检报告自动建单、会话中按需建单与页面手工建单的迭代工单，管理开发、测试、验收、上线全流程（每环节默认手工，按需开启自动）。
 * 列表默认分页查询，支持按状态、业务线、系统（联动业务线「涉及系统」清单）、级别、来源、开发人员（含「未指派」）与关键词筛选。
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const canCreate = computed(() => auth.hasPermission('demand:ticket:create'))
const canOperate = computed(() => auth.hasPermission('demand:ticket:operate'))

const loading = ref(false)
const tickets = ref<IterationTicket[]>([])
const total = ref(0)
const statusCounts = ref<Record<string, number>>({})
const page = ref(1)
const pageSize = ref(20)

const sourceLabels: Record<string, string> = TICKET_SOURCE_LABELS

function defaultFilters() {
  return { ...readDrillFilters({}), status: '', systemName: '', developer: '', keyword: '' }
}

const filter = ref(defaultFilters())

/** 地址栏 ticketId（信号事件等入口跳转）：作为列表过滤条件并显示成可移除的标签，移除即回到全量。 */
const routeTicketId = computed(() => {
  const raw = route.query.ticketId
  const id = Number(Array.isArray(raw) ? raw[0] : raw)
  return route.name === 'demands-tickets' && Number.isFinite(id) && id > 0 ? id : null
})

/** 移除「工单 #N」过滤：地址栏去掉 ticketId，由 watch 统一刷新（详情抽屉随之关闭）。 */
function clearTicketFilter() {
  page.value = 1
  const query = { ...route.query }
  delete query.ticketId
  if (router.resolve({ query }).fullPath === route.fullPath) void loadList()
  else void router.replace({ query })
}

const options = ref<IterationTicketOptions>({
  businessLines: [],
  users: [],
  agents: [],
  jenkinsBindings: [],
  systems: [],
})

const createVisible = ref(false)
const createSubmitting = ref(false)
const createForm = ref<IterationTicketCreatePayload>({
  title: '',
  severity: 'P1',
  businessLineCode: '',
  systemName: '',
  environmentCode: 'PROD',
  problemSummary: '',
  evidenceSummary: '',
  rootCause: '',
  fixSuggestion: '',
  devOwner: '',
  testOwner: '',
  acceptanceOwner: '',
  releaseOwner: '',
  repoName: '',
  branchName: '',
})

const detailVisible = ref(false)
const activeTicket = ref<IterationTicket | null>(null)

const transitionVisible = ref(false)
const transitionTicket = ref<IterationTicket | null>(null)
const transitionAction = ref<IterationTicketAction | null>(null)

const statusTabs = computed(() => [
  { code: '', label: '全部', count: statusCounts.value.ALL ?? total.value },
  ...TICKET_STATUS_META.filter(item => statusInScope(item.code, filter.value)).map(item => ({
    code: item.code,
    label: item.label,
    count: statusCounts.value[item.code] ?? 0,
  })),
])

const environmentChoices = computed(() => {
  const lines = options.value.businessLines.filter(line => !filter.value.businessLineCode || line.code === filter.value.businessLineCode)
  return [...new Set(lines.flatMap(line => line.environments).filter(Boolean))]
})

/** 「系统」筛选下拉：未选业务线时列出全部并标注归属，已选业务线时只列该业务线可选系统。 */
const systemFilterChoices = computed(() => systemFilterOptions(options.value.systems, filter.value.businessLineCode))
/** 新建弹窗的「所属系统」：随所选业务线联动。 */
const createSystemChoices = computed(() => selectableSystems(options.value.systems, createForm.value.businessLineCode))
/** 「开发人员」筛选下拉：置顶「未指派」，其后为活跃账号。 */
const developerFilterChoices = computed(() => developerFilterOptions(options.value.users))

function systemChoiceLabel(system: IterationTicketOptions['systems'][number]) {
  return system.systemScope === 'MIDDLE_PLATFORM' ? `${system.systemName}（中台）` : system.systemName
}

/** 筛选栏切换业务线：已选系统不在新业务线可选范围内时清空，再回到第 1 页查询。 */
function onFilterBusinessLineChange() {
  filter.value.systemName = reconcileSystemName(options.value.systems, filter.value.businessLineCode, filter.value.systemName)
  if (!environmentChoices.value.includes(filter.value.environmentCode)) filter.value.environmentCode = ''
  changeScope()
}

/** 新建弹窗切换业务线：同步清空不再可选的所属系统。 */
function onCreateBusinessLineChange() {
  const current = (createForm.value.systemName || '').trim()
  createForm.value.systemName = current && selectableSystems(options.value.systems, createForm.value.businessLineCode).some(s => s.systemName === current)
    ? current
    : ''
}

async function loadOptions() {
  try {
    options.value = await fetchIterationTicketOptions()
  } catch { /* 下拉加载失败不阻塞列表 */ }
}

let requestId = 0
async function loadList() {
  const id = ++requestId
  loading.value = true
  try {
    const res = await fetchIterationTickets({
      status: filter.value.status || undefined,
      ...ticketScopeParams(filter.value),
      systemName: filter.value.systemName || undefined,
      ...developerFilterParams(filter.value.developer),
      keyword: filter.value.keyword.trim() || undefined,
      ticketId: routeTicketId.value || undefined,
      page: page.value,
      pageSize: pageSize.value,
    })
    if (id !== requestId) return
    tickets.value = res.items
    total.value = res.total
    statusCounts.value = res.statusCounts || {}
  } catch (err) {
    if (id !== requestId) return
    tickets.value = []
    total.value = 0
    statusCounts.value = {}
    ElMessage.error(err instanceof Error ? err.message : '加载迭代工单失败')
  } finally {
    if (id === requestId) loading.value = false
  }
}

async function openDetailById(id: number) {
  try {
    const ticket = await fetchIterationTicketDetail(id)
    if (route.name !== 'demands-tickets') return
    activeTicket.value = ticket
    detailVisible.value = true
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载工单详情失败')
  }
}

function selectStatusTab(code: string) {
  filter.value.status = code
  page.value = 1
  void loadList()
}

function removeScope(key: 'businessLineCode' | 'environmentCode' | 'sourceType' | 'severity' | 'nature' | 'handlingStatus') {
  filter.value[key] = ''
  if (key === 'businessLineCode') onFilterBusinessLineChange()
  else changeScope()
}

function changeScope() {
  filter.value.asOf = ''
  if (!filter.value.openOnly) filter.value.includeReleased = false
  if (!statusInScope(filter.value.status, filter.value)) filter.value.status = ''
  page.value = 1
  const query = replaceDrillQuery(route.query, filter.value)
  // 地址改变后由 watch 统一加载，避免一次修改触发两次请求。
  if (router.resolve({ query }).fullPath === route.fullPath) void loadList()
  else void router.replace({ query })
}

function resetFilters() {
  filter.value = defaultFilters()
  page.value = 1
  // 重置同时去掉地址栏 ticketId：筛选条件用默认值重写，watch 统一加载。
  const query = { ...replaceDrillQuery(route.query, filter.value) }
  delete query.ticketId
  if (router.resolve({ query }).fullPath === route.fullPath) void loadList()
  else void router.replace({ query })
}

function openCreateDialog() {
  createForm.value = {
    title: '',
    severity: 'P1',
    businessLineCode: options.value.businessLines[0]?.code || '',
    systemName: '',
    environmentCode: 'PROD',
    problemSummary: '',
    evidenceSummary: '',
    rootCause: '',
    fixSuggestion: '',
    devOwner: '',
    testOwner: '',
    acceptanceOwner: '',
    releaseOwner: '',
    repoName: '',
    branchName: '',
  }
  createVisible.value = true
}

async function submitCreate() {
  if (!createForm.value.title.trim()) {
    ElMessage.warning('请填写工单标题')
    return
  }
  if (!createForm.value.businessLineCode) {
    ElMessage.warning('请选择所属业务线')
    return
  }
  createSubmitting.value = true
  try {
    const created = await createIterationTicket(createForm.value)
    ElMessage.success(`已创建迭代工单 ${created.ticketNo}`)
    createVisible.value = false
    await loadList()
    activeTicket.value = created
    detailVisible.value = true
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '创建工单失败')
  } finally {
    createSubmitting.value = false
  }
}

function openTransition(ticket: IterationTicket, action: IterationTicketAction) {
  transitionTicket.value = ticket
  transitionAction.value = action
  transitionVisible.value = true
}

function primaryNextAction(ticket: IterationTicket): IterationTicketAction | null {
  const map: Partial<Record<IterationTicketStatus, IterationTicketAction>> = {
    PENDING_DEV: 'START_DEV',
    DEVELOPING: 'SUBMIT_TEST',
    DEVELOPMENT_COMPLETED: 'SUBMIT_TEST',
    TESTING: 'TEST_PASS',
    PENDING_ACCEPTANCE: 'ACCEPT_PASS',
    PENDING_RELEASE: 'RELEASE_DONE',
    CLOSED: 'REOPEN',
  }
  const candidate = map[ticket.status]
  return candidate && ticket.allowedActions.includes(candidate) ? candidate : null
}

function onTicketUpdated(updated: IterationTicket) {
  activeTicket.value = updated
  void loadList()
}

function openSourceConversation(ticket: IterationTicket) {
  if (!ticket.sourceAgentId || !ticket.sourceConversationId) return
  void router.push({
    name: 'agent-conversations',
    params: { agentId: ticket.sourceAgentId, conversationId: ticket.sourceConversationId },
  })
}

/** 同一工单页通过浏览器前进、后退或新的巡检卡片进入时，以地址栏为准。 */
function applyDrillFilters() {
  const next = readDrillFilters(route.query)
  const current = filter.value
  const keys = Object.keys(next) as (keyof typeof next)[]
  if (keys.some(key => next[key] !== current[key])) {
    filter.value = { ...defaultFilters(), ...next }
    page.value = 1
  }
}

async function syncTicketFromRoute() {
  const raw = route.query.ticketId
  if (!raw) return
  const id = Number(Array.isArray(raw) ? raw[0] : raw)
  if (Number.isFinite(id) && id > 0) {
    await openDetailById(id)
  }
}

onMounted(loadOptions)

// 切到其他 KeepAlive 页面时不处理它的查询条件。再次激活即使筛选相同也刷新。
watch(() => route.name === 'demands-tickets' ? route.fullPath : null, path => {
  if (!path) {
    requestId++
    return
  }
  applyDrillFilters()
  void loadList()
}, { immediate: true })

watch(() => route.name === 'demands-tickets' ? route.query.ticketId : undefined, id => {
  if (id) void syncTicketFromRoute()
  else detailVisible.value = false
}, { immediate: true })
</script>

<template>
  <section class="page-card ticket-page">
    <div class="page-header">
      <div>
        <h2>工单中心</h2>
        <p class="subtitle">承接数字员工巡检报告自动建单、会话中按需创建与手工新建的工单，管理开发、测试、验收、上线全流程（默认手工，各环节可独立开启自动）。</p>
      </div>
      <div class="header-actions">
        <el-button @click="loadList">刷新</el-button>
        <el-button v-if="canCreate" type="primary" @click="openCreateDialog">新建工单</el-button>
      </div>
    </div>

    <!-- 状态统计快捷切换 -->
    <div class="status-strip">
      <button
        v-for="tab in statusTabs"
        :key="tab.code || 'ALL'"
        type="button"
        class="status-pill"
        :class="{ active: filter.status === tab.code }"
        @click="selectStatusTab(tab.code)"
      >
        <span>{{ tab.label }}</span>
        <strong>{{ tab.count }}</strong>
      </button>
    </div>

    <!-- 筛选栏：业务线 → 环境 → 系统（随业务线联动）→ 级别 → 来源 → 开发人员 → 关键词 -->
    <div class="filter-bar">
      <el-select v-model="filter.businessLineCode" clearable filterable placeholder="业务线" style="width: 150px" @change="onFilterBusinessLineChange">
        <el-option v-for="bl in options.businessLines" :key="bl.code" :value="bl.code" :label="businessLineLabel(bl.code, bl.name)" />
      </el-select>
      <el-select v-model="filter.environmentCode" clearable filterable placeholder="环境" style="width: 115px" @change="changeScope">
        <el-option v-for="env in environmentChoices" :key="env" :value="env" :label="env" />
      </el-select>
      <el-select
        v-model="filter.systemName"
        clearable
        filterable
        placeholder="系统"
        style="width: 210px"
        :no-data-text="filter.businessLineCode ? '当前业务线暂无可选系统' : '暂无可选系统'"
        @change="() => { page = 1; loadList() }"
      >
        <el-option v-for="sys in systemFilterChoices" :key="sys.value" :value="sys.value" :label="sys.label" />
      </el-select>
      <el-select v-model="filter.severity" clearable placeholder="级别" style="width: 100px" @change="changeScope">
        <el-option value="P0" label="P0" /><el-option value="P1" label="P1" /><el-option value="P2" label="P2" /><el-option value="P3" label="P3" />
      </el-select>
      <el-select v-model="filter.nature" clearable placeholder="性质" style="width: 115px" @change="changeScope">
        <el-option v-for="(label, key) in NATURES" :key="key" :label="label" :value="key" />
      </el-select>
      <el-select v-model="filter.handlingStatus" clearable placeholder="处置状态" style="width: 145px" @change="changeScope">
        <el-option v-for="(label, key) in STATUSES" :key="key" :label="label" :value="key" />
      </el-select>
      <el-checkbox v-model="filter.overdue" @change="changeScope">处置曾超时</el-checkbox>
      <el-select v-model="filter.sourceType" clearable placeholder="来源" style="width: 130px" @change="changeScope">
        <el-option value="AGENT_PATROL" :label="sourceLabels.AGENT_PATROL" /><el-option value="AGENT_CHAT" label="数字员工会话" /><el-option value="MANUAL" label="手工新建" />
      </el-select>
      <el-select
        v-model="filter.developer"
        clearable
        filterable
        placeholder="开发人员"
        style="width: 200px"
        no-data-text="暂无可选账号"
        @change="() => { page = 1; loadList() }"
      >
        <el-option v-for="dev in developerFilterChoices" :key="dev.value" :value="dev.value" :label="dev.label" />
      </el-select>
      <el-input
        v-model="filter.keyword"
        clearable
        placeholder="搜索工单号 / 标题 / 系统 / 分支"
        style="width: 240px"
        @keyup.enter="() => { page = 1; loadList() }"
        @clear="() => { page = 1; loadList() }"
      />
      <el-checkbox v-model="filter.openOnly" @change="changeScope">仅未关闭</el-checkbox>
      <el-checkbox v-if="filter.openOnly" v-model="filter.includeReleased" @change="changeScope">包含已上线</el-checkbox>
      <el-button type="primary" plain @click="() => { page = 1; loadList() }">查询</el-button>
      <el-button @click="resetFilters">重置</el-button>
    </div>

    <div v-if="filter.openOnly || routeTicketId" class="drill-tags" aria-label="巡检筛选">
      <span>当前范围</span>
      <el-tag v-if="routeTicketId" closable @close="clearTicketFilter">工单 #{{ routeTicketId }}</el-tag>
      <el-tag v-if="filter.businessLineCode" closable @close="removeScope('businessLineCode')">{{ filter.businessLineCode }}</el-tag>
      <el-tag v-if="filter.environmentCode" closable @close="removeScope('environmentCode')">{{ filter.environmentCode }}</el-tag>
      <el-tag v-if="filter.sourceType" closable @close="removeScope('sourceType')">{{ sourceLabels[filter.sourceType] || filter.sourceType }}</el-tag>
      <el-tag v-if="filter.nature" closable @close="removeScope('nature')">{{ NATURES[filter.nature] }}</el-tag>
      <el-tag v-if="filter.handlingStatus" closable @close="removeScope('handlingStatus')">{{ STATUSES[filter.handlingStatus] }}</el-tag>
      <el-tag v-if="filter.overdue" closable @close="filter.overdue = false; changeScope()">处置曾超时</el-tag>
      <el-tag v-if="filter.severity" closable @close="removeScope('severity')">{{ filter.severity }}</el-tag>
      <el-tag closable @close="filter.openOnly = false; changeScope()">未关闭（{{ filter.includeReleased ? '含已上线' : '不含已上线' }}）</el-tag>
    </div>

    <!-- 工单列表 -->
    <el-table v-loading="loading" :data="tickets" row-key="id" @row-click="(row: IterationTicket) => openDetailById(row.id)">
      <el-table-column label="工单号" width="155">
        <template #default="{ row }">
          <span class="ticket-no">{{ row.ticketNo }}</span>
        </template>
      </el-table-column>
      <el-table-column label="级别" width="68">
        <template #default="{ row }">
          <el-tag :type="severityTagType(row.severity)" size="small">{{ row.severity }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="工单标题 / 来源" min-width="260">
        <template #default="{ row }">
          <div class="row-title">{{ row.title }}</div>
          <div class="row-meta">
            <span>{{ businessLineLabel(row.businessLineCode, row.businessLineName) }}<template v-if="row.systemName"> / {{ row.systemName }}</template> / {{ row.environmentCode }}</span>
            <span v-if="row.sourceType === 'AGENT_CHAT' || row.sourceType === 'AGENT_PATROL'">
              · {{ ticketSourceText(row) }}
              <el-button
                v-if="row.sourceConversationId"
                link
                type="primary"
                size="small"
                @click.stop="openSourceConversation(row)"
              >查看对话</el-button>
            </span>
            <span v-else>· 手工新建</span>
            <span v-if="occurrenceText(row)" class="occurrence">{{ occurrenceText(row) }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="当前阶段" width="108">
        <template #default="{ row }">
          <el-tag :type="statusTagType(row.status)" size="small" effect="plain">{{ row.statusLabel }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="负责人（研/测/验/线）" width="210">
        <template #default="{ row }">
          <div class="owners-cell">
            <span :class="{ suspect: !row.devOwner && row.introducer }">研: {{ developerOwnerText(row) }}</span>
            <span>测: {{ row.testOwner || '—' }}</span>
          </div>
          <div class="owners-cell muted">
            <span>验: {{ row.acceptanceOwner || '—' }}</span>
            <span>线: {{ row.releaseOwner || '—' }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="研发分支" min-width="150">
        <template #default="{ row }">
          <span class="mono">{{ row.branchName || '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="更新时间" width="155">
        <template #default="{ row }">{{ localTime(row.updatedAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="155" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click.stop="openDetailById(row.id)">详情</el-button>
          <el-button
            v-if="canOperate && primaryNextAction(row)"
            link
            type="success"
            @click.stop="openTransition(row, primaryNextAction(row)!)"
          >
            {{ TICKET_ACTION_LABELS[primaryNextAction(row)!] }}
          </el-button>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无工单——数字员工巡检报告里已核实、未解决的问题会自动建单，也可点击右上角手工新建" :image-size="68" />
      </template>
    </el-table>

    <div class="pagination-bar">
      <el-pagination
        v-model:current-page="page"
        v-model:page-size="pageSize"
        :total="total"
        :page-sizes="[20, 50, 100]"
        layout="total, sizes, prev, pager, next"
        @current-change="loadList"
        @size-change="() => { page = 1; loadList() }"
      />
    </div>

    <!-- 手工新建弹窗 -->
    <el-dialog v-model="createVisible" title="新建迭代工单" width="620px" destroy-on-close>
      <el-form label-width="96px">
        <el-form-item label="工单标题" required>
          <el-input v-model="createForm.title" maxlength="300" placeholder="简明描述要迭代修复的问题" />
        </el-form-item>
        <el-form-item label="业务线" required>
          <el-select v-model="createForm.businessLineCode" filterable style="width: 100%" @change="onCreateBusinessLineChange">
            <el-option v-for="bl in options.businessLines" :key="bl.code" :value="bl.code" :label="businessLineLabel(bl.code, bl.name)" />
          </el-select>
        </el-form-item>
        <el-form-item label="所属系统">
          <el-select
            v-model="createForm.systemName"
            clearable
            filterable
            placeholder="可选：随所选业务线联动"
            style="width: 100%"
            :no-data-text="createForm.businessLineCode ? '当前业务线暂无可选系统' : '请先选择业务线'"
          >
            <el-option v-for="sys in createSystemChoices" :key="sys.systemName" :value="sys.systemName" :label="systemChoiceLabel(sys)" />
          </el-select>
        </el-form-item>
        <el-form-item label="级别 / 环境">
          <div style="display: flex; gap: 10px; width: 100%">
            <el-select v-model="createForm.severity" style="width: 120px">
              <el-option value="P0" label="P0 紧急" /><el-option value="P1" label="P1 高" /><el-option value="P2" label="P2 常规" /><el-option
                value="P3" label="P3 轻微" :disabled="!canWriteP3(options.businessLines, createForm.businessLineCode, createForm.environmentCode)" />
            </el-select>
            <el-input v-model="createForm.environmentCode" placeholder="PROD / TEST / SIT" />
          </div>
        </el-form-item>
        <el-form-item label="问题现象">
          <el-input v-model="createForm.problemSummary" type="textarea" :rows="3" placeholder="巡检或线上发现的异常现象" />
        </el-form-item>
        <el-form-item label="关键证据">
          <el-input v-model="createForm.evidenceSummary" type="textarea" :rows="2" placeholder="可选：日志片段、SQL 结果、相关单号" />
        </el-form-item>
        <el-form-item label="根因与建议">
          <el-input v-model="createForm.rootCause" type="textarea" :rows="2" placeholder="可选：初步根因或代码位置" style="margin-bottom: 8px" />
          <el-input v-model="createForm.fixSuggestion" type="textarea" :rows="2" placeholder="可选：建议修复与验证方案" />
        </el-form-item>
        <el-form-item label="研发 / 测试">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%">
            <el-select v-model="createForm.devOwner" filterable clearable placeholder="研发负责人">
              <el-option v-for="u in options.users" :key="u.userName" :value="u.userName" :label="u.displayName" />
            </el-select>
            <el-select v-model="createForm.testOwner" filterable clearable placeholder="测试负责人">
              <el-option v-for="u in options.users" :key="u.userName" :value="u.userName" :label="u.displayName" />
            </el-select>
          </div>
        </el-form-item>
        <el-form-item label="仓库 / 分支">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%">
            <el-input v-model="createForm.repoName" placeholder="可选：仓库名" />
            <el-input v-model="createForm.branchName" placeholder="可选：研发分支名" />
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="createSubmitting" @click="submitCreate">创建</el-button>
      </template>
    </el-dialog>

    <!-- 详情抽屉 -->
    <IterationTicketDetailDrawer
      v-model="detailVisible"
      :ticket="activeTicket"
      :options="options"
      :can-operate="canOperate"
      @action="(act) => activeTicket && openTransition(activeTicket, act)"
      @updated="onTicketUpdated"
    />

    <!-- 四阶段流转/自动化弹窗 -->
    <IterationTicketTransitionDialog
      v-model="transitionVisible"
      :ticket="transitionTicket"
      :action="transitionAction"
      :options="options"
      @updated="onTicketUpdated"
    />
  </section>
</template>

<style scoped>
.ticket-page { padding: 22px; display: grid; gap: 16px; }
.page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.page-header h2 { margin: 0; font-size: 20px; color: #0f172a; }
.subtitle { margin: 4px 0 0; font-size: 13px; color: #64748b; }
.header-actions { display: flex; gap: 8px; flex-shrink: 0; }
.header-actions .el-button + .el-button { margin-left: 0; }
.drill-tags { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 13px; color: #475569; }
.status-strip { display: flex; flex-wrap: wrap; gap: 8px; }
.status-pill {
  border: 1px solid #e2e8f0; background: #f8fafc; color: #334155;
  border-radius: 999px; padding: 5px 12px; font-size: 13px; cursor: pointer;
  display: inline-flex; align-items: center; gap: 6px; transition: all .15s;
}
.status-pill:hover { border-color: #0d9488; color: #0f766e; }
.status-pill.active { background: #0f766e; border-color: #0f766e; color: #fff; }
.status-pill strong { font-weight: 600; }
.filter-bar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.ticket-no { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; color: #0f766e; font-size: 12px; }
.row-title { font-weight: 600; color: #0f172a; }
.row-meta { font-size: 12px; color: #64748b; margin-top: 2px; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.owners-cell { display: flex; flex-wrap: wrap; gap: 8px; font-size: 12px; color: #334155; }
.owners-cell .suspect { color: #b45309; }
.occurrence { color: #b45309; }
.muted { color: #64748b; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: #334155; }
.pagination-bar { display: flex; justify-content: flex-end; }
</style>
