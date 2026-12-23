<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import http from '@/api/http'
import { buildIntakeRequestAttachmentPath, fetchIntakeRequestDetail, withdrawIntakeRequest } from '@/api/intake-request'
import { businessLineLabel } from '@/constants/businessLine'
import { useAuthStore } from '@/stores/auth'
import type { IntakeAttachment } from '@/types/work-item'
import type { IntakeRequestAllowedAction, IntakeRequestDetail } from '@/types/intake-request'
import { intakeRequestExpectedDateLabel, intakeRequestSummaryLabel } from './intakeRequestForm'
import {
  formatRequestTime,
  INTAKE_REQUEST_ACTION_LABELS,
  INTAKE_REQUEST_APPROVE_MODE_LABELS,
  INTAKE_REQUEST_APPROVER_SOURCE_LABELS,
  intakeDemandPath,
  intakeRequestAttachmentApiPath,
  intakeRequestCan,
  intakeRequestCurrentApproverText,
  intakeRequestDecisionLabel,
  intakeRequestDecisionTone,
  intakeRequestDecisionsInOrder,
  intakeRequestEtcText,
  intakeRequestErrorText,
  intakeRequestIntentRefused,
  intakeRequestLatestRound,
  intakeRequestNodeStatusMeta,
  intakeRequestNodesInOrder,
  intakeRequestPersonText,
  intakeRequestProgressRows,
  intakeRequestRoundsDesc,
  intakeRequestStatusMeta,
  intakeRequestUserNames,
} from './intakeRequests'
import IntakeRequestDecisionDialog from './IntakeRequestDecisionDialog.vue'
import IntakeRequestResubmitDialog from './IntakeRequestResubmitDialog.vue'

/**
 * 需求单详情（REQ-d4ba7da5），「我的需求单」「待我审批」两个页面共用：
 * 需求单内容与附件、按轮次的审批进度、已通过后的研发进度，以及按 allowedActions 显示的动作按钮。
 * 审批、重新提交两个弹窗也从这里打开。页面只调用 open()，动作做完后通过 updated 通知页面刷新列表。
 */
const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  /** 撤回、审批、重新提交成功，带着接口返回的最新详情。 */
  updated: [detail: IntakeRequestDetail]
  /** 从列表入口进来，但详情已经不允许这个动作（例如这一行刚被别人处理）：页面据此刷新列表。 */
  stale: []
  /** 去「打开需求」指向的页面。 */
  navigate: [path: string]
}>()

const auth = useAuthStore()

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})
const detail = ref<IntakeRequestDetail | null>(null)
const withdrawing = ref(false)
const downloadingId = ref<number | null>(null)
const decisionVisible = ref(false)
const decisionAction = ref<'APPROVE' | 'REJECT' | null>(null)
const resubmitVisible = ref(false)
/** 展开着的轮次（el-collapse 的 name），默认只有最新一轮。 */
const expandedRounds = ref<Array<string | number>>([])
/** 长文本默认折叠，点开才显示全文。 */
const expandedTexts = ref<string[]>([])

const statusMeta = computed(() => intakeRequestStatusMeta(detail.value?.status))
const allowedActions = computed(() => (detail.value?.allowedActions || []))
/** 现在轮到谁：审批中才有。 */
const currentText = computed(() => intakeRequestCurrentApproverText(detail.value))
const roundViews = computed(() => intakeRequestRoundsDesc(detail.value?.rounds).map(round => ({
  round,
  nodes: intakeRequestNodesInOrder(round.nodes),
  decisions: intakeRequestDecisionsInOrder(round.decisions),
})))
const progressRows = computed(() => intakeRequestProgressRows(detail.value?.progress))
/** 关联需求的入口：需求已生成，且当前登录人能看需求清单时才有。 */
const demandPath = computed(() => (auth.hasPermission('intake:record:view') ? intakeDemandPath(detail.value?.intakeId) : null))
const summaryLabel = computed(() => intakeRequestSummaryLabel(detail.value?.requirementType))
const expectedDateLabel = computed(() => intakeRequestExpectedDateLabel(detail.value?.requirementType))
/** 简介和备注：超过这个长度就先折叠。 */
const LONG_TEXT = 600
const longTexts = computed(() => {
  const current = detail.value
  if (!current) return []
  return [
    { key: 'summary', label: summaryLabel.value, text: current.summary || '' },
    { key: 'remark', label: '备注', text: current.remark || '' },
  ]
})

