<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { fetchPatrolAssessment } from '@/api/patrol'
import { useAuthStore } from '@/stores/auth'
import { businessLineLabel } from '@/constants/businessLine'
import { localTime } from '@/views/agent/agentPresentation'
import SeverityBadge from './SeverityBadge.vue'
import type { PatrolAction, PatrolActionResult, PatrolDetail } from '@/types/patrol-assessment'
import {
  ACTIONS, ATTEMPTS, EVENTS, MODES, NATURES, NOTICE_KINDS, RECEIPTS, STATUSES, TRIGGERS, VERIFICATION,
  availableActions, errorMessage, mainAction,
} from './patrolAssessment'
import PatrolActionDialog from './PatrolActionDialog.vue'
import PatrolDecisionSummary from './PatrolDecisionSummary.vue'

const props = defineProps<{ initialAction?: PatrolAction; lineName?: string; fromTicket?: boolean }>()
const id = defineModel<number>()
const emit = defineEmits<{ changed: [result: PatrolActionResult] }>()
const router = useRouter()
const auth = useAuthStore()
const show = computed({ get: () => !!id.value, set: value => { if (!value) id.value = undefined } })
const busy = ref(false)
const error = ref('')
const detail = ref<PatrolDetail>()
const a = computed(() => detail.value?.assessment)
const action = ref<PatrolAction>()
const tab = ref('facts')
const more = ref(false)
const actions = computed(() => detail.value ? availableActions(detail.value) : [])
const primary = computed(() => detail.value && a.value ? mainAction({ ...a.value, allowedActions: actions.value }) : undefined)
const other = computed(() => actions.value.filter(key => key !== primary.value))
const failed = computed(() => detail.value?.deliveries.filter(d => ['UNKNOWN', 'FAILED', 'RETRY'].includes(d.status)).length || 0)

let revision = 0
async function load(first = false) {
  const current = ++revision
  const key = id.value
  error.value = ''
  if (first) {
    detail.value = undefined
    action.value = undefined
    tab.value = 'facts'
  }
  if (!key) return
  busy.value = true
  try {
    const value = await fetchPatrolAssessment(key)
    if (current !== revision) return
    detail.value = value
    more.value = value.history.length === 50
    if (first && props.initialAction && actions.value.includes(props.initialAction)) action.value = props.initialAction
  } catch (err) {
    if (current !== revision) return
    detail.value = undefined
    error.value = errorMessage(err, '无法读取处置')
  } finally { if (current === revision) busy.value = false }
}
watch(id, () => { void load(true) }, { immediate: true })
async function earlier() {
  const value = detail.value
  const version = value?.history.at(-1)?.version
  if (!value || !version || busy.value) return
  busy.value = true
  const current = revision
  try {
    const page = await fetchPatrolAssessment(value.assessment.id, version)
    if (current !== revision) return
    value.history.push(...page.history)
    more.value = page.history.length === 50
  } catch (err) { ElMessage.error(errorMessage(err, '历史记录读取失败')) }
  finally { if (current === revision) busy.value = false }
}
function changed(result: PatrolActionResult) {
  emit('changed', result)
  if (result.restoredId) id.value = result.restoredId
  else void load()
}
function ticket(ticketId: number) {
  show.value = false
  void router.push({ name: 'demands-tickets', query: { ticketId: String(ticketId) } })
}
</script>

