<script setup lang="ts">
import { computed, h, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  confirmDeploymentHealth, fetchReleaseBoard, fetchTestDeployments, submitTestBatch, submitTestDeployment,
} from '@/api/test-deployment'
import type { TestDeployment, TestReleaseBoard } from '@/types/test-deployment'
import IntakeReleaseSelection from './IntakeReleaseSelection.vue'
import IntakeTestTaskReceipt from './IntakeTestTaskReceipt.vue'
import {
  deploymentError, deploymentStatus, isDeploying, publicDefaults, republishRequest,
  testTargetLabel, type ReleaseSelection,
} from './testDeploymentTarget'

const props = defineProps<{ intakeId: number; canPublish?: boolean; environmentCode?: string }>()
const board = ref<TestReleaseBoard | null>(null)
const history = ref<TestDeployment[]>([])
const page = ref(1)
const selection = ref<ReleaseSelection | null>(null)
const editing = ref(false)
const busy = ref(false)
const error = ref('')
const loading = ref(false)
let generation = 0
let read = 0
let timer: ReturnType<typeof setTimeout> | undefined

const activeNames = computed(() => new Set([...history.value, ...(board.value?.systems.map(row => row.deployment) ?? [])]
  .filter(record => isDeploying(record.status) || record.status === 'UNKNOWN')
  .map(record => record.plan.binding.systemName)))
const conflict = computed(() => selection.value?.systems.find(name => activeNames.value.has(name)))

function tone(status: string) {
  if (status === 'READY' || status === 'SUCCESS') return 'success'
  if (['FAILED', 'VERSION_MISMATCH', 'ABORTED'].includes(status)) return 'danger'
  if (['UNKNOWN', 'HEALTH', 'SUPERSEDED'].includes(status)) return 'warning'
  return 'info'
}
function short(value: string | null) { return value?.slice(0, 10) || '待核对' }
function time(value?: string | null) { return value?.replace('T', ' ').slice(0, 19) ?? '' }
function source(record: TestDeployment) {
  return record.plan.choice?.sourceBranch ?? record.plan.sources.find(item => item.intakeId === record.intakeId)?.branch ?? record.plan.branch
}
function publicText(record: TestDeployment, includeActual = true) {
  const choice = record.plan.choice
  return Object.entries(choice?.publicBranches ?? publicDefaults(record.plan.binding))
    .map(([key, branch]) => {
      const sha = choice?.publicShas[key]
      const actual = record.plan.actualPublicShas?.[key]
      const mismatch = includeActual && sha && record.plan.actualPublicShas && actual !== sha
      return `${key} = ${branch}${sha ? ' @ ' + short(sha) : ''}${mismatch ? '（实际 ' + short(actual || null) + '）' : ''}`
    }).join(' · ')
}
function retryReason(record: TestDeployment) {
  return ['ABORTED', 'FAILED', 'VERSION_MISMATCH'].includes(record.status)
}
async function reload() {
  const reading = ++read
  clearTimeout(timer)
  loading.value = true
  error.value = ''
  try {
    const [snapshot, recent] = await Promise.all([fetchReleaseBoard(props.intakeId), fetchTestDeployments(props.intakeId, page.value)])
    if (reading !== read) return
    board.value = snapshot
    history.value = recent
    if (snapshot.systems.some(row => isDeploying(row.deployment.status)) || recent.some(row => isDeploying(row.status))) {
      timer = setTimeout(reload, 5000)
    }
  } catch (e) {
    if (reading === read) {
      board.value = null
      error.value = deploymentError(e, '读取测试发布失败')
    }
  } finally {
    if (reading === read) loading.value = false
  }
}

function showPage(value: number) {
  page.value = value
  void reload()
}

async function publish(record?: TestDeployment, original = false) {
  const id = props.intakeId
  const version = generation
  const selected = selection.value
  if (!props.canPublish || busy.value || (!record && (!selected?.requests.length || conflict.value))) return
  const title = record ? (original ? '按原提交重试' : '单独补发最新修复') : '登记测试发布'
  const lines = record ? [
    testTargetLabel(record.plan.binding),
    original ? '使用原版本快照 ' + record.plan.expectedSha : '重新读取 ' + source(record) + ' 及合测来源的最新提交',
    !original && record.plan.choice?.mergeBranch ? '合入 ' + record.plan.choice.mergeBranch : '',
    original ? publicText(record, false) : Object.entries(record.plan.choice?.publicBranches ?? publicDefaults(record.plan.binding))
      .map(([key, branch]) => key + ' = ' + branch).join(' · '),
  ] : selected!.summaries
  busy.value = true
  try {
    await ElMessageBox.confirm(h('div', { style: 'overflow-wrap:anywhere' }, [
      ...lines.filter(Boolean).map(line => h('p', { style: 'margin:0 0 8px' }, line)),
      h('p', '请核对脚本及 SQL 等已执行的步骤。补发不重复建单，也不修改提测工时。'),
    ]), title, { type: 'warning', confirmButtonText: '确认发布', cancelButtonText: '取消' })
    if (generation !== version || !props.canPublish) return
    if (record) await submitTestDeployment(id, republishRequest(record, original))
    else await submitTestBatch(id, selected!.requests)
    if (generation !== version) return
    ElMessage.success('已登记测试发布')
    editing.value = false
    page.value = 1
    await reload()
  } catch (e) {
    if (generation === version && e !== 'cancel' && e !== 'close') {
      await reload()
      if (generation === version) error.value = deploymentError(e, '发布结果待核实，请刷新记录')
    }
  } finally {
    if (generation === version) busy.value = false
  }
}

