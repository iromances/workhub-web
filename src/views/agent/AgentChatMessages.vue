<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AgentChatActivity, AgentConversationMessage, AgentDeliverable, AgentEvent, AgentOptions } from '@/types/agent'
import { fetchAgentDeliverableObjectUrl } from '@/api/agent'
import AgentChatActivityPanel from './AgentChatActivityPanel.vue'
import AgentReportCard from './AgentReportCard.vue'
import type { StructuredReport } from './structuredAgentReport'
// 对话气泡里的回复与报告卡片共用 .agent-report 样式，由本组件引入，不再依赖其他页面加载。
import './agentReport.css'
import { isInterruptedStatus, isReplyingStatus, messageStatusLabel } from './agentConversation'
import { renderAgentReport } from './agentReportPresentation'
import { localTime } from './agentPresentation'

/**
 * 对话消息流：用户/员工气泡；员工消息经 renderAgentReport 安全渲染（脚本不执行）。
 * 本轮提交过正式报告时在回复下方显示报告卡片；中断消息的“查看运行详情”在页内展开过程明细。
 */
const props = defineProps<{
  messages: AgentConversationMessage[]
  agentId: string
  agentName: string
  streamingMessageId: string
  streamText: string
  streamStatus: string | null
  activities: AgentChatActivity[]
  events: Record<string, AgentEvent[]>
  eventsLoading: Record<string, boolean>
  canOperate: boolean
  /** 本轮正式报告，按轮次标识存放；未提交报告的轮次不取。 */
  reports: Record<string, StructuredReport | null>
  reportLoading: Record<string, boolean>
  reportErrors: Record<string, string>
  businessLines?: AgentOptions['scopes']
}>()
const emit = defineEmits<{
  retry: [message: AgentConversationMessage]
  'export-message': [message: AgentConversationMessage]
  'load-process': [message: AgentConversationMessage]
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
function contentOf(message: AgentConversationMessage): string {
  if (message.id === props.streamingMessageId && props.streamText) return props.streamText
  return message.content
}
function rendered(message: AgentConversationMessage): string {
  return renderAgentReport(contentOf(message))
}
function showProcess(message: AgentConversationMessage): boolean {
  return message.role === 'ASSISTANT' && (!!message.runId || message.id === props.streamingMessageId)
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
  inspected.value = { ...inspected.value, [message.id]: true }
  emit('load-process', message)
}
/** 重发只对最后一条已失败或已停止的员工消息生效（后端按关联轮次给出 retryAllowed）。 */
const retryableMessage = computed<AgentConversationMessage | null>(() => {
  const last = props.messages[props.messages.length - 1]
  if (!last || last.role !== 'ASSISTANT') return null
  return last.retryAllowed ? last : null
})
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
      <div class="message-meta">
        <span class="message-role">{{ message.role === 'USER' ? '使用者' : agentName }}</span>
        <time>{{ localTime(message.createdAt) }}</time>
      </div>
      <div class="bubble" :class="{ 'is-streaming': message.id === streamingMessageId && isReplyingStatus(statusOf(message)) }">
        <template v-if="message.role === 'ASSISTANT'">
          <div class="status-line">
            <el-tag size="small" :type="statusTone(statusOf(message))">{{ messageStatusLabel(statusOf(message)) }}</el-tag>
            <el-button v-if="interrupted(message)" link type="primary" size="small" @click="inspect(message)">查看运行详情</el-button>
          </div>
          <p v-if="message.errorMessage" class="error-text">{{ message.errorMessage }}</p>
          <p v-if="message.id === streamingMessageId && isReplyingStatus(statusOf(message)) && !contentOf(message)" class="pending-hint">正在组织回复…</p>
          <article v-else-if="contentOf(message)" class="agent-report" v-html="rendered(message)" />
          <p v-else-if="!isReplyingStatus(statusOf(message))" class="pending-hint">本轮未产生回复内容。</p>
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
              <el-button v-if="isHtml(deliverable)" link type="primary" size="small" :disabled="previewLoading" @click="openPreview(message, deliverable)">预览</el-button>
              <el-button link type="primary" size="small" @click="emit('download-deliverable', message, deliverable)">下载</el-button>
            </div>
          </div>
          <AgentChatActivityPanel
            v-if="showProcess(message)"
            :activities="message.id === streamingMessageId ? activities : []"
            :events="message.runId ? (events[message.runId] ?? null) : null"
            :loading="!!(message.runId && eventsLoading[message.runId])"
            :force-open="!!inspected[message.id]"
            @load="emit('load-process', message)"
          />
          <div class="message-actions">
            <el-button v-if="contentOf(message)" link size="small" @click="emit('export-message', message)">导出 HTML</el-button>
            <el-button v-if="canOperate && retryableMessage?.id === message.id" link size="small" type="primary" @click="emit('retry', message)">重发</el-button>
          </div>
        </template>
        <p v-else class="user-text">{{ message.content }}</p>
      </div>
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
.chat-messages { display: flex; flex-direction: column; gap: 18px; min-height: 120px; }
.empty-hint { color: #93a3ad; font-size: 13px; margin: 24px 0; text-align: center; }
.message-row { display: flex; flex-direction: column; gap: 4px; }
.message-row.is-user { align-items: flex-end; }
.message-row.is-agent { align-items: flex-start; }
.message-meta { display: flex; gap: 8px; align-items: baseline; font-size: 11px; color: #93a3ad; }
.message-role { font-weight: 600; }
.bubble { max-width: min(860px, 92%); border-radius: 12px; padding: 10px 14px; border: 1px solid #e4eaee; background: #fff; overflow-wrap: anywhere; }
.is-user .bubble { background: #edf6f2; border-color: #cfe5dc; }
.is-agent .bubble { background: #fff; }
.is-agent .bubble.is-streaming { border-color: #438c75; }
.user-text { margin: 0; white-space: pre-wrap; line-height: 1.65; }
.status-line { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.error-text { color: #c45656; font-size: 12px; margin: 0 0 6px; white-space: pre-wrap; }
.pending-hint { color: #93a3ad; font-size: 12px; margin: 4px 0; }
.report-note { margin-top: 8px; }
.deliverables { display: grid; gap: 6px; margin-top: 8px; }
.deliverable-chip { display: flex; align-items: center; gap: 8px; border: 1px solid #e4eaee; border-radius: 8px; padding: 6px 10px; font-size: 12px; background: #f8fafb; }
.deliverable-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.deliverable-size { color: #93a3ad; flex: none; }
.message-actions { display: flex; gap: 4px; margin-top: 6px; }
.message-actions .el-button { margin: 0; padding: 0; height: auto; font-size: 12px; }
.deliverable-preview-frame { width: 100%; height: calc(100vh - 140px); border: 1px solid #e4eaee; border-radius: 8px; background: #fff; }
:global(.deliverable-preview-dialog .el-dialog__body) { padding: 12px 16px; }
</style>
