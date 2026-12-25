<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import type { IntakeAttachment } from '@/types/work-item'
import type { SkillSummary } from '@/types/skill'
import type { TestCaseResponse, TestOptionsResponse } from '@/types/test'
import type { TestExecutionProgress, TestRoundCase, TestRoundDetail, TestRoundResult } from '@/types/testRound'
import {
  addTestRoundCases,
  assignTestRoundCase,
  closeTestRound,
  deleteTestRoundEvidence,
  fetchTestRound,
  fetchTestRoundExecution,
  reportTestRoundDefect,
  setTestRoundAutoExecute,
  setTestRoundResult,
  startTestRoundAutoExecute,
  uploadTestRoundEvidence,
} from '@/api/testRound'
import { fetchTestCases, fetchTestOptions } from '@/api/test'
import { fetchSkills } from '@/api/skill'
import { downloadAttachment } from '@/api/intake'
import { CASE_TYPE_OPTIONS, PRIORITY_OPTIONS, saveBlob, testErrorText } from '@/views/test/caseLibrary'
import {
  EXECUTE_STATUS_LABELS,
  RESULT_LABELS,
  RESULT_OPTIONS,
  RESULT_SOURCE_LABELS,
  ROUND_STATUS_LABELS,
  ROUND_TYPE_LABELS,
  buildReportMarkdown,
  canReportDefect,
  canSetResult,
  executeProgressText,
  passRateText,
  reportSummaryText,
  resultTagType,
  validateEvidence,
} from './roundLogic'

/**
 * 测试轮次详情页（REQ-e28a2785，路由 /demands/test-rounds/:id）：这一轮的用例与结果、指派、截图证据、一键提缺陷、
 * 自动执行的开关与进度、关闭后的报告。员工在跑的时候每 5 秒看一次进度，到终态停。
 */
const route = useRoute()
const authStore = useAuthStore()
const roundId = computed(() => Number(route.params.id))

const canOperate = computed(() => authStore.hasPermission('test:round:operate'))
const canClose = computed(() => authStore.hasPermission('test:round:close'))
const canAutoExecute = computed(() => authStore.hasPermission('test:auto-execute') && authStore.hasPermission('agent:task:operate'))
const canReadSkills = computed(() => authStore.hasPermission('skill:view'))
const canReadTickets = computed(() => authStore.hasPermission('demand:ticket:view'))

const loading = ref(false)
const detail = ref<TestRoundDetail | null>(null)
const options = ref<TestOptionsResponse>({ businessLines: [], users: [] })
const progress = ref<TestExecutionProgress | null>(null)
const skills = ref<SkillSummary[]>([])
const isOpen = computed(() => detail.value?.status === 'OPEN')
const running = computed(() => detail.value?.executeStatus === 'RUNNING')
const enabledSkills = computed(() => skills.value.filter((skill) => skill.status === 'ENABLED'))

const displayName = (name: string | null | undefined) => (name ? options.value.users.find((user) => user.userName === name)?.displayName || name : '—')
const priorityLabel = (priority: string) => PRIORITY_OPTIONS.find((item) => item.value === priority)?.label ?? priority
const caseTypeLabel = (caseType: string) => CASE_TYPE_OPTIONS.find((item) => item.value === caseType)?.label ?? caseType

async function load() {
  loading.value = true
  try {
    const [item, execution] = await Promise.all([fetchTestRound(roundId.value), fetchTestRoundExecution(roundId.value).catch(() => null)])
    detail.value = item
    progress.value = execution
    if (execution && execution.agents.length === 1 && !execution.agentId && !agentId.value) {
      agentId.value = execution.agents[0].id
    }
    if (execution?.agentId) agentId.value = execution.agentId
    syncPolling()
  } catch (error) {
    ElMessage.error(testErrorText(error, '读取轮次失败'))
  } finally {
    loading.value = false
  }
}

async function loadOptions() {
  try {
    const [optionData, skillPage] = await Promise.all([
      fetchTestOptions(),
      canReadSkills.value ? fetchSkills({ pageSize: 500 }) : Promise.resolve(null),
    ])
    options.value = optionData
    skills.value = skillPage?.items ?? []
  } catch {
    // 下拉选项读不到不影响看轮次
  }
}

