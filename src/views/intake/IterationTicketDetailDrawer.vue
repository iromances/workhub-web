<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import PatrolAssessmentDrawer from '@/views/ops/patrol/PatrolAssessmentDrawer.vue'
import { ACTIONS, STATUSES, mainAction } from '@/views/ops/patrol/patrolAssessment'
import { fetchPatrolAssessments } from '@/api/patrol'
import type { PatrolAction, PatrolItem } from '@/types/patrol-assessment'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  acknowledgeIterationTicket,
  fetchIterationTicketDetail,
  fetchIterationTicketRechecks,
  proposeIterationTicketCheck,
  triggerIterationTicketAiStage,
  triggerIterationTicketRecheck,
  updateIterationTicket,
} from '@/api/iteration-ticket'
import { businessLineLabel } from '@/constants/businessLine'
import type {
  IterationTicket,
  IterationTicketAction,
  IterationTicketOptions,
  TicketRecheckView,
} from '@/types/iteration-ticket'
import { localTime } from '@/views/agent/agentPresentation'
import { ticketCollaborationLabel } from '@/views/agent/agentConversation'
import {
  ATTRIBUTION_STATUS_META,
  developerOwnerText,
  selectableSystems,
  severityTagType,
  stageStepIndex,
  statusTagType,
  TICKET_ACTION_LABELS,
  TICKET_LOG_LABELS,
  ticketSourceText,
} from './iterationTicket'
import {
  canAcknowledge, canWriteP3, editableSeverities, escalationText, firstSeenSourceLabel, remainingText,
  severityHistory, showSlaSection, slaState,
} from './ticketSla'
import { canProposeCheck, canTriggerRecheck, recheckResult, recheckStatusLabel, recheckStatusTone, recheckSummary, showRecheckSection, triggerLabel } from './ticketRecheck'

import { readRows as readCollaboration } from '@/api/agentCollaboration'
import { useAuthStore } from '@/stores/auth'

const props = defineProps<{
  modelValue: boolean
  ticket: IterationTicket | null
  options: IterationTicketOptions
  canOperate: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  action: [action: IterationTicketAction]
  updated: [ticket: IterationTicket]
}>()

const router = useRouter()
const analysisItems = computed(() => {
  const t = props.ticket
  if (!t) return []
  const seen = new Set<string>()
  const fields: [string, string | null | undefined][] = [
    ['问题现象', t.problemSummary || t.title], ['根因分析', t.rootCause],
    ['修复建议', t.fixSuggestion], ['关键证据', t.evidenceSummary],
  ]
  return fields.flatMap(([label, raw]) => {
    const body = raw?.trim().replace(/\n{3,}/g, '\n\n')
    if (!body || seen.has(body)) return []
    seen.add(body)
    return [{ label, body, long: body.length > 240 || body.split('\n').length > 5,
      preview: body.replace(/\s+/g, ' ').slice(0, 112) }]
  })
})

const editing = ref(false)
const saving = ref(false)
const aiTriggering = ref(false)
const acknowledging = ref(false)

const editForm = ref({
  title: '',
  severity: 'P1' as 'P0' | 'P1' | 'P2' | 'P3',
  environmentCode: 'PROD',
  systemName: '',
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
  commitSha: '',
  mrUrl: '',
  devSummary: '',
})

watch(
  () => props.ticket,
  (t) => {
    editing.value = false
    if (!t) return
    editForm.value = {
      title: t.title,
      severity: t.severity,
      environmentCode: t.environmentCode,
      systemName: t.systemName || '',
      problemSummary: t.problemSummary || '',
      evidenceSummary: t.evidenceSummary || '',
      rootCause: t.rootCause || '',
      fixSuggestion: t.fixSuggestion || '',
      devOwner: t.devOwner || '',
      testOwner: t.testOwner || '',
      acceptanceOwner: t.acceptanceOwner || '',
      releaseOwner: t.releaseOwner || '',
      repoName: t.repoName || '',
      branchName: t.branchName || '',
      commitSha: t.commitSha || '',
      mrUrl: t.mrUrl || '',
      devSummary: t.devSummary || '',
    }
  },
  { immediate: true },
)

const auth=useAuthStore()
const collaborationStates:Record<string,string>={ACCEPTED:'报告通过',ACTIVE:'办理中',ESCALATED:'待接管',CANCELED:'已取消'}
const related=ref<{objective:string;id:string;kind:string;status:string;phase?:string;expired_at?:string}[]>([])
const linkFailure=ref(false)
watch(()=>[props.modelValue,props.ticket?.id,props.ticket?.version,auth.hasPermission('agent:view')],async (_,__,cleanup)=>{
  let current=true
  cleanup(()=>{current=false})
  related.value=[]
  linkFailure.value=false
  if(!props.modelValue || !props.ticket || !auth.hasPermission('agent:view') || !auth.hasPermission('demand:ticket:view')) return
  try {
    const rows=await readCollaboration<typeof related.value>('tickets/'+props.ticket.id+'/items')
    if(current) related.value=rows
  } catch { if(current) linkFailure.value=true }
},{immediate:true})

