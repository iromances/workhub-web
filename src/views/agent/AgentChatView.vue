<script setup lang="ts">
import { computed, inject, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  cancelAgentRun,
  createAgentConversation,
  deleteAgentConversation,
  downloadAgentDeliverable,
  fetchAgentConversation,
  fetchAgentConversations,
  fetchAgentOptions,
  fetchAgentRun,
  fetchStructuredAgentReport,
  retryAgentConversationMessage,
  sendAgentConversationMessage,
  subscribeAgentConversationStream,
  type AgentConversationStreamSession,
} from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentChatActivity, AgentConversation, AgentConversationDetail, AgentConversationInfo, AgentConversationMessage, AgentDefinition, AgentDeliverable, AgentEvent, AgentOptions, AgentRun } from '@/types/agent'
import AgentConversationList from './AgentConversationList.vue'
import AgentChatMessages from './AgentChatMessages.vue'
import { ascendingMessages, conversationListItem, conversationOf, conversationSourceLabel, isReplyingStatus } from './agentConversation'
import { buildAgentReportDocument } from './agentReportPresentation'
import type { StructuredReport } from './structuredAgentReport'
import { errorText, localTime, requestKey } from './agentPresentation'

/**
 * 对话子页：会话列表 + 消息流 + 流式回复。进行中轮次经 SSE 订阅；连接失败或跨实例时在该轮结束前每 3 秒降级拉取；无进行中轮次时零周期请求。
 * 定时、需求开发、问题修复的系统会话也在这个列表里（来源标记），同样可以追问。
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const agent = inject<Ref<AgentDefinition | null>>('workspaceAgent', ref(null))
const agentId = computed(() => String(route.params.agentId || ''))
const conversationId = computed(() => String(route.params.conversationId || ''))
const canOperate = computed(() => auth.hasPermission('agent:task:operate'))
const agentName = computed(() => agent.value?.configuration.name || '数字员工')

const conversations = ref<AgentConversation[]>([])
const convKeyword = ref('')
const convPage = ref(1)
const convTotal = ref(0)
const convLoading = ref(false)
const convError = ref('')
const convCreateError = ref('')

const conversation = ref<AgentConversationInfo | null>(null)
const messages = ref<AgentConversationMessage[]>([])
const hasMore = ref(false)
const loadingMessages = ref(false)
const loadingEarlier = ref(false)
const messageError = ref('')

const draft = ref('')
const sending = ref(false)
const stopping = ref(false)
const turnError = ref('')
const activeRun = ref<AgentRun | null>(null)
const streamingMessageId = ref('')
const streamText = ref('')
const streamStatus = ref<string | null>(null)
const activities = ref<AgentChatActivity[]>([])
const processEvents = ref<Record<string, AgentEvent[]>>({})
const processLoading = ref<Record<string, boolean>>({})
/** 本轮提交的正式报告（REQ-c051a911）：后端在消息上给出 reportAvailable，前端只对这些轮次取报告。 */
const reports = ref<Record<string, StructuredReport | null>>({})
const reportLoading = ref<Record<string, boolean>>({})
const reportErrors = ref<Record<string, string>>({})
/** 业务线名称，供报告卡片把业务线编码显示成名称。 */
const businessLines = ref<AgentOptions['scopes']>([])

const scrollBox = ref<HTMLElement | null>(null)
let streamSession: AgentConversationStreamSession | null = null
let pollTimer: number | null = null
let watchdogTimer: number | null = null
let sendKey = requestKey()
let retryKey = requestKey()
let messageEpoch = 0
let conversationEpoch = 0
let active = true
let initialized = false
let autoSelected = false

async function loadConversations(quiet = false) {
  const epoch = ++conversationEpoch
  if (!quiet) convLoading.value = true
  convError.value = ''
  try {
    const result = await fetchAgentConversations(agentId.value, { keyword: convKeyword.value, page: convPage.value, pageSize: 20 })
    if (epoch !== conversationEpoch || !active) return
    conversations.value = result.items
    convTotal.value = result.total
    // 未选会话时默认落在最近活动的会话（刷新后保持）。
    if (!conversationId.value && result.items.length && !autoSelected) {
      autoSelected = true
      void router.replace({ name: 'agent-conversations', params: { agentId: agentId.value, conversationId: result.items[0].id } })
    }
  } catch (cause) { if (epoch === conversationEpoch) convError.value = errorText(cause) }
  finally { if (epoch === conversationEpoch) convLoading.value = false }
}

