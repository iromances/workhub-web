<script setup lang="ts">
import { computed, inject, onMounted, ref, type Ref } from 'vue'
import { useRoute } from 'vue-router'
import { fetchAgentDutyTask, fetchAgentOptions } from '@/api/agent'
import type { AgentDefinition, AgentOptions, AgentTask } from '@/types/agent'
import AgentConfigForm from './AgentConfigForm.vue'
import AgentTaskSettingsForm from './AgentTaskSettingsForm.vue'
import { errorText, localTime } from './agentPresentation'

/** 配置子页：原配置弹窗与执行设置弹窗的表单改为页内区块（字段与校验、保存接口不变）；非归属人且无 agent:manage 时只读。 */
const route = useRoute()
const agent = inject<Ref<AgentDefinition | null>>('workspaceAgent', ref(null))
const canEdit = inject<Ref<boolean>>('workspaceCanEdit', ref(false))
const agentId = computed(() => String(route.params.agentId || ''))

const options = ref<AgentOptions>({ providers: [], scopes: [], positions: [] })
const dutyTask = ref<AgentTask | null>(null)
const dutyError = ref('')
const loading = ref(false)
const configForm = ref<InstanceType<typeof AgentConfigForm> | null>(null)
const taskForm = ref<InstanceType<typeof AgentTaskSettingsForm> | null>(null)

async function load() {
  if (!agentId.value) return
  loading.value = true
  dutyError.value = ''
  try {
    const [optionsResult, duty] = await Promise.all([
      fetchAgentOptions(),
      fetchAgentDutyTask(agentId.value).then(task => ({ task, error: '' }), (cause: unknown) => ({ task: null, error: errorText(cause) })),
    ])
    options.value = optionsResult
    dutyTask.value = duty.task
    dutyError.value = duty.error
  } finally { loading.value = false }
}
function onAgentSaved(updated: AgentDefinition) {
  // 外壳持有的员工信息同步刷新（标题、状态等）
  if (agent.value && updated.id === agent.value.id) agent.value = updated
}
function onTaskSaved(task: AgentTask) { dutyTask.value = task }
onMounted(load)
</script>

<template>
  <div class="agent-settings" v-loading="loading">
    <el-alert v-if="!canEdit" title="仅员工归属人或管理员可修改配置，当前为只读。" type="info" :closable="false" show-icon class="feedback" />
    <p v-if="agent" class="settings-meta">归属人 {{ agent.ownerName }} · {{ agent.enabled ? '已启用' : '已停用' }} · 更新于 {{ localTime(agent.updatedAt) }}</p>

    <section class="settings-section">
      <header class="section-head">
        <div><h3>基本配置</h3><p class="section-hint">身份、岗位、职责、授权范围与模型；保存后下一轮对话即按新配置执行。</p></div>
        <el-button v-if="canEdit" type="primary" :loading="configForm?.saving" @click="configForm?.submit()">保存配置</el-button>
      </header>
      <AgentConfigForm v-if="agent" ref="configForm" :agent="agent" :options="options" :disabled="!canEdit" @saved="onAgentSaved" />
      <p v-else class="section-hint">正在读取员工信息…</p>
    </section>

    <section class="settings-section">
      <header class="section-head">
        <div><h3>执行设置</h3><p class="section-hint">职责执行任务（任务轮次）的工作目标、产物与调度；对话轮次的时间预算同样取自这里。</p></div>
        <el-button v-if="canEdit && dutyTask" type="primary" :loading="taskForm?.saving" @click="taskForm?.submit()">保存设置</el-button>
      </header>
      <el-alert v-if="dutyError" :title="`执行设置读取失败：${dutyError}`" type="error" :closable="false" show-icon class="feedback" />
      <AgentTaskSettingsForm v-else-if="agent && dutyTask" ref="taskForm" :agent="agent" :options="options" :task="dutyTask" :disabled="!canEdit" @saved="onTaskSaved" />
      <p v-else class="section-hint">尚未初始化执行配置。</p>
    </section>
  </div>
</template>

<style scoped>
.agent-settings { display: grid; gap: 22px; }
.settings-meta { margin: 0; color: #6b7280; font-size: 12px; }
.settings-section { border: 1px solid #e4eaee; border-radius: 12px; padding: 18px 20px; background: #fff; }
.section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; margin-bottom: 14px; flex-wrap: wrap; }
.section-head h3 { margin: 0; font-size: 15px; }
.section-hint { margin: 6px 0 0; color: #6b7280; font-size: 12px; }
.feedback { margin: 0 0 12px; }
</style>
