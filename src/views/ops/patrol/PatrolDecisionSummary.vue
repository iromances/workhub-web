<script setup lang="ts">
import { computed } from 'vue'
import { severityTone } from '@/views/intake/patrolDashboard'
import { localTime } from '@/views/agent/agentPresentation'
import type { PatrolAssessment, PatrolGrade, PatrolRoute, PatrolTiming } from '@/types/patrol-assessment'
import { TIMING, NATURES, TARGETS } from './patrolAssessment'
import { DEFAULT_OVERDUE_REMINDER_MINUTES } from './patrolConfig'

const props = defineProps<{
  grade?: PatrolGrade
  timing: PatrolTiming
  route?: PatrolRoute
  assessment?: PatrolAssessment
  trial?: boolean
}>()
const showP0Route = computed(() => {
  const a = props.assessment
  if (!a) return props.grade?.currentSeverity === 'P0'
  return a.currentSeverity === 'P0' && a.verificationStatus === 'VERIFIED' && a.alertAllowed
    && a.activeKey === 0 && !a.resolvedAt && !a.restrictedKey && !['UNVERIFIED', 'RECURRENCE'].includes(a.handlingStatus)
})
const deadlines = computed(() => (Object.keys(TIMING) as (keyof PatrolTiming)[]).flatMap(key => {
  const value = props.timing[key]
  return typeof value === 'string' && value ? [{ label: TIMING[key], at: value }] : []
}))
</script>

<template>
  <div class="decision-summary">
    <template v-if="grade">
      <div class="result-line">
        <strong>{{ trial ? '本次试算' : '本次规则结果' }}</strong>
        <el-tag :type="grade.immediate ? 'danger' : severityTone(grade.currentSeverity || '')">
          {{ grade.observation ? '正常观察' : grade.currentSeverity || '待核实' }}
        </el-tag>
        <span v-if="grade.nature">{{ NATURES[grade.nature] }}</span>
        <span v-if="grade.alertSeverity">预警 {{ grade.alertSeverity }}</span>
        <span>建议 {{ grade.suggestedSeverity === 'UNASSESSED' ? '未定级' : grade.suggestedSeverity || '—' }}</span>
        <small>{{ grade.ruleVersion }} · {{ localTime(grade.assessedAt) }}</small>
      </div>
      <p v-if="!grade.matchedRules.length && !grade.missingFacts.length">{{ grade.reason }}</p>
      <p v-for="hit in grade.matchedRules" :key="hit.rule"><b>{{ hit.rule }} {{ hit.severity }}</b>　{{ hit.basis }}</p>
      <p v-if="grade.missingFacts.length" class="warn">待补充　{{ grade.missingFacts.join('、') }}</p>
      <p v-if="grade.waitSeconds != null" :class="{ danger: grade.immediate }">
        {{ grade.immediate ? '立即行动' : '可等待' }}　{{ grade.waitSeconds }} 秒　预计失效 {{ localTime(grade.failureAt) }}
      </p>
      <p v-if="grade.nextEvaluateAt">下次重评　{{ localTime(grade.nextEvaluateAt) }}</p>
    </template>
    <div v-if="deadlines.length" class="deadlines">
      <div v-for="time in deadlines" :key="time.label"><small>{{ time.label }}</small><b>{{ localTime(time.at) }}</b></div>
    </div>
    <p v-if="timing.calendarMissing" class="warn">工作日历未确认，响应时间只作提醒</p>
    <template v-if="route">
      <p>匹配范围　{{ route.matchedScope || '默认策略' }}　策略 {{ route.policyVersion }}
        <template v-if="route.targetType"> · {{ TARGETS[route.targetType] || route.targetType }}</template>
        <template v-if="timing.calendarVersion"> · {{ timing.calendarVersion }}</template>
      </p>
      <template v-if="showP0Route">
        <p>通知渠道　{{ route.channels.map(c => c === 'INBOX' ? '站内信' : '企微机器人').join('、') || '无' }}
          · 超时提醒间隔 {{ route.overdueReminderMinutes ?? DEFAULT_OVERDUE_REMINDER_MINUTES }} 分钟
        </p>
        <p v-if="route.channels.includes('INBOX')">站内收件人　{{ route.recipients.join('、') || '未配置' }}</p>
      </template>
      <p v-else>巡检通知　仅记录</p>
      <p v-if="showP0Route && route.gaps.length" class="warn">{{ route.gaps.join('。') }}</p>
    </template>
  </div>
</template>

<style scoped>
.decision-summary { font-size: 13px; line-height: 1.65; color: var(--el-text-color-regular); overflow-wrap: anywhere; }
.result-line { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
p { margin: 6px 0; }
small { font-size: 12px; color: var(--el-text-color-secondary); }
.deadlines { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; margin: 12px 0; }
.deadlines div { background: var(--el-fill-color-light); padding: 8px 12px; border-radius: 5px; display: grid; gap: 2px; }
.warn { color: #965405; }
.danger { color: #bb2424; font-weight: 600; }
</style>