// ---- 进度轮询 ----

let timer: ReturnType<typeof setTimeout> | null = null

function stopPolling() {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
}

/** 员工还在跑就 5 秒后再看一次；到终态停。 */
function syncPolling() {
  stopPolling()
  if (running.value) timer = setTimeout(pollProgress, 5000)
}

async function pollProgress() {
  timer = null
  try {
    const execution = await fetchTestRoundExecution(roundId.value)
    progress.value = execution
    await load()
  } catch {
    stopPolling()
  }
}

// ---- 通用 ----

async function run(action: () => Promise<unknown>, success: string, failure: string) {
  try {
    await action()
    if (success) ElMessage.success(success)
    await load()
  } catch (error) {
    ElMessage.error(testErrorText(error, failure))
  }
}

// ---- 记结果、指派 ----

const resultVisible = ref(false)
const resultRow = ref<TestRoundCase | null>(null)
const resultForm = ref<{ result: TestRoundResult; remark: string }>({ result: 'PASS', remark: '' })

function openResult(row: TestRoundCase) {
  resultRow.value = row
  resultForm.value = { result: row.result && row.result !== 'PENDING' ? (row.result as TestRoundResult) : 'PASS', remark: row.remark ?? '' }
  resultVisible.value = true
}

async function saveResult() {
  if (!resultRow.value) return
  const row = resultRow.value
  resultVisible.value = false
  await run(
    () => setTestRoundResult(roundId.value, row.id, { result: resultForm.value.result, remark: resultForm.value.remark.trim() || null, expectedVersion: row.version }),
    '已记录结果',
    '记录失败',
  )
}

async function assign(row: TestRoundCase, assigneeUserName: string | null) {
  await run(() => assignTestRoundCase(roundId.value, row.id, { assigneeUserName, expectedVersion: row.version }), '', '指派失败')
}

// ---- 截图证据 ----

/** 附件要带登录态才能读，展开某一行时才把这一行的截图取成临时地址。 */
const evidenceUrls = ref<Record<number, string>>({})

async function loadEvidenceUrls(row: TestRoundCase) {
  for (const file of row.evidence) {
    if (evidenceUrls.value[file.id]) continue
    try {
      evidenceUrls.value[file.id] = URL.createObjectURL(await downloadAttachment(file.id))
    } catch {
      // 单张读不出来不影响其余的
    }
  }
}

async function uploadEvidence(row: TestRoundCase, event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  let existing = row.evidence.length
  for (const file of files) {
    const error = validateEvidence(file, existing)
    if (error) {
      ElMessage.warning(`${file.name}：${error}`)
      continue
    }
    existing += 1
    await run(() => uploadTestRoundEvidence(roundId.value, row.id, file), '', '上传截图失败')
  }
}

async function removeEvidence(row: TestRoundCase, file: IntakeAttachment) {
  await run(() => deleteTestRoundEvidence(roundId.value, row.id, file.id), '已删除', '删除失败')
}

// ---- 提缺陷 ----

async function reportDefect(row: TestRoundCase) {
  try {
    await ElMessageBox.confirm(`给「${row.caseTitle}」提一张测试缺陷工单？会指派给需求的研发负责人。`, '提缺陷', { type: 'warning' })
  } catch {
    return
  }
  try {
    const ticket = await reportTestRoundDefect(roundId.value, row.id)
    ElMessage.success(`已提出工单 ${ticket.ticketNo}`)
    await load()
  } catch (error) {
    ElMessage.error(testErrorText(error, '提缺陷失败'))
  }
}

// ---- 自动执行 ----

const agentId = ref('')
const skillIds = ref<number[]>([])

async function toggleAutoExecute(enabled: string | number | boolean) {
  if (!detail.value) return
  await run(
    () => setTestRoundAutoExecute(roundId.value, { enabled: Boolean(enabled), expectedVersion: detail.value!.version }),
    enabled ? '已打开自动执行：选一个数字员工后才能启动' : '已关闭自动执行',
    '操作失败',
  )
}

const canStart = computed(
  () => canAutoExecute.value && isOpen.value && !running.value && !!progress.value?.globallyEnabled && (progress.value?.pendingCount ?? 0) > 0,
)

