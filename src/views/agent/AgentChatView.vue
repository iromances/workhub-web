<script setup lang="ts">
import { computed, reactive, inject, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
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
  fetchAgentProcess,
  fetchAgentRun,
  fetchStructuredAgentReport,
  retryAgentConversationMessage,
  sendAgentConversationMessage,
  subscribeAgentConversationStream,
  updateAgentConversationModel,
  type AgentConversationStreamSession,
} from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentChatActivity, AgentConversation, AgentConversationDetail, AgentConversationInfo, AgentConversationMessage, AgentDefinition, AgentDeliverable, AgentEvent, AgentModelOptions, AgentOptions, AgentRun, AgentRunAiKey } from '@/types/agent'
import AgentConversationList from './AgentConversationList.vue'
import AgentChatMessages from './AgentChatMessages.vue'
import { catchUp, denied, mergeFeedback, mergeStep, newProcess, responseStatus, type ProcessState } from './agentProcess'
import { watchAgentTurn } from './agentTurnStream'
import {
  ascendingMessages,
  chatModelLabel,
  conversationListItem,
  conversationOf,
  conversationSourceLabel,
  firstReplyingMessage,
  isReplyingStatus,
  mergeConversationTail,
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
/** 有定时任务的平台数字员工大家共用执行名额，页面给出提示（REQ-d3447596）。 */
const sharedQueue = computed(() => agent.value?.employeeType === 'PLATFORM' && agent.value?.scheduleEnabled === true)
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
const chatRoot = ref<HTMLElement | null>(null)
const compact = ref(false)
const drawerOpen = ref(false)
const desktopCollapsed = ref(sessionStorage.getItem(SIDE_KEY) === '1')
const sideCollapsed = computed({
  get: () => compact.value ? !drawerOpen.value : desktopCollapsed.value,
  set: value => {
    if (compact.value) drawerOpen.value = !value
    else desktopCollapsed.value = value
  },
})
watch(desktopCollapsed, value => { if (value) sessionStorage.setItem(SIDE_KEY, '1'); else sessionStorage.removeItem(SIDE_KEY) })
const measureChat = new ResizeObserver(entries => {
  const width = entries[0]?.contentRect.width
  if (width) compact.value = width < 700
})
onMounted(() => { if (chatRoot.value) measureChat.observe(chatRoot.value) })
onUnmounted(() => measureChat.disconnect())

const conversation = ref<AgentConversationInfo | null>(null)
const pageTitle = computed(() => (conversationId.value ? conversation.value?.title || '会话' : '新会话'))
const messages = ref<AgentConversationMessage[]>([])
const hasMore = ref(false)
const loadingMessages = ref(false)
const loadingEarlier = ref(false)
const messageError = ref('')

// 切换会话时，草稿、发送状态和重试键均留在原会话。仅在本组件存活期间保留。
function newComposer() {
  return reactive({ draft: '', sending: false, submitting: '', identity: '', key: '', retryKey: requestKey() })
}
const composers = new Map<string, ReturnType<typeof newComposer>>()
const composer = computed(() => {
  const id = JSON.stringify([agentId.value, conversationId.value])
  let state = composers.get(id)
  if (!state) {
    state = newComposer()
    composers.set(id, state)
  }
  return state
})
const draft = computed({ get: () => composer.value.draft, set: value => { composer.value.draft = value } })
const editingHint = ref(false)
const sending = computed(() => composer.value.sending)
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
/** 各轮次实际使用的密钥来源，随过程明细一并取回（REQ-d3447596）。 */
const processKeys = ref<Record<string, AgentRunAiKey | null>>({})
const processLoading = ref<Record<string, boolean>>({})
const processes = ref<Record<string, ProcessState>>({})
const hasProgress = computed(() => !!(activeRun.value && processes.value[activeRun.value.id]))
const followLatest = ref(true)
const newProgress = ref(false)
const recovering = ref(false)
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
const submitting = computed(() => composer.value.submitting)
const steering = computed(() => !!streamingMessageId.value && conversation.value?.source === 'USER')
const sendTitle = computed(() => steering.value ? '补充到当前任务' : streamingMessageId.value ? '排队发送' : '发送')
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

function updateRunningStatus(status: string, elapsedMillis: number) {
  if (!isReplyingStatus(status)) return
  // 排队不计入执行耗时。流重连或切换至补读时以同一轮已用时间校准。
  if (streamStatus.value === 'QUEUED' || elapsedMillis > turnSeconds.value * 1000) {
    turnStartedAt = Date.now() - elapsedMillis
    turnSeconds.value = Math.floor(elapsedMillis / 1000)
  }
  if (streamStatus.value !== 'CANCELLING') streamStatus.value = status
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
  drawerOpen.value = false
  if (target.id !== conversationId.value) void router.push({ name: 'agent-conversations', params: { agentId: agentId.value, conversationId: target.id } })
}

/** 应用会话详情：会话信息 + 按时间正序的消息流 + 是否还有更早的消息；有正式报告的轮次顺带取报告。 */
function applyDetail(result: AgentConversationDetail) {
  conversation.value = conversationOf(result)
  const merged = mergeConversationTail(messages.value, hasMore.value, result)
  messages.value = merged.items
  hasMore.value = merged.hasMore
  for (const item of result.messages.items) {
    if (item.reportAvailable && item.runId) void loadReport(item.runId)
  }
}

async function loadReport(runId: string) {
  const epoch = messageEpoch
  if (runId in reports.value || reportLoading.value[runId] || reportErrors.value[runId]) return
  reportLoading.value = { ...reportLoading.value, [runId]: true }
  try {
    const response = await fetchStructuredAgentReport(agentId.value, runId)
    if (!active || epoch !== messageEpoch) return
    reports.value = { ...reports.value, [runId]: response.available && response.report
      ? { ...response.report, decisions: response.decisions, schemaVersion: response.schemaVersion } : null }
  } catch (cause) {
    if (active && epoch === messageEpoch) reportErrors.value = { ...reportErrors.value, [runId]: errorText(cause) }
  } finally {
    if (epoch === messageEpoch) reportLoading.value = { ...reportLoading.value, [runId]: false }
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
  const epoch = earlier ? messageEpoch : ++messageEpoch
  if (earlier) loadingEarlier.value = true
  else loadingMessages.value = true
  messageError.value = ''
  try {
    const before = earlier && messages.value.length ? messages.value[0].ordinal : undefined
    const result = await fetchAgentConversation(agentId.value, cid, { beforeOrdinal: before, size: 50 })
    if (epoch !== messageEpoch || conversationId.value !== cid || !active) return
    if (earlier) {
      // 向前翻页：只补充尚未加载的更早消息，保留当前消息流。
      const height = scrollBox.value?.scrollHeight ?? 0
      const known = new Set(messages.value.map(item => item.id))
      messages.value = [...ascendingMessages(result).filter(item => !known.has(item.id)), ...messages.value]
      hasMore.value = result.messages.hasMore
      await nextTick()
      if (scrollBox.value && epoch === messageEpoch) scrollBox.value.scrollTop += scrollBox.value.scrollHeight - height
    } else {
      applyDetail(result)
      const activeMsg = firstReplyingMessage(messages.value)
      if (activeMsg) resumeTurn(activeMsg)
      else cleanupTurn()
      void scrollToEnd(false)
    }
  } catch (cause) {
    if (epoch === messageEpoch) {
      if (denied(cause)) accessLost()
      else messageError.value = errorText(cause)
    }
  }
  finally {
    if (epoch === messageEpoch) { loadingMessages.value = false; loadingEarlier.value = false }
  }
}

watch([agentId, conversationId], () => {
  drawerOpen.value = false
  cleanupTurn()
  clearConversation()
  followLatest.value = true
  newProgress.value = false
  editingHint.value = false
  modelPopoverOpen.value = false
  messageEpoch++
  if (!conversationId.value) return
  void loadConversation(false)
}, { immediate: true })

function clearConversation() {
  conversation.value = null
  messages.value = []
  hasMore.value = false
  processes.value = {}
  processEvents.value = {}
  processKeys.value = {}
  processLoading.value = {}
  reports.value = {}
  reportErrors.value = {}
  reportLoading.value = {}
  loadingMessages.value = false
  loadingEarlier.value = false
}

function accessLost() {
  composer.value.draft = ''
  composers.clear()
  messageEpoch++
  cleanupTurn()
  clearConversation()
  messageError.value = '当前会话不可访问，请重新确认权限。'
}

/** 恢复时只需要消息与轮次标识，停止时会另取最新版本。 */
function resumeTurn(message: AgentConversationMessage) {
  if (!message.runId) return
  startTurn({
    id: message.runId, agentId: agentId.value, status: message.status || 'RUNNING',
    stepCount: 0, elapsedMillis: message.process?.elapsedMillis ?? 0, cancelRequested: false,
    resultText: null, errorMessage: null, retryAllowed: false, version: 0, createdAt: message.createdAt,
    updatedAt: message.createdAt, conversationId: message.conversationId,
  }, message)
}

function processOf(runId: string, messageId: string) {
  processes.value[runId] ??= newProcess(runId, messageId)
  return processes.value[runId]
}

function startTurn(run: AgentRun, message: Pick<AgentConversationMessage, 'id' | 'content'>) {
  cleanupTurn()
  activeRun.value = run
  streamingMessageId.value = message.id
  streamStatus.value = run.status || 'RUNNING'
  startTurnClock(run)
  openStream(run.id, message.id)
}

function openStream(runId: string, messageId: string) {
  const aid = agentId.value
  const cid = conversationId.value
  const read = (after: number, through?: number) => fetchAgentProcess(aid, cid, runId, after, through)
  streamSession = watchAgentTurn({
    runId, messageId,
    connect: listener => subscribeAgentConversationStream(aid, cid, {
      runId, processVersion: 2, after: processes.value[runId]?.after ?? 0,
    }, listener),
    reset() { delete processes.value[runId] },
    connectionChanged(offline) { recovering.value = offline },
    onDenied: accessLost,
    apply(event) {
      if (event.type === 'snapshot') {
        if (event.processVersion === 2) {
          const state = processOf(runId, messageId)
          state.error = false
          state.incomplete ||= event.incomplete
          state.elapsedMillis = event.elapsedMillis
          streamThinking.value = ''
          activities.value = []
          updateRunningStatus(event.runStatus || event.status, event.elapsedMillis)
        } else {
          delete processes.value[runId]
          streamThinking.value = event.thinking
          streamThinkingDurationMs.value = event.thinkingDurationMs
          activities.value = event.activities
        }
        if (event.text || !isReplyingStatus(event.status)) streamText.value = event.text
        if (event.processVersion !== 2) streamStatus.value = event.status
      } else if (event.type === 'feedback') {
        const message = messages.value.find(item => item.id === messageId && item.runId === runId)
        if (message) message.feedback = mergeFeedback(message.feedback, event.feedback)
      } else if (event.type === 'phase') {
        processOf(runId, messageId).phase = event.label
      } else if (event.type === 'step') {
        if (!mergeStep(processOf(runId, messageId), event.step)) return
      } else if (event.type === 'delta') {
        if (processes.value[runId]) processes.value[runId].phase = undefined
        streamText.value = event.text
      } else if (event.type === 'thinking') {
        streamThinking.value = event.text
        streamThinkingDurationMs.value = event.durationMs
      } else if (event.type === 'activity') {
        activities.value = [...activities.value, event.activity]
      } else if (event.type === 'done') {
        if (event.status) streamStatus.value = event.status
        const state = processes.value[runId]
        if (state) {
          state.elapsedMillis = event.elapsedMillis
          state.incomplete ||= event.incomplete
        }
      } else return
      void scrollToEnd(false)
    },
    async onDone(through, current) {
      const state = processes.value[runId]
      if (state && through > state.after) await catchUp(state, read, current, through)
      if (!current()) return
      if (state) state.loaded = true
      await finishTurn(current)
    },
    async poll(current) {
      const result = await fetchAgentConversation(aid, cid, { size: 50 })
      if (!current()) return
      const item = result.messages.items.find(row => row.id === messageId && row.runId === runId)
      if (item?.process || processes.value[runId]) {
        const state = processOf(runId, messageId)
        const after = state.after
        try {
          const page = await catchUp(state, read, current)
          if (current() && page) {
            state.error = false
            updateRunningStatus(page.status, page.elapsedMillis)
          }
        } catch (cause) {
          if (!current()) return
          if (denied(cause)) throw cause
          if (responseStatus(cause) === 400) { state.rows.clear(); state.after = 0 }
          // 补读失败也要接收已确认的最终答复，允许从历史面板再次补读。
          state.error = true
          state.loaded = false
        }
        if (!current()) return
        if (state.after !== after) void scrollToEnd(false)
      }
      applyDetail(result)
      if (!item || !isReplyingStatus(item.status)) {
        cleanupTurn()
        const next = firstReplyingMessage(messages.value)
        if (next) resumeTurn(next)
        void loadConversations(true)
        void scrollToEnd(false)
      }
    },
  })
}

async function finishTurn(current: () => boolean) {
  const cid = conversationId.value
  const epoch = messageEpoch
  const streamedId = streamingMessageId.value
  const streamedText = streamText.value
  const endedStatus = streamStatus.value
  keepStreamedReply(streamedId, streamedText, endedStatus)
  if (!cid) return
  try {
    const result = await fetchAgentConversation(agentId.value, cid, { size: 50 })
    if (!current() || epoch !== messageEpoch || conversationId.value !== cid || !active) return
    applyDetail(result)
  } catch (cause) {
    if (!current() || epoch !== messageEpoch || !active) return
    if (denied(cause)) return accessLost()
    messageError.value = '已保留本轮回复，暂时无法刷新会话详情。'
  }
  if (streamingMessageId.value !== streamedId) return
  cleanupTurn()
  void scrollToEnd(false)
  const next = firstReplyingMessage(messages.value)
  if (next) resumeTurn(next)
  void loadConversations(true)
}

/** 轮次已结束但详情读取失败：用流式文本回填空的员工消息，状态取流结束时的状态。 */
function keepStreamedReply(messageId: string, text: string, status: string | null) {
  if (!messageId) return
  const index = messages.value.findIndex(item => item.id === messageId)
  if (index < 0) return
  const streamed = messages.value[index]
  messages.value[index] = { ...streamed, content: text || streamed.content, status: status || streamed.status }
}

function cleanupTurn() {
  stopTurnClock()
  recovering.value = false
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
  const target = steering.value ? activeRun.value?.id : undefined
  if (steering.value && (!target || streamStatus.value === 'CANCELLING')) {
    ElMessage.warning('本轮正在结束，请稍后发送')
    return
  }
  const identity = JSON.stringify([cid, target, content])
  const state = composer.value
  if (identity !== state.identity) state.key = requestKey()
  state.identity = identity
  state.submitting = content
  state.sending = true
  turnError.value = ''
  const epoch = messageEpoch
  void scrollToEnd(true)
  try {
    const turn = await sendAgentConversationMessage(agentId.value, cid, content, state.key, target)
    state.identity = ''
    if (state.draft.trim() === content) state.draft = ''
    if (epoch !== messageEpoch || conversationId.value !== cid) {
      if (active && composer.value === state) void loadConversation()
      return
    }
    editingHint.value = false
    if (target) {
      const message = messages.value.find(item => item.runId === target && item.id === turn.assistantMessage.id)
      if (message && turn.assistantMessage.feedback)
        message.feedback = mergeFeedback(message.feedback, turn.assistantMessage.feedback)
    } else {
      if (turn.userMessage) upsertMessage(turn.userMessage)
      upsertMessage(turn.assistantMessage)
      if (!streamingMessageId.value && isReplyingStatus(turn.run.status)) startTurn(turn.run, turn.assistantMessage)
    }
    void scrollToEnd(true)
    void loadConversations(true)
  } catch (cause) {
    if (epoch === messageEpoch && conversationId.value === cid) turnError.value = errorText(cause)
  } finally { state.submitting = ''; state.sending = false }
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
  const epoch = messageEpoch
  const cid = message.conversationId
  cancellingRunIds.value = { ...cancellingRunIds.value, [runId]: true }
  turnError.value = ''
  try {
    await cancelWithLatestVersion({
      id: runId, agentId: agentId.value, status: 'QUEUED', stepCount: 0, elapsedMillis: 0,
      cancelRequested: false, resultText: null, errorMessage: null, retryAllowed: false,
      version: 0, createdAt: message.createdAt, updatedAt: message.createdAt, conversationId: message.conversationId,
    })
    if (epoch !== messageEpoch || !active || cid !== conversationId.value) return
    ElMessage.success('已取消排队')
    const result = await fetchAgentConversation(message.agentId, cid, { size: 50 })
    if (epoch !== messageEpoch || !active || cid !== conversationId.value) return
    applyDetail(result)
    void loadConversations(true)
  } catch (cause) {
    if (epoch === messageEpoch && active) turnError.value = errorText(cause)
  } finally {
    const next = { ...cancellingRunIds.value }
    delete next[runId]
    cancellingRunIds.value = next
  }
}

async function stopTurn() {
  const run = activeRun.value
  if (!run) return
  const current = () => active && activeRun.value?.id === run.id
  const queued = queuedMessages.value.length
  const prompt = queued
    ? `停止当前回复？排队中的 ${queued} 条消息将在本轮停止后依次继续（可在消息旁单独取消）。`
    : '停止本轮回复？已发出的工具操作仍会等待结果。'
  try { await ElMessageBox.confirm(prompt, '停止回复', { type: 'warning', confirmButtonText: '请求停止', cancelButtonText: '继续等待' }) }
  catch { return }
  if (!current()) return
  stopping.value = true
  turnError.value = ''
  try {
    await cancelWithLatestVersion(run)
    if (!current() || !isReplyingStatus(streamStatus.value)) return
    ElMessage.success('已发送停止请求')
    streamStatus.value = 'CANCELLING'
  } catch (cause) { if (current()) turnError.value = errorText(cause) }
  finally { stopping.value = false }
}

/** 轮次版本在执行过程中递增，发送时拿到的版本会过期：每次先取最新版本再取消，期间再变化则重取重试。 */
async function cancelWithLatestVersion(run: AgentRun, attempts = 3): Promise<void> {
  const latest = (await fetchAgentRun(run.agentId, run.id)).run
  try {
    await cancelAgentRun(run.agentId, latest)
  } catch (cause) {
    if (attempts <= 1 || !errorText(cause).includes('版本已变化')) throw cause
    return cancelWithLatestVersion(run, attempts - 1)
  }
}

/** 失败/已停止的最后一条员工消息可重发：原消息换新运行。 */
async function retryMessage(message: AgentConversationMessage) {
  const cid = conversationId.value
  if (!cid || !canOperate.value) return
  const state = composer.value
  if (state.sending) return
  state.sending = true
  turnError.value = ''
  const epoch = messageEpoch
  try {
    const turn = await retryAgentConversationMessage(agentId.value, cid, message.id, state.retryKey)
    state.retryKey = requestKey()
    if (epoch !== messageEpoch || conversationId.value !== cid) return
    upsertMessage(turn.assistantMessage)
    void loadConversations(true)
    if (isReplyingStatus(turn.run.status)) startTurn(turn.run, turn.assistantMessage)
  } catch (cause) { if (epoch === messageEpoch) turnError.value = errorText(cause) }
  finally { state.sending = false }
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

/** 新版历史只从受会话授权限制的过程接口读取。 */
async function loadSteps(message: AgentConversationMessage) {
  const runId = message.runId
  if (!runId || message.id === streamingMessageId.value) return
  const state = processOf(runId, message.id)
  if (state.loaded || state.loading) return
  const epoch = messageEpoch
  const current = () => active && epoch === messageEpoch && state === processes.value[runId]
  const read = (after: number, through?: number) => fetchAgentProcess(message.agentId, message.conversationId, runId, after, through)
  state.loading = true
  state.error = false
  try {
    await catchUp(state, read, current)
  } catch (cause) {
    if (!current()) return
    if (denied(cause)) return accessLost()
    if (responseStatus(cause) === 400) { state.rows.clear(); state.after = 0 }
    state.error = true
  } finally {
    state.loading = false
    if (current()) measureReadingPosition()
  }
}

/** 历史旧版活动，或用户单独点开的正式监测结果。 */
async function loadProcess(message: AgentConversationMessage) {
  const runId = message.runId
  const epoch = messageEpoch
  if (!runId || processEvents.value[runId] || processLoading.value[runId]) return
  processLoading.value = { ...processLoading.value, [runId]: true }
  try {
    const detail = await fetchAgentRun(agentId.value, runId)
    if (active && epoch === messageEpoch && detail.run.id === runId) {
      processEvents.value[runId] = message.process
        ? detail.events.filter(event => event.kind === 'BUSINESS_MONITOR_RESULT') : detail.events
      processKeys.value[runId] = detail.aiKey
    }
  } catch (cause) {
    if (active && epoch === messageEpoch && denied(cause)) accessLost()
  } finally { processLoading.value[runId] = false }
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
  if (!force && !followLatest.value) {
    newProgress.value = true
    return
  }
  await nextTick()
  const box = scrollBox.value
  if (!box) return
  if (force || followLatest.value) {
    box.scrollTop = box.scrollHeight
    followLatest.value = true
    newProgress.value = false
  }
}
function followScroll() {
  const box = scrollBox.value
  if (!box) return
  followLatest.value = box.scrollHeight - box.scrollTop - box.clientHeight < 48
  if (followLatest.value) newProgress.value = false
}
function measureReadingPosition() {
  // 展开较早步骤会改变内容高度，浏览器不一定触发 scroll。
  void nextTick(followScroll)
}

onMounted(() => { void loadOptions(); void loadConversations().then(() => { initialized = true }) })
onActivated(() => {
  active = true
  if (initialized) {
    void loadConversations(true)
    if (conversationId.value) void loadConversation(false)
  }
})
onDeactivated(() => { active = false; messageEpoch++; conversationEpoch++; cleanupTurn(); clearConversation() })
onUnmounted(() => { active = false; cleanupTurn() })
</script>

<template>
  <div ref="chatRoot" class="agent-chat page-card" :class="{ compact }" @keydown.esc="drawerOpen = false">
    <button v-if="compact && drawerOpen" class="drawer-backdrop" type="button" aria-label="关闭会话列表" @click="drawerOpen = false"></button>
    <aside class="chat-side" :class="{ 'is-collapsed': sideCollapsed }" aria-label="会话列表">
      <template v-if="!sideCollapsed">
        <div class="side-head">
          <span class="agent-avatar">{{ agentName.slice(0, 1).toUpperCase() }}</span>
          <span class="side-name" :title="agentName">{{ agentName }}</span>
          <span class="enable-dot" :class="{ 'is-on': agent?.enabled }" :title="agent?.enabled ? '已启用' : '已停用'"></span>
          <button v-if="compact" type="button" class="chat-icon-btn" aria-label="收起会话列表" @click="drawerOpen = false"><el-icon><Close /></el-icon></button>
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

    <section class="chat-main" :inert="compact && drawerOpen">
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
      <div v-if="convError || convCreateError || sharedQueue" class="chat-notices">
        <p v-if="convError" class="chat-notice">会话列表读取失败：{{ convError }}</p>
        <p v-if="convCreateError" class="chat-notice">新建会话失败：{{ convCreateError }}</p>
        <p v-if="sharedQueue" class="chat-hint" role="status">该数字员工对全员开放，所有人共用它的执行名额，同时进行的对话多了需要排队</p>
      </div>

      <template v-if="conversationId">
        <div ref="scrollBox" class="chat-scroll" @scroll.passive="followScroll">
          <div class="chat-thread">
            <p v-if="messageError" class="chat-notice">{{ messageError }}</p>
            <p v-if="loadingMessages && !messages.length" class="chat-hint">正在读取消息…</p>
            <div v-if="hasMore" class="earlier">
              <button type="button" class="chat-text-btn" :disabled="loadingEarlier" @click="loadConversation(true)">{{ loadingEarlier ? '正在读取…' : '加载更早消息' }}</button>
            </div>
            <AgentChatMessages
              :agent-id="agentId" :messages="messages" :agent-name="agentName"
              :streaming-message-id="streamingMessageId" :stream-text="streamText"
              :stream-thinking="streamThinking" :stream-thinking-duration-ms="streamThinkingDurationMs"
              :stream-status="streamStatus"
              :activities="activities" :events="processEvents" :events-loading="processLoading" :ai-keys="processKeys"
              :processes="processes" :elapsed-text="elapsedText" @load-steps="loadSteps" @inspect="measureReadingPosition"
              :reports="reports" :report-loading="reportLoading" :report-errors="reportErrors" :business-lines="businessLines"
              :can-operate="canOperate" :cancelling-run-ids="cancellingRunIds"
              @retry="retryMessage" @edit="editUserMessage" @cancel-queued="cancelQueuedMessage"
              @export-message="exportMessage" @load-process="loadProcess" @download-deliverable="downloadDeliverable"
            />
            <p v-if="submitting" class="pending-send" role="status">{{ submitting }} <small>发送中…</small></p>
            <div v-if="streamingMessageId && !hasProgress" class="working-row" role="status">
              <el-icon class="chat-spin"><Loading /></el-icon>
              <span>{{ streamStatus === 'CANCELLING' ? '正在停止' : streamText ? '工作中' : '正在组织回复' }}</span>
              <span class="working-time">{{ elapsedText }}</span>
            </div>
          </div>
        </div>

        <div class="chat-composer">
          <p v-if="recovering" class="chat-hint" role="status">实时连接中断，正在补查本轮进展…</p>
          <p v-if="turnError" class="chat-notice turn-notice">{{ turnError }}</p>
          <button v-if="newProgress" type="button" class="chat-text-btn is-accent" @click="scrollToEnd(true)">有新进展 <el-icon><ArrowDown /></el-icon></button>
          <div v-if="streamingMessageId && (!hasProgress || queuedMessages.length)" class="processing-pill">
            <el-icon class="chat-spin"><Loading /></el-icon>
            <span v-if="hasProgress">{{ queuedMessages.length }} 条消息排队中</span>
            <span v-else>处理中{{ latestActivity ? ` · ${latestActivity}` : '' }}{{ queuedMessages.length ? ` · 另有 ${queuedMessages.length} 条排队中` : '' }}</span>
          </div>
          <div class="composer-box">
            <div v-if="editingHint" class="editing-banner">
              <span>正在编辑后重发（将作为新消息发送，不修改原消息）</span>
              <button type="button" class="chat-icon-btn editing-close" title="清空内容" aria-label="清空内容" @click="clearEditDraft"><el-icon><Close /></el-icon></button>
            </div>
            <textarea
              ref="composerInput" v-model="draft" class="composer-input" rows="1" maxlength="12000"
              :disabled="!canOperate"
              :placeholder="!canOperate ? '当前账号仅可查看会话' : steering ? '补充要求或调整当前任务…' : streamingMessageId ? '回复中，可继续输入并按 Enter 排队发送…' : '输入消息…'"
              aria-label="消息内容" @input="resizeComposer" @keydown="onKeydown"
            />
            <div class="composer-bar">
              <span class="composer-hint">{{ !canOperate ? '当前账号无发送权限' : steering ? 'Enter 补充到当前任务 · Shift+Enter 换行' : streamingMessageId ? '回复中 · Enter 排队发送 · Shift+Enter 换行' : 'Enter 发送 · Shift+Enter 换行' }}</span>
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
                :title="sendTitle"
                :aria-label="sendTitle"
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

.chat-scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; }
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
.agent-chat.compact { position: relative; }
.drawer-backdrop { position: absolute; inset: 0; background: rgb(15 23 42 / 20%); border: 0; z-index: 2; }
.compact .chat-side { position: absolute; inset: 0 auto 0 0; max-width: 90%; z-index: 3; }
.compact .chat-side.is-collapsed, .compact .topbar-time { display: none; }
.compact .chat-topbar { padding-inline: 12px; }
.compact .chat-thread { padding: 16px 14px 8px; }
.compact .chat-composer { padding: 0 10px 10px; }
.compact .composer-box { padding: 10px 12px; }
.compact .model-chip, .compact .model-trigger { max-width: 52%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>

<style scoped>
.pending-send { margin: 8px 0 8px auto; width: fit-content; max-width: 85%; white-space: pre-wrap; overflow-wrap: anywhere; padding: 10px 14px; background: var(--chat-panel-bg); border-radius: 12px; }
.pending-send small { color: var(--chat-text-2); }
</style>