/** 复查情况（REQ-8537152e）：巡检自动建的工单打开时读取；读取失败只是这一块没有内容，不影响工单详情。 */
const assessment = ref<PatrolItem>()
const selectedAssessment = ref<number>()
const nextPatrolAction = ref<PatrolAction>()
const patrolAction = computed(() => assessment.value ? mainAction(assessment.value) : undefined)
const managed = computed(() => !!props.ticket?.sla?.assessmentId)
watch(() => [props.modelValue, props.ticket?.id, props.ticket?.version], async (_, __, cleanup) => {
  let current = true
  cleanup(() => { current = false })
  assessment.value = undefined
  if (!props.modelValue || !props.ticket || !managed.value) return
  const ticketId = props.ticket.id
  try {
    const result = await fetchPatrolAssessments({ ticketId, includeClosed: true, pageSize: 1 })
    if (current) assessment.value = result.items[0]
  } catch { /* 没有对应范围的处置权限时仍保留工单原有交付明细。 */ }
}, { immediate: true })
function openAssessment(code?: PatrolAction) {
  nextPatrolAction.value = code
  selectedAssessment.value = assessment.value?.id
}
async function refreshManaged() {
  const id = props.ticket?.id
  if (!id) return
  try {
    const value = await fetchIterationTicketDetail(id)
    if (props.ticket?.id === id) emit('updated', value)
  } catch { ElMessage.warning('处置已保存，请刷新工单核对最新进度') }
}

const rechecks = ref<TicketRecheckView | null>(null)
const recheckBusy = ref(false)
watch(() => [props.modelValue, props.ticket?.id, props.ticket?.version, props.ticket?.status], async (_, __, cleanup) => {
  let current = true
  cleanup(() => { current = false })
  rechecks.value = null
  if (!props.modelValue || !props.ticket || !props.ticket.signature || managed.value) return
  try {
    const view = await fetchIterationTicketRechecks(props.ticket.id)
    if (current) rechecks.value = view
  } catch { /* 读取失败只影响复查区块 */ }
}, { immediate: true })
const showRecheck = computed(() => !managed.value && showRecheckSection(props.ticket, rechecks.value))
const canCreateCheck = computed(() => auth.hasAnyPermission(['ops:system-alert:create', 'ops:system-alert:manage']))

/** 再发起一轮复查：上一回因为没有可用的巡检员工没起来的，配好之后可以再试。 */
async function triggerRecheck() {
  const ticket = props.ticket
  if (!ticket || recheckBusy.value) return
  recheckBusy.value = true
  try {
    await triggerIterationTicketRecheck(ticket.id)
    ElMessage.success('已发起复查，结论出来后写回这里')
    rechecks.value = await fetchIterationTicketRechecks(ticket.id)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '发起复查失败')
  } finally {
    recheckBusy.value = false
  }
}

/** 基线回流：把工单的签名起草成应检项的提议，停用，等人在应检清单里确认。 */
async function proposeCheck() {
  const ticket = props.ticket
  if (!ticket || recheckBusy.value) return
  try {
    await ElMessageBox.confirm(
      '把这个问题的签名起草成一条应检项的提议吗？提议先停用，到「Agent团队 → 信号事件 → 应检清单」里确认启用后，这条业务线的巡检任务都会检查它有没有再次出现。',
      '沉淀为应检项', { type: 'info', confirmButtonText: '起草提议', cancelButtonText: '取消' })
  } catch {
    return
  }
  recheckBusy.value = true
  try {
    await proposeIterationTicketCheck(ticket.id)
    ElMessage.success('已起草提议，待确认')
    rechecks.value = await fetchIterationTicketRechecks(ticket.id)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '起草提议失败')
  } finally {
    recheckBusy.value = false
  }
}

const activeStep = computed(() => (props.ticket ? stageStepIndex(props.ticket.status) : 0))

const editSystemChoices = computed(() => {
  if (!props.ticket) return []
  const list = selectableSystems(props.options.systems, props.ticket.businessLineCode).map(sys => ({
    value: sys.systemName,
    label: sys.systemScope === 'MIDDLE_PLATFORM' ? `${sys.systemName}（中台）` : sys.systemName,
  }))
  const current = props.ticket.systemName?.trim()
  if (current && !list.some(item => item.value === current)) {
    list.unshift({ value: current, label: `${current}（当前值）` })
  }
  return list
})

