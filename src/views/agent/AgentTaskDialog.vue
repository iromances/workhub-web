<script setup lang="ts">
import { ref } from 'vue'
import type { AgentDefinition, AgentOptions, AgentTask } from '@/types/agent'
import AgentTaskSettingsForm from './AgentTaskSettingsForm.vue'

/** 执行设置弹窗外壳：表单区块见 AgentTaskSettingsForm（destroy-on-close 保证每次打开重置）。 */
defineProps<{ modelValue: boolean; agent: AgentDefinition | null; options: AgentOptions; task: AgentTask | null }>()
const emit = defineEmits<{ 'update:modelValue': [boolean]; saved: [AgentTask] }>()
const form = ref<InstanceType<typeof AgentTaskSettingsForm> | null>(null)
function onSaved(task: AgentTask) {
  emit('saved', task)
  emit('update:modelValue', false)
}
</script>

<template>
  <el-drawer :model-value="modelValue" :title="`执行设置 · ${agent?.configuration.name || ''}`" direction="rtl" size="min(860px, 94vw)" destroy-on-close @update:model-value="emit('update:modelValue', $event)">
    <AgentTaskSettingsForm ref="form" :agent="agent" :options="options" :task="task" @saved="onSaved" />
    <template #footer>
      <div class="drawer-footer">
        <el-button @click="emit('update:modelValue', false)">取消</el-button>
        <el-button type="primary" :loading="form?.saving" @click="form?.submit()">保存设置</el-button>
      </div>
    </template>
  </el-drawer>
</template>

<style scoped>
.drawer-footer { display: flex; justify-content: flex-end; gap: 0; }
:global(.el-drawer__body) { padding-top: 8px; overflow-y: auto; }
:global(.el-drawer__footer) { border-top: 1px solid var(--el-border-color-lighter); padding: 12px 20px; }
</style>
