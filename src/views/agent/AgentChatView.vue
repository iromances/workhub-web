<script setup lang="ts">
import { computed, inject, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowDown, ArrowUp, Check, Close, Expand, Fold, Loading, MoreFilled, Plus, Refresh } from '@element-plus/icons-vue'
import {
  cancelAgentRun,
  createAgentConversation,
  deleteAgentConversation,
  downloadAgentDeliverable,
  fetchAgentConversation,
  fetchAgentConversations,
  fetchAgentModelOptions,
  fetchAgentOptions,
  fetchAgentRun,
  fetchStructuredAgentReport,
  retryAgentConversationMessage,
  sendAgentConversationMessage,
  subscribeAgentConversationStream,
  updateAgentConversationModel,
  type AgentConversationStreamSession,
} from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentChatActivity, AgentConversation, AgentConversationDetail, AgentConversationInfo, AgentConversationMessage, AgentDefinition, AgentDeliverable, AgentEvent, AgentModelOptions, AgentOptions, AgentRun } from '@/types/agent'
import AgentConversationList from './AgentConversationList.vue'
import AgentChatMessages from './AgentChatMessages.vue'
import {
  ascendingMessages,
  chatModelLabel,
  conversationListItem,
  conversationOf,
  conversationSourceLabel,
  firstReplyingMessage,
  isReplyingStatus,
  queuedAssistantMessages,
  reasoningEffortLabel,
  reconcileReasoningEffort,
  relativeTime,
  shortModelName,
} from './agentConversation'
import { buildAgentReportDocument } from './agentReportPresentation'
import type { StructuredReport } from './structuredAgentReport'
import { errorText, localTime, requestKey } from './agentPresentation'
import './agentChat.css'

/**
 * 对话页：整屏外框 = 左侧会话列表 + 右侧对话区（标题栏、消息流、贴底输入框），排版按参考图（REQ-a94537c5），配色与 WorkHub 其他页面一致。
 * 进行中轮次经 SSE 订阅；连接失败或跨实例时在该轮结束前每 3 秒降级拉取；无进行中轮次时零周期请求。
 * 定时、需求开发、问题修复的系统会话也在这个列表里（按来源分组），同样可以追问。
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const agent = inject<Ref<AgentDefinition | null>>('workspaceAgent', ref(null))
const agentId = computed(() => String(route.params.agentId || ''))
const conversationId = computed(() => String(route.params.conversationId || ''))
const canOperate = computed(() => auth.hasPermission('agent:task:operate'))
const agentName = computed(() => agent.value?.configuration.name || '数字员工')
const boundProvider = computed(() => providers.value.find(item => item.id === agent.value?.configuration.providerConfigId) ?? null)
/** 仅 CLI 接入且具备操作权时支持按会话切换模型与推理强度（REQ-a94537c5）。 */
const isCliAgent = computed(() => boundProvider.value?.channelType === 'CLI' && boundProvider.value?.enabled !== false)
const canSelectModel = computed(() => canOperate.value && isCliAgent.value)
const modelOptions = ref<AgentModelOptions | null>(null)
const modelOptionsLoading = ref(false)
const modelOptionsError = ref('')
const savingModel = ref(false)
const modelPopoverOpen = ref(false)
/** 当前会话生效的模型与推理强度：会话覆盖 → 员工/接入默认。 */
const effectiveModel = computed(() => chatModelLabel(
  agent.value?.configuration ?? { providerConfigId: 0, model: null },
  providers.value,
  conversation.value?.model,
))
const effectiveReasoning = computed(() => {
  if (!isCliAgent.value) return ''
  return conversation.value?.reasoningLevel?.trim()
    || agent.value?.configuration.reasoningLevel?.trim()
    || modelOptions.value?.defaultReasoningLevel?.trim()
    || boundProvider.value?.defaultReasoningLevel?.trim()
    || ''
})
const selectedModelOption = computed(() => {
  const list = modelOptions.value?.models || []
  const target = effectiveModel.value.trim()
  if (!target) return null
  return list.find(item => item.model === target)
    ?? list.find(item => shortModelName(item.model).toLowerCase() === shortModelName(target).toLowerCase())
    ?? null
})
const effectiveModelDisplay = computed(() => selectedModelOption.value?.displayName || shortModelName(effectiveModel.value))
const effectiveReasoningDisplay = computed(() => {
  if (!effectiveReasoning.value) return ''
  const matched = selectedModelOption.value?.supportedReasoningEfforts.find(item => item.value === effectiveReasoning.value)
  return matched?.label || reasoningEffortLabel(effectiveReasoning.value)
})
const hasConversationModelOverride = computed(() => Boolean(conversation.value?.model || conversation.value?.reasoningLevel))
const modelTriggerTitle = computed(() => {
  const parts = [effectiveModel.value]
  if (effectiveReasoningDisplay.value) parts.push(`推理强度：${effectiveReasoningDisplay.value}`)
  return `${parts.join(' · ')}（${canSelectModel.value ? '点击切换当前会话的模型与推理强度' : '员工所用模型，在配置页修改'}）`
})