function isLong(text: string): boolean {
  return text.length > LONG_TEXT
}

function isExpanded(key: string): boolean {
  return expandedTexts.value.includes(key)
}

function toggleText(key: string) {
  expandedTexts.value = isExpanded(key)
    ? expandedTexts.value.filter(item => item !== key)
    : [...expandedTexts.value, key]
}

let requestToken = 0

/**
 * 打开一张需求单。intent 是从列表入口带过来的动作：
 * 详情允许这个动作就直接做——撤回先确认，审批、重新提交打开对应的弹窗，不先亮出详情；
 * 详情不允许时只打开详情并提示，让人看到它现在的状态。
 * 返回取到的详情；取不到或被更新的请求盖过时返回 null。
 */
async function open(id: number, intent?: IntakeRequestAllowedAction): Promise<IntakeRequestDetail | null> {
  const token = ++requestToken
  try {
    const loaded = await fetchIntakeRequestDetail(id)
    if (token !== requestToken) return null
    detail.value = loaded
    expandedTexts.value = []
    expandedRounds.value = latestRoundKeys(loaded)
    if (!intent || !intakeRequestCan(loaded, intent)) {
      if (intent) {
        ElMessage.warning(intakeRequestIntentRefused(intent))
        emit('stale')
      }
      visible.value = true
      return loaded
    }
    if (intent === 'WITHDRAW') {
      const outcome = await confirmWithdraw()
      if (outcome === 'failed') emit('stale')
    } else if (intent === 'APPROVE' || intent === 'REJECT') {
      decisionAction.value = intent
      decisionVisible.value = true
    } else {
      resubmitVisible.value = true
    }
    return loaded
  } catch (err) {
    if (token !== requestToken) return null
    ElMessage.error(intakeRequestErrorText(err, '加载需求单详情失败'))
    return null
  }
}

/** 最新一轮默认展开；其余轮次收着，想看再点开。 */
function latestRoundKeys(current: IntakeRequestDetail): Array<string | number> {
  const latest = intakeRequestLatestRound(current.rounds)
  return latest ? [latest.roundNo] : []
}

function can(action: IntakeRequestAllowedAction): boolean {
  return intakeRequestCan(detail.value, action)
}

function requestDecision(action: 'APPROVE' | 'REJECT') {
  if (!can(action)) return
  decisionAction.value = action
  decisionVisible.value = true
}

function requestResubmit() {
  if (!can('RESUBMIT')) return
  resubmitVisible.value = true
}

/** 撤回：先二次确认，再调接口。返回 done（已撤回）、cancelled（用户取消）或 failed（后端拒绝）。 */
async function confirmWithdraw(): Promise<'done' | 'cancelled' | 'failed'> {
  const current = detail.value
  if (!current || withdrawing.value) return 'cancelled'
  try {
    await ElMessageBox.confirm(
      `撤回后这一轮审批结束，需求单变为「已撤回」，之后可以修改并重新提交。确认撤回「${current.title}」？`,
      '撤回需求单',
      { type: 'warning', confirmButtonText: '确认撤回', cancelButtonText: '取消' },
    )
  } catch {
    return 'cancelled'
  }
  withdrawing.value = true
  try {
    const updated = await withdrawIntakeRequest(current.id)
    if (!updated) {
      ElMessage.error('撤回没有完成，请刷新后重试')
      return 'failed'
    }
    applyUpdated(updated)
    ElMessage.success(`已撤回「${updated.requestNo}」`)
    return 'done'
  } catch (err) {
    ElMessage.error(intakeRequestErrorText(err, '撤回没有完成，请稍后重试'))
    return 'failed'
  } finally {
    withdrawing.value = false
  }
}

async function requestWithdraw() {
  await confirmWithdraw()
}

/** 撤回、审批、重新提交之后，接口都返回最新详情：详情就地更新，再通知页面刷新列表。 */
function applyUpdated(updated: IntakeRequestDetail) {
  detail.value = updated
  expandedRounds.value = latestRoundKeys(updated)
  emit('updated', updated)
}

// 详情关掉时，叠在它上面的两个弹窗也一并关掉
watch(visible, (open) => {
  if (open) return
  decisionVisible.value = false
  resubmitVisible.value = false
})

function openDemand() {
  const path = demandPath.value
  if (!path) return
  emit('navigate', path)
}