const primaryActions = computed(() =>
  (props.ticket?.allowedActions || []).filter(a => !['ROLLBACK_STAGE', 'CLOSE', 'TEST_REJECT', 'ACCEPT_REJECT'].includes(a)),
)
const secondaryActions = computed(() =>
  (props.ticket?.allowedActions || []).filter(a => ['TEST_REJECT', 'ACCEPT_REJECT', 'ROLLBACK_STAGE', 'CLOSE'].includes(a)),
)

const sourceText = computed(() => props.ticket ? ticketSourceText(props.ticket) : '')

/** 「巡检与责任人」区块：巡检自动建单的工单，或带有问题引入人线索的工单才显示。 */
const showPatrolSection = computed(() =>
  !!props.ticket && (props.ticket.sourceType === 'AGENT_PATROL' || !!props.ticket.introducer),
)
const attributionMeta = computed(() => {
  const introducer = props.ticket?.introducer
  return introducer ? (ATTRIBUTION_STATUS_META[introducer.attributionStatus] || null) : null
})
/** 疑似引入位置：仓库 + 文件:行号，缺哪项省哪项。 */
const introducerLocation = computed(() => {
  const introducer = props.ticket?.introducer
  if (!introducer) return ''
  const file = introducer.file ? `${introducer.file}${introducer.line ? `:${introducer.line}` : ''}` : ''
  return [introducer.repository, file].filter(Boolean).join(' / ')
})

/** 时限状态：已关闭、未设计划时限、待确认、已确认、响应超时、解决超时。 */
const slaView = computed(() => (props.ticket ? slaState(props.ticket) : { state: 'none', label: '未设计划时限', tagType: 'info' as const }))
const escalation = computed(() => escalationText(props.ticket?.sla))

/** 确认工单（REQ-8537152e）：记录确认人与时间，响应超时的升级到此为止；不改主状态。 */
async function acknowledge() {
  const ticket = props.ticket
  if (!ticket || acknowledging.value) return
  acknowledging.value = true
  try {
    const updated = await acknowledgeIterationTicket(ticket.id, ticket.version)
    ElMessage.success('已确认工单')
    emit('updated', updated)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '确认失败，请刷新后重试')
  } finally {
    acknowledging.value = false
  }
}

function openConversation(agentId: string | null, conversationId: string | null) {
  if (!agentId || !conversationId) return
  emit('update:modelValue', false)
  void router.push({ name: 'agent-conversations', params: { agentId, conversationId } })
}

async function saveEdit() {
  if (!props.ticket) return
  saving.value = true
  try {
    const updated = await updateIterationTicket(props.ticket.id, {
      expectedVersion: props.ticket.version,
      ...editForm.value,
    })
    editing.value = false
    emit('updated', updated)
    ElMessage.success('工单信息已保存')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    saving.value = false
  }
}

async function triggerAi(stage: 'DEV' | 'ACCEPTANCE' | 'POST_RELEASE_CHECK', label: string) {
  if (!props.ticket) return
  try {
    await ElMessageBox.confirm(`确认手动启动数字员工执行「${label}」？将自动创建或续用对应的数字员工会话。`, label, { type: 'info' })
  } catch { return }
  aiTriggering.value = true
  try {
    const updated = await triggerIterationTicketAiStage(props.ticket.id, {
      expectedVersion: props.ticket.version,
      stage,
    })
    emit('updated', updated)
    ElMessage.success(`已启动「${label}」，可点击会话链接查看进度`)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '启动失败')
  } finally {
    aiTriggering.value = false
  }
}
</script>

