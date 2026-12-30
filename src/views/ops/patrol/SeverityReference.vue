<script setup lang="ts">
import { computed } from 'vue'
import type { PatrolLevel } from '@/types/patrol-assessment'
import { usePatrolStandardStore } from '@/stores/patrolStandard'
import { includesProduction, referenceText } from './productionSeverity'

const props = defineProps<{ severity: PatrolLevel; environment?: string; compact?: boolean }>()
const standards = usePatrolStandardStore()
const describe = computed(() => referenceText(standards.current))
const level = computed(() => standards.current?.content.levels.find(item => item.code === props.severity))
const rules = computed(() => level.value?.rules.filter(rule => rule.enabled) ?? [])
</script>

<template>
  <section class="reference" :class="{ compact }">
    <template v-if="level && standards.current">
      <strong>{{ level.code }} {{ level.label }} · 生产复核标准 V{{ standards.current.revision }}</strong>
      <p v-if="!includesProduction(environment)" class="muted">当前是非生产环境，以下生产标准仅供对照。</p>
      <p>{{ describe(level.summary) }}</p>
      <p v-if="compact" class="muted">当前标准仅供复核。本条命中以已保存的判级记录为准。</p>
      <component :is="compact ? 'details' : 'div'">
        <summary v-if="compact">查看本级 {{ rules.length }} 条规则</summary>
        <dl>
          <template v-for="rule in rules" :key="rule.id">
            <dt>{{ rule.id }}</dt>
            <dd>
              <b>{{ describe(rule.title) }}</b>
              <div>{{ describe(rule.basis) }}</div>
              <div v-if="rule.exclusion" class="muted">排除情形　{{ describe(rule.exclusion) }}</div>
            </dd>
          </template>
        </dl>
        <p class="muted">补充说明和非任务风险详见「分级标准」。</p>
      </component>
    </template>
    <span v-else-if="standards.failed">分级标准加载失败，请重新打开。</span>
    <span v-else>正在读取分级标准…</span>
  </section>
</template>

<style scoped>
.reference { width: min(430px, 77vw); max-height: 65vh; overflow-y: auto; overscroll-behavior: contain; font-size: 13px; color: var(--el-text-color-regular); line-height: 1.55; overflow-wrap: anywhere; white-space: pre-line; }
.reference.compact { max-height: none; width: auto; overflow: visible; margin-top: 9px; padding-top: 7px; border-top: 1px solid var(--el-border-color); }
strong { color: var(--el-text-color-primary); font-size: 14px; }
p { margin: 4px 0 0; }
summary { margin-top: 4px; color: var(--el-color-primary); cursor: pointer; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 10px; margin: 10px 0; }
dt { color: var(--el-color-primary); font-weight: 600; }
dd { margin: 0; min-width: 0; }
.muted { color: var(--el-text-color-regular); font-size: 12px; }
</style>
