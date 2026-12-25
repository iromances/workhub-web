<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { SkillSummary } from '@/types/skill'
import type { TestModuleResponse, TestPointResponse } from '@/types/test'
import type { GeneratedCase, GeneratedTestPoint, TestGenerationTask, TestGenerationType } from '@/types/testGeneration'
import { confirmTestGeneration, fetchLatestTestGeneration, fetchTestGeneration, startTestGeneration } from '@/api/testGeneration'
import { fetchTestModules, fetchTestSystemNames } from '@/api/test'
import { fetchSkills } from '@/api/skill'
import { CASE_TYPE_OPTIONS, PRIORITY_OPTIONS, testErrorText } from '@/views/test/caseLibrary'
import { RISK_LABELS, SCENE_LABELS } from '@/views/test/testPanel'
import {
  defaultSelected,
  generationPollDelay,
  generationStatusText,
  generationItems,
  pointsForCases,
  taskCanConfirm,
  toggleIndex,
} from './generationLogic'

/**
 * AI 生成对话框（REQ-e28a2785，Design 3.5 ③）：出测试点或出用例。任务在后台跑，页面每 3 秒看一次；
 * 结果先给人看，勾选后才落库。专业经验在技能里，这里只负责发起、轮询和确认。
 */
const props = defineProps<{
  intakeId: number
  businessLineCode: string | null
  taskType: TestGenerationType
  points: TestPointResponse[]
  canReadSkills: boolean
}>()
const visible = defineModel<boolean>({ default: false })
const emit = defineEmits<{ generated: [count: number] }>()

const loading = ref(false)
const starting = ref(false)
const confirming = ref(false)
const task = ref<TestGenerationTask | null>(null)
const selected = ref<number[]>([])
const skills = ref<SkillSummary[]>([])
const skillIds = ref<number[]>([])
const pointIds = ref<number[]>([])
const systemName = ref('')
const moduleId = ref<number | null>(null)
const systemNames = ref<string[]>([])
const moduleTree = ref<TestModuleResponse[]>([])

const isCase = computed(() => props.taskType === 'TEST_CASE')
const busy = computed(() => task.value?.status === 'PENDING' || task.value?.status === 'RUNNING')
const eligiblePoints = computed(() => pointsForCases(props.points))
const enabledSkills = computed(() => skills.value.filter((skill) => skill.status === 'ENABLED'))
/** 出用例给用例，出测试点给测试点；两张表的列不一样，所以分开给。 */
const caseItems = computed<GeneratedCase[]>(() => (isCase.value && task.value ? (generationItems(task.value) as GeneratedCase[]) : []))
const pointItems = computed<GeneratedTestPoint[]>(() => (!isCase.value && task.value ? (generationItems(task.value) as GeneratedTestPoint[]) : []))
const itemCount = computed(() => (isCase.value ? caseItems.value.length : pointItems.value.length))
const allSelected = computed(() => itemCount.value > 0 && selected.value.length === itemCount.value)
const result = computed(() => (task.value?.status === 'SUCCESS' ? task.value.result : null))
const canConfirm = computed(() => task.value !== null && taskCanConfirm(task.value))

const priorityLabel = (priority: string | null) => PRIORITY_OPTIONS.find((item) => item.value === priority)?.label ?? priority ?? '—'
const caseTypeLabel = (caseType: string | null) => CASE_TYPE_OPTIONS.find((item) => item.value === caseType)?.label ?? caseType ?? '—'

watch(systemName, async (name) => {
  if (!props.businessLineCode) return
  moduleId.value = null
  moduleTree.value = []
  try {
    moduleTree.value = await fetchTestModules(props.businessLineCode, name || undefined)
  } catch {
    // 模块树读不到就不给选，落库时归到业务线级
  }
})

watch(
  visible,
  async (open) => {
    if (!open) return
    stopPolling()
    task.value = null
    selected.value = []
    skillIds.value = []
    pointIds.value = eligiblePoints.value.map((point) => point.id)
    systemName.value = ''
    moduleId.value = null
    loading.value = true
    try {
      const [skillPage, names, latest] = await Promise.all([
        props.canReadSkills ? fetchSkills({ pageSize: 500 }) : Promise.resolve(null),
        isCase.value && props.businessLineCode ? fetchTestSystemNames(props.businessLineCode) : Promise.resolve([] as string[]),
        fetchLatestTestGeneration(props.intakeId, props.taskType).catch(() => null),
      ])
      skills.value = skillPage?.items ?? []
      systemNames.value = names
      if (latest) adopt(latest)
    } catch (error) {
      ElMessage.error(testErrorText(error, '读取生成任务失败'))
    } finally {
      loading.value = false
    }
  },
  { immediate: true },
)

function adopt(latest: TestGenerationTask) {
  task.value = latest
  selected.value = latest.status === 'SUCCESS' ? defaultSelected(latest) : []
  schedulePoll()
}

