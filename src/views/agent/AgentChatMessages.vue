<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { ArrowRight, DocumentCopy, Download, EditPen, Loading } from '@element-plus/icons-vue'
import type { AgentChatActivity, AgentConversationMessage, AgentDeliverable, AgentEvent, AgentOptions, AgentRunAiKey } from '@/types/agent'
import { fetchAgentDeliverableObjectUrl } from '@/api/agent'
import AgentChatActivityPanel from './AgentChatActivityPanel.vue'
import AgentChatProcess from './AgentChatProcess.vue'
import type { ProcessState } from './agentProcess'
import AgentReportCard from './AgentReportCard.vue'
import type { StructuredReport } from './structuredAgentReport'
// 对话气泡里的回复与报告卡片共用 .agent-report 样式，由本组件引入，不再依赖其他页面加载。
import './agentReport.css'
import { isInterruptedStatus, isReplyingStatus, messageStatusLabel, thinkingDurationLabel } from './agentConversation'
import { renderAgentReport } from './agentReportPresentation'
import { localTime } from './agentPresentation'

/**
 * 对话消息流（REQ-a94537c5）：使用者消息是右对齐浅青绿气泡（带复制、编辑后重发），员工消息左对齐不带气泡。
 * 员工消息经 renderAgentReport 安全渲染（脚本不执行）；排队等待中的员工消息显示排队提示与取消入口。
 * 本轮提交过正式报告时在回复下方显示报告卡片；中断消息的“查看运行详情”在页内展开过程明细。
 */
const props = defineProps<{
  messages: AgentConversationMessage[]
  agentId: string
  agentName: string
  streamingMessageId: string
  streamText: string
  streamThinking?: string
  streamThinkingDurationMs?: number
  streamStatus: string | null
  activities: AgentChatActivity[]
  events: Record<string, AgentEvent[]>
  eventsLoading: Record<string, boolean>
  /** 各轮次实际使用的密钥来源，随过程明细取回后才有（REQ-d3447596）。 */
  aiKeys?: Record<string, AgentRunAiKey | null>
  processes: Record<string, ProcessState>
  elapsedText: string
  canOperate: boolean
  cancellingRunIds?: Record<string, boolean>
  /** 本轮正式报告，按轮次标识存放；未提交报告的轮次不取。 */
  reports: Record<string, StructuredReport | null>
  reportLoading: Record<string, boolean>
  reportErrors: Record<string, string>
  businessLines?: AgentOptions['scopes']
}>()
const emit = defineEmits<{
  retry: [message: AgentConversationMessage]
  edit: [message: AgentConversationMessage]
  'cancel-queued': [message: AgentConversationMessage]
  'export-message': [message: AgentConversationMessage]
  'load-process': [message: AgentConversationMessage]
  'load-steps': [message: AgentConversationMessage]
  inspect: []
  'download-deliverable': [message: AgentConversationMessage, deliverable: AgentDeliverable]
}>()