/** 接口报错时返回的是 JSON，但请求按 blob 收的，这里读出里面的 message。 */
async function blobMessage(data: unknown): Promise<string | null> {
  if (!(data instanceof Blob)) return null
  try {
    const payload = JSON.parse(await data.text()) as { message?: unknown }
    return typeof payload.message === 'string' && payload.message.trim() ? payload.message : null
  } catch {
    return null
  }
}

/**
 * 附件走需求单自己的下载接口（提出人不一定有需求查看权限，通用附件接口用不了），带登录态取回后存成文件。
 * buildIntakeRequestAttachmentPath 给的是带 /api 的完整路径，http 实例的 baseURL 已经是 /api，所以先去掉前缀。
 */
async function downloadAttachment(item: IntakeAttachment) {
  const current = detail.value
  if (!current || downloadingId.value !== null) return
  downloadingId.value = item.id
  try {
    const path = intakeRequestAttachmentApiPath(
      buildIntakeRequestAttachmentPath(current.id, item.id),
      http.defaults.baseURL,
    )
    const response = await http.get(path, { responseType: 'blob' })
    saveBlob(response.data as Blob, item.fileName)
  } catch (err) {
    const failure = err as { response?: { data?: unknown } } | null
    ElMessage.error((await blobMessage(failure?.response?.data)) || intakeRequestErrorText(err, '附件下载失败'))
  } finally {
    downloadingId.value = null
  }
}

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

defineExpose({ open })
</script>

