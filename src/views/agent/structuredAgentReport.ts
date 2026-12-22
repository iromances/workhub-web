import type { StructuredReport } from '@/types/agentReport'
export type { StructuredReport } from '@/types/agentReport'

export interface ReportContext {
  businessLines?: { businessLineCode: string; businessLineName: string }[]
  /** 页内前缀：同一会话可能有多份报告，锚点 id 加前缀避免冲突；导出 HTML 留空。 */
  idPrefix?: string
  /** 导出文档标题下的元信息行（如数字员工名称、生成时间）。 */
  notes?: string[]
}

const labels: Record<string, string> = {
  NORMAL: '检查范围内正常', ISSUES_FOUND: '发现问题', INCONCLUSIVE: '尚不能下结论',
  PASS: '通过', FAIL: '未通过', PARTIAL: '部分完成', NOT_VERIFIED: '未验证', NOT_APPLICABLE: '不适用',
  VERIFIED: '已验证', INFERRED: '推断', UNVERIFIED: '待核实',
  OPEN: '待处理', RESOLVED: '已解决', UNKNOWN: '未知', UNASSESSED: '未定级',
  INSPECTION: '巡检报告', CODE_REVIEW: '代码审查报告', GENERAL: '正式报告',
  QUERY: '查询', LOG: '日志', CODE: '代码', TEST: '测试', DOCUMENT: '文档', OTHER: '其他',
}
const dispositionLabels: Record<string, string> = {
  OPEN: '待处理', PARTIAL: '部分处理', RESOLVED: '已解决', UNKNOWN: '未知',
}
const tones: Record<string, string> = {
  NORMAL: 'success', PASS: 'success', VERIFIED: 'success', RESOLVED: 'success',
  FAIL: 'danger', P0: 'danger', P1: 'danger', ISSUES_FOUND: 'danger',
  PARTIAL: 'warning', INFERRED: 'warning', OPEN: 'warning', P2: 'warning', P3: 'improvement', UNASSESSED: 'muted',
  NOT_VERIFIED: 'muted', UNVERIFIED: 'muted', INCONCLUSIVE: 'muted',
}
const hints: Record<string, string> = {
  NORMAL: '检查范围内未发现异常问题', ISSUES_FOUND: '存在需关注或处理的异常问题', INCONCLUSIVE: '受限于边界或证据，尚不能下结论',
  PASS: '已完成且符合检查要求', FAIL: '发现不符合项', PARTIAL: '仍有未核实部分', NOT_VERIFIED: '尚无验证结论', NOT_APPLICABLE: '本次范围无需检查',
  VERIFIED: '已通过实际数据或日志核实', INFERRED: '基于间接信息推断', UNVERIFIED: '尚待人工进一步核实',
  OPEN: '尚未处理', RESOLVED: '已解决', UNKNOWN: '处置状态未知',
  P0: '最高优先级，需立即处理', P1: '高优先级，需优先处理', P2: '中优先级，按计划闭环', P3: '改进项，认领后安排迭代与验收', UNASSESSED: '尚未定级',
}
const dispositionHints: Record<string, string> = {
  OPEN: '尚未处理', PARTIAL: '已有部分处置，尚未完全闭环', RESOLVED: '已解决', UNKNOWN: '处置状态未知',
}