function statusOf(message: AgentConversationMessage): string {
  if (message.id === props.streamingMessageId && props.streamStatus) return props.streamStatus
  return message.status || ''
}
function statusTone(status: string): 'success' | 'danger' | 'warning' | 'primary' | 'info' {
  if (status === 'COMPLETED') return 'success'
  if (status === 'FAILED') return 'danger'
  if (status === 'CANCELLING') return 'warning'
  if (status === 'QUEUED' || status === 'RUNNING' || status === 'REPLYING') return 'primary'
  return 'info'
}
/** 只在非正常结束时显示状态（停止中、失败、已停止、已中断）；正常结束与回复中不打扰。 */
function statusNote(message: AgentConversationMessage): string {
  const status = statusOf(message)
  if (!status || status === 'COMPLETED' || isReplyingStatus(status) && status !== 'CANCELLING') return ''
  return messageStatusLabel(status)
}
function contentOf(message: AgentConversationMessage): string {
  if (message.id === props.streamingMessageId && props.streamText) return props.streamText
  return message.content
}
function thinkingOf(message: AgentConversationMessage): string {
  if (message.id === props.streamingMessageId && props.streamThinking) return props.streamThinking
  return message.thinking || ''
}
function thinkingDurationOf(message: AgentConversationMessage): number {
  if (message.id === props.streamingMessageId && props.streamThinking) return props.streamThinkingDurationMs ?? 0
  return message.thinkingDurationMs ?? 0
}
/** 正在思考且尚未开始输出正文：默认展开思维链；正文出现或轮次结束后默认收起，手动点过以手动为准。 */
function isThinkingLive(message: AgentConversationMessage): boolean {
  return message.id === props.streamingMessageId && isReplyingStatus(statusOf(message)) && !!thinkingOf(message) && !contentOf(message)
}
const thinkingToggled = ref<Record<string, boolean>>({})
function isThinkingOpen(message: AgentConversationMessage): boolean {
  if (message.id in thinkingToggled.value) return thinkingToggled.value[message.id]
  return isThinkingLive(message)
}
function toggleThinking(message: AgentConversationMessage) {
  thinkingToggled.value = { ...thinkingToggled.value, [message.id]: !isThinkingOpen(message) }
}
function rendered(message: AgentConversationMessage): string {
  return renderAgentReport(contentOf(message))
}
function isQueued(message: AgentConversationMessage): boolean {
  return message.role === 'ASSISTANT' && message.id !== props.streamingMessageId && isReplyingStatus(statusOf(message))
}
function showProcess(message: AgentConversationMessage): boolean {
  return message.role === 'ASSISTANT' && !isQueued(message) && (!!message.runId || message.id === props.streamingMessageId)
}
function hasSteps(message: AgentConversationMessage): boolean {
  return !!(message.runId && (message.process?.runId === message.runId || props.processes[message.runId]))
}
function interrupted(message: AgentConversationMessage): boolean {
  return isInterruptedStatus(statusOf(message))
}
/** 本轮提交过且已取到的正式报告；未提交或尚未取到时为空。 */
function reportOf(message: AgentConversationMessage): StructuredReport | undefined {
  return message.runId ? props.reports[message.runId] ?? undefined : undefined
}
/** 点过“查看运行详情”的消息：过程明细保持展开。 */
const inspected = ref<Record<string, boolean>>({})
function inspect(message: AgentConversationMessage) {
  inspected.value = { ...inspected.value, [message.runId || message.id]: true }
  if (hasSteps(message)) emit('load-steps', message)
  else emit('load-process', message)
}
/** 重发只对最后一条已失败或已停止的员工消息生效（后端按关联轮次给出 retryAllowed）。 */
const retryableMessage = computed<AgentConversationMessage | null>(() => {
  const last = props.messages[props.messages.length - 1]
  if (!last || last.role !== 'ASSISTANT') return null
  return last.retryAllowed ? last : null
})
/** 复制消息原文到剪贴板，与站内信的复制同一做法（没有 Clipboard API 时退回 execCommand）。 */
async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text)
    else {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.setAttribute('readonly', 'readonly')
      textarea.style.position = 'fixed'
      textarea.style.left = '-9999px'
      document.body.appendChild(textarea)
      textarea.select()
      const succeeded = document.execCommand('copy')
      document.body.removeChild(textarea)
      if (!succeeded) throw new Error('execCommand copy failed')
    }
    ElMessage.success('已复制')
  } catch {
    ElMessage.error('复制失败')
  }
}
function sizeText(size: number): string {
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
  if (size >= 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${size} B`
}
/** HTML 交付物在无脚本权限的 sandbox iframe 中预览，绝不注入页面 DOM；关闭即释放对象 URL。 */
const preview = ref<{ filename: string; url: string } | null>(null)
const previewLoading = ref(false)
const previewError = ref('')
function isHtml(deliverable: AgentDeliverable): boolean {
  return /\.(html?|svg)$/i.test(deliverable.filename || '')
}
async function openPreview(message: AgentConversationMessage, deliverable: AgentDeliverable) {
  if (!message.runId || previewLoading.value) return
  previewLoading.value = true
  previewError.value = ''
  try {
    const url = await fetchAgentDeliverableObjectUrl(props.agentId, message.runId, deliverable.id)
    preview.value = { filename: deliverable.filename, url }
  } catch (cause) {
    previewError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    previewLoading.value = false
  }
}
function closePreview() {
  if (preview.value) URL.revokeObjectURL(preview.value.url)
  preview.value = null
  previewError.value = ''
}
</script>

<template>
  <div class="chat-messages" aria-label="对话内容">
    <p v-if="!messages.length" class="empty-hint">还没有消息，发送第一条消息开始对话。</p>
    <div v-for="message in messages" :key="message.id" class="message-row" :class="message.role === 'USER' ? 'is-user' : 'is-agent'">
      <template v-if="message.role === 'ASSISTANT'">
        <div class="agent-body">
          <div v-if="message.feedback?.notice" class="feedback-notice" role="status">
            <strong>{{ message.feedback.outcome === 'BLOCKED' ? '执行受阻' : '部分完成' }}</strong>
            <p>{{ message.feedback.notice }}</p>
          </div>
          <p v-else-if="statusNote(message) && (!hasSteps(message) || interrupted(message))" class="status-note" :class="`is-${statusTone(statusOf(message))}`">
            <span>{{ statusNote(message) }}</span>
            <button v-if="interrupted(message)" type="button" class="chat-text-btn is-accent" @click="inspect(message)">查看运行详情</button>
          </p>
          <p v-if="message.errorMessage && !message.feedback?.notice" class="error-text">{{ message.errorMessage }}</p>
          <AgentChatProcess
            v-if="message.runId && !isQueued(message) && (hasSteps(message) || message.feedback?.inputs.length)"
            :key="message.runId" :has-reply="!!contentOf(message)" :state="processes[message.runId]" :summary="message.process"
            :feedback="message.feedback" :status="statusOf(message)" :elapsed-text="elapsedText" :force-open="!!inspected[message.runId]"
            @load="emit('load-steps', message)" @inspect="emit('inspect')"
          />
          <div v-else-if="!hasSteps(message) && thinkingOf(message)" class="thinking-block">
            <button type="button" class="thinking-toggle" :aria-expanded="isThinkingOpen(message)" @click="toggleThinking(message)">
              <el-icon v-if="isThinkingLive(message)" class="chat-spin thinking-spin"><Loading /></el-icon>
              <span>{{ thinkingDurationLabel(thinkingDurationOf(message), isThinkingLive(message)) }}</span>
              <el-icon class="thinking-arrow" :class="{ 'is-open': isThinkingOpen(message) }"><ArrowRight /></el-icon>
            </button>
            <div v-if="isThinkingOpen(message)" class="thinking-body">{{ thinkingOf(message) }}</div>
          </div>
          <article v-if="contentOf(message) && message.feedback?.outcome !== 'BLOCKED'" class="agent-report" v-html="rendered(message)" />
          <p v-else-if="isQueued(message)" class="queued-row">
            <el-icon class="chat-spin"><Loading /></el-icon>
            <span>排队中，等待前一条回复完成…</span>
            <button
              v-if="canOperate && message.runId"
              type="button" class="chat-text-btn is-accent"
              :disabled="!!cancellingRunIds?.[message.runId]"
              @click="emit('cancel-queued', message)"
            >
              {{ cancellingRunIds?.[message.runId] ? '取消中…' : '取消排队' }}
            </button>
          </p>
          <p v-else-if="!message.feedback?.notice && !isReplyingStatus(statusOf(message))" class="pending-hint">本轮未产生回复内容。</p>
          <template v-if="message.reportAvailable && message.runId">
            <p v-if="reportLoading[message.runId]" class="pending-hint report-note">正在读取本轮提交的正式报告…</p>
            <p v-else-if="reportErrors[message.runId]" class="error-text">正式报告读取失败：{{ reportErrors[message.runId] }}</p>
            <AgentReportCard
              v-else-if="reportOf(message)"
              :report="reportOf(message)!"
              :agent-name="agentName"
              :created-at="message.createdAt"
              :business-lines="businessLines"
            />
          </template>
          <div v-if="message.deliverables?.length" class="deliverables">
            <div v-for="deliverable in message.deliverables" :key="deliverable.id" class="deliverable-chip">
              <span class="deliverable-name">{{ deliverable.filename }}</span>
              <span class="deliverable-size">{{ sizeText(deliverable.sizeBytes) }}</span>
              <button v-if="isHtml(deliverable)" type="button" class="chat-text-btn is-accent" :disabled="previewLoading" @click="openPreview(message, deliverable)">预览</button>
              <button type="button" class="chat-text-btn is-accent" @click="emit('download-deliverable', message, deliverable)">下载</button>
            </div>
          </div>
          <AgentChatActivityPanel
            v-if="showProcess(message) && (!hasSteps(message) || message.process?.hasMonitor)"
            :monitor-only="hasSteps(message)"
            :activities="message.id === streamingMessageId ? activities : []"
            :events="message.runId ? (events[message.runId] ?? null) : null"
            :ai-key="message.runId ? (aiKeys?.[message.runId] ?? null) : null"
            :loading="!!(message.runId && eventsLoading[message.runId])"
            :force-open="!!inspected[message.runId || message.id]"
            @load="emit('load-process', message)"
          />
          <div class="message-actions" :title="`${agentName} · ${localTime(message.createdAt)}`">
            <button v-if="contentOf(message)" type="button" class="chat-icon-btn" title="复制" aria-label="复制" @click="copyText(contentOf(message))"><el-icon><DocumentCopy /></el-icon></button>
            <button v-if="contentOf(message)" type="button" class="chat-icon-btn" title="导出 HTML" aria-label="导出 HTML" @click="emit('export-message', message)"><el-icon><Download /></el-icon></button>
            <button v-if="canOperate && retryableMessage?.id === message.id" type="button" class="chat-text-btn is-accent" @click="emit('retry', message)">重发</button>
          </div>
        </div>
      </template>
      <template v-else>
        <div class="bubble"><p class="user-text">{{ message.content }}</p></div>
        <div class="message-actions" :title="`使用者 · ${localTime(message.createdAt)}`">
          <button v-if="message.content" type="button" class="chat-icon-btn" title="复制" aria-label="复制" @click="copyText(message.content)"><el-icon><DocumentCopy /></el-icon></button>
          <button v-if="canOperate && message.content" type="button" class="chat-icon-btn" title="编辑后重发" aria-label="编辑后重发" @click="emit('edit', message)"><el-icon><EditPen /></el-icon></button>
        </div>
      </template>
    </div>
    <el-dialog
      :model-value="!!preview"
      :title="`预览 · ${preview?.filename ?? ''}`"
      fullscreen
      append-to-body
      destroy-on-close
      class="deliverable-preview-dialog"
      @update:model-value="(value: boolean | string | number) => !value && closePreview()"
      @close="closePreview"
    >
      <el-alert v-if="previewError" :title="previewError" type="error" :closable="false" show-icon />
      <iframe
        v-if="preview"
        :key="preview.url"
        :src="preview.url"
        class="deliverable-preview-frame"
        sandbox=""
        referrerpolicy="no-referrer"
        :title="preview.filename"
      />
    </el-dialog>
  </div>
</template>

<style scoped>
.chat-messages { display: flex; flex-direction: column; gap: 20px; }
.empty-hint { margin: 24px 0; color: var(--chat-text-3); font-size: 13px; text-align: center; }
.message-row { display: flex; flex-direction: column; }
.message-row.is-user { align-items: flex-end; }
.message-row.is-agent { align-items: flex-start; }
/* 使用者消息：右对齐的浅青绿气泡；员工消息不带气泡 */
.is-user .bubble { max-width: 78%; padding: 10px 16px; border-radius: 12px; background: var(--chat-bubble); }
.user-text { margin: 0; color: var(--chat-text-strong); font-size: 14.5px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.agent-body { max-width: 100%; min-width: 0; }
.status-note { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; color: var(--chat-text-2); font-size: 12px; }
.status-note.is-danger { color: var(--chat-danger); }
.status-note.is-warning { color: var(--chat-warning); }
.error-text { margin: 0 0 8px; color: var(--chat-danger); font-size: 13px; white-space: pre-wrap; }
.pending-hint { margin: 4px 0; color: var(--chat-text-2); font-size: 13px; }
.queued-row { display: inline-flex; align-items: center; gap: 8px; margin: 2px 0; padding: 6px 12px; border: 1px dashed var(--chat-line); border-radius: 10px; background: var(--chat-panel-bg); color: var(--chat-text-2); font-size: 13px; }
.queued-row .chat-text-btn:disabled { color: var(--chat-text-3); cursor: default; }
.thinking-block { margin-bottom: 10px; }
.thinking-toggle { display: inline-flex; align-items: center; gap: 6px; padding: 2px 0; border: 0; background: none; color: var(--chat-text-2); cursor: pointer; font: inherit; font-size: 13px; }
.thinking-toggle:hover { color: var(--chat-text-strong); }
.thinking-spin { font-size: 13px; }
.thinking-arrow { font-size: 12px; color: var(--chat-text-3); transition: transform 0.15s; }
.thinking-arrow.is-open { transform: rotate(90deg); }
.thinking-body { margin-top: 6px; padding: 8px 12px; border-left: 2px solid var(--chat-line); max-height: 320px; overflow-y: auto; color: var(--chat-text-2); font-size: 13px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
.report-note { margin-top: 8px; }
.deliverables { display: grid; gap: 6px; margin-top: 10px; }
.deliverable-chip { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border: 1px solid var(--chat-line); border-radius: 10px; background: var(--chat-panel-bg); font-size: 13px; }
.deliverable-name { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.deliverable-size { flex: none; color: var(--chat-text-2); }
.deliverable-chip .chat-text-btn { flex: none; font-size: 13px; }
.deliverable-chip .chat-text-btn:disabled { color: var(--chat-text-3); cursor: default; }
/* 消息下方的小操作：图标按钮平时半透明，悬停消息时显现 */
.message-actions { display: flex; align-items: center; gap: 2px; margin-top: 6px; opacity: 0.55; transition: opacity 0.12s; }
.message-row:hover .message-actions, .message-actions:focus-within { opacity: 1; }
.message-actions .chat-icon-btn { width: 26px; height: 26px; font-size: 14px; }
.message-actions .chat-text-btn { padding: 0 6px; }
/* 交付物预览是独立的文档窗口 */
.deliverable-preview-frame { width: 100%; height: calc(100vh - 140px); border: 1px solid #e4eaee; border-radius: 8px; background: #fff; }
:global(.deliverable-preview-dialog .el-dialog__body) { padding: 12px 16px; }
</style>

<style scoped>
.feedback-notice { margin: 6px 0 10px; padding: 4px 0 4px 14px; border-left: 3px solid var(--chat-warning); line-height: 1.65; }
.feedback-notice strong { font-size: 14px; color: var(--chat-warning); }
.feedback-notice p { margin: 4px 0 0; overflow-wrap: anywhere; }
</style>
