<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { TestCaseForm, TestCaseResponse, TestModuleResponse, TestOptionsResponse } from '@/types/test'
import { createTestCase, fetchTestCase, fetchTestModules, fetchTestSystemNames, updateTestCase } from '@/api/test'
import { CASE_TYPE_OPTIONS, PRIORITY_OPTIONS, blankStep, formFromResponse, normalizeSteps, testErrorText, validateCaseForm } from './caseLibrary'

/**
 * 新建 / 修改用例（REQ-e28a2785）。操作步骤是分步表格：一步一行，可以增删、上下移；
 * 整体预期和测试数据要求单独填。归属可以在业务线、系统、模块树的任意一级，由用户自己选。
 */
const props = defineProps<{
  /** 左树选中节点的归属，新建时作为默认值。 */
  target: { businessLineCode: string; systemName: string; moduleId: number | null }
  options: TestOptionsResponse
  ownerUserName: string
}>()
const emit = defineEmits<{ saved: [item: TestCaseResponse]; stale: [] }>()

const visible = ref(false)
const saving = ref(false)
const editing = ref<TestCaseResponse | null>(null)
const systemNames = ref<string[]>([])
const moduleTree = ref<TestModuleResponse[]>([])
const form = reactive<TestCaseForm>(blankStepForm())

function blankStepForm(): TestCaseForm {
  return {
    businessLineCode: '', systemName: '', moduleId: null, title: '', preconditions: '', steps: [blankStep()],
    expectedResult: '', dataRequirements: '', priority: 'P1', caseType: 'FUNCTION', ownerUserName: '',
  }
}

const title = computed(() => (editing.value ? `修改用例 ${editing.value.caseNo}` : '新建用例'))
const reviewedHint = computed(() => editing.value?.status === 'REVIEWED')

watch(
  () => form.businessLineCode,
  async (code) => {
    systemNames.value = []
    moduleTree.value = []
    if (!code) return
    systemNames.value = await fetchTestSystemNames(code)
    await loadModules()
  },
)

watch(
  () => form.systemName,
  async () => {
    await loadModules()
  },
)

async function loadModules() {
  if (!form.businessLineCode || !form.systemName) {
    moduleTree.value = []
    return
  }
  moduleTree.value = await fetchTestModules(form.businessLineCode, form.systemName)
}

/** 新建：用左树选中节点的归属当默认值。 */
function openForCreate() {
  editing.value = null
  Object.assign(form, blankStepForm(), {
    businessLineCode: props.target.businessLineCode || props.options.businessLines[0]?.code || '',
    systemName: props.target.systemName,
    moduleId: props.target.moduleId,
    ownerUserName: props.ownerUserName,
  })
  visible.value = true
}

/** 修改：拉最新的一条，带着它的版本号。 */
async function openForEdit(item: TestCaseResponse) {
  try {
    const latest = await fetchTestCase(item.id)
    editing.value = latest
    Object.assign(form, formFromResponse(latest))
    visible.value = true
  } catch (error) {
    ElMessage.error(testErrorText(error, '读用例失败'))
  }
}

function addStep() {
  form.steps.push(blankStep())
}

function removeStep(index: number) {
  form.steps.splice(index, 1)
  if (!form.steps.length) form.steps.push(blankStep())
}

function moveStep(index: number, offset: -1 | 1) {
  const target = index + offset
  if (target < 0 || target >= form.steps.length) return
  const [row] = form.steps.splice(index, 1)
  form.steps.splice(target, 0, row)
}

async function save() {
  const error = validateCaseForm(form)
  if (error) {
    ElMessage.warning(error)
    return
  }
  const payload: TestCaseForm = {
    ...form,
    title: form.title.trim(),
    systemName: form.moduleId ? form.systemName : form.systemName.trim(),
    steps: normalizeSteps(form.steps),
  }
  saving.value = true
  try {
    const saved = editing.value
      ? await updateTestCase(editing.value.id, editing.value.version, payload)
      : await createTestCase(payload)
    ElMessage.success(editing.value ? '已保存' : `已新建 ${saved.caseNo}`)
    visible.value = false
    emit('saved', saved)
  } catch (error_) {
    const message = testErrorText(error_, '保存失败')
    ElMessage.error(message)
    if (editing.value && message.includes('刷新后重试')) emit('stale')
  } finally {
    saving.value = false
  }
}

