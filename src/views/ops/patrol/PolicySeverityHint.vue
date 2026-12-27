<script setup lang="ts">
import { computed } from 'vue'
import type { NotifyPolicyPayload } from '@/types/patrol'
import { POLICY_GRADE_RULES } from './patrolConfig'
import { findProductionRules, includesProduction, productionExclusions, productionLevels, PRODUCTION_EDITION } from './productionSeverity'

const props = defineProps<{ severity: NotifyPolicyPayload['severity']; environment?: string; disabled?: boolean }>()
const rule = computed(() => props.severity && POLICY_GRADE_RULES[props.severity])
const production = computed(() => includesProduction(props.environment))
const entries = computed(() => props.severity && production.value ? findProductionRules(props.severity) : [])
</script>

<template>
  <el-tooltip
    placement="right" effect="light" :trigger="['hover', 'focus']" :trigger-keys="[]"
    :show-after="180" :hide-after="80" :disabled="disabled || !rule"
  >
    <template #content>
      <section v-if="production && severity" class="grade-hint">
        <strong>{{ severity }} {{ productionLevels[severity].label }} · 生产复核 {{ PRODUCTION_EDITION }}</strong>
        <p>{{ productionLevels[severity].summary }}</p>
        <dl class="rules">
          <template v-for="entry in entries" :key="entry.id">
            <dt>{{ entry.id }}</dt>
            <dd>
              {{ entry.title }}
              <div v-if="['P0-04', 'P1-05', 'P2-01'].includes(entry.id)" class="detail">{{ entry.basis }}</div>
              <div v-if="productionExclusions[entry.id]" class="detail">{{ productionExclusions[entry.id] }}</div>
            </dd>
          </template>
        </dl>
        <footer>多条命中取最高级。证据要求与非任务风险见「分级标准」。自动分级以实际试算为准。</footer>
      </section>
      <section v-else-if="rule" class="grade-hint">
        <strong>{{ severity }} 判定规则</strong>
        <p>巡检自动分级时，多项命中取最高级，证据不足需核实。</p>
        <dl>
          <dt>实际影响</dt><dd>{{ rule.actual }}</dd>
          <template v-if="rule.forced">
            <dt>已核实事实</dt><dd>{{ rule.forced }}</dd>
          </template>
          <template v-if="rule.improvement">
            <dt>纯改进</dt><dd>{{ rule.improvement }}</dd>
          </template>
          <dt>能预测失效时间</dt>
          <dd><div v-for="line in rule.time" :key="line">{{ line }}</div></dd>
          <dt>无法预测时间<br>看未来 30 天</dt>
          <dd><div v-for="line in rule.likelihood" :key="line">{{ line }}</div></dd>
        </dl>
        <footer>
          剩余时间 = 距预计失效的时间 − 处置、验证和缓冲耗时。
          <div v-if="severity === 'P2' || severity === 'P3'">判为低概率须有已验证的保护措施。</div>
        </footer>
      </section>
    </template>
    <slot />
  </el-tooltip>
</template>

<style scoped>
.grade-hint { width: min(440px, 78vw); max-height: 70vh; overflow-y: auto; overscroll-behavior: contain; font-size: 13px; line-height: 1.6; color: var(--el-text-color-regular); }
.grade-hint strong { font-size: 15px; color: var(--el-text-color-primary); }
.grade-hint p { margin: 3px 0 10px; }
.grade-hint dl { display: grid; grid-template-columns: max-content 1fr; gap: 7px 12px; margin: 0; }
.grade-hint dt { font-weight: 600; color: var(--el-text-color-primary); }
.grade-hint dd { margin: 0; }
.grade-hint .rules { gap: 3px 10px; }
.detail { font-size: 12px; color: var(--el-text-color-regular); }
.grade-hint footer { margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--el-border-color-light); font-size: 12px; }
</style>
