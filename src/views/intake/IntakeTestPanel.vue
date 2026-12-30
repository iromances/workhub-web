<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import type { TestDeployment } from '@/types/test-deployment'
import type { TestCaseResponse, TestOptionsResponse, TestPointResponse, TestOverviewResponse } from '@/types/test'
import type { TestGenerationType } from '@/types/testGeneration'
import type { IntakeSubmitTestReview } from '@/types/work-item'
import type { TestGateResult, TestRoundSummary } from '@/types/testRound'
import { fetchSubmitTestReview } from '@/api/intake'
import { createTestRound, fetchTestGate, fetchTestRounds } from '@/api/testRound'
import {
  changeTestPointStatus,
  createTestPoint,
  fetchTestCases,
  fetchTestOptions,
  fetchTestOverview,
  fetchTestPointCoverage,
  fetchTestPoints,
} from '@/api/test'
import { fetchTestDeployments } from '@/api/test-deployment'
import { CASE_STATUS_LABELS, PRIORITY_OPTIONS, ownershipLabel, testErrorText } from '@/views/test/caseLibrary'
import { POINT_STATUS_LABELS, RISK_LABELS, SCENE_LABELS, SUBMIT_REVIEW_LABELS, coverageText } from '@/views/test/testPanel'
import { ROUND_STATUS_LABELS, ROUND_TYPE_LABELS, gateText, passRateText } from '@/views/test/roundLogic'
import TestReuseDialog from '@/views/test/TestReuseDialog.vue'
import TestGenerationDialog from '@/views/test/TestGenerationDialog.vue'
import TestHubImportDialog from '@/views/test/TestHubImportDialog.vue'

/**
 * 需求详情的「测试」页签（REQ-e28a2785）：测试负责人、计划与实际提测日期、预估与实际工时、提测审核结论、测试发版记录、
 * 测试点被用例覆盖的情况、挂在这个需求上的用例、测试轮次与「测试通过」门禁预检。提测审核和发版记录沿用已有的接口，这里只读。
 * AI 生成测试点 / 用例、从 TestHub 导入都在对话框里做，确认后才落库，落完刷新这一页。
 */
const props = defineProps<{ intakeId: number; readOnly?: boolean }>()

const authStore = useAuthStore()
const canEditPoints = computed(() => !props.readOnly && authStore.hasPermission('test:point:edit'))
const canEditCases = computed(() => !props.readOnly && authStore.hasPermission('test:case:edit'))
const canReadSkills = computed(() => authStore.hasPermission('skill:view'))
const canViewRounds = computed(() => authStore.hasPermission('test:round:view'))
const canOperateRounds = computed(() => !props.readOnly && authStore.hasPermission('test:round:operate'))

const loading = ref(false)
const overview = ref<TestOverviewResponse | null>(null)
const options = ref<TestOptionsResponse>({ businessLines: [], users: [] })
const points = ref<TestPointResponse[]>([])
const coverage = ref<TestOverviewResponse['pointCoverage'] | null>(null)
const cases = ref<TestCaseResponse[]>([])
const submitReview = ref<IntakeSubmitTestReview | null>(null)
const deployments = ref<TestDeployment[]>([])
const selectedPoints = ref<TestPointResponse[]>([])
const rounds = ref<TestRoundSummary[]>([])
const gate = ref<TestGateResult | null>(null)

const reuseVisible = ref(false)

const userName = (name: string | null | undefined) => (name ? options.value.users.find((user) => user.userName === name)?.displayName || name : '—')
const lineName = computed(() => options.value.businessLines.find((line) => line.code === overview.value?.businessLineCode)?.name ?? overview.value?.businessLineCode ?? '—')
const businessLineCode = computed(() => overview.value?.businessLineCode ?? null)

// ---- AI 生成、TestHub 导入 ----

/** 正在打开的生成对话框是出测试点还是出用例；空表示没打开。 */
const generationType = ref<TestGenerationType | null>(null)
const generationVisible = ref(false)
const testHubVisible = ref(false)

