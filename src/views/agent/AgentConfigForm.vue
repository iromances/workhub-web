<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import { fetchAgentConfigurationModels, saveAgent } from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentConfigurationModels, AgentDefinition, AgentOptions } from '@/types/agent'
import { errorText, scopeKey, scopesFromKeys } from './agentPresentation'
import { availableSelection, businessLineScopeOptions, modelFields, selectModel, type ModelSelection } from './agentModelChoice'

/** 创建抽屉与配置页共用。员工的模型和推理强度是新会话的默认设置（REQ-33693caf）。 */
const props = defineProps<{ agent: AgentDefinition | null; options: AgentOptions; disabled?: boolean }>()
const emit = defineEmits<{ saved: [AgentDefinition] }>()
const saving = ref(false)
const error = ref('')
const auth = useAuthStore()
/** 「更多设置」只在创建时、且只对管理员显示：只有管理员能创建平台数字员工，身份创建后不能再改（REQ-d3447596）。 */
const showEmployeeType = computed(() => !props.agent && auth.hasPermission('agent:manage'))
/** 是否平台数字员工；非管理员创建时不带类型，即私有员工。 */
const platform = ref(false)

const form = reactive({ name: '', description: '', position: '' })
const positions = computed(() => props.options.positions ?? [])
const businessLines = computed(() => businessLineScopeOptions(props.options.scopes))
/** 业务线下拉选中的是「业务线编码/环境」；保存时换回 scopes。员工原有的业务线已不在选项里时保留原值，原样回传。 */
const selectedScopes = ref<string[]>([])
const catalog = ref<AgentConfigurationModels>()
const catalogLoading = ref(false)
const catalogError = ref('')
let catalogEpoch = 0
// 只有主动选择才建立草稿。目录返回的生效值仅用于回显，不能覆盖原配置。
const draft = ref<ModelSelection | null>(null)
const modelName = computed(() => draft.value?.model ?? catalog.value?.currentModel ?? '')
const selected = computed(() => catalog.value?.models.find(item => item.name === modelName.value))
const levels = computed(() => selected.value?.reasoningLevels ?? [])
const reasoningLevel = computed(() => {
  if (!levels.value.length) return undefined
  return draft.value ? draft.value.reasoningLevel : catalog.value?.currentReasoningLevel
})
const unavailable = computed(() => draft.value
  ? !availableSelection(selected.value, draft.value)
  : !!props.agent && !!catalog.value && !catalog.value.currentAvailable)

// 原模型失效时只用占位文字，便于在其他可用选项中重新选择同名模型。
const modelPlaceholder = computed(() => {
  if (unavailable.value && modelName.value) return modelName.value
  if (props.agent && !catalog.value && catalogError.value) return '保留原设置'
  return '选择模型'
})

async function loadModels(forceRefresh = false) {
  const epoch = ++catalogEpoch
  catalogLoading.value = true
  catalogError.value = ''
  try {
    const result = await fetchAgentConfigurationModels(props.agent?.id, forceRefresh)
    if (epoch === catalogEpoch) catalog.value = result
  } catch {
    if (epoch === catalogEpoch) catalogError.value = '模型列表加载失败，请刷新重试。'
  } finally {
    if (epoch === catalogEpoch) catalogLoading.value = false
  }
}

watch([() => props.agent?.id, () => props.agent?.version], () => {
  error.value = ''
  const config = props.agent?.configuration
  form.name = config?.name ?? ''
  form.description = config?.description ?? ''
  form.position = config?.position ?? ''
  selectedScopes.value = (config?.scopes ?? []).map(scopeKey)
  platform.value = false
  draft.value = null
  catalog.value = undefined
  void loadModels()
}, { immediate: true })

function changeModel(name: string) {
  const option = catalog.value?.models.find(item => item.name === name)
  if (option) draft.value = selectModel(option)
}

function changeLevel(level: string) {
  draft.value = { model: modelName.value, reasoningLevel: level }
}

async function submit() {
  if (!form.name.trim()) { error.value = '请填写名称'; return }
  if (!form.description.trim()) { error.value = '请填写描述'; return }
  if (draft.value && catalogLoading.value) { error.value = '请等待模型列表加载完成'; return }
  if (draft.value && unavailable.value) { error.value = '请重新选择可用的模型和推理强度'; return }
  const employeeType = showEmployeeType.value ? (platform.value ? 'PLATFORM' : 'PRIVATE') : undefined
  saving.value = true
  error.value = ''
  try {
    const agent = await saveAgent(props.agent?.id || null, props.agent?.version ?? null,
      {
        ...modelFields(props.agent?.configuration, draft.value),
        name: form.name.trim(), description: form.description,
        scopes: scopesFromKeys(selectedScopes.value), position: form.position?.trim() || null,
      }, employeeType)
    ElMessage.success(props.agent ? 'Agent 配置已保存' : 'Agent 已创建，启用后即可对话')
    emit('saved', agent)
  } catch (cause) { error.value = errorText(cause) } finally { saving.value = false }
}
defineExpose({ submit, saving })
</script>