// ---- 轮询 ----

let timer: ReturnType<typeof setTimeout> | null = null

function stopPolling() {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
}

/** 任务没到终态就 3 秒后再看一次。 */
function schedulePoll() {
  stopPolling()
  const delay = generationPollDelay(task.value?.status)
  if (delay && visible.value) timer = setTimeout(poll, delay)
}

async function poll() {
  timer = null
  if (!task.value) return
  try {
    const latest = await fetchTestGeneration(task.value.id)
    if (latest.status === 'SUCCESS' && task.value?.status !== 'SUCCESS') selected.value = defaultSelected(latest)
    task.value = latest
  } catch {
    // 一次读不到不打断，下一轮再试
  }
  schedulePoll()
}

// ---- 发起、确认 ----

async function start() {
  if (isCase.value && !pointIds.value.length) {
    ElMessage.warning('先选要出用例的测试点（已确认、还没挂用例的）')
    return
  }
  starting.value = true
  try {
    const started = await startTestGeneration({
      intakeId: props.intakeId,
      taskType: props.taskType,
      testPointIds: isCase.value ? pointIds.value : [],
      skillIds: skillIds.value,
    })
    task.value = started
    selected.value = []
    schedulePoll()
  } catch (error) {
    ElMessage.error(testErrorText(error, '发起生成失败'))
  } finally {
    starting.value = false
  }
}

function toggle(index: number) {
  selected.value = toggleIndex(selected.value, index)
}

function toggleAll() {
  if (!task.value) return
  selected.value = allSelected.value ? [] : defaultSelected(task.value)
}

async function confirm() {
  if (!task.value || !selected.value.length) return
  confirming.value = true
  try {
    const result = await confirmTestGeneration(task.value.id, {
      indexes: selected.value,
      systemName: isCase.value ? systemName.value || null : null,
      moduleId: isCase.value ? moduleId.value : null,
    })
    ElMessage.success(`已采用 ${result.createdCount} 条`)
    visible.value = false
    emit('generated', result.createdCount)
  } catch (error) {
    ElMessage.error(testErrorText(error, '确认采用失败'))
  } finally {
    confirming.value = false
  }
}