const escape = (value: unknown) => String(value ?? '未记录').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const text = (value: unknown) => escape(value).replace(/\n/g, '<br>')
const inlineText = (value: unknown): string => {
  const source = String(value ?? '未记录')
  const segments: string[] = []
  let offset = 0
  for (const match of source.matchAll(/`([^`\n]+)`/g)) {
    segments.push(escape(source.slice(offset, match.index)))
    segments.push(`<code>${escape(match[1])}</code>`)
    offset = match.index! + match[0].length
  }
  segments.push(escape(source.slice(offset)))
  return segments.join('').replace(/\n/g, '<br>')
}
const badge = (value: string) => `<span class="report-status report-status--${tones[value] || 'neutral'}"${hints[value] ? ` title="${escape(hints[value])}"` : ''}>${escape(labels[value] || value)}</span>`
const dispositionBadge = (value: string) => `<span class="report-status report-status--${tones[value] || 'neutral'}"${dispositionHints[value] ? ` title="${escape(dispositionHints[value])}"` : ''}>${escape(dispositionLabels[value] || labels[value] || value)}</span>`
const severityBadge = (value: string) => badge(value).replace('report-status ', 'report-status report-severity ')

/** Only split narrative boundaries outside quoted text, code, brackets and URLs. */
export function reportNarrative(value: unknown): string {
  const source = String(value ?? '未记录')
  const parts: { text: string; start: boolean; end: 'marker' | 'hard' | 'semi' | 'end' }[] = []
  const closers: string[] = []
  const pairs: Record<string, string> = { '（': '）', '(': ')', '[': ']', '【': '】', '「': '」', '『': '』', '“': '”', '‘': '’' }
  let buffer = '', quote = '', code = '', token = false
  let lineStart = 0
  let marked = false
  const flush = (end: 'marker' | 'hard' | 'semi' | 'end') => {
    if (buffer.trim()) parts.push({ text: buffer.trim(), start: marked, end })
    buffer = ''
    marked = false
  }
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!
    if (c === '`') {
      const fence = source.startsWith('```', i) ? '```' : '`'
      if (!code) code = fence
      else if (code === fence) code = ''
      buffer += fence; i += fence.length - 1; continue
    }
    if (code) { buffer += c; continue }
    if (quote) { buffer += c; if (c === quote && source[i - 1] !== '\\') quote = ''; continue }
    if (c === '"' || (c === "'" && !/[a-z]/i.test(source[i - 1] || ''))) { quote = c; buffer += c; continue }
    if (closers.length) { if (pairs[c]) closers.push(pairs[c]!); else if (c === closers.at(-1)) closers.pop(); buffer += c; continue }
    if (/^https?:\/\//.test(source.slice(i, i + 8))) token = true
    if (/[\s，。；]/.test(c)) token = false
    const sql = /(?:^|[：:])\s*(?:SELECT|WITH|UPDATE|INSERT|DELETE|CREATE|ALTER)\b/i.test(source.slice(lineStart, lineStart + 120))
    const previous = source[i - 1] || ''
    const marker = !token && !sql && (
      /^[①-⑳]/.test(c) ||
      ((i === 0 || /[\s：；;。]/.test(previous) || (previous === ':' && !/\d/.test(source[i - 2] || '')))
        && /^(?:\d+[、.)）](?!\d)|[（(]\d+[）)]|[a-z][)）](?=\s|[^a-zA-Z0-9])|[一二三四五六七八九十]+、|第[一二三四五六七八九十]+[，、：:]|[-*•]\s)/.test(source.slice(i)))
    )
    if (marker) { flush('marker'); marked = true }
    if (pairs[c]) { closers.push(pairs[c]!); buffer += c; continue }
    buffer += c
    if (c === '\n') { lineStart = i + 1; flush('hard') }
    else if (!token && !sql && /[；;]/.test(c)) flush('semi')
  }
  flush('end')
  if (!parts.length) return '<p>无记录</p>'
  const first = parts.findIndex(part => part.start)
  if (first < 0) {
    if (parts.length === 1) return `<p>${inlineText(parts[0]!.text)}</p>`
    return `<ul class="report-points">${parts.map(part => `<li>${inlineText(part.text)}</li>`).join('')}</ul>`
  }
  // 含显式序号时：序号前作为引导语独立成段，每条序号项内部不再按分号拆碎（显式换行仍分段）
  const items: string[] = []
  parts.slice(first).forEach((part, offset) => {
    const before = parts[first + offset - 1]
    if (part.start || !items.length || before?.end === 'hard') items.push(part.text)
    else items[items.length - 1] += part.text
  })
  const lead = parts.slice(0, first).map(part => part.text).join('')
  return (lead ? `<p class="report-lead">${inlineText(lead)}</p>` : '')
    + (items.length === 1 ? `<p>${inlineText(items[0]!)}</p>` : `<ul class="report-points report-points--numbered">${items.map(item => `<li>${inlineText(item)}</li>`).join('')}</ul>`)
}

const narrative = (value: unknown): string | null => String(value ?? '').trim() ? reportNarrative(value) : null
const plain = (value: unknown): string | null => String(value ?? '').trim() ? inlineText(value) : null
const codeBlock = (value: unknown): string | null => String(value ?? '').trim() ? `<pre class="report-locator"><code>${escape(value)}</code></pre>` : null
const facts = (rows: [term: string, html: string | null, extra?: string][]) => {
  const shown = rows.filter(row => row[1])
  return shown.length ? `<dl class="report-facts">${shown.map(([term, html, extra]) => `<div${extra ? ` class="${extra}"` : ''}><dt>${escape(term)}</dt><dd>${html}</dd></div>`).join('')}</dl>` : '<p class="report-empty">无记录</p>'
}
const bulletList = (items: string[]) => {
  const values = (items ?? []).filter(item => String(item ?? '').trim())
  return values.length ? `<ul class="report-items">${values.map(v => `<li>${reportNarrative(v)}</li>`).join('')}</ul>` : null
}