<template>
  <div class="config-form">
    <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon class="feedback" />
    <el-form label-width="100px" :disabled="saving || disabled" @submit.prevent="submit">
      <el-form-item label="名称" required><el-input v-model="form.name" maxlength="128" placeholder="例如：工作台巡检助手" /></el-form-item>
      <el-form-item label="岗位">
        <el-select v-model="form.position" clearable filterable placeholder="可选；说明员工的岗位类别">
          <el-option v-for="item in positions" :key="item.code" :value="item.code" :label="item.name" />
        </el-select>
      </el-form-item>
      <el-form-item label="业务线">
        <el-select v-model="selectedScopes" multiple filterable clearable placeholder="可选；留空表示不限业务线"
          :no-data-text="businessLines.length ? '没有匹配的业务线' : '暂无可选的业务线'">
          <el-option v-for="item in businessLines" :key="item.value" :value="item.value" :label="item.label" />
        </el-select>
      </el-form-item>
      <el-form-item label="描述" required>
        <el-input v-model="form.description" type="textarea" :autosize="{ minRows: 8, maxRows: 24 }" maxlength="12000" placeholder="说明我是谁，主要职责是什么" />
      </el-form-item>
      <div class="model-row">
        <el-form-item label="模型" required>
          <div class="model-picker">
            <el-select :model-value="unavailable ? undefined : modelName || undefined" filterable
              :placeholder="modelPlaceholder" :loading="catalogLoading" no-data-text="暂无可用模型"
              @update:model-value="changeModel">
              <el-option v-for="item in catalog?.models" :key="item.name" :label="item.name" :value="item.name" />
            </el-select>
            <el-button link type="primary" :icon="Refresh" :loading="catalogLoading" title="刷新模型列表"
              aria-label="刷新模型列表" @click="loadModels(true)" />
          </div>
        </el-form-item>
        <el-form-item label="推理强度">
          <el-select :model-value="reasoningLevel ?? undefined" :disabled="catalogLoading || !levels.length || unavailable"
            :placeholder="!modelName ? '请先选择模型' : '默认'" @update:model-value="changeLevel">
            <el-option v-for="level in levels" :key="level" :label="level" :value="level" />
          </el-select>
        </el-form-item>
      </div>
      <div class="model-feedback" role="status">
        <p v-if="catalogError">{{ catalogError }}</p>
        <p v-else-if="catalog && !catalog.models.length">暂无可用模型，请稍后刷新。</p>
        <p v-else-if="catalog?.partial">部分模型未能加载，可先选择已有模型或刷新重试。</p>
        <p v-if="unavailable">{{ draft ? '所选模型或推理强度已不可用，请重新选择模型。' : '原模型设置暂不可用，未重新选择时将保留原配置。' }}</p>
      </div>
      <el-collapse v-if="showEmployeeType" class="more-settings">
        <el-collapse-item name="type" title="更多设置">
          <el-checkbox v-model="platform">平台数字员工</el-checkbox>
          <p class="setting-hint">平台数字员工对所有用户开放使用，在 ZCode 通道使用公共 AI 密钥。私有员工使用归属人登记的个人 AI 密钥。身份创建后不能再修改。</p>
        </el-collapse-item>
      </el-collapse>
      <!-- 创建私有员工时提醒密钥规则：归属人不登记个人密钥，这个员工就无法执行（REQ-d3447596）。 -->
      <p v-if="!props.agent" class="setting-hint private-key-reminder">私有数字员工使用归属人在「我的」的 AI 配置里登记的 AIServer Key；归属人未登记时，这个员工无法执行。创建后可在「我的」里登记或验证密钥。</p>
    </el-form>
  </div>
</template>

<style scoped>
.el-select { width: 100%; }
.feedback { margin-bottom: 16px; }
.model-row { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); }
.model-picker { display: flex; align-items: center; gap: 8px; width: 100%; }
.model-picker .el-select { flex: 1; min-width: 0; }
.model-feedback { margin-left: 100px; color: var(--el-color-warning-dark-2); font-size: 12px; }
.model-feedback p { margin: 0 0 4px; }
.more-settings { margin-top: 8px; border-top: 1px solid var(--el-border-color-lighter); }
.more-settings :deep(.el-collapse-item__header) { font-weight: 600; }
.setting-hint { margin: 6px 0 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.6; }
@media (max-width: 760px) {
  .model-row { grid-template-columns: minmax(0, 1fr); }
}
</style>
