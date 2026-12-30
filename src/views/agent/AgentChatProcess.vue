<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue'
import { ArrowRight, CircleCheck, Clock, Loading, Warning } from '@element-plus/icons-vue'
import type { AgentChatFeedback, AgentProcessStep, AgentProcessSummary } from '@/types/agent'
import { inputLabel, timeline, countCalls, defaultExpanded, issue, orderedSteps, recentSteps, type ProcessState } from './agentProcess'
import { isReplyingStatus, messageStatusLabel } from './agentConversation'

const props = defineProps<{
  feedback?: AgentChatFeedback | null
  state?: ProcessState
  summary?: AgentProcessSummary | null
  status: string
  elapsedText: string
  forceOpen?: boolean
  hasReply?: boolean
}>()
const emit = defineEmits<{ load: []; inspect: [] }>()
const manual = ref<boolean | null>(null)
const all = ref(false)
const detailsOpen = ref(new Set<string>())
const live = computed(() => isReplyingStatus(props.status))
const steps = computed(() => orderedSteps(props.state, live.value))
const visible = computed(() => all.value ? steps.value : recentSteps(steps.value, 5, detailsOpen.value))
const rows = computed(() => timeline(visible.value, props.feedback?.inputs ?? []))
const waiting = ref(false)
let queueTimer: number | undefined
watch(() => props.status, status => {
  window.clearTimeout(queueTimer)
  waiting.value = false
  if (status === 'QUEUED') queueTimer = window.setTimeout(() => { waiting.value = true }, 2000)
}, { immediate: true })
onUnmounted(() => window.clearTimeout(queueTimer))
const parents = computed(() => new Set(visible.value.map(step => step.stepId)))
const hidden = computed(() => steps.value.length - visible.value.length)
const incomplete = computed(() => props.state?.incomplete || props.summary?.incomplete)
const issues = computed(() => steps.value.filter(issue).length)
const calls = computed(() => live.value || props.state?.loaded
  ? countCalls(steps.value) : props.summary?.toolCount ?? countCalls(steps.value))
const alert = computed(() => !!(issues.value || incomplete.value || props.state?.error || props.summary?.hasIssues || !live.value && props.status !== 'COMPLETED'))
const available = computed(() => !!(steps.value.length || calls.value || props.summary?.summaryCount || alert.value || props.forceOpen))
const expanded = computed(() => defaultExpanded(manual.value, live.value, !!props.state && alert.value))
const duration = computed(() => {
  if (props.status === 'QUEUED') return ''
  return live.value ? props.elapsedText : elapsed(props.summary?.elapsedMillis ?? props.state?.elapsedMillis)
})
const activeTool = computed(() => steps.value.findLast(step => step.kind === 'TOOL' && step.status === 'RUNNING'))
const headline = computed(() => {
  if (props.feedback?.outcome) return '执行记录'
  if (props.status === 'COMPLETED' && (props.summary?.hasIssues || issues.value)) return '回复已结束'
  if (props.status === 'CANCELLING') return '正在停止'
  if (props.status === 'QUEUED') return waiting.value ? '排队中' : '已收到，等待开始'
  if (!live.value) return props.status === 'COMPLETED' ? '已完成' : messageStatusLabel(props.status)
  if (activeTool.value) return activeTool.value.label
  if (props.hasReply) return '正在回复'
  if (props.state?.phase) return props.state.phase
  if (steps.value.length) return '等待下一步回复'
  return props.state && [...props.state.rows.values()].findLast(step => step.kind === 'PHASE' && !step.errorCode)?.label || '正在处理'
})
const labels: Record<AgentProcessStep['status'], string> = {
  RUNNING: '进行中', QUEUED: '已调度', SUCCEEDED: '已完成', DENIED: '已拒绝',
  FAILED: '执行失败', CANCELLED: '已停止', UNKNOWN: '结果未确认',
}

