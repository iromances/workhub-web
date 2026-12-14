<script setup lang="ts">
import { computed } from 'vue'
import type { AgentOptions } from '@/types/agent'
import { renderStructuredReport, structuredReportDocument, type StructuredReport } from './structuredAgentReport'
import reportCss from './agentReport.css?inline'

/**
 * 正式报告卡片（REQ-c051a911）：本轮经 submit_report 提交的结构化报告。
 * 页内展示与下载的 HTML 共用同一套转义渲染，不信任模型产出的任何标记。
 * 页内是一张卡片（配色变量取自 agentChat.css）；下载的 HTML 用 agentReport.css 的样式。
 */
const props = defineProps<{ report: StructuredReport; agentName: string; createdAt: string; businessLines?: AgentOptions['scopes'] }>()
const context = computed(() => ({ businessLines: props.businessLines }))
const html = computed(() => renderStructuredReport(props.report, context.value))

function download() {
  const content = structuredReportDocument(props.report, reportCss, context.value)
  const url = URL.createObjectURL(new Blob([content], { type: 'text/html;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${(props.agentName || '报告').replace(/[\\/:*?"<>|]/g, '')}-正式报告-${(props.createdAt || '').slice(0, 10)}.html`
  link.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <section class="report-card" aria-label="正式报告">
    <div class="report-card-head">
      <span class="report-badge">正式报告</span>
      <span class="report-card-title" :title="report.title">{{ report.title }}</span>
      <button type="button" class="chat-text-btn is-accent" @click="download">下载报告 (HTML)</button>
    </div>
    <article class="agent-report" v-html="html" />
  </section>
</template>

<style scoped>
.report-card { min-width: 0; margin-top: 10px; padding: 12px 14px; border: 1px solid #d8e0e5; border-radius: 12px; background: var(--chat-panel-bg); }
.report-card-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.report-badge { flex: none; padding: 1px 7px; border: 1px solid var(--chat-line); border-radius: 5px; color: var(--chat-text-2); font-size: 12px; font-weight: 600; }
.report-card-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--chat-text-strong); font-size: 13px; font-weight: 600; }
.report-card-head .chat-text-btn { flex: none; }
/* 标题已在卡片头展示，正文不再重复一级标题 */
:deep(.agent-report > h1:first-child) { display: none; }
</style>
