<script setup lang="ts">
import { ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { TestModuleResponse } from '@/types/test'
import type { TestHubImportResult } from '@/types/testGeneration'
import { importFromTestHub } from '@/api/testGeneration'
import { fetchTestModules, fetchTestSystemNames } from '@/api/test'
import { PRIORITY_OPTIONS, testErrorText } from '@/views/test/caseLibrary'
import { testHubFormError, testHubResultText } from './generationLogic'

/**
 * 从 TestHub 一次性导入 AI 用例（REQ-e28a2785，Design 3.5 ⑤）。账号密码只在这次请求里用，后端不落库、不写日志。
 * 先预览看一眼，再确认导入；按来源编号去重，导过的会跳过。
 */
const props = defineProps<{ intakeId: number; businessLineCode: string | null }>()
const visible = defineModel<boolean>({ default: false })
const emit = defineEmits<{ imported: [count: number] }>()

const submitting = ref(false)
const baseUrl = ref('')
const username = ref('')
const password = ref('')
const project = ref('')
const systemName = ref('')
const moduleId = ref<number | null>(null)
const systemNames = ref<string[]>([])
const moduleTree = ref<TestModuleResponse[]>([])
const result = ref<TestHubImportResult | null>(null)

const priorityLabel = (priority: string | null) => PRIORITY_OPTIONS.find((item) => item.value === priority)?.label ?? priority ?? '—'

watch(
  visible,
  async (open) => {
    if (!open) return
    // 每次打开都清空，密码不留上一次的
    baseUrl.value = ''
    username.value = ''
    password.value = ''
    project.value = ''
    systemName.value = ''
    moduleId.value = null
    result.value = null
    try {
      systemNames.value = props.businessLineCode ? await fetchTestSystemNames(props.businessLineCode) : []
    } catch {
      systemNames.value = []
    }
  },
  { immediate: true },
)

watch(systemName, async (name) => {
  moduleId.value = null
  moduleTree.value = []
  if (!props.businessLineCode) return
  try {
    moduleTree.value = await fetchTestModules(props.businessLineCode, name || undefined)
  } catch {
    // 模块树读不到就不给选，落库时归到业务线级
  }
})

async function submit(previewOnly: boolean) {
  const error = testHubFormError(
    { baseUrl: baseUrl.value, username: username.value, password: password.value, project: project.value, previewOnly },
    props.businessLineCode,
  )
  if (error) {
    ElMessage.warning(error)
    return
  }
  submitting.value = true
  try {
    result.value = await importFromTestHub({
      baseUrl: baseUrl.value,
      username: username.value,
      password: password.value,
      project: project.value.trim() || null,
      businessLineCode: props.businessLineCode ?? '',
      systemName: systemName.value || null,
      moduleId: moduleId.value,
      intakeId: props.intakeId,
      previewOnly,
    })
    if (!previewOnly) {
      ElMessage.success(testHubResultText(result.value))
      visible.value = false
      emit('imported', result.value.imported)
    }
  } catch (failure) {
    ElMessage.error(testErrorText(failure, 'TestHub 导入失败'))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="从 TestHub 导入用例" width="820px" destroy-on-close>
    <el-form label-width="110px">
      <el-row :gutter="16">
        <el-col :span="16">
          <el-form-item label="TestHub 地址">
            <el-input v-model="baseUrl" maxlength="200" placeholder="例如 http://10.10.12.140:8000" />
          </el-form-item>
        </el-col>
        <el-col :span="8">
          <el-form-item label="项目编号">
            <el-input v-model="project" maxlength="64" placeholder="TestHub 里的项目编号（一个数字），不填就是全部" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="账号">
            <el-input v-model="username" maxlength="64" autocomplete="off" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="密码">
            <el-input v-model="password" type="password" show-password maxlength="128" autocomplete="new-password" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="归属系统">
            <el-select v-model="systemName" clearable filterable allow-create placeholder="不选就是业务线级" style="width: 100%">
              <el-option v-for="name in systemNames" :key="name" :label="name" :value="name" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="归属模块">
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
    <p class="muted">账号密码只在这一次请求里用，不会保存。导入的用例是草稿、来源记为导入，并挂到当前需求；以前导过的按来源编号跳过。</p>

    <template v-if="result?.preview">
      <p class="text">{{ testHubResultText(result) }}。前 {{ result.sample.length }} 条：</p>
      <el-table :data="result.sample" size="small" border max-height="280">
        <el-table-column prop="title" label="标题" min-width="220" show-overflow-tooltip />
        <el-table-column label="步骤数" width="70">
          <template #default="{ row }">{{ row.steps.length }}</template>
        </el-table-column>
        <el-table-column label="优先级" width="90">
          <template #default="{ row }">{{ priorityLabel(row.priority) }}</template>
        </el-table-column>
        <el-table-column prop="dataRequirements" label="数据要求" min-width="140" show-overflow-tooltip />
      </el-table>
    </template>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :loading="submitting" @click="submit(true)">先预览</el-button>
      <el-button type="primary" :loading="submitting" @click="submit(false)">{{ result?.preview ? `确认导入 ${result.total} 条` : '直接导入' }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.muted { font-size: 12px; color: #94a3b8; }
.text { margin: 10px 0 6px; font-size: 13px; }
</style>