function selectConversation(target: AgentConversation) {
  if (target.id !== conversationId.value) void router.push({ name: 'agent-conversations', params: { agentId: agentId.value, conversationId: target.id } })
}

/** 应用会话详情：会话信息 + 按时间正序的消息流 + 是否还有更早的消息；有正式报告的轮次顺带取报告。 */
function applyDetail(result: AgentConversationDetail) {
  conversation.value = conversationOf(result)
  messages.value = ascendingMessages(result)
  hasMore.value = result.messages.hasMore
  for (const item of result.messages.items) {
    if (item.reportAvailable && item.runId) void loadReport(item.runId)
  }
}

async function loadReport(runId: string) {
  if (runId in reports.value || reportLoading.value[runId] || reportErrors.value[runId]) return
  reportLoading.value = { ...reportLoading.value, [runId]: true }
  try {
    const response = await fetchStructuredAgentReport(agentId.value, runId)
    if (!active) return
    reports.value = { ...reports.value, [runId]: response.available ? response.report || null : null }
  } catch (cause) {
    if (active) reportErrors.value = { ...reportErrors.value, [runId]: errorText(cause) }
  } finally {
    reportLoading.value = { ...reportLoading.value, [runId]: false }
  }
}

async function loadBusinessLines() {
  try { businessLines.value = (await fetchAgentOptions()).scopes } catch { /* 取不到名称时报告按编码显示 */ }
}

async function loadConversation(earlier = false) {
  const cid = conversationId.value
  if (!cid) return
  const epoch = ++messageEpoch
  if (earlier) loadingEarlier.value = true
  else loadingMessages.value = true
  messageError.value = ''
  try {
    const before = earlier && messages.value.length ? messages.value[0].ordinal : undefined
    const result = await fetchAgentConversation(agentId.value, cid, { beforeOrdinal: before, size: 50 })
    if (epoch !== messageEpoch || conversationId.value !== cid || !active) return
    if (earlier) {
      // 向前翻页：只补充尚未加载的更早消息，保留当前消息流。
      const known = new Set(messages.value.map(item => item.id))
      messages.value = [...ascendingMessages(result).filter(item => !known.has(item.id)), ...messages.value]
    } else {
      applyDetail(result)
      const last = messages.value[messages.value.length - 1]
      if (last && last.role === 'ASSISTANT' && isReplyingStatus(last.status)) await resumeTurn(last)
      else cleanupTurn()
    }
    hasMore.value = result.messages.hasMore
    void scrollToEnd(false)
  } catch (cause) { if (epoch === messageEpoch) messageError.value = errorText(cause) }
  finally {
    if (epoch === messageEpoch) { loadingMessages.value = false; loadingEarlier.value = false }
  }
}

watch(conversationId, () => {
  cleanupTurn()
  messageEpoch++
  if (!conversationId.value) {
    conversation.value = null
    messages.value = []
    hasMore.value = false
    return
  }
  void loadConversation(false)
}, { immediate: true })

/** 恢复进行中的轮次：按轮次详情读取运行（顺带取得过程事件），读取失败时按消息状态兜底。 */
async function resolveRun(message: AgentConversationMessage): Promise<AgentRun | null> {
  if (!message.runId) return null
  try {
    const detail = await fetchAgentRun(agentId.value, message.runId)
    processEvents.value = { ...processEvents.value, [detail.run.id]: detail.events }
    return detail.run
  } catch { return null }
}

async function resumeTurn(message: AgentConversationMessage) {
  if (!message.runId) return
  const run = await resolveRun(message)
  const fallback: AgentRun = {
    id: message.runId, agentId: agentId.value, status: message.status || 'RUNNING',
    stepCount: 0, elapsedMillis: 0, cancelRequested: false, resultText: null, errorMessage: null, retryAllowed: false,
    version: 0, createdAt: message.createdAt, updatedAt: message.createdAt, conversationId: message.conversationId,
  }
  startTurn(run ?? fallback, message)
}