const severityRank: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3, UNASSESSED: 4 }
const sortFindings = (items: StructuredReport['findings']) => items
  .map((item, index) => ({ item, index }))
  .sort((a, b) => {
    const resolvedDiff = (a.item.disposition === 'RESOLVED' ? 1 : 0) - (b.item.disposition === 'RESOLVED' ? 1 : 0)
    if (resolvedDiff !== 0) return resolvedDiff
    return (severityRank[a.item.severity] ?? 9) - (severityRank[b.item.severity] ?? 9) || a.index - b.index
  })
  .map(entry => entry.item)
const sortActions = (items: StructuredReport['actions']) => items
  .map((item, index) => ({ item, index }))
  .sort((a, b) => (severityRank[a.item.priority] ?? 9) - (severityRank[b.item.priority] ?? 9) || a.index - b.index)
  .map(entry => entry.item)

const pad = (value: number) => String(value).padStart(2, '0')
/** ISO 8601 时刻转成「YYYY-MM-DD HH:mm[:ss]」：带时区或 UTC 的换算到读者所在时区，纯日期与其余写法原样保留。 */
export function formatReportTime(value: unknown): string {
  const raw = String(value ?? '').trim()
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/i)
  if (!match) return raw
  let day = match[1]!, hour = match[2]!, minute = match[3]!, second = match[4] && match[4] !== '00' ? `:${match[4]}` : ''
  if (match[5]) {
    const date = new Date(raw)
    if (Number.isNaN(date.getTime())) return raw
    day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    hour = pad(date.getHours()); minute = pad(date.getMinutes())
    second = date.getSeconds() || date.getMilliseconds() ? `:${pad(date.getSeconds())}` : ''
  }
  return `${day} ${hour}:${minute}${second}`
}

export function reportWindow(window: StructuredReport['scope']['window']): string {
  if (window.from || window.to) return `${window.from ? formatReportTime(window.from) : '起始时间未记录'} — ${window.to ? formatReportTime(window.to) : '结束时间未记录'}`
  // Explicit report evidence only: current task defaults cannot describe a historical run.
  if (/(?:\bFULL\b|全量分析)/i.test(window.basis) && /(?:不受时间窗限制|不限制时间(?:范围|窗)|不限时间(?:范围|窗))/.test(window.basis)) return '全量分析（不限制时间范围）'
  return '未记录时间范围'
}

function businessLine(code: string, context: ReportContext): string {
  const name = context.businessLines?.find(b => b.businessLineCode === code)?.businessLineName
  return name && name !== code ? `${name}（${code}）` : code
}

const countTags = (values: string[], order: string[], unit = '') => order
  .map(key => ({ key, count: values.filter(value => value === key).length }))
  .filter(entry => entry.count > 0)
  .map(entry => `<span class="report-stat-chip">${badge(entry.key)}<span class="report-stat-num">${entry.count}${unit}</span></span>`)
  .join('')