const conversations = ref<AgentConversation[]>([])
const convKeyword = ref('')
const convPage = ref(1)
const convTotal = ref(0)
const convLoading = ref(false)
const convError = ref('')
const convCreateError = ref('')
/** 会话列表收起状态：留在本标签页里，切去记忆、配置再回来时不丢。 */
const SIDE_KEY = 'workhub_agent_chat_side_collapsed'
const sideCollapsed = ref(sessionStorage.getItem(SIDE_KEY) === '1')
watch(sideCollapsed, value => { if (value) sessionStorage.setItem(SIDE_KEY, '1'); else sessionStorage.removeItem(SIDE_KEY) })

const conversation = ref<AgentConversationInfo | null>(null)
const pageTitle = computed(() => (conversationId.value ? conversation.value?.title || '会话' : '新会话'))
const messages = ref<AgentConversationMessage[]>([])
const hasMore = ref(false)
const loadingMessages = ref(false)
const loadingEarlier = ref(false)
const messageError = ref('')

const draft = ref('')
const editingHint = ref(false)
const sending = ref(false)
const stopping = ref(false)
const cancellingRunIds = ref<Record<string, boolean>>({})
const turnError = ref('')
const activeRun = ref<AgentRun | null>(null)
const streamingMessageId = ref('')
const queuedMessages = computed(() => queuedAssistantMessages(messages.value, streamingMessageId.value))
const streamText = ref('')
const streamThinking = ref('')
const streamThinkingDurationMs = ref(0)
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
const providers = ref<AgentOptions['providers']>([])

const scrollBox = ref<HTMLElement | null>(null)
const composerInput = ref<HTMLTextAreaElement | null>(null)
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

/** 本轮计时：从轮次开始（含恢复前已用的时间）起每秒刷新，轮次结束即停。 */
const turnSeconds = ref(0)
let turnStartedAt = 0
let turnTimer: number | null = null
const elapsedText = computed(() => {
  const minutes = Math.floor(turnSeconds.value / 60)
  return minutes ? `${minutes} 分 ${turnSeconds.value % 60} 秒` : `${turnSeconds.value} 秒`
})
function startTurnClock(run: AgentRun) {
  stopTurnClock()
  turnStartedAt = Date.now() - Math.max(0, run.elapsedMillis || 0)
  const tick = () => { turnSeconds.value = Math.max(0, Math.floor((Date.now() - turnStartedAt) / 1000)) }
  tick()
  turnTimer = window.setInterval(tick, 1000)
}
function stopTurnClock() {
  if (turnTimer !== null) { window.clearInterval(turnTimer); turnTimer = null }
}
/** 输入框上方的「处理中」小胶囊：显示最近一步的名称。 */
const latestActivity = computed(() => activities.value[activities.value.length - 1]?.label || '')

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
    reports.value = { ...reports.value, [runId]: response.available && response.report
      ? { ...response.report, decisions: response.decisions, schemaVersion: response.schemaVersion } : null }
  } catch (cause) {
    if (active) reportErrors.value = { ...reportErrors.value, [runId]: errorText(cause) }
  } finally {
    reportLoading.value = { ...reportLoading.value, [runId]: false }
  }
}

async function loadOptions() {
  try {
    const result = await fetchAgentOptions()
    businessLines.value = result.scopes
    providers.value = result.providers
  } catch { /* 取不到名称时报告按编码显示，模型名显示为默认模型 */ }
}

/** 展开模型选择器时按需拉取当前员工 CLI 接入的可用模型与推理档位；切换员工时清空缓存。 */
watch(agentId, () => {
  modelOptions.value = null
  modelOptionsError.value = ''
  modelPopoverOpen.value = false
})

async function loadModelOptions(forceRefresh = false) {
  if (!agentId.value || !canSelectModel.value || modelOptionsLoading.value) return
  modelOptionsLoading.value = true
  modelOptionsError.value = ''
  const targetAgentId = agentId.value
  try {
    const result = await fetchAgentModelOptions(targetAgentId, forceRefresh)
    if (agentId.value !== targetAgentId || !active) return
    modelOptions.value = result
  } catch (cause) {
    if (agentId.value === targetAgentId) modelOptionsError.value = errorText(cause)
  } finally {
    if (agentId.value === targetAgentId) modelOptionsLoading.value = false
  }
}