onBeforeUnmount(stopPolling)
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="isCase ? 'AI 生成用例' : 'AI 生成测试点'"
    width="880px"
    destroy-on-close
    @closed="stopPolling"
  >
    <div v-loading="loading" class="generation">
      <template v-if="task">
        <p class="status" :class="{ failed: task.status === 'FAILED' }">{{ generationStatusText(task) }}</p>
        <p v-if="task.skillNote" class="muted">{{ task.skillNote }}</p>
      </template>

      <el-form v-if="!busy" label-width="96px" class="start-form">
        <el-form-item v-if="isCase" label="依据的测试点">
          <div class="point-picker">
            <p v-if="!eligiblePoints.length" class="muted">还没有「已确认且没挂用例」的测试点，先生成并确认测试点</p>
            <el-checkbox-group v-model="pointIds">
              <el-checkbox v-for="point in eligiblePoints" :key="point.id" :value="point.id">{{ point.title }}</el-checkbox>
            </el-checkbox-group>
          </div>
        </el-form-item>
        <el-form-item v-if="canReadSkills" label="临时加选技能">
          <el-select
            v-model="skillIds"
            multiple
            collapse-tags
            collapse-tags-tooltip
            filterable
            placeholder="场景默认绑定的技能会自动带上，这里可以再加（可不选）"
            style="width: 100%"
          >
            <el-option v-for="skill in enabledSkills" :key="skill.id" :label="skill.name" :value="skill.id" />
          </el-select>
        </el-form-item>
        <el-row v-if="isCase" :gutter="16">
          <el-col :span="12">
            <el-form-item label="兜底归属系统">
              <el-select v-model="systemName" clearable filterable placeholder="用例的模块找不到时归到哪（可不选）" style="width: 100%">
                <el-option v-for="name in systemNames" :key="name" :label="name" :value="name" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="兜底模块">
              <el-tree-select
                v-model="moduleId"
                :data="moduleTree"
                :props="{ label: 'moduleName', children: 'children', value: 'id' }"
                check-strictly
                clearable
                :disabled="!systemName"
                placeholder="不选就是系统级"
                style="width: 100%"
              />
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
      <div class="actions">
        <el-button v-if="!busy" type="primary" plain :loading="starting" :disabled="isCase && !eligiblePoints.length" @click="start">
          {{ task ? '重新生成' : '开始生成' }}
        </el-button>
      </div>

      <template v-if="result">
        <div v-if="result.clarifyQuestions.length || result.hiddenRisks.length" class="two-col">
          <div>
            <h5>建议向需求方澄清</h5>
            <ol class="list">
              <li v-for="(item, index) in result.clarifyQuestions" :key="index">{{ item }}</li>
            </ol>
          </div>
          <div>
            <h5>需求里没写、但测试要覆盖的风险</h5>
            <ol class="list">
              <li v-for="(item, index) in result.hiddenRisks" :key="index">{{ item }}</li>
            </ol>
          </div>
        </div>
        <p v-if="result.coverageSummary" class="text"><b>覆盖度：</b>{{ result.coverageSummary }}</p>

        <el-table v-if="isCase" :data="caseItems" size="small" border max-height="360" empty-text="模型没有给出可用的条目">
          <el-table-column width="48">
            <template #header>
              <el-checkbox :model-value="allSelected" :disabled="!canConfirm" @change="toggleAll" />
            </template>
            <template #default="{ $index }">
              <el-checkbox :model-value="selected.includes($index)" :disabled="!canConfirm" @change="toggle($index)" />
            </template>
          </el-table-column>
          <el-table-column label="标题" min-width="240">
            <template #default="{ row }">
              <div>{{ row.title || '（空标题）' }}</div>
              <div v-if="row.testPointRef" class="muted">对应测试点：{{ row.testPointRef }}</div>
            </template>
          </el-table-column>
          <el-table-column label="模块" min-width="120" show-overflow-tooltip>
            <template #default="{ row }">{{ row.moduleName || '—' }}</template>
          </el-table-column>
          <el-table-column label="类型 / 优先级" width="120">
            <template #default="{ row }">{{ caseTypeLabel(row.caseType) }} · {{ priorityLabel(row.priority) }}</template>
          </el-table-column>
          <el-table-column type="expand">
            <template #default="{ row }">
              <div class="steps">
                <p v-if="row.preconditions"><b>前置条件：</b>{{ row.preconditions }}</p>
                <ol>
                  <li v-for="(step, index) in row.steps" :key="index">
                    {{ step.action }}
                    <span v-if="step.expected" class="muted"> → {{ step.expected }}</span>
                  </li>
                </ol>
                <p v-if="row.expectedResult"><b>预期结果：</b>{{ row.expectedResult }}</p>
                <p v-if="row.dataRequirements"><b>数据要求：</b>{{ row.dataRequirements }}</p>
              </div>
            </template>
          </el-table-column>
        </el-table>
        <el-table v-else :data="pointItems" size="small" border max-height="360" empty-text="模型没有给出可用的条目">
          <el-table-column width="48">
            <template #header>
              <el-checkbox :model-value="allSelected" :disabled="!canConfirm" @change="toggleAll" />
            </template>
            <template #default="{ $index }">
              <el-checkbox :model-value="selected.includes($index)" :disabled="!canConfirm" @change="toggle($index)" />
            </template>
          </el-table-column>
          <el-table-column label="标题" min-width="240">
            <template #default="{ row }">{{ row.title || '（空标题）' }}</template>
          </el-table-column>
          <el-table-column label="模块" min-width="120" show-overflow-tooltip>
            <template #default="{ row }">{{ row.moduleName || '—' }}</template>
          </el-table-column>
          <el-table-column label="场景 / 风险" width="110">
            <template #default="{ row }">
              {{ SCENE_LABELS[row.sceneType ?? ''] ?? row.sceneType ?? '—' }} · {{ RISK_LABELS[row.riskLevel ?? ''] ?? row.riskLevel ?? '—' }}
            </template>
          </el-table-column>
          <el-table-column type="expand">
            <template #default="{ row }">
              <div class="steps">
                <p>{{ row.description || '（没有说明）' }}</p>
                <p v-if="row.requirementSource"><b>需求出处：</b>{{ row.requirementSource }}</p>
              </div>
            </template>
          </el-table-column>
        </el-table>
        <div class="actions">
          <el-button v-if="canConfirm" type="primary" :loading="confirming" :disabled="!selected.length" @click="confirm">
            确认采用选中的 {{ selected.length }} 条
          </el-button>
          <span v-else-if="task?.status === 'SUCCESS' && task.confirmedCount !== null" class="muted">已经确认过，没选中的条目只留在这次任务里</span>
        </div>
      </template>
    </div>
  </el-dialog>
</template>

<style scoped>
.generation { min-height: 160px; }
.status { margin: 0 0 8px; font-size: 13px; color: #0f172a; }
.status.failed { color: #dc2626; }
.start-form { margin-top: 6px; }
.point-picker { display: grid; gap: 2px; max-height: 160px; overflow: auto; }
.actions { display: flex; justify-content: flex-end; align-items: center; gap: 10px; margin: 10px 0; }
.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
h5 { margin: 8px 0 4px; font-size: 13px; color: #0f172a; }
.list { margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.8; }
.text { margin: 8px 0; font-size: 13px; line-height: 1.7; }
.steps { padding: 6px 16px; font-size: 13px; line-height: 1.7; }
.steps p { margin: 6px 0; }
.muted { color: #94a3b8; font-size: 12px; }
</style>