async function startAutoExecute() {
  if (!agentId.value) {
    ElMessage.warning('先选一个数字员工')
    return
  }
  await run(() => startTestRoundAutoExecute(roundId.value, { agentId: agentId.value, skillIds: skillIds.value }), '已交给数字员工，结果会自动回写', '启动失败')
}

// ---- 加用例、关闭、报告 ----

const addVisible = ref(false)
const adding = ref(false)
const candidates = ref<TestCaseResponse[]>([])
const selectedCaseIds = ref<number[]>([])
const bringPrevious = ref(false)

async function openAdd() {
  if (!detail.value) return
  bringPrevious.value = false
  selectedCaseIds.value = []
  try {
    const page = await fetchTestCases({ businessLineCode: detail.value.businessLineCode ?? '', intakeId: detail.value.intakeId, pageSize: 500 })
    const present = new Set(detail.value.cases.map((row) => row.caseId))
    candidates.value = page.items.filter((item) => !present.has(item.id) && item.status !== 'DEPRECATED')
    addVisible.value = true
  } catch (error) {
    ElMessage.error(testErrorText(error, '读取需求用例失败'))
  }
}

async function submitAdd() {
  if (!selectedCaseIds.value.length && !bringPrevious.value) {
    ElMessage.warning('先勾选用例，或者勾选「带入上一轮没通过的用例」')
    return
  }
  adding.value = true
  try {
    const count = await addTestRoundCases(roundId.value, { caseIds: selectedCaseIds.value, bringPrevious: bringPrevious.value })
    addVisible.value = false
    ElMessage.success(`加进去 ${count} 条用例`)
    await load()
  } catch (error) {
    ElMessage.error(testErrorText(error, '加用例失败'))
  } finally {
    adding.value = false
  }
}

async function closeRound() {
  if (!detail.value) return
  const pending = detail.value.counts.pending
  try {
    await ElMessageBox.confirm(
      pending ? `还有 ${pending} 条用例没出结果，关闭后按「未执行」计入报告。确定关闭？` : `关闭第 ${detail.value.seqNo} 轮并生成报告？关闭后结果不能再改。`,
      '关闭轮次',
      { type: 'warning' },
    )
  } catch {
    return
  }
  await run(() => closeTestRound(roundId.value), '已关闭并生成报告', '关闭失败')
}

function downloadReport() {
  if (!detail.value?.report) return
  saveBlob(new Blob([buildReportMarkdown(detail.value.report)], { type: 'text/markdown;charset=utf-8' }), `${detail.value.roundNo}-测试报告.md`)
}

onMounted(() => {
  void load()
  void loadOptions()
})
onBeforeUnmount(() => {
  stopPolling()
  Object.values(evidenceUrls.value).forEach((url) => URL.revokeObjectURL(url))
})
</script>