function elapsed(ms?: number | null) {
  if (ms == null || ms < 0) return ''
  if (ms < 1000) return ms + ' 毫秒'
  if (ms < 60000) return Number((ms / 1000).toFixed(1)) + ' 秒'
  return Math.floor(ms / 60000) + ' 分 ' + Math.floor(ms % 60000 / 1000) + ' 秒'
}

function toggle() {
  manual.value = !expanded.value
  if (manual.value && !live.value) emit('load')
  emit('inspect')
}
function inspect(stepId: string, event: Event) {
  if ((event.target as HTMLDetailsElement).open) {
    manual.value = true
    detailsOpen.value.add(stepId)
  } else detailsOpen.value.delete(stepId)
  emit('inspect')
}
function showEarlier() {
  manual.value = true
  all.value = true
  emit('inspect')
}
watch(() => props.forceOpen, value => {
  if (value) { manual.value = true; emit('load') }
}, { immediate: true })
</script>

<template>
  <section v-if="live || available || feedback?.inputs.length" class="chat-progress" aria-label="执行过程">
    <button v-if="!feedback?.outcome || available" type="button" class="progress-head" :class="{ muted: !available }" :disabled="!available"
      :aria-label="[headline, calls ? '调用 ' + calls + ' 次' : '', duration, alert ? '有未核实的步骤' : ''].filter(Boolean).join('，')"
      :aria-expanded="available ? expanded : undefined" @click="toggle">
      <el-icon v-if="live" class="chat-spin accent"><Loading /></el-icon>
      <el-icon v-else-if="alert" class="warning"><Warning /></el-icon>
      <el-icon v-else class="accent"><CircleCheck /></el-icon>
      <span role="status">{{ headline }}</span>
      <span v-if="calls" class="stat">调用 {{ calls }} 次</span>
      <span v-if="duration" class="stat">{{ duration }}</span>
      <span v-if="issues" class="warning">有 {{ issues }} 项未核实</span>
      <span v-else-if="incomplete" class="warning">部分过程未记录</span>
      <span v-else-if="state?.error" class="warning">过程未加载完整</span>
      <span v-else-if="summary?.hasIssues" class="warning">有未核实的步骤</span>
      <el-icon v-if="available" class="arrow" :class="{ open: expanded }"><ArrowRight /></el-icon>
    </button>
    <div v-if="available && expanded" class="progress-body">
      <button v-if="hidden" type="button" class="chat-text-btn is-accent" @click="showEarlier">查看较早的 {{ hidden }} 项</button>
      <ol v-if="rows.length" class="timeline">
        <template v-for="row in rows" :key="row.key">
        <li v-if="row.input" class="supplement">
          <span>{{ row.input.content }}</span><small role="status">{{ inputLabel(row.input.status, !!activeTool) }}</small>
        </li>
        <li v-for="step in row.step ? [row.step] : []" :key="step.stepId" :class="{ nested: step.parentStepId && parents.has(step.parentStepId) }">
          <el-icon v-if="step.status === 'RUNNING'" class="node accent chat-spin"><Loading /></el-icon>
          <el-icon v-else-if="issue(step)" class="node warning"><Warning /></el-icon>
          <el-icon v-else-if="step.status === 'QUEUED'" class="node"><Clock /></el-icon>
          <el-icon v-else-if="step.kind === 'TOOL'" class="node accent"><CircleCheck /></el-icon>
          <span v-else class="node dot" aria-hidden="true"></span>
          <p v-if="step.kind === 'SUMMARY'" class="explanation">{{ step.label }}</p>
          <details v-else :open="detailsOpen.has(step.stepId)" @toggle="inspect(step.stepId, $event)">
            <summary>
              <span class="label">{{ step.label }}</span>
              <span class="result" :class="{ warning: issue(step), accent: step.status === 'RUNNING' }">
                {{ step.resultSummary || labels[step.status] }}{{ step.truncated ? '（部分结果）' : '' }}
              </span>
              <span v-if="step.durationMs != null" class="time">{{ elapsed(step.durationMs) }}</span>
              <el-icon class="arrow"><ArrowRight /></el-icon>
            </summary>
            <div class="detail">
              <div>{{ step.source === 'WORKHUB_MCP' ? 'WorkHub 工具' : '员工本地工具' }} <code v-if="step.tool">{{ step.tool }}</code></div>
              <div>{{ labels[step.status] }}<span v-if="step.errorCode"> · {{ step.errorCode }}</span></div>
              <div v-if="step.startedAt">开始于 {{ new Date(step.startedAt).toLocaleTimeString('zh-CN', { hour12: false }) }}</div>
            </div>
          </details>
        </li>
        </template>
      </ol>
      <p v-if="state?.loading" class="note">正在读取过程…</p>
      <p v-else-if="state?.error" class="note">过程暂时无法读取 <button v-if="!live" type="button" class="chat-text-btn is-accent" @click="emit('load')">重试</button></p>
      <p v-else-if="incomplete" class="note warning">部分步骤未记录，已保留可核实的结果。</p>
      <p v-else-if="!live && state?.loaded && !visible.length" class="note">本轮没有可展示的步骤。</p>
    </div>
    <template v-if="!available || !expanded">
      <div v-for="input in feedback?.inputs" :key="input.id" class="supplement">
        <span>{{ input.content }}</span><small role="status">{{ inputLabel(input.status, !!activeTool) }}</small>
      </div>
    </template>
  </section>