/** Page and exported document share this escaped renderer. No model-generated HTML is trusted. */
export function renderStructuredReport(r: StructuredReport, context: ReportContext = {}): string {
  const prefix = (context.idPrefix ?? '').replace(/[^A-Za-z0-9_-]/g, '')
  const id = (kind: string, index: number | string) => `${prefix}${kind}-${index}`
  const chip = (href: string, label: string) => `<a class="report-link" href="#${escape(href)}">${escape(label)}</a>`

  const findings = sortFindings(r.findings)
  const decisions = new Map((r.decisions || []).map(d => [d.findingKey, d]))
  const findingIdx = new Map(findings.map((f, i) => [f.key, i] as const))
  const actions = sortActions(r.actions)
  const checkTitle = (key: string | null) => r.checks.find(c => c.key === key)?.title ?? key ?? ''
  const testEvidence = r.evidence.filter(e => e.type === 'TEST')
  const showVerification = testEvidence.length > 0 || r.reportType === 'CODE_REVIEW'

  const evidenceChips = (kind: 'CHECK' | 'FINDING', key: string) => {
    const linked = r.evidence.map((e, i) => ({ e, i })).filter(({ e }) => e.targetType === kind && e.targetKey === key)
    if (linked.length) return linked.map(({ e, i }) => chip(id('evidence', i), e.key)).join('')
    return `<span class="report-links-empty">${kind === 'FINDING' && r.evidence.length ? '未直接挂证据（详见检查项证据）' : '未关联证据'}</span>`
  }

  const businessText = r.scope.businessLines.map(c => businessLine(c, context)).join('、') || '未限定业务线'
  const envText = r.scope.environments.join('、') || '未记录'
  const windowText = reportWindow(r.scope.window)

  const findingDetail = countTags(r.findings.map(f => f.severity), ['P0', 'P1', 'P2', 'P3', 'UNASSESSED'])
  const checkDetail = countTags(r.checks.map(c => c.outcome), ['FAIL', 'PARTIAL', 'NOT_VERIFIED', 'PASS', 'NOT_APPLICABLE'])
  const highActions = r.actions.filter(a => a.priority === 'P0' || a.priority === 'P1').length
  const kpis = [
    { label: '发现问题', value: `${r.findings.length}`, unit: '项', tone: r.findings.some(f => f.disposition !== 'RESOLVED' && (f.severity === 'P0' || f.severity === 'P1')) ? 'danger' : r.findings.some(f => f.disposition !== 'RESOLVED') ? 'warning' : 'success', sub: findingDetail || '<span class="report-kpi-ok">无异常发现</span>' },
    { label: '检查项', value: `${r.checks.length}`, unit: '项', tone: r.checks.some(c => c.outcome === 'FAIL') ? 'danger' : r.checks.some(c => c.outcome === 'PARTIAL' || c.outcome === 'NOT_VERIFIED') ? 'warning' : 'neutral', sub: checkDetail || '<span class="report-kpi-muted">未记录</span>' },
    { label: '后续行动', value: `${r.actions.length}`, unit: '项', tone: highActions ? 'danger' : 'neutral', sub: highActions ? `<span class="report-kpi-alert">含高优 ${highActions} 项</span>` : (r.actions.length ? '<span class="report-kpi-muted">按计划推进</span>' : '<span class="report-kpi-muted">无待办</span>') },
    { label: '适用边界', value: `${r.limitations.length}`, unit: '条', tone: r.limitations.length ? 'warning' : 'neutral', sub: r.limitations.length ? '<span class="report-kpi-muted">解读结论时须留意</span>' : '<span class="report-kpi-muted">无额外限制</span>' },
  ].map(k => `<div class="report-kpi report-kpi--${k.tone}"><div class="report-kpi-label">${escape(k.label)}</div><div class="report-kpi-val"><strong>${k.value}</strong><span>${k.unit}</span></div><div class="report-kpi-sub">${k.sub}</div></div>`).join('')

  const tocItems: [string, string][] = [
    [id('sec', 'conclusion'), '总体结论'],
    [id('sec', 'findings'), `重点问题 (${findings.length})`],
    [id('sec', 'actions'), `后续行动 (${actions.length})`],
    [id('sec', 'checks'), `检查项 (${r.checks.length})`],
  ]
  if (r.limitations.length) tocItems.push([id('sec', 'limitations'), `适用边界 (${r.limitations.length})`])
  if (showVerification) tocItems.push([id('sec', 'verification'), `验证结果 (${testEvidence.length})`])
  tocItems.push([id('sec', 'scope'), '检查范围'])
  if (r.evidence.length) tocItems.push([id('sec', 'evidence'), `证据索引 (${r.evidence.length})`])
  const toc = `<nav class="report-toc" aria-label="报告目录">${tocItems.map(([href, label]) => `<a href="#${escape(href)}">${escape(label)}</a>`).join('')}</nav>`

  const findingIndexTable = findings.length
    ? `<div class="report-table report-index-table"><table><thead><tr><th class="col-narrow">级别</th><th>问题（点击直达详情）</th><th class="col-cat">分类</th><th class="col-state">核验 / 状态</th></tr></thead><tbody>${findings.map((f, i) => `<tr><td class="col-narrow">${severityBadge(f.severity)}</td><td><a class="report-index-link" href="#${escape(id('finding', i))}"><span class="report-key">${text(f.key)}</span>${text(f.title)}</a></td><td class="col-cat">${f.category ? `<span class="report-tag">${text(f.category)}</span>` : '—'}</td><td class="col-state"><div class="report-state-pair">${badge(f.verificationStatus)}${dispositionBadge(f.disposition)}</div></td></tr>`).join('')}</tbody></table></div>`
    : ''

  const findingCards = findings.length ? `<div class="report-detail report-finding-cards">${findings.map((f, i) => {
    const linkedActions = actions.map((a, ai) => ({ a, ai })).filter(({ a }) => a.findingKey === f.key)
    const note = decisions.get(f.key)
    const result = note?.action === 'RESTORE_SIGNAL' ? '核实恢复，整改待验收'
      : note?.handlingStatus === 'OBSERVED' ? '正常观察' : note?.currentSeverity || '待核实'
    const decision = note ? `<div class="report-decision">
      <b>原建议 ${text(labels[f.severity] || f.severity)} · 处置决定 ${text(result)}</b>
      ${note.alertSeverity ? `　预警 ${text(note.alertSeverity)}` : ''}
      <div>${text(note.reason)}</div>
      <small>#${text(note.assessmentId)} · ${text(formatReportTime(note.assessedAt))} · ${text(note.ruleVersion)}
      ${note.matchedRules?.length ? ' · ' + text(note.matchedRules.join('、')) : ''}</small>
    </div>` : ''
    const cardTone = f.disposition === 'RESOLVED' ? 'RESOLVED' : f.severity
    return `<article class="report-finding report-finding--${escape(cardTone)}" id="${escape(id('finding', i))}">
      <div class="report-finding-head">
        <div class="report-finding-title">${severityBadge(f.severity)}<span class="report-key">${text(f.key)}</span><h3>${text(f.title)}</h3></div>
        <div class="report-finding-meta">${f.category ? `<span class="report-tag">${text(f.category)}</span>` : ''}${badge(f.verificationStatus)}${dispositionBadge(f.disposition)}</div>
      </div>
      ${decision}
      ${facts([
        ['触发依据', narrative(f.trigger)],
        ['原因分析', narrative(f.analysis)],
        ['业务影响', narrative(f.impact)],
        ['处理建议', narrative(f.recommendation), 'is-advice'],
      ])}
      <div class="report-links">
        <span class="report-links-group"><span class="report-links-name">关联证据</span>${evidenceChips('FINDING', f.key)}</span>
        ${linkedActions.length ? `<span class="report-links-group"><span class="report-links-name">关联行动</span>${linkedActions.map(({ a, ai }) => chip(id('action', ai), `${a.key} · ${a.priority}`)).join('')}</span>` : ''}
      </div>
    </article>`
  }).join('')}</div>` : '<p class="report-empty">无记录（本轮未登记异常问题）</p>'

  const actionCards = actions.length ? `<div class="report-action-list">${actions.map((a, i) => {
    const targetChip = a.findingKey && findingIdx.has(a.findingKey)
      ? chip(id('finding', findingIdx.get(a.findingKey)!), `关联 ${a.findingKey}`)
      : (a.findingKey ? `<span class="report-tag">关联 ${text(a.findingKey)}</span>` : '')
    const hasPrereq = Boolean(String(a.prerequisite ?? '').trim())
    return `<article class="report-action report-action--${escape(a.priority)}" id="${escape(id('action', i))}">
      <div class="report-action-head">${severityBadge(a.priority)}<span class="report-key">${text(a.key)}</span>${targetChip}</div>
      <div class="report-action-desc">${reportNarrative(a.description)}</div>
      <div class="report-action-grid${hasPrereq ? '' : ' is-single'}">
        <div class="report-action-box"><span class="report-box-label">验收标准</span>${reportNarrative(a.acceptanceCriteria)}</div>
        ${hasPrereq ? `<div class="report-action-box"><span class="report-box-label">前置条件</span>${reportNarrative(a.prerequisite)}</div>` : ''}
      </div>
    </article>`
  }).join('')}</div>` : '<p class="report-empty">无记录</p>'

  const checkCounts = ['PASS', 'FAIL', 'PARTIAL', 'NOT_VERIFIED', 'NOT_APPLICABLE'].map(outcome => {
    const count = r.checks.filter(c => c.outcome === outcome).length
    return count ? `<span>${badge(outcome)} ${count} 项</span>` : ''
  }).join('')
  const checkCards = r.checks.length ? `<div class="report-check-list">${r.checks.map((c, i) => `<section class="report-check report-check--${tones[c.outcome] || 'neutral'}" id="${escape(id('check', i))}">
    <div class="report-check-head">
      <div class="report-check-title">${badge(c.outcome)}${c.category ? `<span class="report-tag">${text(c.category)}</span>` : ''}<h4>${text(c.title)}</h4></div>
      <span class="report-key">${text(c.key)}</span>
    </div>
    <div class="report-check-body">${reportNarrative(c.result)}</div>
    <div class="report-links"><span class="report-links-group"><span class="report-links-name">关联证据</span>${evidenceChips('CHECK', c.key)}</span></div>
  </section>`).join('')}</div>` : '<p class="report-empty">无记录</p>'

  const limitationsSection = `<section class="report-section report-detail" id="${escape(id('sec', 'limitations'))}"><h2>未验证事项与适用边界${r.limitations.length ? `<span class="report-count">${r.limitations.length}</span>` : ''}</h2>${r.limitations.length ? `<div class="report-callout"><ol class="report-limitations">${r.limitations.map(item => `<li>${reportNarrative(item)}</li>`).join('')}</ol></div>` : '<p class="report-empty">无记录</p>'}</section>`

  const verificationSection = showVerification
    ? `<section class="report-section report-detail" id="${escape(id('sec', 'verification'))}"><h2>验证结果${testEvidence.length ? `<span class="report-count">${testEvidence.length}</span>` : ''}</h2>${testEvidence.length ? `<div class="report-table"><table><thead><tr><th class="col-narrow">证据</th><th>验证方法</th><th>结果</th><th>适用边界</th></tr></thead><tbody>${testEvidence.map(e => `<tr><td class="col-narrow"><span class="report-key">${text(e.key)}</span></td><td>${reportNarrative(e.verificationMethod)}</td><td>${reportNarrative(e.result)}</td><td>${reportNarrative(e.limitations)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="report-empty">无记录</p>'}</section>`
    : ''

  const included = bulletList(r.scope.included), excluded = bulletList(r.scope.excluded)
  const scopeSection = `<section class="report-section report-detail" id="${escape(id('sec', 'scope'))}">
    <details class="report-fold">
      <summary>
        <span class="report-fold-title">检查范围与统计口径</span>
        <span class="report-fold-meta">包含 ${r.scope.included.length} 项 · 不含 ${r.scope.excluded.length} 项${r.scope.repositories.length ? ` · 仓库 ${r.scope.repositories.length} 个` : ''}</span>
        <span class="report-fold-cue">展开详情</span>
      </summary>
      <div class="report-fold-body">
        ${facts([
          ['业务线', plain(businessText)],
          ['环境', plain(envText)],
          ['时间范围', text(windowText)],
          ['统计口径与实际覆盖', narrative(r.scope.window.basis)],
          ['包含范围', included],
          ['不含范围', excluded],
        ])}
        ${r.scope.repositories.length ? `<div class="report-table"><table><thead><tr><th>仓库</th><th>分支</th><th>提交</th><th>基线</th></tr></thead><tbody>${r.scope.repositories.map(v => `<tr><td>${text(v.name)}</td><td>${text(v.branch)}</td><td>${text(v.commit)}</td><td>${text(v.baseline)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      </div>
    </details>
  </section>`

  const evidenceSummary = countTags(r.evidence.map(e => e.type), ['QUERY', 'LOG', 'CODE', 'TEST', 'DOCUMENT', 'OTHER'])
  const evidenceSection = `<section class="report-section report-detail" id="${escape(id('sec', 'evidence'))}">
    <div class="report-sec-head"><h2>证据索引${r.evidence.length ? `<span class="report-count">${r.evidence.length}</span>` : ''}</h2>${evidenceSummary ? `<div class="report-sec-stats">${evidenceSummary}</div>` : ''}</div>
    ${r.evidence.length ? `<p class="report-note">点击任意一条可展开完整 SQL / 日志定位与原始结果。</p><div class="report-evidence-list">${r.evidence.map((e, i) => {
      const targetText = e.targetType === 'REPORT' ? '整份报告'
        : e.targetType === 'CHECK' ? `检查项 · ${checkTitle(e.targetKey)}`
          : `问题 · ${e.targetKey ?? ''}`
      const targetLink = e.targetType === 'FINDING' && e.targetKey && findingIdx.has(e.targetKey)
        ? chip(id('finding', findingIdx.get(e.targetKey)!), `跳转至问题 ${e.targetKey}`)
        : null
      const observed = [e.observedAt ? formatReportTime(e.observedAt) : '', e.environment || ''].filter(Boolean).join(' · ')
      return `<details class="report-evidence" id="${escape(id('evidence', i))}">
        <summary>
          <span class="report-key">${text(e.key)}</span>
          ${badge(e.type)}
          <span class="report-evidence-source">${text(e.source)}</span>
          <span class="report-evidence-meta">${escape(targetText)}${observed ? ` · ${escape(observed)}` : ''}</span>
        </summary>
        <div class="report-evidence-body">
          ${facts([
            ['关联对象', targetLink || plain(targetText)],
            ['观测时间与环境', plain(observed || '未记录')],
            ['定位 / 查询', codeBlock(e.locator)],
            ['验证方法', narrative(e.verificationMethod)],
            ['原始结果', narrative(e.result)],
            ['适用边界', narrative(e.limitations)],
          ])}
        </div>
      </details>`
    }).join('')}</div>` : '<p class="report-empty">无记录</p>'}
  </section>`

  return `<header class="report-hero">
    <div class="report-hero-top">
      <span class="report-type-pill">${escape(labels[r.reportType] || '正式报告')}</span>
      ${badge(r.assessment)}
    </div>
    <h1 class="report-title">${text(r.title)}</h1>
    <div class="report-meta-strip">
      <span><strong>业务线</strong> ${escape(businessText)}</span>
      <span class="report-meta-dot" aria-hidden="true">·</span>
      <span><strong>环境</strong> ${escape(envText)}</span>
      <span class="report-meta-dot" aria-hidden="true">·</span>
      <span><strong>时间窗口</strong> ${escape(windowText)}</span>
    </div>
    <div class="report-kpi-grid">${kpis}</div>
    ${toc}
  </header>
  <section class="report-section" id="${escape(id('sec', 'conclusion'))}">
    <h2>总体结论</h2>
    <div class="report-overview report-overview--${tones[r.assessment] || 'neutral'}">${reportNarrative(r.conclusion)}</div>
  </section>
  <section class="report-section" id="${escape(id('sec', 'findings'))}">
    <h2>重点问题与处置${findings.length ? `<span class="report-count">${findings.length}</span>` : ''}</h2>
    ${findingIndexTable}${findingCards}
  </section>
  <section class="report-section report-detail" id="${escape(id('sec', 'actions'))}">
    <h2>后续行动与验收${actions.length ? `<span class="report-count">${actions.length}</span>` : ''}</h2>
    ${actionCards}
  </section>
  <section class="report-section report-detail" id="${escape(id('sec', 'checks'))}">
    <h2>检查项与结果${r.checks.length ? `<span class="report-count">${r.checks.length}</span>` : ''}</h2>
    ${checkCounts ? `<div class="report-check-counts">${checkCounts}</div>` : ''}
    ${checkCards}
    ${r.checks.length ? '<p class="report-note">状态仅表示该检查项的核验结论（悬停查看含义），不代表任务运行状态。</p>' : ''}
  </section>
  ${limitationsSection}
  ${verificationSection}
  ${scopeSection}
  ${evidenceSection}`
}

export function structuredReportDocument(r: StructuredReport, css: string, context: ReportContext = {}): string {
  const docCss = `html{color-scheme:light;background:#f2f5f7}body{margin:0;padding:28px 20px 48px;background:#f2f5f7;color:#1e293b;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}.report-sheet{max-width:1040px;margin:0 auto;padding:36px 40px;background:#fff;border:1px solid #e2e8ec;border-radius:16px;box-shadow:0 2px 10px rgba(15,23,42,.04)}.report-doc-notes{margin:0 0 14px;color:#64748b;font-size:12.5px;line-height:1.6}@media(max-width:680px){body{padding:0}.report-sheet{padding:20px 16px;border-radius:0;border:0;box-shadow:none}}@media print{html,body{background:#fff;padding:0}.report-sheet{max-width:none;padding:0;border:0;box-shadow:none}}`
  const notes = context.notes?.length ? `<p class="report-doc-notes">${context.notes.map(escape).join(' · ')}</p>` : ''
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(r.title)}</title><style>${docCss}${css}</style></head><body><main class="report-sheet">${notes}<article class="agent-report">${renderStructuredReport(r, context)}</article></main></body></html>`
}
