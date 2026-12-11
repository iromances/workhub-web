<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { saveAgent } from '@/api/agent'
import type { AgentConfiguration, AgentDefinition, AgentOptions } from '@/types/agent'
import { errorText, scopeKey, scopesFromKeys } from './agentPresentation'

/** 员工身份配置表单区块：自 AgentConfigDialog 抽出，字段与校验、保存接口不变，可嵌入配置页或弹窗。 */
const props = defineProps<{ agent: AgentDefinition | null; options: AgentOptions; disabled?: boolean }>()
const emit = defineEmits<{ saved: [AgentDefinition] }>()
const saving = ref(false)
const error = ref('')
const selectedScopes = ref<string[]>([])
/** 预警企微机器人地址（员工级）：留空表示不配；保存时原样提交，后端加密落库。 */
const alertWebhook = ref('')
const form = reactive<AgentConfiguration>({ name: '', description: '', providerConfigId: 0, model: null, scopes: [], maxSteps: 40, maxRunSeconds: 900, maxConcurrentRuns: 1, alertLevel: 'P0', alertChannels: ['INBOX'] })
const provider = computed(() => props.options.providers.find(item => item.id === form.providerConfigId))
const scopeOptions = computed(() => props.options.scopes.flatMap(line => line.environments.map(environment => ({
  value: `${line.businessLineCode}/${environment}`, label: `${line.businessLineName} / ${environment}`,
}))))
const wecomSelected = computed(() => !!form.alertChannels?.includes('WECOM'))

function init() {
  error.value = ''
  alertWebhook.value = props.agent?.alertWebhook ?? ''
  Object.assign(form, props.agent ? { alertLevel: 'P0', alertChannels: ['INBOX'], ...JSON.parse(JSON.stringify(props.agent.configuration)) } : {
    name: '', description: '', providerConfigId: 0, model: null, scopes: [], maxSteps: 40, maxRunSeconds: 900, maxConcurrentRuns: 1,
    alertLevel: 'P0', alertChannels: ['INBOX'],
  })
  form.alertLevel = form.alertLevel || 'P0'
  form.alertChannels = form.alertChannels?.length ? form.alertChannels : ['INBOX']
  // 表单未选接入时默认取第一个启用的接入
  if (!form.providerConfigId) {
    form.providerConfigId = props.options.providers.find(item => item.enabled)?.id || 0
  }
  selectedScopes.value = form.scopes.map(scopeKey)
}
watch(() => [props.agent?.id, props.agent?.version], init, { immediate: true })
watch(() => props.options.providers.map(item => `${item.id}:${item.enabled}`).join(','), () => {
  if (!form.providerConfigId) form.providerConfigId = props.options.providers.find(item => item.enabled)?.id || 0
})
async function submit() {
  if (!form.name.trim() || !form.description.trim() || !form.providerConfigId) { error.value = '请填写名称、描述并选择 AI 接入'; return }
  if (!form.model?.trim() && !provider.value?.defaultModel) { error.value = '请填写模型，或先为所选 AI 配置默认模型'; return }
  if (!form.alertChannels?.length) { error.value = '请至少选择一种预警方式'; return }
  const webhook = alertWebhook.value.trim()
  if (webhook && !/^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?\S+$/.test(webhook)) { error.value = '预警地址必须是企微机器人的 Webhook 地址'; return }
  saving.value = true
  error.value = ''
  try {
    // 地址留空即提交空串：表示清除（修改时缺省才是保持原值）
    const agent = await saveAgent(props.agent?.id || null, props.agent?.version ?? null, {
      ...form, name: form.name.trim(), model: form.model?.trim() || null, scopes: scopesFromKeys(selectedScopes.value),
    }, webhook)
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
      <el-form-item label="描述" required>
        <el-input v-model="form.description" type="textarea" :autosize="{ minRows: 8, maxRows: 24 }" maxlength="12000" placeholder="说明我是谁，主要职责是什么" />
      </el-form-item>
      <el-form-item label="AI 接入" required>
        <el-select :model-value="form.providerConfigId || undefined" placeholder="选择系统已配置的 AI" filterable @update:model-value="form.providerConfigId = $event ?? 0">
          <el-option v-for="item in options.providers" :key="item.id" :value="item.id" :disabled="!item.enabled" :label="`${item.name}${item.enabled ? '' : '（已停用）'}`" />
        </el-select>
      </el-form-item>
      <el-form-item label="模型"><el-input v-model="form.model" maxlength="128" placeholder="留空使用默认模型" /></el-form-item>
      <el-form-item label="业务范围"><el-select v-model="selectedScopes" multiple filterable placeholder="留空允许所有已启用业务线及其环境"><el-option v-for="scope in scopeOptions" :key="scope.value" :value="scope.value" :label="scope.label" /></el-select></el-form-item>
      <el-form-item label="预警级别">
        <el-select v-model="form.alertLevel">
          <el-option value="P0" label="P0（仅最高级）" />
          <el-option value="P1" label="P1（P0 及 P1）" />
          <el-option value="P2" label="P2（全部级别）" />
        </el-select>
        <p class="alert-hint">巡检报告出现 ≥ 该级别的问题才触发预警。</p>
      </el-form-item>
      <el-form-item label="预警方式">
        <el-checkbox-group v-model="form.alertChannels">
          <el-checkbox value="INBOX">站内信</el-checkbox>
          <el-checkbox value="WECOM">企微机器人</el-checkbox>
        </el-checkbox-group>
        <p class="alert-hint">选企微机器人后，在下方填写群机器人的 Webhook 地址。</p>
      </el-form-item>
      <el-form-item v-if="wecomSelected" label="预警机器人">
        <el-input v-model="alertWebhook" maxlength="600" placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…" />
        <p class="alert-hint">在企微群「添加群机器人」里复制 Webhook 地址；平台加密保存，留空则不推送企微。</p>
      </el-form-item>
      <div class="limits">
        <el-form-item label="行动上限"><el-input-number v-model="form.maxSteps" :min="1" :max="200" /></el-form-item>
        <el-form-item label="时长（秒）"><el-input-number v-model="form.maxRunSeconds" :min="30" :max="14400" /></el-form-item>
        <el-form-item label="并行轮次"><span>同一员工串行</span></el-form-item>
      </div>
    </el-form>
  </div>
</template>

<style scoped>
.el-select { width: 100%; }
.feedback { margin-bottom: 16px; }
.limits { display: grid; grid-template-columns: repeat(2, 1fr); }
.alert-hint { color: var(--el-text-color-secondary); font-size: 12px; margin: 4px 0 0; }
@media (max-width: 700px) { .limits { grid-template-columns: 1fr; } }
</style>