function startTurn(run: AgentRun, message: Pick<AgentConversationMessage, 'id' | 'content'>) {
  cleanupTimers()
  activeRun.value = run
  streamingMessageId.value = message.id
  streamText.value = ''
  streamStatus.value = run.status || 'RUNNING'
  activities.value = []
  openStream(run.id)
}

function openStream(runId: string) {
  streamSession?.close()
  const cid = conversationId.value
  streamSession = subscribeAgentConversationStream(agentId.value, cid, { runId }, {
    onEvent: event => {
      clearWatchdog()
      if (event.type === 'snapshot' && event.messageId === streamingMessageId.value) {
        streamText.value = event.text
        if (event.status) streamStatus.value = event.status
        activities.value = event.activities
        void scrollToEnd(false)
      } else if (event.type === 'delta' && event.messageId === streamingMessageId.value) {
        // delta 为文本快照，整段替换。
        streamText.value = event.text
        void scrollToEnd(false)
      } else if (event.type === 'activity' && event.messageId === streamingMessageId.value) {
        activities.value = [...activities.value, event.activity]
      } else if (event.type === 'done') {
        if (event.status) streamStatus.value = event.status
      }
    },
    onDone: () => { void finishTurn() },
    onFailure: () => { startPolling() },
  })
  // 连接建立后短时间内没有任何事件（如多实例下运行不在本实例）同样降级为轮询。
  clearWatchdog()
  watchdogTimer = window.setTimeout(() => startPolling(), 10000)
}

async function finishTurn() {
  const cid = conversationId.value
  const epoch = messageEpoch
  const streamedId = streamingMessageId.value
  const streamedText = streamText.value
  const endedStatus = streamStatus.value
  cleanupTurn()
  if (!cid) return
  try {
    const result = await fetchAgentConversation(agentId.value, cid, { size: 50 })
    if (epoch !== messageEpoch || conversationId.value !== cid || !active) return
    applyDetail(result)
    void scrollToEnd(false)
  } catch {
    // 详情读取失败时保留已流式收到的回复，真实回复不能从页面上消失。
    keepStreamedReply(streamedId, streamedText, endedStatus)
  }
  void loadConversations(true)
}

/** 轮次已结束但详情读取失败：用流式文本回填空的员工消息，状态取流结束时的状态。 */
function keepStreamedReply(messageId: string, text: string, status: string | null) {
  if (!messageId || !text) return
  const index = messages.value.findIndex(item => item.id === messageId)
  if (index < 0 || messages.value[index].content) return
  const streamed = messages.value[index]
  messages.value = [...messages.value.slice(0, index), { ...streamed, content: text, status: status || streamed.status }, ...messages.value.slice(index + 1)]
}

function startPolling() {
  if (pollTimer !== null) return
  pollTimer = window.setInterval(() => void pollOnce(), 3000)
}
function stopPolling() {
  if (pollTimer !== null) { window.clearInterval(pollTimer); pollTimer = null }
}
async function pollOnce() {
  const cid = conversationId.value
  if (!cid || !streamingMessageId.value) { stopPolling(); return }
  const epoch = messageEpoch
  try {
    const result = await fetchAgentConversation(agentId.value, cid, { size: 50 })
      if (epoch !== messageEpoch || conversationId.value !== cid || !active) { stopPolling(); return }
      applyDetail(result)
      const last = messages.value[messages.value.length - 1]
      // 轮次结束即停；SSE 完全不可用时以拉取到的消息内容展示进度。
      if (!last || last.role !== 'ASSISTANT' || !isReplyingStatus(last.status)) {
      stopPolling()
      streamingMessageId.value = ''
      streamText.value = ''
      streamStatus.value = null
      activities.value = []
      activeRun.value = null
      void loadConversations(true)
    } else if (last.id === streamingMessageId.value && !streamText.value) {
      streamStatus.value = last.status
    }
  } catch { /* 下个周期重试 */ }
}

function clearWatchdog() {
  if (watchdogTimer !== null) { window.clearTimeout(watchdogTimer); watchdogTimer = null }
}
function cleanupTimers() {
  stopPolling()
  clearWatchdog()
}
function cleanupTurn() {
  cleanupTimers()
  streamSession?.close()
  streamSession = null
  activeRun.value = null
  streamingMessageId.value = ''
  streamText.value = ''
  streamStatus.value = null
  activities.value = []
}