function openGeneration(type: TestGenerationType) {
  generationType.value = type
  generationVisible.value = true
}

/** 确认采用或导入之后刷新：落了用例会回填测试点，所以测试点和用例一起重读。 */
function reloadAfterAdopted(count: number) {
  if (count > 0) void load()
}

/** 轮次列表和门禁预检；门禁接口读不到时页签照常显示，后端在推进时用同一个规则把关。 */
async function loadRounds() {
  const [rows, gateResult] = await Promise.all([fetchTestRounds(props.intakeId), fetchTestGate(props.intakeId).catch(() => null)])
  rounds.value = rows
  gate.value = gateResult
}

async function load() {
  loading.value = true
  try {
    const [summary, optionData, pointRows, pointCoverage, review, deploymentRows] = await Promise.all([
      fetchTestOverview(props.intakeId),
      fetchTestOptions(),
      fetchTestPoints(props.intakeId),
      fetchTestPointCoverage(props.intakeId),
      fetchSubmitTestReview(props.intakeId).catch(() => null),
      fetchTestDeployments(props.intakeId).catch(() => []),
    ])
    overview.value = summary
    options.value = optionData
    points.value = pointRows
    coverage.value = pointCoverage
    submitReview.value = review
    deployments.value = deploymentRows
    const page = await fetchTestCases({ businessLineCode: summary.businessLineCode ?? '', intakeId: props.intakeId, pageSize: 200 })
    cases.value = page.items
    if (canViewRounds.value) await loadRounds()
  } catch (error) {
    ElMessage.error(testErrorText(error, '加载测试信息失败'))
  } finally {
    loading.value = false
  }
}

async function loadPoints() {
  try {
    const [rows, pointCoverage] = await Promise.all([fetchTestPoints(props.intakeId), fetchTestPointCoverage(props.intakeId)])
    points.value = rows
    coverage.value = pointCoverage
  } catch (error) {
    ElMessage.error(testErrorText(error, '加载测试点失败'))
  }
}

watch(() => props.intakeId, () => void load(), { immediate: true })

// ---- 测试点 ----

async function setSelectedStatus(status: 'CONFIRMED' | 'IGNORED' | 'PENDING') {
  if (!selectedPoints.value.length) {
    ElMessage.warning('先勾选测试点')
    return
  }
  try {
    await changeTestPointStatus(props.intakeId, selectedPoints.value.map((point) => point.id), status)
    ElMessage.success(`已把 ${selectedPoints.value.length} 个测试点改成「${POINT_STATUS_LABELS[status]}」`)
    await loadPoints()
  } catch (error) {
    ElMessage.error(testErrorText(error, '操作失败'))
  }
}

const createVisible = ref(false)
const creating = ref(false)
const pointForm = ref({ title: '', description: '', moduleName: '', requirementSource: '', sceneType: '', riskLevel: '' })

async function submitPoint() {
  if (!pointForm.value.title.trim()) {
    ElMessage.warning('请填写测试点标题')
    return
  }
  creating.value = true
  try {
    await createTestPoint(props.intakeId, pointForm.value)
    createVisible.value = false
    pointForm.value = { title: '', description: '', moduleName: '', requirementSource: '', sceneType: '', riskLevel: '' }
    await loadPoints()
  } catch (error) {
    ElMessage.error(testErrorText(error, '新增测试点失败'))
  } finally {
    creating.value = false
  }
}

// ---- 测试轮次 ----

const roundVisible = ref(false)
const creatingRound = ref(false)
const roundForm = ref({ title: '', roundType: 'FUNCTION', environmentCode: '' })

function openRound() {
  roundForm.value = {
    title: `第 ${rounds.value.length + 1} 轮`,
    roundType: 'FUNCTION',
    environmentCode: rounds.value[0]?.environmentCode ?? '',
  }
  roundVisible.value = true
}