function onModelPopoverShow() {
  if (!modelOptions.value && !modelOptionsLoading.value) void loadModelOptions(false)
}

async function saveConversationModel(model: string | null, reasoningLevel: string | null, resetNotice = false) {
  const cid = conversationId.value
  if (!cid || !canSelectModel.value || savingModel.value) return
  savingModel.value = true
  try {
    const updated = await updateAgentConversationModel(agentId.value, cid, { model, reasoningLevel })
    if (conversationId.value !== cid) return
    if (conversation.value) {
      conversation.value = {
        ...conversation.value,
        model: updated.model,
        reasoningLevel: updated.reasoningLevel,
        updatedAt: updated.updatedAt,
        version: updated.version,
      }
    }
    if (resetNotice) ElMessage.success('已恢复默认模型设置')
  } catch (cause) {
    ElMessage.error(errorText(cause))
  } finally {
    savingModel.value = false
  }
}

function selectConversationModel(model: string) {
  const option = modelOptions.value?.models.find(item => item.model === model) ?? null
  const nextReasoning = reconcileReasoningEffort(option, effectiveReasoning.value)
  void saveConversationModel(model, nextReasoning)
}

function selectConversationReasoning(reasoning: string) {
  void saveConversationModel(conversation.value?.model ?? null, reasoning)
}

function resetConversationModel() {
  void saveConversationModel(null, null, true)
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
      const activeMsg = firstReplyingMessage(messages.value)
      if (activeMsg) await resumeTurn(activeMsg)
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
  editingHint.value = false
  modelPopoverOpen.value = false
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
  streamThinking.value = ''
  streamThinkingDurationMs.value = 0
  streamStatus.value = run.status || 'RUNNING'
  activities.value = []
  startTurnClock(run)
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
        streamThinking.value = event.thinking
        streamThinkingDurationMs.value = event.thinkingDurationMs
        if (event.status) streamStatus.value = event.status
        activities.value = event.activities
        void scrollToEnd(false)
      } else if (event.type === 'delta' && event.messageId === streamingMessageId.value) {
        // delta 为文本快照，整段替换。
        streamText.value = event.text
        void scrollToEnd(false)
      } else if (event.type === 'thinking' && event.messageId === streamingMessageId.value) {
        // thinking 为思维链整段快照与累计思考耗时。
        streamThinking.value = event.text
        streamThinkingDurationMs.value = event.durationMs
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
    // 同会话有排队中的后续消息时，本轮结束后自动接续下一轮。
    const next = firstReplyingMessage(messages.value)
    if (next) await resumeTurn(next)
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
    const current = messages.value.find(item => item.id === streamingMessageId.value)
    // 当前轮次结束即停，若有后续排队消息则自动接续下一轮。
    if (!current || !isReplyingStatus(current.status)) {
      const next = firstReplyingMessage(messages.value)
      if (next) {
        await resumeTurn(next)
      } else {
        cleanupTurn()
      }
      void loadConversations(true)
    } else if (!streamText.value) {
      streamStatus.value = current.status
    }
  } catch { /* 下个周期重试 */ }
}

function clearWatchdog() {
  if (watchdogTimer !== null) { window.clearTimeout(watchdogTimer); watchdogTimer = null }
}
function cleanupTimers() {
  stopPolling()
  clearWatchdog()
  stopTurnClock()
}
function cleanupTurn() {
  cleanupTimers()
  streamSession?.close()
  streamSession = null
  activeRun.value = null
  streamingMessageId.value = ''
  streamText.value = ''
  streamThinking.value = ''
  streamThinkingDurationMs.value = 0
  streamStatus.value = null
  activities.value = []
}

function upsertMessage(message: AgentConversationMessage) {
  const index = messages.value.findIndex(item => item.id === message.id)
  if (index >= 0) messages.value = [...messages.value.slice(0, index), message, ...messages.value.slice(index + 1)]
  else messages.value = [...messages.value, message]
}

async function send() {
  if (!canOperate.value || sending.value) return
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
    editingHint.value = false
    if (turn.userMessage) upsertMessage(turn.userMessage)
    upsertMessage(turn.assistantMessage)
    void scrollToEnd(true)
    void loadConversations(true)
    // 空闲时立刻跟踪本轮；若当前已有进行中轮次则保留当前流，新消息进入排队并在当前轮结束后自动接续。
    if (!streamingMessageId.value) startTurn(turn.run, turn.assistantMessage)
  } catch (cause) { turnError.value = errorText(cause) }
  finally { sending.value = false }
}