<template>
  <el-dialog
    v-model="visible"
    width="960px"
    destroy-on-close
    class="intake-request-detail"
  >
    <template #header>
      <div v-if="detail" class="dialog-title">
        <span class="request-no">{{ detail.requestNo }}</span>
        <el-tag :type="statusMeta.tagType" size="small">{{ statusMeta.label }}</el-tag>
        <span class="title-text" :title="detail.title">{{ detail.title }}</span>
      </div>
      <span v-else>需求单详情</span>
    </template>

    <div v-if="detail" class="dialog-scroll">
      <!-- 动作栏：只按接口返回的 allowedActions 显示 -->
      <div v-if="allowedActions.length" class="action-bar">
        <span class="action-label">你可以处理：</span>
        <div class="action-group">
          <el-button v-if="can('APPROVE')" type="primary" size="small" @click="requestDecision('APPROVE')">
            {{ INTAKE_REQUEST_ACTION_LABELS.APPROVE }}
          </el-button>
          <el-button v-if="can('REJECT')" type="danger" size="small" plain @click="requestDecision('REJECT')">
            {{ INTAKE_REQUEST_ACTION_LABELS.REJECT }}
          </el-button>
          <el-button v-if="can('RESUBMIT')" type="primary" size="small" plain @click="requestResubmit">
            {{ INTAKE_REQUEST_ACTION_LABELS.RESUBMIT }}
          </el-button>
          <el-button v-if="can('WITHDRAW')" size="small" plain :loading="withdrawing" @click="requestWithdraw">
            {{ INTAKE_REQUEST_ACTION_LABELS.WITHDRAW }}
          </el-button>
        </div>
      </div>

      <!-- 需求单内容 -->
      <section class="card-section">
        <h4>需求单内容</h4>
        <el-descriptions :column="3" border size="small" class="content-descriptions">
          <el-descriptions-item label="需求类型">{{ detail.requirementType || '—' }}</el-descriptions-item>
          <el-descriptions-item label="业务线">{{ businessLineLabel(detail.businessLineCode, detail.businessLineName) }}</el-descriptions-item>
          <el-descriptions-item label="业务归属子公司">{{ detail.subsidiary || '—' }}</el-descriptions-item>
          <el-descriptions-item label="需求名称" :span="3">
            <span class="request-title">{{ detail.title }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="开发负责人">{{ intakeRequestPersonText(detail.devOwnerName, detail.devOwnerUserName) }}</el-descriptions-item>
          <el-descriptions-item label="质量负责人">{{ intakeRequestPersonText(detail.qualityOwnerName, detail.qualityOwnerUserName) }}</el-descriptions-item>
          <el-descriptions-item :label="expectedDateLabel">{{ detail.expectedDate || '—' }}</el-descriptions-item>
          <el-descriptions-item label="预估工时">{{ detail.estimatedEffort || '—' }}</el-descriptions-item>
          <el-descriptions-item label="是否属 ETC">{{ intakeRequestEtcText(detail.requirementType, detail.etcBusiness) }}</el-descriptions-item>
          <el-descriptions-item label="提出人">{{ intakeRequestPersonText(detail.applicantName, detail.applicantUserName) }}</el-descriptions-item>
          <el-descriptions-item v-for="item in longTexts" :key="item.key" :label="item.label" :span="3">
            <p class="pre" :class="{ 'is-clamped': isLong(item.text) && !isExpanded(item.key) }">{{ item.text || '—' }}</p>
            <el-button v-if="isLong(item.text)" link type="primary" size="small" class="text-toggle" @click="toggleText(item.key)">
              {{ isExpanded(item.key) ? '收起' : '展开全文' }}
            </el-button>
          </el-descriptions-item>
          <el-descriptions-item label="关联需求" :span="3">
            <el-button v-if="demandPath" link type="primary" @click="openDemand">打开需求</el-button>
            <span v-else>{{ detail.intakeId ? '已生成需求' : '审批通过后自动生成' }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="附件" :span="3">
            <ul v-if="detail.attachments.length" class="attachment-list">
              <li v-for="item in detail.attachments" :key="item.id" class="attachment-item">
                <span class="attachment-name" :title="item.fileName">{{ item.fileName }}</span>
                <span class="muted">{{ formatRequestTime(item.createdAt) }}</span>
                <el-button
                  link
                  type="primary"
                  size="small"
                  :loading="downloadingId === item.id"
                  :disabled="downloadingId !== null && downloadingId !== item.id"
                  @click="downloadAttachment(item)"
                >下载</el-button>
              </li>
            </ul>
            <span v-else>没有附件</span>
          </el-descriptions-item>
        </el-descriptions>
      </section>

      <!-- 审批进度：按轮次，最新一轮默认展开 -->
      <section class="card-section">
        <div class="section-head">
          <h4>审批进度</h4>
          <span v-if="detail.roundCount" class="muted">共 {{ detail.roundCount }} 轮</span>
        </div>
        <el-alert v-if="currentText" type="warning" :closable="false" show-icon :title="currentText" class="current-alert" />
        <el-collapse v-if="roundViews.length" v-model="expandedRounds" class="round-collapse">
          <el-collapse-item v-for="(view, index) in roundViews" :key="view.round.roundNo" :name="view.round.roundNo">
            <template #title>
              <span class="round-title">
                <span>第 {{ view.round.roundNo }} 轮</span>
                <el-tag v-if="index === 0" size="small" type="primary">最新</el-tag>
                <el-tag :type="intakeRequestStatusMeta(view.round.status).tagType" size="small" effect="plain">
                  {{ intakeRequestStatusMeta(view.round.status).label }}
                </el-tag>
                <span class="round-meta">
                  提交于 {{ formatRequestTime(view.round.submittedAt) }}
                  <template v-if="view.round.finishedAt"> · 结束于 {{ formatRequestTime(view.round.finishedAt) }}</template>
                </span>
              </span>
            </template>

            <el-steps direction="vertical" class="round-steps">
              <el-step
                v-for="node in view.nodes"
                :key="node.seq"
                :status="intakeRequestNodeStatusMeta(node.status).step"
                :title="`${node.seq}. ${node.name}`"
              >
                <template #description>
                  <div class="node-desc">
                    <div class="node-facts">
                      <el-tag :type="intakeRequestNodeStatusMeta(node.status).tagType" size="small" effect="plain">
                        {{ intakeRequestNodeStatusMeta(node.status).label }}
                      </el-tag>
                      <span>{{ INTAKE_REQUEST_APPROVE_MODE_LABELS[node.approveMode] || node.approveMode }}</span>
                      <span>{{ INTAKE_REQUEST_APPROVER_SOURCE_LABELS[node.approverSource] || node.approverSource }}</span>
                      <span>审批人：{{ intakeRequestUserNames(node.approvers) || '—' }}</span>
                    </div>
                    <div class="node-times">开始 {{ formatRequestTime(node.startedAt) }} · 结束 {{ formatRequestTime(node.finishedAt) }}</div>
                  </div>
                </template>
              </el-step>
            </el-steps>

            <div class="decision-block">
              <h5>处理记录（{{ view.decisions.length }}）</h5>
              <el-timeline v-if="view.decisions.length">
                <el-timeline-item
                  v-for="item in view.decisions"
                  :key="item.id"
                  :timestamp="formatRequestTime(item.createdAt)"
                  :type="intakeRequestDecisionTone(item.action)"
                  placement="top"
                >
                  <div class="decision-line">
                    <strong>{{ intakeRequestPersonText(item.displayName, item.userName) }}</strong>
                    <span v-if="item.nodeName">在「{{ item.nodeName }}」</span>
                    <span>{{ intakeRequestDecisionLabel(item.action) }}</span>
                  </div>
                  <div v-if="item.opinion" class="decision-opinion">{{ item.opinion }}</div>
                </el-timeline-item>
              </el-timeline>
              <span v-else class="muted">这一轮还没有处理记录</span>
            </div>
          </el-collapse-item>
        </el-collapse>
        <span v-else class="muted">还没有审批记录</span>
      </section>

      <!-- 研发进度：审批通过并生成需求后才有 -->
      <section v-if="detail.progress" class="card-section">
        <div class="section-head">
          <h4>研发进度</h4>
          <span class="muted">取自关联需求，随需求的阶段更新</span>
        </div>
        <el-descriptions :column="4" border size="small">
          <el-descriptions-item v-for="row in progressRows" :key="row.label" :label="row.label">
            {{ row.time ? formatRequestTime(row.value) : row.value || '—' }}
          </el-descriptions-item>
        </el-descriptions>
      </section>
    </div>

    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
    </template>
  </el-dialog>

  <!-- 两个弹窗放在详情弹窗外面：从列表入口进来时详情并不打开，它们要能单独出现；从详情的动作栏进来时叠在详情上面 -->
  <!-- 审批：同意 / 驳回 -->
  <IntakeRequestDecisionDialog
    v-model="decisionVisible"
    :detail="detail"
    :initial-action="decisionAction"
    @updated="applyUpdated"
  />

  <!-- 修改并重新提交 -->
  <IntakeRequestResubmitDialog
    v-model="resubmitVisible"
    :detail="detail"
    @updated="applyUpdated"
    @download="downloadAttachment"
  />
</template>

<style scoped>
.dialog-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-right: 24px; }
.request-no { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; color: #0f766e; font-size: 13px; }
.title-text { font-weight: 600; color: #0f172a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 620px; }
/* 内容长的单在弹窗里自己滚动，标题和底部按钮一直在 */
.dialog-scroll { display: grid; gap: 14px; max-height: 68vh; overflow: auto; padding-right: 4px; }
.action-bar { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; padding: 10px 12px; background: #f8fafc; border-radius: 8px; }
.action-label { font-size: 13px; color: #475569; }
.action-group { display: flex; gap: 6px; flex-wrap: wrap; }
.action-group .el-button + .el-button { margin-left: 0; }
.card-section { border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; background: #fff; }
.card-section h4 { margin: 0 0 10px; font-size: 14px; color: #0f172a; }
.section-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 10px; }
.section-head h4 { margin: 0; }
.request-title { font-weight: 600; color: #0f172a; }
.pre { margin: 0; white-space: pre-wrap; word-break: break-word; color: #1e293b; line-height: 1.6; }
.pre.is-clamped { max-height: 150px; overflow: hidden; }
.text-toggle { margin-top: 4px; }
.attachment-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.attachment-item { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.attachment-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.attachment-item .el-button { margin-left: auto; }
.current-alert { margin-bottom: 10px; }
.round-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.round-meta { font-size: 12px; color: #64748b; }
/* 竖向步骤条：标题收小一号，每个节点下面留出间距，节点之间才不挤在一起 */
.round-steps :deep(.el-step__title) { font-size: 14px; }
.round-steps :deep(.el-step.is-vertical .el-step__main) { flex: 1 1 auto; min-width: 0; padding-bottom: 14px; }
.round-steps :deep(.el-step.is-vertical:last-of-type .el-step__main) { padding-bottom: 2px; }
.round-steps :deep(.el-step__description) { margin-top: 0; line-height: 1.5; }
.node-desc { display: grid; gap: 2px; }
.node-facts { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; font-size: 12px; color: #334155; }
.node-times { font-size: 12px; color: #64748b; }
.decision-block { margin-top: 6px; }
.decision-block h5 { margin: 0 0 10px; font-size: 13px; color: #475569; font-weight: 600; }
.decision-line { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; font-size: 13px; color: #0f172a; }
.decision-opinion { margin-top: 3px; font-size: 12px; color: #475569; white-space: pre-wrap; word-break: break-word; }
.muted { color: #64748b; font-size: 12px; }
</style>