function upsertMessage(message: AgentConversationMessage) {
  const index = messages.value.findIndex(item => item.id === message.id)
  if (index >= 0) messages.value = [...messages.value.slice(0, index), message, ...messages.value.slice(index + 1)]
  else messages.value = [...messages.value, message]
}

async function send() {
  if (streamingMessageId.value) return
  const content = draft.value.trim()
  if (!content) { ElMessage.warning('请输入消息内容'); return }
  if (content.length > 12000) { ElMessage.warning('消息不能超过 12000 字符'); return }
  const cid = conversationId.value
  if (!cid) return
  sending.value = true
  turnError.value = ''
  const epoch = messageEpoch
  try {
    const turn = await sendAgentConversationMessage(agentId.value, cid, content, sendKey)
    sendKey = requestKey()
    if (epoch !== messageEpoch || conversationId.value !== cid) return
    draft.value = ''
    if (turn.userMessage) upsertMessage(turn.userMessage)
    upsertMessage(turn.assistantMessage)
    void scrollToEnd(true)
    void loadConversations(true)
    startTurn(turn.run, turn.assistantMessage)
  } catch (cause) { turnError.value = errorText(cause) }
  finally { sending.value = false }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey) return
  if (event.isComposing) return
  event.preventDefault()
  void send()
}

async function stopTurn() {
  const run = activeRun.value
  if (!run) return
  try { await ElMessageBox.confirm('停止本轮回复？已发出的工具操作仍会等待结果。', '停止回复', { type: 'warning', confirmButtonText: '请求停止', cancelButtonText: '继续等待' }) }
  catch { return }
  stopping.value = true
  turnError.value = ''
  try {
    await cancelWithLatestVersion(run)
    ElMessage.success('已发送停止请求')
    streamStatus.value = 'CANCELLING'
  } catch (cause) { turnError.value = errorText(cause) }
  finally { stopping.value = false }
}

/** 轮次版本在执行过程中递增，发送时拿到的版本会过期：每次先取最新版本再取消，期间再变化则重取重试。 */
async function cancelWithLatestVersion(run: AgentRun, attempts = 3): Promise<void> {
  const latest = (await fetchAgentRun(agentId.value, run.id)).run
  try {
    await cancelAgentRun(agentId.value, latest)
  } catch (cause) {
    if (attempts <= 1 || !errorText(cause).includes('版本已变化')) throw cause
    return cancelWithLatestVersion(run, attempts - 1)
  }
}

/** 失败/已停止的最后一条员工消息可重发：原消息换新运行。 */
async function retryMessage(message: AgentConversationMessage) {
  const cid = conversationId.value
  if (!cid || !canOperate.value) return
  sending.value = true
  turnError.value = ''
  const epoch = messageEpoch
  try {
    const turn = await retryAgentConversationMessage(agentId.value, cid, message.id, retryKey)
    retryKey = requestKey()
    if (epoch !== messageEpoch || conversationId.value !== cid) return
    upsertMessage(turn.assistantMessage)
    void loadConversations(true)
    startTurn(turn.run, turn.assistantMessage)
  } catch (cause) { turnError.value = errorText(cause) }
  finally { sending.value = false }
}

async function createConversation() {
  convCreateError.value = ''
  try {
    const created = await createAgentConversation(agentId.value)
    conversations.value = [conversationListItem(created), ...conversations.value]
    convTotal.value += 1
    void router.push({ name: 'agent-conversations', params: { agentId: agentId.value, conversationId: created.id } })
  } catch (cause) { convCreateError.value = errorText(cause) }
}

