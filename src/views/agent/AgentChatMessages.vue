<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AgentChatActivity, AgentConversationMessage, AgentDeliverable, AgentEvent } from '@/types/agent'
import { fetchAgentDeliverableObjectUrl } from '@/api/agent'
import AgentChatActivityPanel from './AgentChatActivityPanel.vue'
import { renderAgentReport } from './agentReportPresentation'
import { localTime } from './agentPresentation'

/** 对话消息流：用户/员工气泡；员工消息经 renderAgentReport 安全渲染（脚本不执行），任务轮次回执渲染为报告卡片。 */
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
}>()
const emit = defineEmits<{
  retry: [message: AgentConversationMessage]
  'export-message': [message: AgentConversationMessage]
  'open-report': [message: AgentConversationMessage]
  'load-process': [message: AgentConversationMessage]
  'download-deliverable': [message: AgentConversationMessage, deliverable: AgentDeliverable]
}>()

const chatStatusLabels: Record<string, string> = {
  QUEUED: '回复中', RUNNING: '回复中', CANCELLING: '停止中', COMPLETED: '完成', FAILED: '失败', CANCELLED: '已停止',
}
function statusOf(message: AgentConversationMessage): string {
  if (message.id === props.streamingMessageId && props.streamStatus) return props.streamStatus
  return message.status || ''
}
function statusText(status: string): string {
  return chatStatusLabels[status] ?? '已中断，待处理'
}
function statusTone(status: string): 'success' | 'danger' | 'warning' | 'primary' | 'info' {
  if (status === 'COMPLETED') return 'success'
  if (status === 'FAILED') return 'danger'
  if (status === 'CANCELLING') return 'warning'
  if (status === 'QUEUED' || status === 'RUNNING') return 'primary'
  return 'info'
}
/** 状态表：QUEUED/RUNNING/CANCELLING 视为进行中，其余终态或待处理。 */
function isActive(status: string): boolean {
  return ['QUEUED', 'RUNNING', 'CANCELLING'].includes(status)
}
function contentOf(message: AgentConversationMessage): string {
  if (message.id === props.streamingMessageId && props.streamText) return props.streamText
  return message.content
}
function rendered(message: AgentConversationMessage): string {
  return renderAgentReport(contentOf(message))
}
function isReceipt(message: AgentConversationMessage): boolean {
  return message.role === 'ASSISTANT' && message.interaction === 'TASK'
}
function showProcess(message: AgentConversationMessage): boolean {
  return message.role === 'ASSISTANT' && message.interaction !== 'TASK' && (!!message.runId || message.id === props.streamingMessageId)
}
function interrupted(message: AgentConversationMessage): boolean {
  const status = statusOf(message)
  return !!status && !isActive(status) && !(status in chatStatusLabels)
}
/** 重发只对最后一条已失败或已停止的员工消息生效。 */
const retryableMessage = computed<AgentConversationMessage | null>(() => {
  const last = props.messages[props.messages.length - 1]
  if (!last || last.role !== 'ASSISTANT' || last.interaction === 'TASK') return null
  return ['FAILED', 'CANCELLED'].includes(statusOf(last)) ? last : null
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
      <div class="bubble" :class="{ 'is-streaming': message.id === streamingMessageId && isActive(statusOf(message)) }">
        <template v-if="message.role === 'ASSISTANT'">
          <div v-if="isReceipt(message)" class="receipt-card" role="button" tabindex="0" @click="emit('open-report', message)" @keydown.enter="emit('open-report', message)">
            <div class="receipt-head">
              <el-tag size="small" effect="plain">任务报告回执</el-tag>
              <el-button link type="primary" size="small" @click.stop="emit('open-report', message)">查看完整报告</el-button>
            </div>
            <article class="agent-report receipt-body" v-html="rendered(message)" />
          </div>
          <template v-else>
            <div class="status-line">
              <el-tag size="small" :type="statusTone(statusOf(message))">{{ statusText(statusOf(message)) }}</el-tag>
              <el-button v-if="interrupted(message)" link type="primary" size="small" @click="emit('open-report', message)">查看运行详情</el-button>
            </div>
            <p v-if="message.errorMessage" class="error-text">{{ message.errorMessage }}</p>
            <p v-if="message.id === streamingMessageId && isActive(statusOf(message)) && !contentOf(message)" class="pending-hint">正在组织回复…</p>
            <article v-else-if="contentOf(message)" class="agent-report" v-html="rendered(message)" />
            <p v-else-if="!isActive(statusOf(message))" class="pending-hint">本轮未产生回复内容。</p>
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
              @load="emit('load-process', message)"
            />
            <div class="message-actions">
              <el-button v-if="contentOf(message)" link size="small" @click="emit('export-message', message)">导出 HTML</el-button>
              <el-button v-if="canOperate && retryableMessage?.id === message.id" link size="small" type="primary" @click="emit('retry', message)">重发</el-button>
            </div>
          </template>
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
.receipt-card { border: 1px solid #d8e0e5; border-radius: 10px; background: #fbfcfc; padding: 10px 14px; cursor: pointer; }
.receipt-card:hover { border-color: #438c75; }
.receipt-card:focus-visible { outline: 2px solid #267c65; outline-offset: 2px; }
.receipt-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.receipt-body { font-size: 13px; }
.deliverables { display: grid; gap: 6px; margin-top: 8px; }
.deliverable-chip { display: flex; align-items: center; gap: 8px; border: 1px solid #e4eaee; border-radius: 8px; padding: 6px 10px; font-size: 12px; background: #f8fafb; }
.deliverable-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.deliverable-size { color: #93a3ad; flex: none; }
.message-actions { display: flex; gap: 4px; margin-top: 6px; }
.message-actions .el-button { margin: 0; padding: 0; height: auto; font-size: 12px; }
.deliverable-preview-frame { width: 100%; height: calc(100vh - 140px); border: 1px solid #e4eaee; border-radius: 8px; background: #fff; }
:global(.deliverable-preview-dialog .el-dialog__body) { padding: 12px 16px; }
</style>
