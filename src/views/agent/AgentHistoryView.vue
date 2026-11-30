<script setup lang="ts">
import { computed, inject, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import type { AgentDefinition, AgentOptions, AgentRun, AgentRunDetail, AgentTask } from '@/types/agent'
import { fetchAgentDutyTask, fetchAgentOptions, fetchAgentRun, fetchAgentRuns, runAgentTask } from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import AgentRunPanel from './AgentRunPanel.vue'
import AgentTaskDialog from './AgentTaskDialog.vue'
import { agentReportOverview, selectReportRun } from './agentReportPresentation'
import { artifactLabels, errorText, localTime, requestKey, statusLabels, statusTone } from './agentPresentation'

/** 历史子页：原「任务成果」全屏弹框内容迁入；运行列表同时覆盖任务轮次与对话轮次。 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const agent = inject<Ref<AgentDefinition | null>>('workspaceAgent', ref(null))
const options = ref<AgentOptions>({ providers: [], scopes: [], positions: [] })
/** 职责执行任务：数字员工唯一的常设执行配置，「开始新一轮」与「执行设置」都作用于它。 */
const dutyTask = ref<AgentTask | null>(null)
const dutyError = ref('')
const settingsOpen = ref(false)
const dutyText = ref<HTMLElement | null>(null)
const dutyClamped = ref(false)
const dutyExpanded = ref(false)
const runs = ref<AgentRun[]>([])
const runPage = ref(1)
const runTotal = ref(0)
const detail = ref<AgentRunDetail | null>(null)
const selectedRunId = ref('')
const pageError = ref('')
const runsLoading = ref(false)
const detailLoading = ref(false)
const detailError = ref('')
const historyOpen = ref(false)
const operating = ref(false)
const canOperate = computed(() => auth.hasPermission('agent:task:operate'))
const historyRows = computed(() => runs.value.map(run => ({
  ...run,
  excerpt: (run.errorMessage || agentReportOverview(run.resultText || '').summary.replace(/^#+\s*/gm, '').trim() || '等待执行结果').slice(0, 180),
})))
const needsCompletionTargets = computed(() => dutyTask.value?.specification.expectedArtifacts.some(kind => ['DEPLOYMENT', 'VERIFICATION'].includes(kind)) ?? false)
let active = true
let initialized = false
let runEpoch = 0
let detailEpoch = 0
let startKey = requestKey()

async function loadRuns(quiet = false) {
  const agentId = String(route.params.agentId || '')
  if (!agentId) return
  const epoch = ++runEpoch
  if (!quiet) runsLoading.value = true
  try {
    // 常设配置读取失败不影响历史运行展示，只收起依赖它的两个操作。
    const [duty, result] = await Promise.all([
      fetchAgentDutyTask(agentId).then(task => ({ task, error: '' }), (cause: unknown) => ({ task: null, error: errorText(cause) })),
      fetchAgentRuns(agentId, runPage.value),
    ])
    if (epoch !== runEpoch || !active) return
    dutyTask.value = duty.task
    dutyError.value = duty.error
    runs.value = result.items
    runTotal.value = result.total
    pageError.value = ''
    if (!selectedRunId.value) selectedRunId.value = selectReportRun(result.items, String(route.query.runId || ''))
    if (selectedRunId.value) await loadRunDetail(selectedRunId.value)
    await measureDuty()
  } catch (cause) { if (epoch === runEpoch) pageError.value = errorText(cause) }
  finally { if (epoch === runEpoch) runsLoading.value = false }
}
async function loadRunDetail(id: string) {
  // 历史运行可能来自需求开发、问题修复等其他任务，详情按运行自身的任务标识读取。
  const taskId = runs.value.find(item => item.id === id)?.taskId ?? detail.value?.run.taskId
  if (!taskId) return
  const epoch = ++detailEpoch
  if (selectedRunId.value !== id) detail.value = null
  selectedRunId.value = id
  detailError.value = ''
  detailLoading.value = !detail.value
  try {
    const result = await fetchAgentRun(taskId, id)
    if (epoch === detailEpoch && selectedRunId.value === id && active) detail.value = result
  } catch (cause) {
    if (epoch === detailEpoch && selectedRunId.value === id && active) {
      detail.value = null
      detailError.value = errorText(cause)
    }
  } finally { if (epoch === detailEpoch) detailLoading.value = false }
}
/** 职责超过两行被截断时才显示展开入口；展开状态下不重新测量，保证可以收起。 */
async function measureDuty() {
  if (dutyExpanded.value) return
  await nextTick()
  dutyClamped.value = !!dutyText.value && dutyText.value.scrollHeight > dutyText.value.clientHeight + 1
}
function changeRunPage() {
  detailEpoch++
  selectedRunId.value = ''
  detail.value = null
  detailError.value = ''
  void loadRuns()
}
function openConversation(runId: string | null | undefined, conversationId: string | null | undefined) {
  if (!conversationId) return
  void router.push({ name: 'agent-conversations', params: { agentId: String(route.params.agentId || ''), conversationId } })
}
async function start() {
  if (!dutyTask.value) return
  operating.value = true
  try {
    const run = await runAgentTask(dutyTask.value, startKey)
    startKey = requestKey()
    await newRun(run)
    ElMessage.success('新一轮运行已排队')
  } catch (cause) { pageError.value = errorText(cause) }
  finally { operating.value = false }
}
async function newRun(run: AgentRun) {
  runPage.value = 1
  selectedRunId.value = run.id
  detail.value = null
  await loadRuns()
}
function settingsSaved(task: AgentTask) { dutyTask.value = task }
async function initialize() {
  const [optionsResult] = await Promise.all([fetchAgentOptions(), loadRuns()])
  options.value = optionsResult
  initialized = true
}
onMounted(async () => {
  window.addEventListener('resize', measureDuty)
  try { await initialize() } catch (cause) { pageError.value = errorText(cause) }
})
onActivated(() => { active = true; if (initialized) void loadRuns(true) })
onDeactivated(() => { active = false; runEpoch++; detailEpoch++ })
onUnmounted(() => { active = false; runEpoch++; detailEpoch++; window.removeEventListener('resize', measureDuty) })
</script>

<template>
  <div class="agent-history">
    <h3 v-if="dutyTask" class="task-objective">{{ dutyTask.specification.objective || '按员工职责执行' }}</h3>
    <div v-if="agent" class="duty-brief">
      <span class="duty-label">职责</span>
      <p ref="dutyText" class="duty-text" :class="{ 'is-expanded': dutyExpanded }">{{ agent.configuration.instructions }}</p>
      <el-button v-if="dutyClamped" class="duty-toggle" link type="primary" :aria-expanded="dutyExpanded" @click="dutyExpanded = !dutyExpanded">{{ dutyExpanded ? '收起' : '展开' }}</el-button>
    </div>
    <p v-if="dutyTask?.specification.acceptanceCriteria" class="description">验收：{{ dutyTask.specification.acceptanceCriteria }}</p>
    <p v-if="needsCompletionTargets" class="description">本次完成目标：{{ dutyTask?.specification.completionTargets?.length ? dutyTask.specification.completionTargets.map(scope => `${scope.businessLineCode} / ${scope.environmentCode === 'TEST' ? '测试' : '生产'}`).join('、') : '尚未明确，请在执行设置中选择' }}</p>
    <div class="history-toolbar">
      <div class="task-tags"><el-tag v-for="kind in dutyTask?.specification.expectedArtifacts ?? []" :key="kind" effect="plain">{{ artifactLabels[kind] }}</el-tag><el-tag v-if="dutyTask?.specification.analysisScope === 'INCREMENTAL'" type="warning" effect="plain">增量分析</el-tag></div>
      <el-button class="history-toggle" :aria-expanded="historyOpen" @click="historyOpen = !historyOpen">{{ historyOpen ? '收起历史运行' : '查看历史运行' }}</el-button>
      <el-button @click="loadRuns(false)">刷新</el-button>
      <el-button v-if="canOperate && dutyTask" @click="settingsOpen = true">执行设置</el-button>
      <el-button v-if="canOperate && dutyTask" type="primary" :loading="operating" @click="start">开始新一轮</el-button>
    </div>
    <el-alert v-if="pageError" :title="pageError" type="error" :closable="false" class="feedback" />
    <el-alert v-if="dutyError" :title="`执行设置读取失败：${dutyError}`" type="error" :closable="false" class="feedback" />
    <div class="run-workspace">
      <aside class="run-history" :class="{ 'history-open': historyOpen }" aria-label="历史运行" v-loading="runsLoading">
        <div class="history-heading"><strong>历史运行</strong><span>{{ runTotal }} 轮</span></div>
        <div class="history-list">
          <button v-for="row in historyRows" :key="row.id" type="button" class="history-item" :class="{ 'is-selected': selectedRunId === row.id }" :aria-current="selectedRunId === row.id ? 'true' : undefined" @click="loadRunDetail(row.id)">
            <span class="history-item-top">
              <time>{{ localTime(row.createdAt) }}</time>
              <span class="history-item-tags">
                <el-tag size="small" :type="row.interaction === 'CHAT' ? 'primary' : 'info'" effect="plain">{{ row.interaction === 'CHAT' ? '对话' : '任务' }}</el-tag>
                <el-tag size="small" :type="statusTone(row.status)">{{ statusLabels[row.status] || row.status }}</el-tag>
              </span>
            </span>
            <span class="history-excerpt">{{ row.excerpt }}</span>
            <span class="history-item-meta">
              {{ row.stepCount }} 次行动 · {{ Math.floor(row.elapsedMillis / 1000) }} 秒
              <el-button v-if="row.interaction === 'CHAT' && row.conversationId" link type="primary" size="small" @click.stop="openConversation(row.id, row.conversationId)">回到会话</el-button>
            </span>
          </button>
        </div>
        <el-empty v-if="!runsLoading && !runs.length" description="暂无运行记录" :image-size="48" />
        <div class="history-pagination"><span>第 {{ runPage }} 页</span><el-pagination v-model:current-page="runPage" :total="runTotal" :page-size="5" layout="prev, next" @current-change="changeRunPage" /></div>
      </aside>
      <main class="run-reading" v-loading="detailLoading" aria-label="所选运行成果">
        <el-alert v-if="detailError" :title="detailError" type="error" :closable="false" show-icon><el-button link @click="loadRunDetail(selectedRunId)">重新加载报告</el-button></el-alert>
        <AgentRunPanel v-if="detail" :key="detail.run.id" :detail="detail" :business-lines="options.scopes" :duty-objective="dutyTask?.specification.objective || ''" @refresh="loadRuns(true)" @new-run="newRun" />
        <el-empty v-else-if="!detailLoading && !detailError && !runsLoading" :description="runs.length ? '选择一轮运行查看成果' : '运行后将在这里展示结论与报告'" :image-size="64" />
      </main>
    </div>
    <AgentTaskDialog v-model="settingsOpen" :agent="agent" :options="options" :task="dutyTask" @saved="settingsSaved" />
  </div>
</template>

<style scoped>
.agent-history { display: grid; gap: 0; }
h3 { margin: 0; }
.description { color: #6b7280; margin: 10px 0; line-height: 1.6; white-space: pre-wrap; }
.task-objective { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.7; }
.duty-brief { display: flex; align-items: flex-start; gap: 10px; margin-top: 8px; }
.duty-label { flex: none; margin-top: 1px; padding: 0 6px; border: 1px solid #d8e0e5; border-radius: 4px; font-size: 12px; line-height: 18px; color: #637582; }
.duty-text { flex: 1; min-width: 0; margin: 0; color: #6b7280; font-size: 13px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.duty-text.is-expanded { display: block; }
.duty-toggle { flex: none; }
.task-tags { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-right: auto; }
.history-toolbar { display: flex; justify-content: flex-end; gap: 8px; margin: 16px 0; flex-wrap: wrap; }
.feedback { margin: 14px 0; }
.run-workspace { display: grid; grid-template-columns: 264px minmax(0, 1fr); gap: 26px; align-items: start; border-top: 1px solid #e4eaee; padding-top: 22px; }
.run-history { min-width: 0; background: #f6f8f9; border: 1px solid #e5ebef; border-radius: 12px; padding: 14px; }
.history-heading { display: flex; justify-content: space-between; align-items: center; font-size: 13px; color: #314b59; }
.history-heading > span { color: #637582; font-size: 12px; }
.history-list { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; gap: 9px; margin-top: 12px; }
.history-item { display: flex; flex-direction: column; gap: 9px; box-sizing: border-box; width: 100%; min-width: 0; max-width: 100%; overflow: hidden; overflow-wrap: anywhere; font: inherit; text-align: left; padding: 12px; border: 1px solid #e4eaee; border-radius: 8px; background: #fff; cursor: pointer; color: #344b5a; }
.history-item > span { box-sizing: border-box; width: 100%; min-width: 0; max-width: 100%; }
.history-item:hover { border-color: #90bbae; }
.history-item.is-selected { background: #edf6f2; border-color: #438c75; box-shadow: inset 3px 0 #438c75; }
.history-item:focus-visible { outline: 2px solid #267c65; outline-offset: 2px; }
.history-item-top { display: flex; align-items: flex-start; gap: 6px; justify-content: space-between; font-size: 12px; flex-wrap: wrap; }
.history-item-tags { display: flex; gap: 4px; flex-wrap: wrap; }
.history-excerpt { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 12px; line-height: 1.65; }
.history-item-meta { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11px; color: #637582; }
.history-item-meta .el-button { margin: 0; }
.history-pagination { display: flex; justify-content: space-between; align-items: center; margin-top: 12px; font-size: 12px; color: #637582; }
.history-pagination .el-pagination { margin: 0; }
.run-reading { min-width: 0; min-height: 260px; padding: 0 6px 20px 0; }
.history-toggle { display: none; }
@media (max-width: 1000px) { .run-workspace { grid-template-columns: minmax(0, 1fr); gap: 18px; } .run-history { display: none; } .run-history.history-open { display: block; } .history-toggle { display: inline-flex; margin-right: auto; } .history-list { grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); } }
</style>
