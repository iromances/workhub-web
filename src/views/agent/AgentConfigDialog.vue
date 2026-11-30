<script setup lang="ts">
import { ref } from 'vue'
import type { AgentDefinition, AgentOptions } from '@/types/agent'
import AgentConfigForm from './AgentConfigForm.vue'

/** 创建/配置 Agent 的弹窗外壳：表单区块见 AgentConfigForm（destroy-on-close 保证每次打开重置）。 */
defineProps<{ modelValue: boolean; agent: AgentDefinition | null; options: AgentOptions }>()
const emit = defineEmits<{ 'update:modelValue': [boolean]; saved: [AgentDefinition] }>()
const form = ref<InstanceType<typeof AgentConfigForm> | null>(null)
function onSaved(agent: AgentDefinition) {
  emit('saved', agent)
  emit('update:modelValue', false)
}
</script>

<template>
  <el-drawer :model-value="modelValue" :title="agent ? '配置 Agent' : '创建 Agent'" direction="rtl" size="min(1100px, 92vw)" destroy-on-close @update:model-value="emit('update:modelValue', $event)">
    <AgentConfigForm ref="form" :agent="agent" :options="options" @saved="onSaved" />
    <template #footer>
      <div class="drawer-footer"><el-button @click="emit('update:modelValue', false)">取消</el-button><el-button type="primary" :loading="form?.saving" @click="form?.submit()">保存</el-button></div>
    </template>
  </el-drawer>
</template>

<style scoped>
.drawer-footer { display: flex; justify-content: flex-end; }
:global(.el-drawer__body) { padding-top: 8px; overflow-y: auto; }
:global(.el-drawer__footer) { border-top: 1px solid var(--el-border-color-lighter); padding: 12px 20px; }
</style>