</template>

<style scoped>
.chat-progress { margin: 0 0 12px; font-size: 13px; line-height: 1.6; color: var(--chat-text-2); overflow-wrap: anywhere; }
.progress-head, summary { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 8px; background: none; color: inherit; border: 0; font: inherit; text-align: left; cursor: pointer; }
.progress-head { padding: 3px 0; font-variant-numeric: tabular-nums; }
.progress-head.muted { cursor: default; }
.progress-head:hover:not(:disabled), summary:hover .label { color: var(--chat-text-strong); }
.stat { display: inline-flex; gap: 8px; align-items: center; }
.stat::before { content: ''; width: 3px; height: 3px; border-radius: 50%; background: var(--chat-text-3); }
.arrow { color: var(--chat-text-3); font-size: 11px; flex: none; }
.arrow.open, details[open] .arrow { transform: rotate(90deg); }
.accent { color: var(--chat-accent); }
.warning { color: var(--chat-warning); }
.progress-body { margin-top: 4px; }
.timeline { margin: 0; padding: 0; list-style: none; }
.timeline li { position: relative; padding: 5px 0 6px 24px; }
.timeline li:not(:last-child)::before { content: ''; position: absolute; inset: 23px auto -6px 6px; border-left: 1px solid var(--chat-line); }
.timeline li.nested { margin-left: 20px; }
.node { position: absolute; left: 0; top: 9px; font-size: 14px; }
.dot { width: 6px; height: 6px; background: var(--chat-text-3); border-radius: 50%; top: 13px; left: 4px; }
.explanation, .note { margin: 0; white-space: pre-wrap; }
.explanation { color: var(--chat-text-strong); font-size: 15px; line-height: 1.75; padding: 2px 0 5px; }
.timeline li.supplement, .supplement { width: fit-content; max-width: 85%; margin: 10px 0 10px auto; padding: 9px 14px; background: var(--chat-panel-bg); border-radius: 12px; white-space: pre-wrap; color: var(--chat-text-strong); font-size: 14px; }
.timeline li.supplement::before { display: none; }
.supplement small { display: block; text-align: right; color: var(--chat-text-2); margin-top: 3px; font-size: 12px; }
summary { list-style: none; }
summary::-webkit-details-marker { display: none; }
.label { color: var(--chat-text); font-weight: 500; }
.time { font-size: 12px; font-variant-numeric: tabular-nums; }
.detail { margin-top: 5px; padding: 8px 12px; border-radius: 8px; background: var(--chat-panel-bg); font-size: 12px; }
.detail code { color: var(--chat-text); }
</style>
