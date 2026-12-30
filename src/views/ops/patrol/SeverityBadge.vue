<script setup lang="ts">
import { computed } from 'vue'
import { usePatrolStandardStore } from '@/stores/patrolStandard'
import SeverityReference from './SeverityReference.vue'
import { localTime } from '@/views/agent/agentPresentation'
import { severityTone } from '@/views/intake/patrolDashboard'
import { explainHit, ruleNames, type LevelHint } from './severityBasis'

const props = defineProps<{ hint: LevelHint; dark?: boolean; environment?: string }>()
const standards = usePatrolStandardStore()
const showReference = computed(() => props.environment?.trim().toUpperCase() === 'PROD' && props.hint.severity)
const basis = computed(() => props.hint.basis?.severity === props.hint.severity ? props.hint.basis : undefined)
const hits = computed(() => basis.value?.hits.filter(hit => hit.severity === props.hint.severity) ?? [])
</script>

<template>
  <el-tooltip placement="right" effect="light" :trigger="['hover', 'focus']" :trigger-keys="[]" :show-after="180" :hide-after="80"
    @before-show="showReference && standards.load()">
    <template #content>
      <section class="basis">
        <strong>{{ hint.severity ? hint.severity + ' 判级依据' : '未定级' }}</strong>
        <p v-if="hint.ticketId">本轮无可见的确认级别，显示关联工单 #{{ hint.ticketId }} 的级别。</p>
        <p v-if="basis?.downgraded">已审批降级{{ basis.approvalReason ? ' · ' + basis.approvalReason : '' }}</p>
        <div v-for="(hit, i) in hits" :key="i" class="hit">
          <b>{{ hit.rule }} · {{ ruleNames[hit.rule] || '判级规则' }}</b>
          <div>{{ explainHit(hit.rule, hit.basis) }}</div>
        </div>
        <p v-if="hint.note">{{ hint.note }}</p>
        <p v-else-if="!hits.length && !basis?.downgraded">暂无可查看的判级记录。</p>
        <p v-if="hint.summary">工单问题摘要 · {{ hint.summary }}</p>
        <p v-if="basis?.latestSeverity && basis.latestSeverity !== hint.severity">
          最近评估为 {{ basis.latestSeverity }}，当前仍保留 {{ hint.severity }}。
        </p>
        <footer v-if="basis?.assessedAt">评估于 {{ localTime(basis.assessedAt) }} · 规则 {{ basis.ruleVersion }}</footer>
        <SeverityReference v-if="showReference" :severity="showReference" compact />
      </section>
    </template>
    <span tabindex="0" class="level-label">
      <el-tag v-if="hint.severity" :type="severityTone(hint.severity)" size="small" :effect="dark ? 'dark' : 'light'">
        {{ hint.severity }}
      </el-tag>
      <small v-if="hint.ticketId">工单</small>
      <span v-if="!hint.severity" aria-label="暂无确认级别">—</span>
    </span>
  </el-tooltip>
</template>

<style scoped>
.level-label { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; color: var(--el-text-color-regular); cursor: help; }
.level-label:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
.basis { max-width: min(350px, 76vw); max-height: 60vh; overflow: auto; overflow-wrap: anywhere; font-size: 13px; line-height: 1.6; color: var(--el-text-color-regular); }
.basis strong, .basis b { color: var(--el-text-color-primary); }
.basis strong { font-size: 15px; }
.basis p, .hit { margin: 6px 0 0; }
.basis footer { margin-top: 8px; padding-top: 6px; border-top: 1px solid var(--el-border-color-light); font-size: 12px; }
</style>