<template>
  <el-drawer
    :model-value="modelValue"
    size="min(980px, 100vw)"
    destroy-on-close
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template #header>
      <div v-if="ticket" class="drawer-title">
        <el-tag :type="severityTagType(ticket.severity)" size="small">{{ ticket.severity }}</el-tag>
        <span class="ticket-no">{{ ticket.ticketNo }}</span>
        <el-tag :type="statusTagType(ticket.status)" size="small" effect="plain">{{ ticket.statusLabel }}</el-tag>
        <span class="title-text">{{ ticket.title }}</span>
      </div>
    </template>

    <div v-if="ticket" class="drawer-body" :key="ticket.id">
      <!-- 问题现象 / 证据 / 根因 / 修复建议（支持编辑） -->
      <section class="card-section">
        <h4>问题与分析</h4>
        <el-form v-if="editing" label-width="90px" size="small">
          <el-form-item label="工单标题"><el-input v-model="editForm.title" /></el-form-item>
          <el-form-item label="级别/环境">
            <div style="display: flex; gap: 8px; width: 100%">
              <el-select v-model="editForm.severity" :disabled="managed" style="width: 100px">
                <el-option v-for="level in editableSeverities(ticket, canWriteP3(options.businessLines, ticket.businessLineCode, editForm.environmentCode))" :key="level" :value="level" :label="level" />
              </el-select>
              <el-input v-model="editForm.environmentCode" :disabled="managed" placeholder="PROD / TEST" />
            </div>
          </el-form-item>
          <el-form-item label="所属系统">
            <el-select v-model="editForm.systemName" clearable filterable placeholder="选择所属系统（联动业务线）" style="width: 100%">
              <el-option v-for="sys in editSystemChoices" :key="sys.value" :value="sys.value" :label="sys.label" />
            </el-select>
          </el-form-item>
          <el-form-item label="负责人">
            <div class="owner-edit-grid">
              <el-select v-model="editForm.devOwner" filterable clearable placeholder="研发"><el-option v-for="u in options.users" :key="u.userName" :value="u.userName" :label="u.displayName" /></el-select>
              <el-select v-model="editForm.testOwner" filterable clearable placeholder="测试"><el-option v-for="u in options.users" :key="u.userName" :value="u.userName" :label="u.displayName" /></el-select>
              <el-select v-model="editForm.acceptanceOwner" filterable clearable placeholder="验收"><el-option v-for="u in options.users" :key="u.userName" :value="u.userName" :label="u.displayName" /></el-select>
              <el-select v-model="editForm.releaseOwner" filterable clearable placeholder="上线"><el-option v-for="u in options.users" :key="u.userName" :value="u.userName" :label="u.displayName" /></el-select>
            </div>
          </el-form-item>
          <el-form-item label="问题现象"><el-input v-model="editForm.problemSummary" type="textarea" :rows="3" /></el-form-item>
          <el-form-item label="关键证据"><el-input v-model="editForm.evidenceSummary" :disabled="managed" type="textarea" :rows="3" /></el-form-item>
          <el-form-item label="根因分析"><el-input v-model="editForm.rootCause" type="textarea" :rows="2" /></el-form-item>
          <el-form-item label="修复建议"><el-input v-model="editForm.fixSuggestion" type="textarea" :rows="2" /></el-form-item>
          <el-form-item label="仓库/分支">
            <div style="display: flex; gap: 8px; width: 100%">
              <el-input v-model="editForm.repoName" placeholder="仓库名" />
              <el-input v-model="editForm.branchName" placeholder="研发分支" />
            </div>
          </el-form-item>
          <el-form-item label="SHA / MR">
            <div style="display: flex; gap: 8px; width: 100%">
              <el-input v-model="editForm.commitSha" placeholder="40位 Commit SHA" />
              <el-input v-model="editForm.mrUrl" placeholder="MR 链接" />
            </div>
          </el-form-item>
        </el-form>
        <div v-else class="analysis-list">
          <div v-for="item in analysisItems" :key="item.label" class="analysis-row">
            <strong>{{ item.label }}</strong>
            <details v-if="item.long">
              <summary>{{ item.preview }}… <span>展开全文</span></summary>
              <p class="pre">{{ item.body }}</p>
            </details>
            <div v-else class="analysis-body">{{ item.body }}</div>
          </div>
        </div>
      </section>

      <section v-if="managed" class="card-section">
        <div v-if="assessment" class="managed-head">
          <b>巡检处置 #{{ assessment.id }} · {{ STATUSES[assessment.handlingStatus] }}</b>
          <span>{{ assessment.owner || '未接手' }}</span>
          <span v-if="assessment.ticketId && ticket.id !== assessment.ticketId">当前整改工单 #{{ assessment.ticketId }}</span>
          <el-button v-else-if="patrolAction" type="primary" size="small" @click="openAssessment(patrolAction)">{{ ACTIONS[patrolAction] }}</el-button>
          <el-button link type="primary" @click="openAssessment()">处置详情</el-button>
        </div>
        <span v-else class="muted">此工单已关联巡检处置，按处置权限查看详情和操作。</span>
        <div v-if="assessment?.nextAction">{{ assessment.nextAction }} · 下次时限 {{ localTime(assessment.nextDueAt) }}</div>
        <PatrolAssessmentDrawer v-model="selectedAssessment" :initial-action="nextPatrolAction" :line-name="ticket.businessLineName"
          :from-ticket="assessment?.ticketId === ticket.id" @changed="refreshManaged" />
      </section>
      <el-alert v-if="linkFailure" type="warning" title="协作记录暂不可用，仍可办理工单" />
      <section v-if="related.length">
        <strong>关联协作事项</strong>
        <p v-for="row in related" :key="row.id">
          <router-link :to="'/agents/collaboration/items/'+row.id">{{ ticketCollaborationLabel(row.phase,row.kind) }} · {{ row.objective }}</router-link>
          {{ row.expired_at?'证据已失效，需重验':collaborationStates[row.status] || '待核对' }}
        </p>
      </section>
      <!-- 四阶段进度条 -->
      <div class="progress-bar" v-if="ticket.status !== 'CLOSED'">
        <el-steps :active="activeStep" finish-status="success" simple>
          <el-step title="开发" />
          <el-step title="测试" />
          <el-step title="验收" />
          <el-step title="上线" />
        </el-steps>
      </div>
      <el-alert v-else type="info" :closable="false" show-icon :title="`该工单已关闭：${ticket.closedReason || '未填原因'}`" />

      <!-- 阶段操作栏 -->
      <div v-if="canOperate" class="action-bar">
        <div class="action-group">
          <el-button v-for="act in primaryActions" :key="act" :type="patrolAction ? 'default' : 'primary'" size="small" @click="emit('action', act)">
            {{ TICKET_ACTION_LABELS[act] }}
          </el-button>
          <el-button
            v-for="act in secondaryActions"
            :key="act"
            size="small"
            :type="act === 'CLOSE' || act.endsWith('REJECT') ? 'danger' : 'default'"
            plain
            @click="emit('action', act)"
          >
            {{ TICKET_ACTION_LABELS[act] }}
          </el-button>
        </div>
        <div class="action-group">
          <el-button
            v-if="canAcknowledge(ticket)"
            size="small"
            type="success"
            plain
            :loading="acknowledging"
            @click="acknowledge"
          >确认工单</el-button>
          <el-button v-if="ticket.status !== 'RELEASED' && !editing" size="small" @click="editing = true">编辑信息</el-button>
          <template v-else-if="editing">
            <el-button size="small" @click="editing = false">取消</el-button>
            <el-button size="small" type="primary" :loading="saving" @click="saveEdit">保存</el-button>
          </template>
        </div>
      </div>

      <el-tabs class="ticket-tabs">
        <el-tab-pane label="时限与升级">
          <!-- 时限与升级（REQ-8537152e）：响应与解决到期时间、确认记录、升级记录、关闭时间 -->
          <section v-if="showSlaSection(ticket)" class="card-section">
            <div class="meta-grid">
              <div>
                <span class="k">时限状态：</span>
                <el-tag :type="slaView.tagType" size="small">{{ slaView.label }}</el-tag>
                <span v-if="ticket.status !== 'CLOSED' && !ticket.sla.acknowledgedAt && !canOperate" class="muted">（由有办理权限的人确认）</span>
              </div>
              <div v-if="ticket.sla.firstSeenAt">
                <span class="k">首次发现：</span>{{ localTime(ticket.sla.firstSeenAt) }}
                <span class="muted">（{{ firstSeenSourceLabel(ticket.sla.firstSeenSource) }}）</span>
              </div>
              <div v-if="severityHistory(ticket.sla)"><span class="k">级别记录：</span>{{ severityHistory(ticket.sla) }}</div>
              <div v-if="ticket.sla.respondDueAt">
                <span class="k">响应时限：</span>{{ localTime(ticket.sla.respondDueAt) }}
                <span v-if="ticket.status !== 'CLOSED'" class="muted">（{{ remainingText(ticket.sla.respondDueAt) }}）</span>
              </div>
              <div v-if="ticket.sla.resolveDueAt">
                <span class="k">解决时限：</span>{{ localTime(ticket.sla.resolveDueAt) }}
                <span v-if="ticket.status !== 'CLOSED'" class="muted">（{{ remainingText(ticket.sla.resolveDueAt) }}）</span>
              </div>
              <div v-if="ticket.sla.acknowledgedAt">
                <span class="k">确认：</span>{{ ticket.sla.acknowledgedBy || '—' }} · {{ localTime(ticket.sla.acknowledgedAt) }}
              </div>
              <div v-if="escalation"><span class="k">升级：</span>{{ escalation }}</div>
              <div v-if="ticket.sla.closedAt"><span class="k">关闭时间：</span>{{ localTime(ticket.sla.closedAt) }}</div>
            </div>
          </section>
          <el-empty v-else description="暂无时限与升级记录" :image-size="56" />
        </el-tab-pane>
        <el-tab-pane label="复查">
          <!-- 复查（REQ-8537152e）：进入待上线、已上线时自动各起一轮，结论写回；结案后可把签名沉淀为应检项 -->
          <section v-if="showRecheck" class="card-section">
            <div class="meta-grid">
              <div>
                <span class="k">复查情况：</span>{{ recheckSummary(rechecks) }}
                <span class="muted">（测试环境复查只验证待上线版本，原环境复查通过后才记录恢复时间）</span>
              </div>
              <div v-if="rechecks?.recoveredAt"><span class="k">恢复时间：</span>{{ localTime(rechecks.recoveredAt) }}</div>
            </div>
            <el-table v-if="rechecks && rechecks.items.length > 0" :data="rechecks.items" size="small" class="recheck-table">
              <el-table-column label="触发点" width="84">
                <template #default="{ row }">{{ triggerLabel(row.triggerStatus) }}</template>
              </el-table-column>
              <el-table-column label="状态" width="104">
                <template #default="{ row }"><el-tag :type="recheckStatusTone(row.status)" size="small">{{ recheckStatusLabel(row.status) }}</el-tag></template>
              </el-table-column>
              <el-table-column label="结论" min-width="260" show-overflow-tooltip>
                <template #default="{ row }">{{ recheckResult(row) }}</template>
              </el-table-column>
              <el-table-column label="时间" width="168">
                <template #default="{ row }">{{ localTime(row.finishedAt || row.startedAt) }}</template>
              </el-table-column>
              <el-table-column label="会话" width="64">
                <template #default="{ row }">
                  <el-button v-if="row.agentId && row.conversationId && auth.hasPermission('agent:view')" link type="primary" size="small"
                    @click="openConversation(row.agentId, row.conversationId)">查看</el-button>
                  <span v-else>—</span>
                </template>
              </el-table-column>
            </el-table>
            <div class="recheck-actions">
              <el-button v-if="canTriggerRecheck(ticket, rechecks, canOperate)" size="small" :loading="recheckBusy" @click="triggerRecheck">发起复查</el-button>
              <el-button v-if="canProposeCheck(ticket, rechecks, canCreateCheck)" size="small" :loading="recheckBusy" @click="proposeCheck">沉淀为应检项</el-button>
              <span v-if="rechecks?.backflowProposed" class="muted">
                已起草应检项提议（停用）：到「运维 → 信号事件 → 应检清单」里确认后生效
              </span>
            </div>
          </section>
          <el-empty v-else description="暂无复查记录" :image-size="56" />
        </el-tab-pane>
        <el-tab-pane label="巡检与负责人">
          <!-- 来源与基础元信息 -->
          <section class="card-section">
            <div class="section-head">
              <h4>来源与归属</h4>
              <el-button
                v-if="ticket.sourceAgentId && ticket.sourceConversationId"
                size="small"
                type="primary"
                link
                @click="openConversation(ticket.sourceAgentId, ticket.sourceConversationId)"
              >
                查看来源巡检对话 →
              </el-button>
            </div>
            <div class="meta-grid">
              <div><span class="k">业务线/环境：</span>{{ businessLineLabel(ticket.businessLineCode, ticket.businessLineName) }} / {{ ticket.environmentCode }}</div>
              <div><span class="k">所属系统：</span>{{ ticket.systemName || '—' }}</div>
              <div><span class="k">来源：</span>{{ sourceText }}</div>
              <div><span class="k">创建人：</span>{{ ticket.createdBy }} · {{ localTime(ticket.createdAt) }}</div>
              <div class="span-2"><span class="k">四阶段负责人：</span>研发 {{ ticket.devOwner || '—' }} / 测试 {{ ticket.testOwner || '—' }} / 验收 {{ ticket.acceptanceOwner || '—' }} / 上线 {{ ticket.releaseOwner || '—' }}</div>
            </div>
          </section>

          <!-- 巡检与负责人（v2.2）：发现次数、疑似引入人、提交时间、关联需求与核实状态 -->
          <section v-if="showPatrolSection" class="card-section">
            <h4>巡检与负责人</h4>
            <div class="meta-grid">
              <div><span class="k">巡检发现：</span>{{ ticket.occurrenceCount }} 次<template v-if="ticket.lastSeenAt"> · 最近 {{ localTime(ticket.lastSeenAt) }}</template></div>
              <div>
                <span class="k">研发负责人：</span>
                <span :class="{ suspect: !ticket.devOwner && ticket.introducer }">{{ developerOwnerText(ticket) }}</span>
                <span v-if="!ticket.devOwner && ticket.introducer" class="muted">（可在「编辑信息」里指派）</span>
              </div>
              <template v-if="ticket.introducer">
                <div><span class="k">疑似引入人：</span>{{ ticket.introducer.authorName || '—' }}<template v-if="ticket.introducer.authorEmail">（{{ ticket.introducer.authorEmail }}）</template></div>
                <div><span class="k">提交时间：</span>{{ localTime(ticket.introducer.committedAt) }}</div>
                <div>
                  <span class="k">提交 / 位置：</span>
                  <span v-if="ticket.introducer.commit" class="mono" :title="ticket.introducer.commit">{{ ticket.introducer.commit.slice(0, 12) }}</span>
                  <span v-else>—</span>
                  <template v-if="introducerLocation"> · {{ introducerLocation }}</template>
                </div>
                <div><span class="k">关联需求：</span>{{ ticket.introducer.relatedRequirement || '—' }}</div>
                <div>
                  <span class="k">核实状态：</span>
                  <el-tag v-if="attributionMeta" size="small" :type="attributionMeta.tagType" effect="plain">{{ attributionMeta.label }}</el-tag>
                </div>
                <div class="span-2"><span class="k">判定依据：</span>{{ ticket.introducer.basis || '—' }}</div>
              </template>
            </div>
          </section>
        </el-tab-pane>
        <el-tab-pane label="开发测试验收上线明细">
          <!-- 四阶段详情（手工记录 + 自动回执） -->
          <section class="card-section">
            <h4>开发 · 测试 · 验收 · 上线明细</h4>
            <div class="stage-grid">
              <div class="stage-card">
                <div class="stage-card-head">
                  <strong>① 开发</strong>
                  <el-tag size="small" effect="plain">{{ ticket.autoDevEnabled ? '已启用 AI 开发' : '手工模式' }}</el-tag>
                </div>
                <div class="kv">仓库 / 分支：{{ ticket.repoName || '—' }} / {{ ticket.branchName || '—' }}</div>
                <div class="kv">Commit：{{ ticket.commitSha ? ticket.commitSha.slice(0, 12) : '—' }}
                  <a v-if="ticket.mrUrl" :href="ticket.mrUrl" target="_blank" class="ext-link">查看 MR</a>
                </div>
                <div class="kv">开发说明：{{ ticket.devSummary || '—' }}</div>
                <div class="kv" v-if="ticket.devConversationId">
                  AI 开发状态：{{ ticket.devAiStatus || '已发起' }}
                  <el-button link type="primary" size="small" @click="openConversation(ticket.devAgentId, ticket.devConversationId)">查看开发对话</el-button>
                </div>
                <el-button
                  v-if="canOperate && ['PENDING_DEV','DEVELOPING'].includes(ticket.status)"
                  size="small"
                  plain
                  :loading="aiTriggering"
                  style="margin-top: 6px"
                  @click="triggerAi('DEV', 'AI 协助开发')"
                >
                  {{ ticket.devConversationId ? '继续让数字员工开发' : '启动 AI 协助开发' }}
                </el-button>
              </div>

              <div class="stage-card">
                <div class="stage-card-head">
                  <strong>② 测试</strong>
                  <el-tag size="small" effect="plain">{{ (ticket.autoTestReviewEnabled || ticket.autoZentaoEnabled || ticket.autoJenkinsEnabled) ? '含自动联动' : '手工模式' }}</el-tag>
                </div>
                <div class="kv">环境 / 负责人：{{ ticket.testEnvCode || '—' }} / {{ ticket.testOwner || '—' }}</div>
                <div class="kv" v-if="ticket.aiReviewStatus">AI 提测审核：{{ ticket.aiReviewStatus }}（{{ ticket.aiReviewSummary || '' }}）</div>
                <div class="kv" v-if="ticket.zentaoTestTaskNo">
                  禅道测试单：<a v-if="ticket.zentaoTestTaskUrl" :href="ticket.zentaoTestTaskUrl" target="_blank" class="ext-link">{{ ticket.zentaoTestTaskNo }}</a><span v-else>{{ ticket.zentaoTestTaskNo }}</span>
                </div>
                <div class="kv" v-if="ticket.jenkinsJobName">
                  Jenkins：{{ ticket.jenkinsJobName }}（{{ ticket.jenkinsBuildStatus || '—' }}）
                  <a v-if="ticket.jenkinsBuildUrl" :href="ticket.jenkinsBuildUrl" target="_blank" class="ext-link">查看队列</a>
                </div>
                <div class="kv">测试结论：{{ ticket.testResult || '—' }} · {{ ticket.testSummary || '—' }}</div>
              </div>

              <div class="stage-card">
                <div class="stage-card-head">
                  <strong>③ 验收</strong>
                  <el-tag size="small" effect="plain">{{ ticket.autoAcceptanceEnabled ? '已启用 AI 核查' : '手工模式' }}</el-tag>
                </div>
                <div class="kv">负责人 / 结论：{{ ticket.acceptanceOwner || '—' }} / {{ ticket.acceptanceResult || '—' }}</div>
                <div class="kv">验收说明：{{ ticket.acceptanceSummary || '—' }}</div>
                <div class="kv" v-if="ticket.acceptanceConversationId">
                  <el-button link type="primary" size="small" @click="openConversation(ticket.acceptanceAgentId, ticket.acceptanceConversationId)">查看 AI 验收核查对话</el-button>
                </div>
                <el-button
                  v-if="canOperate && ticket.status === 'PENDING_ACCEPTANCE'"
                  size="small"
                  plain
                  :loading="aiTriggering"
                  style="margin-top: 6px"
                  @click="triggerAi('ACCEPTANCE', 'AI 验收核查')"
                >
                  启动 AI 验收核查
                </el-button>
              </div>

              <div class="stage-card">
                <div class="stage-card-head">
                  <strong>④ 上线</strong>
                  <el-tag size="small" effect="plain">{{ ticket.autoReleaseCheckEnabled ? '已启用 AI 复查' : '手工模式' }}</el-tag>
                </div>
                <div class="kv">负责人 / 版本：{{ ticket.releaseOwner || '—' }} / {{ ticket.releaseVersion || '—' }}</div>
                <div class="kv">上线时间：{{ localTime(ticket.releasedAt) }}</div>
                <div class="kv">上线说明：{{ ticket.releaseSummary || '—' }}</div>
                <div class="kv" v-if="ticket.releaseCheckConversationId">
                  <el-button link type="primary" size="small" @click="openConversation(ticket.releaseCheckAgentId, ticket.releaseCheckConversationId)">查看上线后 AI 复查对话</el-button>
                </div>
                <el-button
                  v-if="canOperate && ticket.status === 'RELEASED'"
                  size="small"
                  plain
                  :loading="aiTriggering"
                  style="margin-top: 6px"
                  @click="triggerAi('POST_RELEASE_CHECK', '上线后 AI 生产复查')"
                >
                  发起上线后 AI 复查
                </el-button>
              </div>
            </div>
          </section>
        </el-tab-pane>
        <el-tab-pane label="流转记录">
          <!-- 流转时间线 -->
          <section class="card-section">
            <h4>流转记录（{{ ticket.logs.length }}）</h4>
            <el-timeline v-if="ticket.logs.length">
              <el-timeline-item v-for="log in ticket.logs" :key="log.id" :timestamp="localTime(log.createdAt)" placement="top">
                <div class="log-line">
                  <strong>{{ TICKET_LOG_LABELS[log.actionType] || log.actionType }}</strong>
                  <span class="muted">· {{ log.operatorUserName }}</span>
                  <span v-if="log.fromStatus || log.toStatus" class="muted">（{{ log.fromStatus || '无' }} → {{ log.toStatus || '无' }}）</span>
                </div>
                <div v-if="log.note" class="log-note">{{ log.note }}</div>
              </el-timeline-item>
            </el-timeline>
            <el-empty v-else description="暂无流转记录" :image-size="48" />
          </section>
        </el-tab-pane>
      </el-tabs>
    </div>
  </el-drawer>