/** 输入框高度随内容增长（1–8 行），超过后在框内滚动。 */
function resizeComposer() {
  const input = composerInput.value
  if (!input) return
  input.style.height = 'auto'
  input.style.height = `${Math.min(input.scrollHeight, 192)}px`
}
watch(draft, value => {
  if (!value) editingHint.value = false
  void nextTick(resizeComposer)
})

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey) return
  if (event.isComposing) return
  event.preventDefault()
  void send()
}

/** 使用者消息编辑后重发：把原消息填回输入框，改完作为新消息发送，不改写原消息。 */
async function editUserMessage(message: AgentConversationMessage) {
  if (!canOperate.value || !message.content) return
  if (draft.value.trim() && draft.value.trim() !== message.content.trim()) {
    try {
      await ElMessageBox.confirm('输入框里还有未发送的内容，用这条消息替换吗？', '编辑后重发', {
        type: 'warning', confirmButtonText: '替换', cancelButtonText: '取消',
      })
    } catch { return }
  }
  draft.value = message.content
  editingHint.value = true
  await nextTick()
  resizeComposer()
  const input = composerInput.value
  if (input) {
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }
}

function clearEditDraft() {
  draft.value = ''
  editingHint.value = false
}

/** 取消排队中（尚未开始执行）的一条消息，不影响当前正在回复的轮次。 */
async function cancelQueuedMessage(message: AgentConversationMessage) {
  const runId = message.runId
  if (!runId || !canOperate.value || cancellingRunIds.value[runId]) return
  cancellingRunIds.value = { ...cancellingRunIds.value, [runId]: true }
  turnError.value = ''
  try {
    await cancelWithLatestVersion({
      id: runId, agentId: agentId.value, status: 'QUEUED', stepCount: 0, elapsedMillis: 0,
      cancelRequested: false, resultText: null, errorMessage: null, retryAllowed: false,
      version: 0, createdAt: message.createdAt, updatedAt: message.createdAt, conversationId: message.conversationId,
    })
    ElMessage.success('已取消排队')
    const cid = conversationId.value
    if (cid) {
      const result = await fetchAgentConversation(agentId.value, cid, { size: 50 })
      if (conversationId.value === cid && active) applyDetail(result)
    }
    void loadConversations(true)
  } catch (cause) {
    turnError.value = errorText(cause)
  } finally {
    const next = { ...cancellingRunIds.value }
    delete next[runId]
    cancellingRunIds.value = next
  }
}

