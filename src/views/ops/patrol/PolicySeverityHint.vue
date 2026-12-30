<script setup lang="ts">
import type { PatrolLevel } from '@/types/patrol-assessment'
import { usePatrolStandardStore } from '@/stores/patrolStandard'
import SeverityReference from './SeverityReference.vue'

defineProps<{ severity: PatrolLevel | ''; environment?: string; disabled?: boolean }>()
const standards = usePatrolStandardStore()
</script>

<template>
  <el-tooltip
    placement="right" effect="light" :trigger="['hover', 'focus']" :trigger-keys="[]"
    :show-after="180" :hide-after="100" :disabled="disabled || !severity" @before-show="standards.load()"
  >
    <template #content>
      <SeverityReference v-if="severity" :severity="severity" :environment="environment" />
    </template>
    <slot />
  </el-tooltip>
</template>