<template>
  <section v-loading="loading" class="page-card round-page">
    <template v-if="detail">
      <div class="page-header">
        <div>
          <div class="title-line">
            <router-link to="/demands/list" class="back">需求清单</router-link>
            <h2>{{ detail.roundNo }} · {{ detail.title }}</h2>
            <el-tag size="small" disable-transitions>{{ ROUND_TYPE_LABELS[detail.roundType] ?? detail.roundType }}</el-tag>
            <el-tag size="small" :type="isOpen ? 'success' : 'info'" disable-transitions>{{ ROUND_STATUS_LABELS[detail.status] ?? detail.status }}</el-tag>
          </div>
          <p class="subtitle">
            第 {{ detail.seqNo }} 轮 · 环境 {{ detail.environmentCode || '未指定' }} · {{ displayName(detail.createdBy) }} 创建于 {{ detail.createdAt || '' }}
            <span v-if="detail.closedAt"> · {{ displayName(detail.closedBy) }} 关闭于 {{ detail.closedAt }}</span>
            <span v-if="detail.executeStatus"> · 自动执行 {{ EXECUTE_STATUS_LABELS[detail.executeStatus] ?? detail.executeStatus }}</span>
          </p>
        </div>
        <div class="header-actions">
          <el-button v-if="canOperate && isOpen" @click="openAdd">加用例</el-button>
          <el-button v-if="detail.report" @click="downloadReport">下载报告</el-button>
          <el-button v-if="canClose && isOpen" type="danger" plain @click="closeRound">关闭并出报告</el-button>
        </div>
      </div>

      <div class="stats">
        <div class="stat"><span class="label">用例</span><span class="value">{{ detail.counts.total }}</span></div>
        <div class="stat"><span class="label">通过</span><span class="value pass">{{ detail.counts.pass }}</span></div>
        <div class="stat"><span class="label">失败</span><span class="value fail">{{ detail.counts.fail }}</span></div>
        <div class="stat"><span class="label">阻塞</span><span class="value">{{ detail.counts.blocked }}</span></div>
        <div class="stat"><span class="label">跳过</span><span class="value">{{ detail.counts.skipped }}</span></div>
        <div class="stat"><span class="label">执行出错</span><span class="value error">{{ detail.counts.error }}</span></div>
        <div class="stat"><span class="label">待执行</span><span class="value">{{ detail.counts.pending }}</span></div>
        <div class="stat"><span class="label">通过率</span><span class="value">{{ passRateText(detail.counts.pass, detail.counts.fail) }}</span></div>
        <div class="stat"><span class="label">未关闭缺陷</span><span class="value">{{ detail.counts.openTickets }}</span></div>
      </div>

      <div class="card">
        <div class="card-head">
          <h4>自动执行</h4>
          <span class="muted">把还没出结果的用例交给数字员工去跑，她回写结果；「执行出错」不算失败、不生成缺陷</span>
          <span class="spacer" />
          <el-switch
            :model-value="detail.autoExecuteEnabled"
            :disabled="!canAutoExecute || !isOpen"
            active-text="自动执行"
            @change="toggleAutoExecute"
          />
        </div>
        <template v-if="detail.autoExecuteEnabled">
          <p v-if="progress && !progress.globallyEnabled" class="notice">平台已整体关闭自动执行，这一轮现在不能启动。</p>
          <p v-else-if="progress?.hint" class="notice">{{ progress.hint }}</p>
          <div class="auto-form">
            <el-select v-model="agentId" filterable placeholder="选一个测试岗位的数字员工" style="width: 260px" :disabled="!isOpen">
              <el-option v-for="agent in progress?.agents ?? []" :key="agent.id" :label="agent.name" :value="agent.id" />
            </el-select>
            <el-select
              v-if="canReadSkills"
              v-model="skillIds"
              multiple
              collapse-tags
              collapse-tags-tooltip
              filterable
              placeholder="临时加选技能（可不选）"
              style="width: 320px"
              :disabled="!isOpen"
            >
              <el-option v-for="skill in enabledSkills" :key="skill.id" :label="skill.name" :value="skill.id" />
            </el-select>
            <el-button v-if="canAutoExecute" type="primary" plain :disabled="!canStart" @click="startAutoExecute">启动</el-button>
            <span v-if="progress && !(progress.pendingCount > 0) && !running" class="muted">没有待执行的用例</span>
          </div>
        </template>
        <p v-if="progress" class="muted progress">{{ executeProgressText(progress) }}</p>
        <p v-if="detail.waiverReason" class="muted">「测试通过」放行理由：{{ detail.waiverReason }}</p>
      </div>

      <el-table :data="detail.cases" border size="small" row-key="id" empty-text="这一轮还没有用例" @expand-change="(row: TestRoundCase) => void loadEvidenceUrls(row)">
        <el-table-column type="expand">
          <template #default="{ row }">
            <div class="steps">
              <p v-if="row.preconditions"><b>前置条件：</b>{{ row.preconditions }}</p>
              <ol>
                <li v-for="step in row.steps" :key="step.no">
                  {{ step.action }}
                  <span v-if="step.expected" class="muted"> → {{ step.expected }}</span>
                </li>
              </ol>
              <p v-if="row.expectedResult"><b>预期结果：</b>{{ row.expectedResult }}</p>
              <p v-if="row.aiReason"><b>员工给的理由：</b>{{ row.aiReason }}</p>
              <p v-if="row.agentRunId" class="muted">员工运行 {{ row.agentRunId }}<span v-if="row.testedAt"> · {{ row.testedAt }}</span></p>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="用例" min-width="240">
          <template #default="{ row }">
            <span class="case-no">{{ row.caseNo }}</span>
            <div>{{ row.caseTitle }}</div>
          </template>
        </el-table-column>
        <el-table-column label="类型 / 优先级" width="120">
          <template #default="{ row }">{{ caseTypeLabel(row.caseType) }} · {{ priorityLabel(row.priority) }}</template>
        </el-table-column>
        <el-table-column prop="ownership" label="归属" min-width="130" show-overflow-tooltip>
          <template #default="{ row }">{{ row.ownership || '—' }}</template>
        </el-table-column>
        <el-table-column label="负责人" width="130">
          <template #default="{ row }">
            <el-select
              :model-value="row.assigneeUserName"
              size="small"
              clearable
              filterable
              placeholder="未指派"
              :disabled="!canOperate || !isOpen"
              @change="(value: string | null) => assign(row, value || null)"
            >
              <el-option v-for="user in options.users" :key="user.userName" :label="user.displayName" :value="user.userName" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="结果" width="150">
          <template #default="{ row }">
            <el-tag size="small" disable-transitions :type="resultTagType(row.result)">{{ RESULT_LABELS[row.result] ?? row.result }}</el-tag>
            <div v-if="row.resultSource" class="muted">{{ RESULT_SOURCE_LABELS[row.resultSource] ?? row.resultSource }}</div>
          </template>
        </el-table-column>
        <el-table-column label="备注" min-width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.remark || (row.result === 'ERROR' ? row.aiReason : '') || '—' }}</template>
        </el-table-column>
        <el-table-column label="截图" width="170">
          <template #default="{ row }">
            <div class="evidence">
              <span v-for="file in row.evidence" :key="file.id" class="thumb">
                <el-image
                  v-if="evidenceUrls[file.id]"
                  :src="evidenceUrls[file.id]"
                  :preview-src-list="row.evidence.map((item: IntakeAttachment) => evidenceUrls[item.id]).filter(Boolean)"
                  fit="cover"
                  class="thumb-image"
                />
                <el-button v-if="canOperate && isOpen" link size="small" type="danger" class="thumb-remove" @click="removeEvidence(row, file)">×</el-button>
              </span>
              <label v-if="canOperate && isOpen && row.evidence.length < 6" class="upload">
                上传
                <input type="file" accept="image/*" multiple hidden @change="uploadEvidence(row, $event)" />
              </label>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button v-if="canSetResult(detail.status, canOperate)" link size="small" type="primary" @click="openResult(row)">记结果</el-button>
            <router-link v-if="row.ticketId && canReadTickets" to="/demands/tickets" class="link">{{ row.ticketNo || '已提缺陷' }}</router-link>
            <span v-else-if="row.ticketId" class="muted">{{ row.ticketNo || '已提缺陷' }}</span>
            <el-button v-else-if="canReportDefect(row, detail.status, canOperate)" link size="small" type="warning" @click="reportDefect(row)">提缺陷</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div v-if="detail.report" class="card">
        <h4>测试报告</h4>
        <p class="text">{{ reportSummaryText(detail.report) }}</p>
        <div class="two-col">
          <div>
            <h5>失败明细</h5>
            <p v-if="!detail.report.failures.length" class="muted">没有失败的用例</p>
            <ul v-else class="list">
              <li v-for="item in detail.report.failures" :key="item.caseNo">{{ item.caseNo }} {{ item.title }}<span v-if="item.remark" class="muted"> · {{ item.remark }}</span></li>
            </ul>
          </div>
          <div>
            <h5>执行出错明细</h5>
            <p v-if="!detail.report.errors.length" class="muted">没有执行出错的用例</p>
            <ul v-else class="list">
              <li v-for="item in detail.report.errors" :key="item.caseNo">{{ item.caseNo }} {{ item.title }}<span v-if="item.reason" class="muted"> · {{ item.reason }}</span></li>
            </ul>
          </div>
        </div>
      </div>

      <el-dialog v-model="resultVisible" :title="`记结果：${resultRow?.caseNo ?? ''}`" width="560px" destroy-on-close>
        <el-form label-width="80px">
          <el-form-item label="结果">
            <el-radio-group v-model="resultForm.result">
              <el-radio v-for="result in RESULT_OPTIONS" :key="result" :value="result">{{ RESULT_LABELS[result] }}</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="备注">
            <el-input v-model="resultForm.remark" type="textarea" :rows="3" maxlength="2000" placeholder="失败的原因、复现步骤；执行出错写明是环境问题还是做不了" />
          </el-form-item>
        </el-form>
        <template #footer>
          <el-button @click="resultVisible = false">取消</el-button>
          <el-button type="primary" @click="saveResult">保存</el-button>
        </template>
      </el-dialog>

      <el-dialog v-model="addVisible" title="加用例" width="720px" destroy-on-close>
        <el-checkbox v-if="detail.roundType === 'REGRESSION'" v-model="bringPrevious">带入上一轮没通过的用例（失败、阻塞、跳过、执行出错、未执行）</el-checkbox>
        <el-table :data="candidates" size="small" border max-height="420" empty-text="这个需求下没有能加的用例" @selection-change="(rows: TestCaseResponse[]) => (selectedCaseIds = rows.map((item) => item.id))">
          <el-table-column type="selection" width="44" />
          <el-table-column prop="caseNo" label="编号" width="150" />
          <el-table-column prop="title" label="标题" min-width="220" show-overflow-tooltip />
          <el-table-column label="优先级" width="80">
            <template #default="{ row }">{{ priorityLabel(row.priority) }}</template>
          </el-table-column>
          <el-table-column label="归属" min-width="140" show-overflow-tooltip>
            <template #default="{ row }">{{ row.systemName || '业务线级' }}{{ row.modulePath ? ` / ${row.modulePath}` : '' }}</template>
          </el-table-column>
        </el-table>
        <template #footer>
          <el-button @click="addVisible = false">取消</el-button>
          <el-button type="primary" :loading="adding" @click="submitAdd">加进这一轮</el-button>
        </template>
      </el-dialog>
    </template>
  </section>