<template>
  <el-drawer v-model="show" :title="'巡检处置 #' + (id || '')" size="min(790px, 98vw)" append-to-body destroy-on-close>
    <div v-loading="busy" class="assessment-detail">
      <el-alert v-if="error" :title="error" type="warning" :closable="false" />
      <template v-if="detail && a">
        <div class="detail-line">
          <SeverityBadge v-if="a.currentSeverity" dark :environment="a.environmentCode" :hint="{ severity: a.currentSeverity, basis: detail.severityBasis }" />
          <el-tag v-if="a.alertSeverity" type="warning">预警 {{ a.alertSeverity }}</el-tag>
          <span>{{ NATURES[a.nature || ''] || '性质待核实' }}</span>
          <span>{{ STATUSES[a.handlingStatus] || a.handlingStatus }}</span>
          <el-tag v-if="a.needsVerification && a.handlingStatus !== 'UNVERIFIED'" type="warning">需核实</el-tag>
          <small>第 {{ a.roundNo }} 轮 · 版本 {{ a.version }} · {{ MODES[detail.mode] }}</small>
        </div>
        <h3>{{ a.title }}</h3>
        <div class="detail-line muted">
          {{ a.restrictedKey ? '归属待核对' : businessLineLabel(a.businessLineCode, lineName) + ' / ' + a.environmentCode }}
          <el-button v-if="a.ticketId && !fromTicket && auth.hasPermission('demand:ticket:view')" link type="primary" @click="ticket(a.ticketId)">
            工单 #{{ a.ticketId }}
          </el-button>
          <el-button v-if="a.predecessorTicketId && !fromTicket && auth.hasPermission('demand:ticket:view')"
            link type="primary" @click="ticket(a.predecessorTicketId)">原交付工单 #{{ a.predecessorTicketId }}</el-button>
          <el-button v-if="a.previousId" link type="primary" @click="id = a.previousId">原处置 #{{ a.previousId }}</el-button>
        </div>
        <div class="next-step">
          <strong>{{ a.owner || '无人接手' }}</strong>　{{ a.nextAction || '等待安排下一步' }}
          <div v-if="a.nextUpdateAt">承诺更新　{{ localTime(a.nextUpdateAt) }}</div>
          <div v-if="a.verifyDueAt">核实截止　{{ localTime(a.verifyDueAt) }}</div>
          <div v-if="a.lastProgress">最近进展　{{ a.lastProgress }}</div>
        </div>
        <div v-if="a.responseOverdue || a.actionOverdue || a.remediationOverdue || a.overdueOnUpgrade" class="detail-line">
          <el-tag v-if="a.responseOverdue" type="danger">曾响应超时</el-tag>
          <el-tag v-if="a.actionOverdue" type="danger">曾错过启动时间</el-tag>
          <el-tag v-if="a.remediationOverdue" type="danger">曾整改超时</el-tag>
          <el-tag v-if="a.overdueOnUpgrade" type="warning">升级时已超窗</el-tag>
        </div>
        <p v-if="!detail.evidenceAvailable" class="attention">原始证据不可访问或已失效，请核实来源后补证。</p>
        <p v-if="a.pendingChange" class="attention">
          {{ a.pendingChange.requester }} 申请{{ a.pendingChange.type === 'DOWNGRADE' ? '降至 ' + a.pendingChange.severity : '延期至 ' + localTime(a.pendingChange.targetDate) }}，
          {{ a.pendingChange.reason }}
          <template v-if="a.pendingChange.type === 'EXTENSION'">
            <br />业务方 {{ a.pendingChange.businessApprover || '待确认' }} · 系统方 {{ a.pendingChange.systemApprover || '待确认' }}
          </template>
        </p>
        <div class="detail-line buttons">
          <el-button v-if="primary" type="primary" :disabled="busy" @click="action = primary">{{ ACTIONS[primary] }}</el-button>
          <el-dropdown v-if="other.length" trigger="click" @command="(value: PatrolAction) => action = value">
            <el-button :disabled="busy">{{ primary ? '其他操作' : '处置操作' }} ▾</el-button>
            <template #dropdown>
              <el-dropdown-menu><el-dropdown-item v-for="code in other" :key="code" :command="code">{{ ACTIONS[code] }}</el-dropdown-item></el-dropdown-menu>
            </template>
          </el-dropdown>
          <el-button v-if="failed" type="warning" plain @click="tab = 'receipts'">{{ failed }} 项投递待核对</el-button>
          <el-button link @click="load()">刷新</el-button>
        </div>
        <el-tabs v-model="tab">
          <el-tab-pane label="判级与时限" name="facts">
            <dl>
              <dt>首次发现</dt><dd>{{ localTime(a.detectedAt) }}　实际影响 {{ localTime(a.firstImpactAt) }}</dd>
              <dt>等级变化</dt><dd>初始 {{ a.initialSeverity || '—' }}　当前 {{ a.currentSeverity || '待核实' }}　历史最高 {{ a.peakSeverity || '—' }}</dd>
              <dt>接手</dt><dd>{{ a.acknowledgedBy || '待接手' }}　{{ localTime(a.acknowledgedAt) }}　启动 {{ localTime(a.startedAt) }}</dd>
              <dt>问题签名</dt><dd>{{ a.restrictedKey ? '待绑定' : a.signature }}</dd>
              <dt>来源</dt><dd>信号 {{ a.signalCount }} 次 · 核实 {{ a.verificationCount }} 次 · 复发 {{ a.recurrenceCount }} 次
                <span v-if="a.incidentId"> · 事件 #{{ a.incidentId }}</span>
                <div v-if="a.runId">轮次 {{ a.runId }}　发现 {{ a.findingKey }}</div></dd>
              <dt>证据状态</dt><dd>{{ VERIFICATION[a.verificationStatus] || '未核实' }}</dd>
              <dt>证据引用</dt><dd>{{ a.evidenceRefs.join('、') || '待补充' }}</dd>
            </dl>
            <PatrolDecisionSummary :grade="a.grade" :timing="a.timing" :route="a.route" :assessment="a" />
          </el-tab-pane>
          <el-tab-pane label="处置与复查" name="attempts">
            <dl>
              <template v-if="a.control">
                <dt>受控措施</dt><dd>{{ a.control.evidence }}，有效至 {{ localTime(a.control.until) }}</dd>
                <dt>剩余风险</dt><dd>{{ a.control.remainingRisk }}　{{ a.control.expiryAlert }}</dd>
                <dt>永久整改</dt><dd>{{ a.control.permanentOwner }}　{{ localTime(a.control.permanentDueAt) }}</dd>
              </template>
              <template v-if="a.plan"><dt>迭代排期</dt><dd>{{ a.plan.iteration }} · {{ a.plan.owner }} · {{ localTime(a.plan.acceptanceAt) }} 验收</dd></template>
              <dt>整改依据</dt><dd>{{ a.fixEvidence || '尚未提交' }}</dd>
              <dt>验收标准</dt><dd>{{ a.acceptanceCriteria || '—' }}</dd>
              <dt>核实恢复</dt><dd>{{ localTime(a.resolvedAt) }}</dd>
              <dt>人工验收</dt><dd>{{ a.reviewer || '—' }}　{{ a.reviewerEvidence }}</dd>
              <dt>结案确认</dt><dd>{{ a.confirmer || '—' }}　{{ localTime(a.closedAt) }}</dd>
              <template v-if="a.reviewDueAt || a.postmortem"><dt>复盘</dt><dd>{{ a.postmortem || localTime(a.reviewDueAt) + ' 前提交' }}</dd></template>
            </dl>
            <div v-for="attempt in detail.attempts" :key="attempt.id" class="entry">
              <b>{{ TRIGGERS[attempt.triggerPoint] }} · {{ attempt.targetEnv }} · {{ attempt.fixVersion }} · 第 {{ attempt.attemptNo }} 次</b>
              <p>{{ ATTEMPTS[attempt.status] || attempt.status }}　{{ attempt.resultSummary }}</p>
              <small>{{ attempt.requestedBy }} · {{ localTime(attempt.createdAt) }}　{{ attempt.evidenceRefs }}</small>
            </div>
          </el-tab-pane>
          <el-tab-pane :label="'通知回执 ' + detail.deliveries.length" name="receipts">
            <p class="muted">已送达只表示渠道接收，仍需值班人员确认接手。</p>
            <div v-for="d in detail.deliveries" :key="d.id" class="entry">
              <b>#{{ d.id }}　{{ NOTICE_KINDS[d.kind] || d.kind }} · {{ d.channel === 'WECOM' ? '企微机器人' : '站内信' }} · {{ d.target }}</b>
              <el-tag :type="d.status === 'SENT' ? 'success' : 'info'" size="small">{{ RECEIPTS[d.status] || d.status }}</el-tag>
              <p>{{ d.receipt || '等待投递' }} · 尝试 {{ d.attemptCount }} 次
                <span v-if="d.sentAt"> · {{ localTime(d.sentAt) }}</span>
                <span v-if="d.nextAttemptAt"> · 下次 {{ localTime(d.nextAttemptAt) }}</span></p>
            </div>
          </el-tab-pane>
          <el-tab-pane label="变更历史" name="history">
            <div v-for="e in detail.history" :key="e.version" class="entry">
              <b>v{{ e.version }}　{{ EVENTS[e.action] || e.action }} · {{ e.actor }}</b>
              <span>　{{ e.levelBefore || '—' }} → {{ e.levelAfter || '—' }}　{{ STATUSES[e.status] }}</span>
              <p v-if="e.reason">{{ e.reason }}</p>
              <small>{{ localTime(e.at) }} · 规则 {{ e.ruleVersion }} · 策略 {{ e.policyVersion }}
                <template v-if="e.ticketId"> · 工单 #{{ e.ticketId }}</template></small>
            </div>
            <el-button v-if="more" :loading="busy" @click="earlier">更早记录</el-button>
          </el-tab-pane>
        </el-tabs>
        <PatrolActionDialog v-model="action" :detail="detail" @saved="changed" @refresh="load()" />
      </template>
    </div>
  </el-drawer>
</template>

<style scoped>
.assessment-detail { min-height: 200px; overflow-wrap: anywhere; line-height: 1.65; color: var(--el-text-color-regular); }
h3 { margin: 8px 0 2px; font-size: 19px; color: var(--el-text-color-primary); }
.detail-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.buttons { margin: 14px 0 4px; }
.buttons :deep(.el-button) { margin-left: 0; }
.muted, small { font-size: 12px; color: var(--el-text-color-secondary); }
.attention { background: #fff7e8; color: #864b06; margin: 10px 0; padding: 8px 12px; border-radius: 5px; }
.next-step { padding: 12px 14px; margin: 15px 0; border-left: 3px solid var(--el-color-primary); background: var(--el-fill-color-light); }
dl { display: grid; grid-template-columns: 86px minmax(0, 1fr); gap: 9px; margin: 4px 0 20px; font-size: 13px; }
dt { color: var(--el-text-color-secondary); }
dd { margin: 0; white-space: pre-line; }
.entry { padding: 12px 0; border-bottom: 1px solid var(--el-border-color-lighter); }
.entry b { margin-right: 16px; }
.entry p { margin: 4px 0; white-space: pre-line; }
</style>