async function submitRound() {
  if (!roundForm.value.title.trim()) {
    ElMessage.warning('请填写轮次标题')
    return
  }
  creatingRound.value = true
  try {
    const created = await createTestRound({
      intakeId: props.intakeId,
      title: roundForm.value.title.trim(),
      roundType: roundForm.value.roundType,
      environmentCode: roundForm.value.environmentCode.trim() || null,
    })
    roundVisible.value = false
    ElMessage.success(`已建 ${created.roundNo}，去轮次页加用例`)
    await loadRounds()
  } catch (error) {
    ElMessage.error(testErrorText(error, '新建轮次失败'))
  } finally {
    creatingRound.value = false
  }
}
</script>

<template>
  <div v-loading="loading" class="test-panel">
    <template v-if="overview">
      <el-descriptions :column="3" border size="small" class="block">
        <el-descriptions-item label="测试负责人">{{ userName(overview.testOwnerUserName) }}</el-descriptions-item>
        <el-descriptions-item label="计划提测日期">{{ overview.plannedTestingStartDate || '—' }}</el-descriptions-item>
        <el-descriptions-item label="实际提测日期">{{ overview.testingStartedDate || '—' }}</el-descriptions-item>
        <el-descriptions-item label="测试预估工时">{{ overview.testingEstimatedEffort || '—' }}</el-descriptions-item>
        <el-descriptions-item label="实际测试工时">{{ overview.actualTestingEffort || '—' }}</el-descriptions-item>
        <el-descriptions-item label="实际测试完成日期">{{ overview.actualTestingCompletedDate || '—' }}</el-descriptions-item>
        <el-descriptions-item label="业务线">{{ lineName }}</el-descriptions-item>
        <el-descriptions-item label="涉及系统" :span="2">{{ overview.involvedSystems.length ? overview.involvedSystems.join('、') : '—' }}</el-descriptions-item>
      </el-descriptions>

      <div class="two-col">
        <div class="card">
          <h4>提测审核</h4>
          <template v-if="submitReview">
            <el-tag size="small" :type="submitReview.reviewStatus === 'PASSED' ? 'success' : submitReview.reviewStatus === 'FAILED' ? 'danger' : 'info'">
              {{ SUBMIT_REVIEW_LABELS[submitReview.reviewStatus] ?? submitReview.reviewStatus }}
            </el-tag>
            <p v-if="submitReview.summary || submitReview.reviewMessage" class="text">{{ submitReview.summary || submitReview.reviewMessage }}</p>
            <p v-if="submitReview.findings?.length" class="muted">发现 {{ submitReview.findings.length }} 项</p>
          </template>
          <p v-else class="muted">还没有做提测审核</p>
        </div>
        <div class="card">
          <h4>测试发版记录</h4>
          <p v-if="!deployments.length" class="muted">还没有发版记录</p>
          <ul v-else class="list">
            <li v-for="item in deployments" :key="item.id">
              {{ item.createdAt }} · {{ item.status }}
              <a v-if="item.buildUrl" :href="item.buildUrl" target="_blank" rel="noopener">#{{ item.buildNumber }}</a>
              <span v-if="item.message" class="muted"> {{ item.message }}</span>
            </li>
          </ul>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h4>测试点</h4>
          <span class="muted">{{ coverageText(coverage) }}</span>
          <span class="spacer" />
          <template v-if="canEditPoints">
            <el-button size="small" @click="setSelectedStatus('CONFIRMED')">确认选中</el-button>
            <el-button size="small" @click="setSelectedStatus('IGNORED')">忽略选中</el-button>
            <el-button size="small" @click="setSelectedStatus('PENDING')">改回待确认</el-button>
            <el-button size="small" type="primary" plain @click="createVisible = true">新增测试点</el-button>
            <el-button size="small" type="primary" plain @click="openGeneration('TEST_POINT')">AI 生成测试点</el-button>
          </template>
        </div>
        <el-table :data="points" size="small" border empty-text="还没有测试点" @selection-change="(rows: TestPointResponse[]) => (selectedPoints = rows)">
          <el-table-column v-if="canEditPoints" type="selection" width="44" />
          <el-table-column prop="title" label="测试点" min-width="220" show-overflow-tooltip />
          <el-table-column prop="moduleName" label="建议模块" width="120" show-overflow-tooltip>
            <template #default="{ row }">{{ row.moduleName || '—' }}</template>
          </el-table-column>
          <el-table-column label="场景" width="70">
            <template #default="{ row }">{{ SCENE_LABELS[row.sceneType] ?? row.sceneType }}</template>
          </el-table-column>
          <el-table-column label="风险" width="70">
            <template #default="{ row }">
              <el-tag size="small" disable-transitions :type="row.riskLevel === 'HIGH' ? 'danger' : row.riskLevel === 'MEDIUM' ? 'warning' : 'info'">{{ RISK_LABELS[row.riskLevel] ?? row.riskLevel }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="90">
            <template #default="{ row }">{{ POINT_STATUS_LABELS[row.status] ?? row.status }}</template>
          </el-table-column>
          <el-table-column label="用例" min-width="160" show-overflow-tooltip>
            <template #default="{ row }">
              <span v-if="row.caseId">{{ row.caseNo }} {{ row.caseTitle }}</span>
              <el-tag v-else size="small" type="info" disable-transitions>还没写用例</el-tag>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <div class="card">
        <div class="card-head">
          <h4>关联用例</h4>
          <span class="muted">新写 {{ overview.newCaseCount }} 条，复用 {{ overview.reuseCaseCount }} 条</span>
          <span class="spacer" />
          <template v-if="canEditCases">
            <el-button size="small" @click="openGeneration('TEST_CASE')">按测试点生成用例</el-button>
            <el-button size="small" @click="testHubVisible = true">从 TestHub 导入</el-button>
          </template>
          <el-button v-if="!readOnly" size="small" type="primary" plain @click="reuseVisible = true">按系统复用</el-button>
          <router-link to="/demands/cases" class="link">去用例库</router-link>
        </div>
        <el-table :data="cases" size="small" border empty-text="还没有关联用例">
          <el-table-column prop="caseNo" label="编号" width="150" />
          <el-table-column prop="title" label="标题" min-width="220" show-overflow-tooltip />
          <el-table-column label="归属" min-width="140" show-overflow-tooltip>
            <template #default="{ row }">{{ ownershipLabel(row) }}</template>
          </el-table-column>
          <el-table-column label="优先级" width="80">
            <template #default="{ row }">{{ PRIORITY_OPTIONS.find((item) => item.value === row.priority)?.label ?? row.priority }}</template>
          </el-table-column>
          <el-table-column label="状态" width="90">
            <template #default="{ row }">{{ CASE_STATUS_LABELS[row.status] ?? row.status }}</template>
          </el-table-column>
        </el-table>
      </div>

      <div v-if="canViewRounds" class="card">
        <div class="card-head">
          <h4>测试轮次</h4>
          <span v-if="gate" :class="gate.allowed ? 'muted' : 'gate-blocked'">{{ gateText(gate) }}</span>
          <span class="spacer" />
          <el-button v-if="canOperateRounds" size="small" type="primary" plain @click="openRound">新建轮次</el-button>
        </div>
        <el-table :data="rounds" size="small" border empty-text="还没建过测试轮次">
          <el-table-column label="轮次" min-width="220">
            <template #default="{ row }">
              <router-link :to="`/demands/test-rounds/${row.id}`" class="link">{{ row.roundNo }} {{ row.title }}</router-link>
            </template>
          </el-table-column>
          <el-table-column label="类型" width="70">
            <template #default="{ row }">{{ ROUND_TYPE_LABELS[row.roundType] ?? row.roundType }}</template>
          </el-table-column>
          <el-table-column label="环境" width="100">
            <template #default="{ row }">{{ row.environmentCode || '—' }}</template>
          </el-table-column>
          <el-table-column label="状态" width="80">
            <template #default="{ row }">{{ ROUND_STATUS_LABELS[row.status] ?? row.status }}</template>
          </el-table-column>
          <el-table-column label="结果" min-width="260">
            <template #default="{ row }">通过 {{ row.counts.pass }} · 失败 {{ row.counts.fail }} · 执行出错 {{ row.counts.error }} · 待执行 {{ row.counts.pending }}</template>
          </el-table-column>
          <el-table-column label="通过率" width="80">
            <template #default="{ row }">{{ passRateText(row.counts.pass, row.counts.fail) }}</template>
          </el-table-column>
        </el-table>
      </div>
    </template>

    <TestReuseDialog v-model="reuseVisible" :intake-id="intakeId" @linked="load" />

    <TestGenerationDialog
      v-if="generationType"
      v-model="generationVisible"
      :intake-id="intakeId"
      :business-line-code="businessLineCode"
      :task-type="generationType"
      :points="points"
      :can-read-skills="canReadSkills"
      @generated="reloadAfterAdopted"
    />
    <TestHubImportDialog v-model="testHubVisible" :intake-id="intakeId" :business-line-code="businessLineCode" @imported="reloadAfterAdopted" />

    <el-dialog v-model="createVisible" title="新增测试点" width="560px" destroy-on-close>
      <el-form label-width="90px">
        <el-form-item label="标题">
          <el-input v-model="pointForm.title" maxlength="300" placeholder="要验证什么，一句话" />
        </el-form-item>
        <el-form-item label="说明">
          <el-input v-model="pointForm.description" type="textarea" :rows="2" maxlength="5000" />
        </el-form-item>
        <el-form-item label="建议模块">
          <el-input v-model="pointForm.moduleName" maxlength="128" />
        </el-form-item>
        <el-form-item label="需求出处">
          <el-input v-model="pointForm.requirementSource" maxlength="500" placeholder="例如：需求文档 3.2 节" />
        </el-form-item>
        <el-form-item label="场景类型">
          <el-select v-model="pointForm.sceneType" clearable placeholder="不填按正常" style="width: 100%">
            <el-option v-for="(label, value) in SCENE_LABELS" :key="value" :label="label" :value="value" />
          </el-select>
        </el-form-item>
        <el-form-item label="风险等级">
          <el-select v-model="pointForm.riskLevel" clearable placeholder="不填按未知" style="width: 100%">
            <el-option v-for="(label, value) in RISK_LABELS" :key="value" :label="label" :value="value" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="creating" @click="submitPoint">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="roundVisible" title="新建测试轮次" width="520px" destroy-on-close>
      <el-form label-width="90px">
        <el-form-item label="标题">
          <el-input v-model="roundForm.title" maxlength="128" />
        </el-form-item>
        <el-form-item label="类型">
          <el-radio-group v-model="roundForm.roundType">
            <el-radio v-for="(label, value) in ROUND_TYPE_LABELS" :key="value" :value="value">{{ label }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="测试环境">
          <el-input v-model="roundForm.environmentCode" maxlength="64" placeholder="例如 TEST、UAT（可不填）" />
        </el-form-item>
      </el-form>
      <p class="muted">需求到了「开发完成」及以后才能建轮次。建好后到轮次页加用例、记结果。</p>
      <template #footer>
        <el-button @click="roundVisible = false">取消</el-button>
        <el-button type="primary" :loading="creatingRound" @click="submitRound">新建</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.test-panel { display: grid; gap: 14px; min-height: 200px; }
.block { width: 100%; }
.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; }
.card h4 { margin: 0 0 8px; font-size: 14px; color: #0f172a; }
.card-head { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; flex-wrap: wrap; }
.card-head h4 { margin: 0; }
.spacer { flex: 1; }
.text { margin: 6px 0 0; font-size: 13px; line-height: 1.6; white-space: pre-wrap; }
.muted { color: #94a3b8; font-size: 12px; }
.list { margin: 0; padding-left: 16px; font-size: 13px; line-height: 1.8; }
.link { font-size: 12px; color: var(--el-color-primary); }
.gate-blocked { font-size: 12px; color: #b45309; }
</style>