async function health(record: TestDeployment) {
  if (!props.canPublish || busy.value) return
  const version = generation
  busy.value = true
  try {
    const { value } = await ElMessageBox.prompt(
      `已核实 ${testTargetLabel(record.plan.binding)} 构建 #${record.buildNumber}（${short(record.actualSha)}）的应用健康。请填写检查项与结果。`,
      '登记健康检查通过', { inputType: 'textarea', inputPlaceholder: '例如，已核对服务版本，健康接口返回正常',
        confirmButtonText: '确认通过', cancelButtonText: '取消',
        inputValidator: text => !!text?.trim() && text.trim().length <= 1000 || '请填写 1 到 1000 字的核实依据' })
    if (generation !== version || !props.canPublish) return
    await confirmDeploymentHealth(props.intakeId, record.id, value.trim())
    if (generation !== version) return
    ElMessage.success('已登记健康检查')
    await reload()
  } catch (e) {
    if (generation === version && e !== 'cancel' && e !== 'close') error.value = deploymentError(e, '登记健康检查失败')
  } finally {
    if (generation === version) busy.value = false
  }
}

watch(() => props.intakeId, () => {
  generation++
  editing.value = false
  selection.value = null
  board.value = null
  history.value = []
  page.value = 1
  busy.value = false
  void reload()
}, { immediate: true })
onBeforeUnmount(() => { generation++; read++; clearTimeout(timer) })
</script>

