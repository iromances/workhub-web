<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AgentChatActivity } from '@/types/agent'
import type { AgentEvent } from '@/types/agent'
import { eventLabels, eventSummary, localTime, prettyPayload } from './agentPresentation'
import { monitorEvidence } from './agentMonitorEvidence'
import AgentMonitorResults from './AgentMonitorResults.vue'

/**
 * 对话轮次的过程明细折叠区：SSE activity 事件（实时）+ 运行事件列表（CHAT_ACTIVITY 落库，复用 agentPresentation 展示）；
 * 本轮跑过业务监测正式批次时附规则结果表。forceOpen 为 true 时展开（中断消息的“查看运行详情”）。
 */
const props = defineProps<{ activities: AgentChatActivity[]; events: AgentEvent[] | null; loading: boolean; forceOpen?: boolean }>()
const emit = defineEmits<{ load: [] }>()
const open = ref(false)
const totalCount = computed(() => (props.activities.length ? props.activities.length : 0) + (props.events?.length ?? 0))
const monitorResults = computed(() => (props.events ? monitorEvidence(props.events) : []))
watch(() => props.forceOpen, value => {
  if (value && !open.value) {
    open.value = true
    emit('load')
  }
}, { immediate: true })
function toggle() {
  open.value = !open.value
  if (open.value) emit('load')
}
</script>

<template>
  <div class="activity-panel">
    <button type="button" class="panel-toggle" :aria-expanded="open" @click="toggle">
      {{ open ? '收起过程明细' : `过程明细${totalCount ? `（${totalCount} 项）` : ''}` }}
    </button>
    <div v-if="open" class="panel-body" v-loading="loading">
      <p v-if="!activities.length && !events?.length && !loading" class="empty-hint">暂无过程记录</p>
      <template v-if="monitorResults.length">
        <div class="panel-section-title">业务监测正式批次</div>
        <AgentMonitorResults :batches="monitorResults" />
      </template>
      <template v-if="activities.length">
        <div class="panel-section-title">实时活动</div>
        <ul class="activity-list">
          <li v-for="(activity, index) in activities" :key="`${activity.kind}-${index}`">
            <strong>{{ activity.label || activity.kind || '活动' }}</strong>
            <p v-if="activity.detail" class="activity-detail">{{ activity.detail }}</p>
          </li>
        </ul>
      </template>
      <template v-if="events?.length">
        <div class="panel-section-title">运行事件</div>
        <ul class="activity-list">
          <li v-for="event in events" :key="event.id">
            <strong>{{ eventLabels[event.kind] || event.kind }}</strong>
            <span class="event-time">{{ localTime(event.createdAt) }}</span>
            <p v-if="eventSummary(event.payloadJson)" class="activity-detail">{{ eventSummary(event.payloadJson) }}</p>
            <details><summary>查看记录</summary><pre>{{ prettyPayload(event.payloadJson) }}</pre></details>
          </li>
        </ul>
      </template>
    </div>
  </div>
</template>

<style scoped>
.activity-panel { margin-top: 10px; border-top: 1px dashed #e4eaee; padding-top: 8px; }
.panel-toggle { border: none; background: none; padding: 0; font-size: 12px; color: #2b6b57; cursor: pointer; }
.panel-toggle:hover { text-decoration: underline; }
.panel-body { margin-top: 8px; background: #f8fafb; border: 1px solid #e8eef1; border-radius: 8px; padding: 10px 12px; }
.panel-section-title { font-size: 11px; color: #637582; margin: 6px 0; }
.activity-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.activity-list li { font-size: 12px; color: #344b5a; overflow-wrap: anywhere; }
.activity-list strong { font-weight: 600; }
.event-time { margin-left: 8px; color: #93a3ad; font-size: 11px; }
.activity-detail { margin: 2px 0 0; color: #637582; white-space: pre-wrap; overflow-wrap: anywhere; }
.empty-hint { margin: 0; font-size: 12px; color: #93a3ad; }
summary { color: #64748b; font-size: 12px; cursor: pointer; margin-top: 4px; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; max-height: 300px; overflow: auto; padding: 10px; background: #f1f4f6; border-radius: 6px; font-size: 12px; }
</style>
