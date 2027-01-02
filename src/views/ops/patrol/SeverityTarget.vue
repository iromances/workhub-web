<script setup lang="ts">
import { computed } from 'vue'
import type { automaticChoices } from './productionSeverity'
import { severityTone } from '@/views/intake/patrolDashboard'

const props = defineProps<{ label: string; choices: ReturnType<typeof automaticChoices>; editable?: boolean }>()
const value = defineModel<string>({ required: true })
const selected = computed(() => props.choices.find(item => item.value === value.value))
const pending = computed(() => !selected.value || selected.value.disabled || value.value === 'VERIFY')
const short = computed(() => selected.value?.disabled ? value.value + ' 停用' : pending.value ? '待核实' : value.value)
</script>

<template>
  <el-select
    v-if="editable" v-model="value" class="target" filterable :aria-label="label" :title="selected?.label"
    :class="{ inactive: selected?.disabled }" :fit-input-width="false" placeholder="选择结果"
  >
    <template #label>{{ short }}</template>
    <el-option v-for="item in choices" :key="item.value" :value="item.value" :label="item.label" :disabled="item.disabled" />
  </el-select>
  <el-tooltip v-else :content="selected?.label || '条款不可用'" placement="top" :show-after="200">
    <el-tag :type="pending ? 'info' : severityTone(value.slice(0, 2))" :aria-label="label" effect="plain">
      {{ pending ? '待核实' : value }}
    </el-tag>
  </el-tooltip>
</template>

<style scoped>
.target { width: 100%; min-width: 114px; }
.inactive :deep(.el-select__selected-item) { color: var(--el-color-warning-dark-2); }
</style>