<template>
  <section class="release-panel" aria-label="测试发布">
    <header class="release-header">
      <strong>测试发布</strong>
      <template v-if="board">
        <el-tag size="small" :type="tone(board.status)" effect="light">
          {{ board.status === 'FAILED' ? '发布需处理' : deploymentStatus(board.status) }}
        </el-tag>
        <span v-if="board.systems.length" class="muted">{{ board.readyCount }} / {{ board.systems.length }} 个系统已就绪</span>
      </template>
      <div class="actions">
        <el-button link type="primary" :disabled="loading || busy" @click="reload">刷新</el-button>
        <el-button v-if="canPublish" type="primary" plain size="small" :disabled="busy"
          @click="editing = !editing; selection = null">{{ editing ? '收起清单' : '选择系统发布' }}</el-button>
      </div>
    </header>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <IntakeTestTaskReceipt v-if="canPublish" :intake-id="intakeId" :can-resolve="canPublish" detail />
    <div v-if="canPublish && editing" class="new-release">
      <IntakeReleaseSelection :intake-id="intakeId" :environment-code="environmentCode" :disabled="busy" @change="selection = $event" />
      <span v-if="conflict" class="muted">{{ conflict }} 正在发布或待核实，请取消勾选后再提交其他系统。</span>
      <el-button type="primary" :loading="busy" :disabled="!selection?.requests.length || !!conflict" @click="publish()">
        发布所选系统
      </el-button>
    </div>

    <article v-for="row in board?.systems" :key="row.deployment.id" class="system">
      <div class="system-header">
        <strong>{{ row.item.systemName }}</strong>
        <el-tag size="small" :type="tone(row.status)">{{ row.status === 'READY' ? '已就绪' : deploymentStatus(row.status) }}</el-tag>
        <span>{{ row.deployment.plan.binding.environmentCode }} · {{ row.deployment.plan.binding.serverAddress || row.deployment.plan.binding.deployTarget }}</span>
        <span class="muted" :title="row.item.batchId">批次 {{ row.item.batchId.slice(0, 8) }}</span>
        <el-link v-if="row.deployment.buildUrl" :href="row.deployment.buildUrl" target="_blank" rel="noopener" type="primary">
          {{ row.deployment.plan.binding.jobName }} {{ row.deployment.buildNumber ? '#' + row.deployment.buildNumber : '队列' }} ↗
        </el-link>
      </div>
      <div class="versions">
        <span>{{ row.deployment.plan.choice?.retryOriginal ? '原版快照' : '构建分支' }} <code>{{ row.deployment.plan.branch }}</code></span>
        <span :title="row.deployment.plan.expectedSha || ''">预期 <code>{{ short(row.deployment.plan.expectedSha) }}</code></span>
        <span :title="row.deployment.actualSha || ''">实际 <code>{{ short(row.deployment.actualSha) }}</code></span>
      </div>
      <div v-if="publicText(row.deployment)" class="muted">{{ publicText(row.deployment) }}</div>
      <div class="reason">{{ row.reason }}
        <span v-if="row.item.healthBy" class="muted"> · {{ row.item.healthBy }} {{ time(row.item.healthAt) }}</span>
      </div>
      <div v-if="canPublish && !activeNames.has(row.item.systemName)" class="row-actions">
        <el-button v-if="row.status === 'HEALTH'" :disabled="busy" link type="primary" @click="health(row.deployment)">登记健康检查</el-button>
        <el-button v-if="row.canRetryOriginal" :disabled="busy" link type="primary" @click="publish(row.deployment, true)">原版重试</el-button>
        <el-button :disabled="busy" link type="primary" @click="publish(row.deployment)">补发最新修复</el-button>
        <span v-if="!row.canRetryOriginal && retryReason(row.deployment)" class="muted">未锁定完整的业务或 public 提交，无法原版重试。</span>
      </div>
    </article>
    <details v-if="history.length || page > 1" class="history">
      <summary>发布历史 · 第 {{ page }} 页</summary>
      <div v-if="!history.length" class="muted">已到历史记录末尾</div>
      <div v-for="record in history" :key="record.id" class="history-row">
        <div class="system-header">
          <span>{{ time(record.createdAt) }} · {{ record.requestedBy }}</span>
          <b>{{ testTargetLabel(record.plan.binding) }}</b>
          <el-tag :type="tone(record.status)" size="small">{{ deploymentStatus(record.status) }}</el-tag>
          <el-link v-if="record.buildUrl" :href="record.buildUrl" target="_blank" rel="noopener" type="primary">
            {{ record.buildNumber ? '#' + record.buildNumber : 'Jenkins 队列' }} ↗
          </el-link>
          <el-button v-if="canPublish && !activeNames.has(record.plan.binding.systemName)" :disabled="busy" link type="primary"
            @click="publish(record)">按此目标补发最新修复</el-button>
        </div>
        <div>{{ record.plan.choice?.retryOriginal ? '原版重试' : '来源' }} · {{ record.plan.sources.map(s => s.name + ' (' + s.branch + ')').join('、') }} → {{ record.plan.branch }}</div>
        <div v-if="record.item" class="muted">
          轮次 {{ record.item.cycleId.slice(0, 8) }} · 批次 {{ record.item.batchId.slice(0, 8) }} · 记录 {{ record.id.slice(0, 8) }}
          <span v-if="record.plan.previousId"> · 原记录 {{ record.plan.previousId.slice(0, 8) }}</span>
        </div>
        <div class="muted">预期 {{ record.plan.expectedSha || '待核对' }} · 实际 {{ record.actualSha || '待核对' }}</div>
        <div v-if="publicText(record)" class="muted">{{ publicText(record) }}</div>
        <div v-if="record.item?.healthBy">健康核验 · {{ record.item.healthBy }} {{ time(record.item.healthAt) }} · {{ record.item.healthNote }}</div>
        <div>{{ record.message }}</div>
      </div>
      <div v-if="page > 1 || history.length === 20" class="row-actions">
        <el-button size="small" :disabled="page <= 1 || loading" @click="showPage(page - 1)">上一页</el-button>
        <el-button size="small" :disabled="history.length < 20 || loading" @click="showPage(page + 1)">下一页</el-button>
      </div>
    </details>
  </section>
</template>

<style scoped>
.release-panel { margin: 8px 0 14px; min-width: 0; line-height: 1.6; color: var(--el-text-color-regular); font-size: 13px; overflow-wrap: anywhere; }
.release-header, .system-header, .versions, .row-actions, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 12px; }
.release-header strong, .system-header strong { font-size: 14px; color: var(--el-text-color-primary); }
.actions { margin-left: auto; }
.actions .el-button, .row-actions .el-button { margin-left: 0; }
.muted, .versions, .history-row { font-size: 12px; color: var(--el-text-color-secondary); }
.system, .new-release { padding: 12px 14px; border: 1px solid var(--el-border-color-lighter); border-radius: 8px; margin: 9px 0; background: var(--el-bg-color); }
.new-release .muted { display: block; margin-bottom: 8px; color: var(--el-color-warning-dark-2); }
.versions, .reason, .row-actions { margin-top: 6px; }
code { color: var(--el-text-color-regular); }
.history { margin-top: 12px; }
.history summary { color: var(--el-color-primary); cursor: pointer; }
.history-row { padding: 10px 0; border-bottom: 1px solid var(--el-border-color-lighter); color: var(--el-text-color-regular); }
</style>