</template>

<style scoped>
.managed-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 6px; }
.drawer-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ticket-no { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; color: #0f766e; }
.title-text { font-weight: 600; color: #0f172a; }
.drawer-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
.action-bar { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 12px; background: #f8fafc; border-radius: 8px; }
.action-group { display: flex; gap: 6px; flex-wrap: wrap; }
.action-group .el-button + .el-button { margin-left: 0; }
.card-section { border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; background: #fff; }
.card-section h4 { margin: 0 0 10px; font-size: 14px; color: #0f172a; }
.section-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.recheck-table { margin: 8px 0 4px; }
.recheck-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.section-head h4 { margin: 0; }
.meta-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; font-size: 13px; color: #334155; }
.meta-grid .span-2 { grid-column: 1 / -1; }
.suspect { color: #b45309; }
.owner-edit-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; width: 100%; }
.k { color: #64748b; font-weight: 500; }
.analysis-row { display: grid; grid-template-columns: 76px minmax(0, 1fr); padding: 10px 0; gap: 8px; line-height: 1.65; font-size: 14px; overflow-wrap: anywhere; }
.analysis-row + .analysis-row { border-top: 1px solid var(--el-border-color-lighter); }
.analysis-row strong { color: var(--el-text-color-secondary); font-size: 13px; }
.analysis-body { white-space: pre-wrap; }
.analysis-row summary { cursor: pointer; }
.analysis-row summary span { color: var(--el-color-primary); }
.ticket-tabs .card-section + .card-section { margin-top: 12px; }
.pre { margin: 4px 0 0; white-space: pre-wrap; word-break: break-word; color: #1e293b; background: #f8fafc; padding: 8px 10px; border-radius: 6px; line-height: 1.55; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.stage-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.stage-card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; background: #f8fafc; font-size: 12px; color: #334155; }
.stage-card-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.kv { margin-top: 4px; line-height: 1.5; word-break: break-word; }
.ext-link { color: #0f766e; margin-left: 6px; text-decoration: none; }
.ext-link:hover { text-decoration: underline; }
.log-line { font-size: 13px; color: #0f172a; }
.log-note { margin-top: 3px; font-size: 12px; color: #475569; white-space: pre-wrap; }
.muted { color: #64748b; font-size: 12px; margin-left: 4px; }
</style>