async function stopTurn() {
  const run = activeRun.value
  if (!run) return
  const queued = queuedMessages.value.length
  const prompt = queued
    ? `停止当前回复？排队中的 ${queued} 条消息将在本轮停止后依次继续（可在消息旁单独取消）。`
    : '停止本轮回复？已发出的工具操作仍会等待结果。'
  try { await ElMessageBox.confirm(prompt, '停止回复', { type: 'warning', confirmButtonText: '请求停止', cancelButtonText: '继续等待' }) }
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

/** 标题栏「更多」菜单：导出当前会话，或删除当前会话（删除用列表里的条目，带最新版本号）。 */
function onMenuCommand(command: string | number | object) {
  if (command === 'export') exportConversation()
  else if (command === 'delete' && conversation.value) {
    const listed = conversations.value.find(item => item.id === conversationId.value)
    removeConversation(listed ?? { ...conversation.value, lastSummary: null, running: false, runId: null })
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

onMounted(() => { void loadOptions(); void loadConversations().then(() => { initialized = true }) })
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
  <div class="agent-chat page-card">
    <aside class="chat-side" :class="{ 'is-collapsed': sideCollapsed }" aria-label="会话列表">
      <template v-if="!sideCollapsed">
        <div class="side-head">
          <span class="agent-avatar">{{ agentName.slice(0, 1).toUpperCase() }}</span>
          <span class="side-name" :title="agentName">{{ agentName }}</span>
          <span class="enable-dot" :class="{ 'is-on': agent?.enabled }" :title="agent?.enabled ? '已启用' : '已停用'"></span>
        </div>
        <AgentConversationList
          :conversations="conversations" :active-id="conversationId" :loading="convLoading"
          :keyword="convKeyword" :page="convPage" :total="convTotal" :page-size="20"
          @select="selectConversation" @create="createConversation" @remove="removeConversation"
          @search="onSearch" @page-change="onPageChange"
        />
      </template>
      <template v-else>
        <button type="button" class="chat-icon-btn" title="展开会话列表" aria-label="展开会话列表" @click="sideCollapsed = false"><el-icon><Expand /></el-icon></button>
        <button type="button" class="chat-icon-btn" title="新建会话" aria-label="新建会话" @click="createConversation"><el-icon><Plus /></el-icon></button>
      </template>
    </aside>

    <section class="chat-main">
      <header class="chat-topbar">
        <span class="topbar-title" :title="pageTitle">{{ pageTitle }}</span>
        <span v-if="conversation?.source && conversation.source !== 'USER'" class="chat-source-badge">{{ conversationSourceLabel(conversation.source) }}</span>
        <el-dropdown v-if="conversationId" trigger="click" @command="onMenuCommand">
          <button type="button" class="chat-icon-btn" title="更多操作" aria-label="更多操作"><el-icon><MoreFilled /></el-icon></button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="export" :disabled="!messages.length">导出会话 HTML</el-dropdown-item>
              <el-dropdown-item command="delete" divided>删除会话</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <span class="topbar-spacer"></span>
        <span v-if="conversation" class="topbar-time">最近活动 {{ relativeTime(conversation.updatedAt) }}</span>
        <button
          type="button" class="chat-icon-btn"
          :title="sideCollapsed ? '展开会话列表' : '收起会话列表'" :aria-label="sideCollapsed ? '展开会话列表' : '收起会话列表'"
          @click="sideCollapsed = !sideCollapsed"
        >
          <el-icon><Expand v-if="sideCollapsed" /><Fold v-else /></el-icon>
        </button>
      </header>
      <div v-if="convError || convCreateError" class="chat-notices">
        <p v-if="convError" class="chat-notice">会话列表读取失败：{{ convError }}</p>
        <p v-if="convCreateError" class="chat-notice">新建会话失败：{{ convCreateError }}</p>
      </div>

      <template v-if="conversationId">
        <div ref="scrollBox" class="chat-scroll">
          <div class="chat-thread">
            <p v-if="messageError" class="chat-notice">{{ messageError }}</p>
            <p v-if="loadingMessages && !messages.length" class="chat-hint">正在读取消息…</p>
            <AgentChatMessages
              :agent-id="agentId" :messages="messages" :agent-name="agentName"
              :streaming-message-id="streamingMessageId" :stream-text="streamText"
              :stream-thinking="streamThinking" :stream-thinking-duration-ms="streamThinkingDurationMs"
              :stream-status="streamStatus"
              :activities="activities" :events="processEvents" :events-loading="processLoading"
              :reports="reports" :report-loading="reportLoading" :report-errors="reportErrors" :business-lines="businessLines"
              :can-operate="canOperate" :cancelling-run-ids="cancellingRunIds"
              @retry="retryMessage" @edit="editUserMessage" @cancel-queued="cancelQueuedMessage"
              @export-message="exportMessage" @load-process="loadProcess" @download-deliverable="downloadDeliverable"
            />
            <div v-if="hasMore" class="earlier">
              <button type="button" class="chat-text-btn" :disabled="loadingEarlier" @click="loadConversation(true)">{{ loadingEarlier ? '正在读取…' : '加载更早消息' }}</button>
            </div>
            <div v-if="streamingMessageId" class="working-row" role="status">
              <el-icon class="chat-spin"><Loading /></el-icon>
              <span>{{ streamStatus === 'CANCELLING' ? '正在停止' : streamText ? '工作中' : '正在组织回复' }}</span>
              <span class="working-time">{{ elapsedText }}</span>
            </div>
          </div>
        </div>

        <div class="chat-composer">
          <p v-if="turnError" class="chat-notice turn-notice">{{ turnError }}</p>
          <div v-if="streamingMessageId" class="processing-pill">
            <el-icon class="chat-spin"><Loading /></el-icon>
            <span>处理中{{ latestActivity ? ` · ${latestActivity}` : '' }}{{ queuedMessages.length ? ` · 另有 ${queuedMessages.length} 条排队中` : '' }}</span>
          </div>
          <div class="composer-box">
            <div v-if="editingHint" class="editing-banner">
              <span>正在编辑后重发（将作为新消息发送，不修改原消息）</span>
              <button type="button" class="chat-icon-btn editing-close" title="清空内容" aria-label="清空内容" @click="clearEditDraft"><el-icon><Close /></el-icon></button>
            </div>
            <textarea
              ref="composerInput" v-model="draft" class="composer-input" rows="1" maxlength="12000"
              :disabled="!canOperate"
              :placeholder="!canOperate ? '当前账号仅可查看会话' : streamingMessageId ? '回复中，可继续输入并按 Enter 排队发送…' : '输入消息…'"
              aria-label="消息内容" @input="resizeComposer" @keydown="onKeydown"
            />
            <div class="composer-bar">
              <span class="composer-hint">{{ !canOperate ? '当前账号无发送权限' : streamingMessageId ? '回复中 · Enter 排队发送 · Shift+Enter 换行' : 'Enter 发送 · Shift+Enter 换行' }}</span>
              <span v-if="draft.length >= 11000" class="composer-count">{{ draft.length }}/12000</span>
              <el-popover
                v-if="canSelectModel"
                v-model:visible="modelPopoverOpen"
                trigger="click"
                placement="top-end"
                :width="320"
                @show="onModelPopoverShow"
              >
                <template #reference>
                  <button
                    type="button"
                    class="model-trigger"
                    :class="{ 'is-custom': hasConversationModelOverride }"
                    :title="modelTriggerTitle"
                    aria-label="选择当前会话模型与推理强度"
                  >
                    <span class="model-trigger-name">{{ effectiveModelDisplay }}</span>
                    <span v-if="effectiveReasoningDisplay" class="model-trigger-effort">{{ effectiveReasoningDisplay }}</span>
                    <el-icon class="model-trigger-arrow"><ArrowDown /></el-icon>
                  </button>
                </template>
                <div class="model-picker">
                  <div class="picker-head">
                    <span class="picker-title">当前会话模型</span>
                    <div class="picker-head-actions">
                      <button type="button" class="chat-text-btn" :disabled="modelOptionsLoading" @click="loadModelOptions(true)">
                        <el-icon :class="{ 'chat-spin': modelOptionsLoading }"><Refresh /></el-icon>
                        <span>刷新</span>
                      </button>
                      <button
                        v-if="hasConversationModelOverride"
                        type="button"
                        class="chat-text-btn is-accent"
                        :disabled="savingModel"
                        @click="resetConversationModel"
                      >恢复默认</button>
                    </div>
                  </div>
                  <p v-if="modelOptionsLoading && !modelOptions" class="picker-state">
                    <el-icon class="chat-spin"><Loading /></el-icon>
                    <span>正在读取可用模型…</span>
                  </p>
                  <div v-else-if="modelOptionsError && !modelOptions" class="picker-error-box">
                    <p class="picker-error">{{ modelOptionsError }}</p>
                    <button type="button" class="chat-text-btn is-accent" @click="loadModelOptions(true)">重试</button>
                  </div>
                  <p v-else-if="modelOptions && !modelOptions.selectable" class="picker-state">当前 AI 接入不支持按会话切换模型。</p>
                  <template v-else-if="modelOptions">
                    <p v-if="modelOptionsError" class="picker-error">{{ modelOptionsError }}</p>
                    <div class="picker-models" role="listbox" aria-label="模型列表">
                      <button
                        v-for="item in modelOptions.models"
                        :key="item.model"
                        type="button"
                        class="picker-model-item"
                        :class="{ 'is-selected': selectedModelOption?.model === item.model }"
                        :disabled="savingModel"
                        @click="selectConversationModel(item.model)"
                      >
                        <span class="picker-model-text">
                          <span class="picker-model-name">{{ item.displayName }}</span>
                          <span v-if="item.displayName !== item.model" class="picker-model-id">{{ item.model }}</span>
                        </span>
                        <el-icon v-if="selectedModelOption?.model === item.model" class="picker-check"><Check /></el-icon>
                      </button>
                    </div>
                    <div v-if="selectedModelOption?.supportedReasoningEfforts.length" class="picker-efforts">
                      <span class="picker-section-label">推理强度</span>
                      <div class="effort-list">
                        <button
                          v-for="effort in selectedModelOption.supportedReasoningEfforts"
                          :key="effort.value"
                          type="button"
                          class="effort-chip"
                          :class="{ 'is-selected': effectiveReasoning === effort.value }"
                          :disabled="savingModel"
                          @click="selectConversationReasoning(effort.value)"
                        >
                          {{ effort.label || reasoningEffortLabel(effort.value) }}
                        </button>
                      </div>
                    </div>
                    <p class="picker-foot">仅对当前会话之后发送的消息生效</p>
                  </template>
                </div>
              </el-popover>
              <span v-else class="model-chip" :title="modelTriggerTitle">
                {{ effectiveModelDisplay }}<template v-if="effectiveReasoningDisplay"> · {{ effectiveReasoningDisplay }}</template>
              </span>
              <button
                v-if="streamingMessageId && canOperate"
                type="button" class="send-btn is-stop" :disabled="stopping" title="停止当前回复" aria-label="停止当前回复" @click="stopTurn"
              >
                <span class="stop-square"></span>
              </button>
              <button
                type="button" class="send-btn"
                :disabled="!canOperate || sending || !draft.trim()"
                :title="streamingMessageId ? '排队发送' : '发送'"
                :aria-label="streamingMessageId ? '排队发送' : '发送'"
                @click="send"
              >
                <el-icon><ArrowUp /></el-icon>
              </button>
            </div>
          </div>
        </div>
      </template>

      <div v-else class="chat-empty">
        <span class="empty-avatar">{{ agentName.slice(0, 1).toUpperCase() }}</span>
        <template v-if="convLoading">
          <p class="empty-text">正在读取会话…</p>
        </template>
        <template v-else>
          <p class="empty-title">和「{{ agentName }}」开始对话</p>
          <p class="empty-text">数字员工会在会话里回答问题、调用平台工具并提交报告。</p>
          <button type="button" class="empty-button" @click="createConversation">新建会话</button>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.chat-side { display: flex; flex-direction: column; flex: none; width: 264px; min-height: 0; border-right: 1px solid var(--chat-line); background: var(--chat-side-bg); }
.chat-side.is-collapsed { align-items: center; gap: 6px; width: 52px; padding-top: 10px; }
.side-head { display: flex; flex: none; align-items: center; gap: 10px; height: 52px; padding: 0 12px 0 14px; border-bottom: 1px solid var(--chat-line); }
.agent-avatar { display: grid; flex: none; width: 26px; height: 26px; place-items: center; border-radius: 50%; background: var(--chat-active); color: var(--chat-accent); font-size: 13px; font-weight: 600; }
.side-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--chat-text-strong); font-size: 14px; font-weight: 500; }
.enable-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: #cbd5e1; }
.enable-dot.is-on { background: var(--chat-accent-dot); }

.chat-main { display: flex; flex: 1; flex-direction: column; min-width: 0; min-height: 0; }
.chat-topbar { display: flex; flex: none; align-items: center; gap: 8px; height: 48px; padding: 0 12px 0 20px; border-bottom: 1px solid var(--chat-line); }
.topbar-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--chat-text-strong); font-size: 14px; font-weight: 500; }
.topbar-spacer { flex: 1; }
.topbar-time { flex: none; color: var(--chat-text-3); font-size: 12px; }
.chat-notices { display: grid; flex: none; gap: 8px; padding: 10px 16px 0; }