</template>

<style scoped>
.round-page { padding: 22px; min-height: 320px; }
.page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
.title-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.title-line h2 { margin: 0; font-size: 20px; color: #0f172a; }
.back { font-size: 12px; color: var(--el-color-primary); }
.subtitle { margin: 4px 0 0; font-size: 13px; color: #64748b; }
.header-actions { display: flex; gap: 8px; flex-shrink: 0; }
.stats { display: grid; grid-template-columns: repeat(9, 1fr); gap: 8px; margin-bottom: 14px; }
.stat { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; display: grid; gap: 2px; }
.stat .label { font-size: 12px; color: #64748b; }
.stat .value { font-size: 20px; font-weight: 600; color: #0f172a; }
.stat .pass { color: #16a34a; }
.stat .fail { color: #dc2626; }
.stat .error { color: #d97706; }
.card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin-bottom: 14px; }
.card h4 { margin: 0; font-size: 14px; color: #0f172a; }
.card h5 { margin: 8px 0 4px; font-size: 13px; color: #0f172a; }
.card-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.spacer { flex: 1; }
.notice { margin: 8px 0 0; font-size: 13px; color: #b45309; }
.auto-form { display: flex; gap: 10px; align-items: center; margin-top: 10px; flex-wrap: wrap; }
.progress { margin: 8px 0 0; }
.muted { color: #94a3b8; font-size: 12px; }
.text { margin: 8px 0 0; font-size: 13px; line-height: 1.7; }
.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.list { margin: 0; padding-left: 16px; font-size: 13px; line-height: 1.8; }
.steps { padding: 6px 16px; font-size: 13px; line-height: 1.7; }
.steps p { margin: 6px 0; }
.case-no { font-family: ui-monospace, Consolas, monospace; font-size: 12px; color: #64748b; }
.evidence { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.thumb { position: relative; display: inline-flex; }
.thumb-image { width: 36px; height: 36px; border-radius: 4px; }
.thumb-remove { position: absolute; top: -8px; right: -10px; }
.upload { font-size: 12px; color: var(--el-color-primary); cursor: pointer; }
.link { font-size: 12px; color: var(--el-color-primary); }
</style>
