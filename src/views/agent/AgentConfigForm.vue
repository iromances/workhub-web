<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { saveAgent } from '@/api/agent'
import type { AgentConfiguration, AgentDefinition, AgentOptions } from '@/types/agent'
import { errorText, scopeKey, scopesFromKeys } from './agentPresentation'
import { businessLineScopeOptions, modelChoices, type AgentModelChoice } from './agentModelChoice'

/**
 * 员工配置表单区块：自 AgentConfigDialog 抽出，可嵌入配置页或弹窗。
 * 维护 名称、岗位、业务线、描述、模型 五项（REQ-33693caf）。数字员工没有预警级别、预警方式、并行轮次与预警机器人，
 * 巡检的通报由巡检的通报策略决定。业务线可选，留空表示不限；一条业务线在一个环境里算一项，与配置里的 scopes 一一对应。
 */
const props = defineProps<{ agent: AgentDefinition | null; options: AgentOptions; disabled?: boolean }>()
const emit = defineEmits<{ saved: [AgentDefinition] }>()
const saving = ref(false)
const error = ref('')

function defaults(): AgentConfiguration {
  return { name: '', description: '', providerConfigId: 0, model: null, scopes: [], position: null }
}
const form = reactive<AgentConfiguration>(defaults())
const positions = computed(() => props.options.positions ?? [])
const businessLines = computed(() => businessLineScopeOptions(props.options.scopes))
/** 业务线下拉选中的是「业务线编码/环境」；保存时换回 scopes。员工原有的业务线已不在选项里时保留原值，原样回传。 */
const selectedScopes = ref<string[]>([])
/**
 * 模型选项：每条接入配置一项。员工原来绑定的接入配置已被删除时补一项不可选的占位，避免下拉里只显示一个数字。
 * 接入配置列表还没加载到（空数组）时不补：占位与真实选项同值，组件会复用同一个选项而不刷新显示文字，
 * 所以占位用独立的 key，并且只在确实找不到时才出现。
 */
const choices = computed<AgentModelChoice[]>(() => {
  const items = modelChoices(props.options.providers)
  if (items.length && form.providerConfigId && !items.some(item => item.value === form.providerConfigId)) {
    items.push({ value: form.providerConfigId, model: '', providerName: '原接入配置已不存在', enabled: false, selectable: false, placeholder: true })
  }
  return items
})
const selected = computed(() => choices.value.find(item => item.value === form.providerConfigId))
/** 历史上单独指定过模型的员工：沿用原值；点「改用默认模型」或换一个模型后，改用接入配置的默认模型。 */
const legacyModel = computed(() => form.model?.trim() || '')

/** 下拉收起时显示的文字，也是搜索时匹配的文字。 */
function optionLabel(item: AgentModelChoice) {
  return `${item.model || '未配置默认模型'} · ${item.providerName}${item.enabled ? '' : '（已停用）'}`
}

function init() {
  error.value = ''
  Object.assign(form, defaults(), props.agent ? JSON.parse(JSON.stringify(props.agent.configuration)) : {})
  selectedScopes.value = (form.scopes ?? []).map(scopeKey)
}
watch(() => [props.agent?.id, props.agent?.version], init, { immediate: true })

function selectModel(id: number | undefined) {
  form.providerConfigId = id ?? 0
  form.model = null
}

async function submit() {
  if (!form.name.trim()) { error.value = '请填写名称'; return }
  if (!form.description.trim()) { error.value = '请填写描述'; return }
  if (!form.providerConfigId) { error.value = '请选择模型'; return }
  // 只在编辑历史员工时可能出现：所选接入配置没有默认模型，员工也没有单独指定模型
  if (!selected.value?.model && !legacyModel.value) { error.value = '所选模型未配置默认模型，请先在「系统 → AI 配置」中设置'; return }
  saving.value = true
  error.value = ''
  try {
    const agent = await saveAgent(props.agent?.id || null, props.agent?.version ?? null,
      { ...form, name: form.name.trim(), scopes: scopesFromKeys(selectedScopes.value), position: form.position?.trim() || null })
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
      <el-form-item label="模型" required>
        <el-select :model-value="form.providerConfigId || undefined" placeholder="选择模型" filterable :no-data-text="choices.length ? '没有匹配的模型' : '暂无可用模型'" @update:model-value="selectModel($event)">
          <el-option v-for="item in choices" :key="item.placeholder ? `missing-${item.value}` : item.value" :value="item.value" :label="optionLabel(item)" :disabled="!item.selectable">
            <span class="model-primary">{{ item.model || '未配置默认模型' }}</span>
            <span class="model-secondary">{{ item.providerName }}{{ item.enabled ? '' : '（已停用）' }}</span>
          </el-option>
        </el-select>
        <p v-if="choices.length" class="form-hint">来自「系统 → AI 配置」中各接入配置的默认模型。</p>
        <p v-else class="form-hint">暂无可用模型，请先在「系统 → AI 配置」的接入配置里设置默认模型。</p>
        <p v-if="legacyModel" class="form-hint">
          该员工此前单独指定了模型「{{ legacyModel }}」，保存后继续沿用。
          <el-button link type="primary" class="form-hint-action" @click="form.model = null">改用默认模型</el-button>
        </p>
      </el-form-item>
    </el-form>
  </div>
</template>

<style scoped>
.el-select { width: 100%; }
.feedback { margin-bottom: 16px; }
.form-hint { color: var(--el-text-color-secondary); font-size: 12px; margin: 4px 0 0; }
.form-hint + .form-hint { margin-top: 2px; }
.model-primary { color: var(--el-text-color-primary); }
.model-secondary { margin-left: 10px; color: var(--el-text-color-secondary); font-size: 12px; }
.form-hint-action { font-size: 12px; vertical-align: baseline; padding: 0; height: auto; }
</style>