async function removeConversation(target: AgentConversation) {
  try {
    await ElMessageBox.confirm('删除后该会话的消息、对话轮次与正式报告一并删除；工单属员工，不受影响。', `删除会话 ${target.title || ''}`, { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' })
  } catch { return }
  try {
    await deleteAgentConversation(agentId.value, target.id, target.version)
    ElMessage.success('会话已删除')
    conversations.value = conversations.value.filter(item => item.id !== target.id)
    convTotal.value = Math.max(0, convTotal.value - 1)
    if (target.id === conversationId.value) {
      messageEpoch++
      cleanupTurn()
      const next = conversations.value[0]
      if (next) void router.push({ name: 'agent-conversations', params: { agentId: agentId.value, conversationId: next.id } })
      else {
        conversation.value = null
        messages.value = []
        hasMore.value = false
        void router.push({ name: 'agent-conversations', params: { agentId: agentId.value } })
      }
    }
  } catch (cause) {
    ElMessage.error(errorText(cause))
    // 版本过期等失败后刷新列表，拿到最新版本号再重试
    void loadConversations(true)
  }
}

function onSearch(keyword: string) {
  convKeyword.value = keyword
  convPage.value = 1
  void loadConversations()
}
function onPageChange(page: number) {
  convPage.value = page
  void loadConversations()
}

/** 过程明细：按轮次详情取事件；进行中的轮次在恢复时已取到，这里只补已结束的轮次。 */
async function loadProcess(message: AgentConversationMessage) {
  const runId = message.runId
  if (!runId || processEvents.value[runId] || processLoading.value[runId]) return
  processLoading.value = { ...processLoading.value, [runId]: true }
  try {
    const detail = await fetchAgentRun(agentId.value, runId)
    processEvents.value = { ...processEvents.value, [runId]: detail.events }
  } catch { /* 过程明细读取失败时保留空态，可重试 */ }
  finally { processLoading.value = { ...processLoading.value, [runId]: false } }
}

async function downloadDeliverable(message: AgentConversationMessage, deliverable: AgentDeliverable) {
  const runId = deliverable.runId || message.runId
  if (!runId) { ElMessage.error('交付物缺少所属运行，无法下载'); return }
  try { await downloadAgentDeliverable(agentId.value, runId, deliverable) }
  catch (cause) { ElMessage.error(errorText(cause)) }
}

function safeFileBase(name: string): string {
  return (name || '报告').replace(/[\\/:*?"<>|]/g, '')
}
function downloadHtml(html: string, filename: string) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
/** 单条员工回复导出：与正式报告下载同源（renderAgentReport + buildAgentReportDocument）。 */
function exportMessage(message: AgentConversationMessage) {
  if (!message.content) return
  const html = buildAgentReportDocument(`${agentName.value} · 对话回复`, message.content, [
    `会话：${conversation.value?.title ?? ''}`,
    `时间：${localTime(message.createdAt)}`,
  ])
  downloadHtml(html, `${safeFileBase(agentName.value)}-回复-${message.createdAt.slice(0, 10)}.html`)
}
function exportConversation() {
  if (!messages.value.length) return
  const title = `${agentName.value} · ${conversation.value?.title || '会话导出'}`
  const text = messages.value
    .map(message => `## ${message.role === 'USER' ? '使用者' : agentName.value}（${localTime(message.createdAt)}）\n\n${message.content || '（无内容）'}`)
    .join('\n\n')
  const html = buildAgentReportDocument(title, text, [
    `消息数：${messages.value.length} 条`,
    `最近活动：${localTime(conversation.value?.updatedAt)}`,
    `导出时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`,
  ])
  downloadHtml(html, `${safeFileBase(conversation.value?.title || agentName.value)}.html`)
}

async function scrollToEnd(force = false) {
  await nextTick()
  const box = scrollBox.value
  if (!box) return
  if (force || box.scrollHeight - box.scrollTop - box.clientHeight < 200) box.scrollTop = box.scrollHeight
}
watch(streamText, () => void scrollToEnd(false))

onMounted(() => { void loadBusinessLines(); void loadConversations().then(() => { initialized = true }) })
onActivated(() => {
  active = true
  if (initialized) {
    void loadConversations(true)
    if (conversationId.value) void loadConversation(false)
  }
})
onDeactivated(() => { active = false; messageEpoch++; conversationEpoch++; cleanupTurn() })
onUnmounted(() => { active = false; cleanupTurn() })
</script>

<template>
  <div class="agent-chat">
    <div class="chat-error">
      <el-alert v-if="convError" :title="`会话列表读取失败：${convError}`" type="error" :closable="false" show-icon class="feedback" />
      <el-alert v-if="convCreateError" :title="`新建会话失败：${convCreateError}`" type="error" :closable="false" show-icon class="feedback" />
    </div>
    <AgentConversationList
      :conversations="conversations" :active-id="conversationId" :loading="convLoading"
      :keyword="convKeyword" :page="convPage" :total="convTotal" :page-size="20"
      @select="selectConversation" @create="createConversation" @remove="removeConversation"
      @search="onSearch" @page-change="onPageChange"
    />
    <main class="chat-pane" aria-label="对话内容区">
      <template v-if="conversationId">
        <div class="chat-toolbar">
          <div class="chat-title">
            <strong>{{ conversation?.title || '会话' }}</strong>
            <el-tag v-if="conversation?.source && conversation.source !== 'USER'" size="small" effect="plain">{{ conversationSourceLabel(conversation.source) }}</el-tag>
            <span v-if="conversation" class="chat-subtitle">最近活动 {{ localTime(conversation.updatedAt) }}</span>
          </div>
          <el-button size="small" :disabled="!messages.length" @click="exportConversation">导出会话 HTML</el-button>
        </div>
        <div ref="scrollBox" class="chat-scroll" v-loading="loadingMessages">
          <el-alert v-if="messageError" :title="messageError" type="error" :closable="false" show-icon class="feedback" />
          <AgentChatMessages
            :agent-id="agentId" :messages="messages" :agent-name="agentName"
            :streaming-message-id="streamingMessageId" :stream-text="streamText" :stream-status="streamStatus"
            :activities="activities" :events="processEvents" :events-loading="processLoading"
            :reports="reports" :report-loading="reportLoading" :report-errors="reportErrors" :business-lines="businessLines"
            :can-operate="canOperate"
            @retry="retryMessage" @export-message="exportMessage"
            @load-process="loadProcess" @download-deliverable="downloadDeliverable"
          />
          <div v-if="hasMore" class="earlier">
            <el-button size="small" :loading="loadingEarlier" @click="loadConversation(true)">加载更早消息</el-button>
          </div>
        </div>
        <el-alert v-if="turnError" :title="turnError" type="error" :closable="false" show-icon class="feedback" />
        <div class="chat-input">
          <el-input
            v-model="draft" type="textarea" :rows="3" resize="none" maxlength="12000" show-word-limit
            :disabled="sending || !!streamingMessageId"
            placeholder="输入消息（1–12000 字符）；Enter 发送，Shift+Enter 换行"
            @keydown="onKeydown"
          />
          <div class="chat-input-actions">
            <span v-if="streamingMessageId" class="input-hint">本轮回复中，结束后可继续发送</span>
            <el-button v-if="streamingMessageId" type="warning" :loading="stopping" @click="stopTurn">停止</el-button>
            <el-button type="primary" :loading="sending" :disabled="!!streamingMessageId" @click="send">发送</el-button>
          </div>
        </div>
      </template>
      <el-empty v-else description="选择左侧会话，或新建会话开始对话" :image-size="80">
        <el-button type="primary" @click="createConversation">新建会话</el-button>
      </el-empty>
    </main>
  </div>
</template>

<style scoped>
.agent-chat { display: grid; grid-template-columns: 292px minmax(0, 1fr); gap: 20px; align-items: start; }
.chat-error { grid-column: 1 / -1; }
.chat-pane { display: flex; flex-direction: column; min-width: 0; min-height: 480px; gap: 10px; }
.chat-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.chat-title { display: flex; align-items: baseline; gap: 10px; min-width: 0; flex-wrap: wrap; }
.chat-subtitle { color: #93a3ad; font-size: 12px; }
.chat-scroll { flex: 1; min-height: 320px; max-height: calc(100vh - 380px); overflow-y: auto; border: 1px solid #e5ebef; border-radius: 12px; background: #fcfdfd; padding: 18px; }
.earlier { display: flex; justify-content: center; margin-top: 12px; }
.chat-input { display: grid; gap: 8px; }
.chat-input-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
.chat-input-actions .el-button + .el-button { margin-left: 0; }
.input-hint { margin-right: auto; color: #98a6ae; font-size: 12px; }
.feedback { margin: 0 0 12px; }
@media (max-width: 1000px) {
  .agent-chat { grid-template-columns: minmax(0, 1fr); }
  .chat-scroll { max-height: 56vh; }
}
</style>
