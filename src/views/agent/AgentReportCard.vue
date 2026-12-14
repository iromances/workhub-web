<script lang="ts">
let reportCardSeq = 0
</script>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { AgentOptions } from '@/types/agent'
import { localTime } from './agentPresentation'
import { renderStructuredReport, structuredReportDocument, type StructuredReport } from './structuredAgentReport'
import reportCss from './agentReport.css?inline'

/**
 * 正式报告卡片（REQ-c051a911 / REQ-856cb0d0）：本轮经 submit_report 提交的结构化报告。
 * 页内展示与下载的 HTML 共用同一套转义渲染，不信任模型产出的任何标记。
 * 默认收起为概览（报告头、总体结论与问题索引），点展开或点目录/问题链接时展开完整明细；
 * 页内配色变量取自 agentChat.css，下载的 HTML 附带浅色文档画布与 agentReport.css。
 */
const props = defineProps<{ report: StructuredReport; agentName: string; createdAt: string; businessLines?: AgentOptions['scopes'] }>()
const idPrefix = `rep-${++reportCardSeq}-`
const expanded = ref(false)
const articleRef = ref<HTMLElement | null>(null)

const pageContext = computed(() => ({ businessLines: props.businessLines, idPrefix }))
const exportNotes = computed(() => {
  const notes: string[] = []
  if (props.agentName) notes.push(`数字员工：${props.agentName}`)
  if (props.createdAt) notes.push(`生成时间：${localTime(props.createdAt)}`)
  return notes
})
const exportContext = computed(() => ({ businessLines: props.businessLines, notes: exportNotes.value }))
const html = computed(() => renderStructuredReport(props.report, pageContext.value))

const detailSummary = computed(() => {
  const parts: string[] = []
  if (props.report.findings.length) parts.push(`${props.report.findings.length} 项问题详情`)
  if (props.report.actions.length) parts.push(`${props.report.actions.length} 项行动`)
  if (props.report.checks.length) parts.push(`${props.report.checks.length} 项检查`)
  if (props.report.evidence.length) parts.push(`${props.report.evidence.length} 条证据`)
  return parts.length ? parts.join(' · ') : '查看范围与全部明细'
})

async function onReportClick(event: MouseEvent) {
  const link = (event.target as HTMLElement | null)?.closest('a[href^="#"]')
  if (!link) return
  const targetId = link.getAttribute('href')?.slice(1)
  if (!targetId) return
  event.preventDefault()
  if (!expanded.value) {
    expanded.value = true
    await nextTick()
  }
  const container = articleRef.value
  if (!container) return
  const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(targetId) : targetId.replace(/[^A-Za-z0-9_-]/g, '\\$&')
  const target = container.querySelector<HTMLElement>(`#${escaped}`)
  if (!target) return
  if (target instanceof HTMLDetailsElement) target.open = true
  const fold = target.querySelector<HTMLDetailsElement>(':scope > details.report-fold')
  if (fold) fold.open = true
  let ancestor = target.parentElement
  while (ancestor && ancestor !== container) {
    if (ancestor instanceof HTMLDetailsElement) ancestor.open = true
    ancestor = ancestor.parentElement
  }
  target.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function download() {
  const content = structuredReportDocument(props.report, reportCss, exportContext.value)
  const url = URL.createObjectURL(new Blob([content], { type: 'text/html;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${(props.agentName || '报告').replace(/[\\/:*?"<>|]/g, '')}-正式报告-${(props.createdAt || '').slice(0, 10)}.html`
  link.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <section class="report-card" :class="{ 'is-collapsed': !expanded }" aria-label="正式报告">
    <div class="report-card-head">
      <span class="report-badge">正式报告</span>
      <span class="report-card-title" :title="report.title">{{ report.title }}</span>
      <button type="button" class="chat-text-btn is-accent" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ expanded ? '收起详情' : '展开完整报告' }}
      </button>
      <button type="button" class="chat-text-btn is-accent" @click="download">下载报告 (HTML)</button>
    </div>
    <article ref="articleRef" class="agent-report" v-html="html" @click="onReportClick" />
    <div v-if="!expanded" class="report-card-foot">
      <button type="button" class="report-expand-btn" @click="expanded = true">
        展开完整报告（{{ detailSummary }}）
      </button>
    </div>
  </section>
</template>

<style scoped>
.report-card { min-width: 0; margin-top: 10px; padding: 14px 16px; border: 1px solid #d8e0e5; border-radius: 12px; background: var(--chat-panel-bg); }
.report-card-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; padding-bottom: 10px; border-bottom: 1px solid var(--chat-line); }
.report-badge { flex: none; padding: 1px 7px; border: 1px solid var(--chat-line); border-radius: 5px; background: #fff; color: var(--chat-text-2); font-size: 12px; font-weight: 600; }
.report-card-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--chat-text-strong); font-size: 13.5px; font-weight: 650; }
.report-card-head .chat-text-btn { flex: none; }
.report-card-foot { margin-top: 12px; padding-top: 10px; border-top: 1px dashed var(--chat-line); text-align: center; }
.report-expand-btn { padding: 6px 14px; border: 1px solid #cce3dc; border-radius: 8px; background: #fff; color: var(--chat-accent); cursor: pointer; font: inherit; font-size: 12.5px; font-weight: 600; transition: background 0.12s, border-color 0.12s; }
.report-expand-btn:hover { background: #f2faf7; border-color: #9ed1c2; }
/* 标题已在卡片头展示，卡片正文不再重复一级标题；二级标题略收紧适配对话栏 */
:deep(.agent-report .report-title) { display: none; }
:deep(.agent-report h2) { font-size: 15.5px; margin: 20px 0 10px; }
:deep(.agent-report .report-sec-head) { margin: 20px 0 10px; }
/* 默认收起时仅展示报告头、总体结论与问题索引 */
.report-card.is-collapsed :deep(.report-detail) { display: none; }
</style>