defineExpose({ openForCreate, openForEdit })
</script>

<template>
  <el-dialog v-model="visible" :title="title" width="960px" destroy-on-close>
    <el-alert
      v-if="reviewedHint"
      type="info"
      :closable="false"
      show-icon
      title="这条用例已评审。修改内容后会退回「草稿」，需要重新评审。"
      class="hint"
    />
    <el-form label-width="110px" :model="form">
      <el-row :gutter="16">
        <el-col :span="8">
          <el-form-item label="业务线">
            <el-select v-model="form.businessLineCode" placeholder="选择业务线" style="width: 100%">
              <el-option v-for="line in options.businessLines" :key="line.code" :label="line.name" :value="line.code" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="系统">
            <el-select v-model="form.systemName" clearable filterable placeholder="不选就是业务线级" style="width: 100%">
              <el-option v-for="name in systemNames" :key="name" :label="name" :value="name" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="所属模块">
            <el-tree-select
              v-model="form.moduleId"
              :data="moduleTree"
              :props="{ label: 'moduleName', children: 'children', value: 'id' }"
              check-strictly
              clearable
              :disabled="!form.systemName"
              placeholder="不选就是系统级"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
      </el-row>
      <el-form-item label="标题">
        <el-input v-model="form.title" maxlength="300" show-word-limit placeholder="一句话说清验证什么，一条用例只验证一个检查点" />
      </el-form-item>
      <el-row :gutter="16">
        <el-col :span="8">
          <el-form-item label="优先级">
            <el-select v-model="form.priority" style="width: 100%">
              <el-option v-for="option in PRIORITY_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="类型">
            <el-select v-model="form.caseType" style="width: 100%">
              <el-option v-for="option in CASE_TYPE_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="维护人">
            <el-select v-model="form.ownerUserName" filterable style="width: 100%">
              <el-option v-for="user in options.users" :key="user.userName" :label="user.displayName || user.userName" :value="user.userName" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-form-item label="前置条件">
        <el-input v-model="form.preconditions" type="textarea" :rows="2" maxlength="5000" placeholder="带具体数据：账号、环境、已有的记录" />
      </el-form-item>
      <el-form-item label="操作步骤">
        <div class="steps">
          <el-table :data="form.steps" size="small" border>
            <el-table-column label="#" width="48" align="center">
              <template #default="{ $index }">{{ $index + 1 }}</template>
            </el-table-column>
            <el-table-column label="操作">
              <template #default="{ row }">
                <el-input v-model="row.action" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" maxlength="1000" placeholder="做什么" />
              </template>
            </el-table-column>
            <el-table-column label="这一步的预期" width="320">
              <template #default="{ row }">
                <el-input v-model="row.expected" type="textarea" :autosize="{ minRows: 1, maxRows: 4 }" maxlength="1000" placeholder="看到什么" />
              </template>
            </el-table-column>
            <el-table-column label="" width="112" align="center">
              <template #default="{ $index }">
                <el-button link size="small" :disabled="$index === 0" @click="moveStep($index, -1)">上移</el-button>
                <el-button link size="small" :disabled="$index === form.steps.length - 1" @click="moveStep($index, 1)">下移</el-button>
                <el-button link size="small" type="danger" @click="removeStep($index)">删除</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div class="steps-footer">
            <el-button size="small" @click="addStep">添加一步</el-button>
            <span class="muted">建议不超过七步；一行没写操作的步骤保存时会自动去掉。</span>
          </div>
        </div>
      </el-form-item>
      <el-form-item label="整体预期">
        <el-input v-model="form.expectedResult" type="textarea" :rows="2" maxlength="5000" placeholder="全部步骤做完后，系统整体应该是什么样" />
      </el-form-item>
      <el-form-item label="测试数据">
        <el-input v-model="form.dataRequirements" type="textarea" :rows="2" maxlength="2000" placeholder="这条用例需要什么数据：要造的、不能动的、要清理的" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.hint { margin-bottom: 14px; }
.steps { display: grid; gap: 8px; width: 100%; }
.steps-footer { display: flex; align-items: center; gap: 12px; }
.muted { font-size: 12px; color: #94a3b8; }
</style>