.chat-scroll { flex: 1; min-height: 0; overflow-y: auto; }
.chat-thread { display: flex; flex-direction: column; gap: 4px; max-width: 880px; min-height: 100%; margin: 0 auto; padding: 28px 24px 12px; }
.chat-hint { margin: 0; color: var(--chat-text-3); font-size: 13px; }
.earlier { display: flex; justify-content: center; padding-top: 12px; }
.earlier .chat-text-btn:disabled { color: var(--chat-text-3); cursor: default; }
.working-row { display: flex; align-items: center; gap: 8px; padding-top: 12px; color: var(--chat-text-2); font-size: 14px; }
.working-time { color: var(--chat-accent); }

.chat-composer { flex: none; width: 100%; max-width: 920px; margin: 0 auto; padding: 0 24px 20px; }
.turn-notice { margin-bottom: 10px; }
.processing-pill { display: flex; align-items: center; justify-content: center; gap: 6px; width: fit-content; max-width: 100%; margin: 0 auto 12px; padding: 5px 14px; border-radius: 999px; background: var(--chat-chip-bg); color: var(--chat-text-2); font-size: 13px; }
.processing-pill span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.composer-box { padding: 14px 16px 10px; border: 1px solid var(--chat-input-line); border-radius: 20px; background: var(--chat-input-bg); transition: border-color 0.15s; }
.composer-box:focus-within { border-color: var(--chat-active-line); }
.editing-banner { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; padding: 4px 10px; border-radius: 8px; background: var(--chat-active); color: var(--chat-accent); font-size: 12px; }
.editing-close { width: 22px; height: 22px; font-size: 13px; color: var(--chat-accent); }
.composer-input { display: block; width: 100%; min-height: 24px; max-height: 192px; padding: 0; border: 0; outline: 0; resize: none; overflow-y: auto; background: transparent; color: var(--chat-text); font: inherit; font-size: 15px; line-height: 24px; }
.composer-input::placeholder { color: var(--chat-text-3); }
.composer-bar { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
.composer-hint { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--chat-text-3); font-size: 12px; }
.composer-count { flex: none; color: var(--chat-text-3); font-size: 12px; }
.model-chip { flex: none; padding: 4px 10px; border-radius: 8px; background: var(--chat-chip-bg); color: var(--chat-text-2); font-size: 13px; }
.model-trigger { display: inline-flex; flex: none; align-items: center; gap: 5px; max-width: 240px; padding: 4px 10px; border: 1px solid transparent; border-radius: 8px; background: var(--chat-chip-bg); color: var(--chat-text); cursor: pointer; font: inherit; font-size: 13px; transition: background 0.12s, border-color 0.12s; }
.model-trigger:hover { background: var(--chat-hover); border-color: var(--chat-line); }
.model-trigger.is-custom { background: var(--chat-active); border-color: #cde3da; color: var(--chat-accent); }
.model-trigger-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.model-trigger-effort { flex: none; color: var(--chat-text-2); font-size: 12px; }
.model-trigger.is-custom .model-trigger-effort { color: var(--chat-accent); }
.model-trigger-arrow { flex: none; font-size: 12px; color: var(--chat-text-3); }

/* 弹出面板挂在 body 下（el-popover），显式用平台浅色色值不依赖 .agent-chat 变量作用域 */
.model-picker { display: flex; flex-direction: column; gap: 10px; color: #273549; font-size: 13px; }
.picker-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.picker-title { color: #111827; font-size: 13px; font-weight: 600; }
.picker-head-actions { display: flex; align-items: center; gap: 10px; }
.picker-head-actions .chat-text-btn { display: inline-flex; align-items: center; gap: 4px; color: #64748b; }
.picker-head-actions .chat-text-btn.is-accent { color: #0f766e; }
.picker-state { display: flex; align-items: center; gap: 6px; margin: 6px 0; color: #64748b; font-size: 13px; }
.picker-error-box { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.picker-error { margin: 0; color: #c45656; font-size: 12px; line-height: 1.5; }
.picker-models { display: flex; flex-direction: column; gap: 2px; max-height: 210px; overflow-y: auto; }
.picker-model-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 7px 10px; border: 0; border-radius: 8px; background: transparent; color: #273549; cursor: pointer; font: inherit; text-align: left; }
.picker-model-item:hover { background: #f2f7f4; }
.picker-model-item.is-selected { background: #edf6f2; color: #0f766e; }
.picker-model-item:disabled { opacity: 0.6; cursor: default; }
.picker-model-text { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.picker-model-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 500; }
.picker-model-id { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #94a3b8; font-size: 11px; }
.picker-check { flex: none; color: #0f766e; font-size: 14px; }
.picker-efforts { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 1px solid #e5ebef; }
.picker-section-label { color: #64748b; font-size: 12px; }
.effort-list { display: flex; flex-wrap: wrap; gap: 6px; }
.effort-chip { padding: 4px 10px; border: 1px solid #dbe3e8; border-radius: 999px; background: #fff; color: #273549; cursor: pointer; font: inherit; font-size: 12px; }
.effort-chip:hover { border-color: #438c75; color: #0f766e; }
.effort-chip.is-selected { border-color: #0f766e; background: #edf6f2; color: #0f766e; font-weight: 500; }
.effort-chip:disabled { opacity: 0.6; cursor: default; }
.picker-foot { margin: 0; padding-top: 4px; color: #94a3b8; font-size: 11px; }
.send-btn { display: grid; flex: none; width: 32px; height: 32px; padding: 0; place-items: center; border: 0; border-radius: 50%; background: var(--chat-send-bg); color: var(--chat-send-fg); cursor: pointer; font-size: 16px; }
.send-btn:hover { background: var(--chat-send-bg-hover); }
.send-btn:disabled { background: var(--chat-send-disabled); color: var(--chat-text-3); cursor: default; }
/* 回复中是停止键：白底描边，和发送键区分 */
.send-btn.is-stop { border: 1px solid var(--chat-active-line); background: #fff; color: var(--chat-accent); }
.send-btn.is-stop:hover { background: var(--chat-hover); }
.send-btn.is-stop:disabled { border-color: var(--chat-line); background: var(--chat-send-disabled); color: var(--chat-text-3); cursor: progress; }
.stop-square { width: 11px; height: 11px; border-radius: 2px; background: currentColor; }

.chat-empty { display: flex; flex: 1; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 24px; text-align: center; }
.empty-avatar { display: grid; width: 44px; height: 44px; margin-bottom: 6px; place-items: center; border-radius: 50%; background: var(--chat-active); color: var(--chat-accent); font-size: 20px; font-weight: 600; }
.empty-title { margin: 0; color: var(--chat-text-strong); font-size: 16px; }
.empty-text { margin: 0; max-width: 420px; color: var(--chat-text-2); font-size: 13px; line-height: 1.6; }
.empty-button { margin-top: 12px; padding: 8px 16px; border: 0; border-radius: 999px; background: var(--chat-send-bg); color: var(--chat-send-fg); cursor: pointer; font: inherit; font-size: 14px; }
.empty-button:hover { background: var(--chat-send-bg-hover); }
</style>
