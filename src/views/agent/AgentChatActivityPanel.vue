<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowRight } from '@element-plus/icons-vue'
import type { AgentChatActivity } from '@/types/agent'
import type { AgentEvent, AgentRunAiKey } from '@/types/agent'
import { eventLabels, eventSummary, localTime, prettyPayload } from './agentPresentation'
import { monitorEvidence } from './agentMonitorEvidence'
import AgentMonitorResults from './AgentMonitorResults.vue'

/**
 * 对话轮次的过程明细折叠区：SSE activity 事件（实时）+ 运行事件列表（CHAT_ACTIVITY 落库，复用 agentPresentation 展示）；
 * 本轮跑过业务监测正式批次时附规则结果表。forceOpen 为 true 时展开（中断消息的“查看运行详情”）。
 * 收起时是一行带边框的摘要（REQ-a94537c5 参考图里的工具摘要行），配色取自 agentChat.css 的变量。
 */
const props = defineProps<{ activities: AgentChatActivity[]; events: AgentEvent[] | null; loading: boolean; forceOpen?: boolean; monitorOnly?: boolean; aiKey?: AgentRunAiKey | null }>()
const emit = defineEmits<{ load: [] }>()
const open = ref(false)
const visibleEvents = computed(() => (props.events ? props.events.filter(event => event.kind !== 'CHAT_THINKING') : null))
const totalCount = computed(() => (props.activities.length ? props.activities.length : 0) + (visibleEvents.value?.length ?? 0))
const monitorResults = computed(() => (visibleEvents.value ? monitorEvidence(visibleEvents.value) : []))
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
      <el-icon class="toggle-icon" :class="{ 'is-open': open }"><ArrowRight /></el-icon>
      <span v-if="monitorOnly">业务监测正式批次</span>
      <span v-else>{{ open ? '收起过程明细' : '过程明细' }}{{ totalCount ? ` · ${totalCount} 项` : '' }}</span>
    </button>
    <div v-if="open" class="panel-body" v-loading="loading">
      <p v-if="!monitorOnly && aiKey" class="empty-hint">本轮密钥：{{ aiKey.label }}</p>
      <p v-if="!activities.length && !visibleEvents?.length && !loading" class="empty-hint">暂无过程记录</p>
      <template v-if="monitorResults.length">
        <div v-if="!monitorOnly" class="panel-section-title">业务监测正式批次</div>
        <AgentMonitorResults :batches="monitorResults" />
      </template>
      <template v-if="!monitorOnly && activities.length">
        <div class="panel-section-title">实时活动</div>
        <ul class="activity-list">
          <li v-for="(activity, index) in activities" :key="`${activity.kind}-${index}`">
            <strong>{{ activity.label || activity.kind || '活动' }}</strong>
            <p v-if="activity.detail" class="activity-detail">{{ activity.detail }}</p>
          </li>
        </ul>
      </template>
      <template v-if="!monitorOnly && visibleEvents?.length">
        <div class="panel-section-title">运行事件</div>
        <ul class="activity-list">
          <li v-for="event in visibleEvents" :key="event.id">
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
.activity-panel { margin-top: 10px; }
.panel-toggle { display: inline-flex; max-width: 100%; align-items: center; gap: 6px; padding: 5px 10px; border: 1px solid var(--chat-line); border-radius: 8px; background: transparent; color: var(--chat-text-2); cursor: pointer; font: inherit; font-size: 13px; }
.panel-toggle:hover, .panel-toggle:focus-visible { border-color: var(--chat-active-line); color: var(--chat-text-strong); outline: none; }
.panel-toggle span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.toggle-icon { flex: none; font-size: 12px; transition: transform 0.15s; }
.toggle-icon.is-open { transform: rotate(90deg); }
.panel-body { margin-top: 8px; padding: 10px 12px; border: 1px solid #e8eef1; border-radius: 10px; background: var(--chat-panel-bg); }
.panel-section-title { margin: 6px 0; color: var(--chat-text-2); font-size: 11px; }
.activity-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.activity-list li { color: var(--chat-text); font-size: 12px; overflow-wrap: anywhere; }
.activity-list strong { font-weight: 600; }
.event-time { margin-left: 8px; color: var(--chat-text-3); font-size: 11px; }
.activity-detail { margin: 2px 0 0; color: var(--chat-text-2); white-space: pre-wrap; overflow-wrap: anywhere; }
.empty-hint { margin: 0; color: var(--chat-text-3); font-size: 12px; }
summary { margin-top: 4px; color: var(--chat-text-2); font-size: 12px; cursor: pointer; }
pre { max-height: 300px; padding: 10px; overflow: auto; border-radius: 6px; background: var(--chat-code-bg); color: var(--chat-text); font-size: 12px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
