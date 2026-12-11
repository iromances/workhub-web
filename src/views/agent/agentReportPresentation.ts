import reportStyles from './agentReport.css?raw'

/** Report text remains authoritative. These helpers only format it. */

export function escapeReportHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function inline(text: string, depth = 0): string {
  if (depth > 4) return escapeReportHtml(text)
  // Raw HTML is never passed through; only these tokens can produce markup.
  const tokens = /`([^`\n]+)`|\[([^\]\n]+)\]\(([^\s)]+)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*/g
  let html = '', offset = 0
  for (const match of text.matchAll(tokens)) {
    html += escapeReportHtml(text.slice(offset, match.index))
    if (match[1] !== undefined) html += `<code>${escapeReportHtml(match[1])}</code>`
    else if (match[2] !== undefined) {
      const href = match[3]!
      const safe = /^(?:https?:\/\/|#[\w-]+)/i.test(href)
      html += safe ? `<a href="${escapeReportHtml(href)}" target="_blank" rel="noopener noreferrer">${inline(match[2], depth + 1)}</a>` : escapeReportHtml(match[0])
    } else if (match[4] !== undefined || match[5] !== undefined) html += `<strong>${inline(match[4] ?? match[5]!, depth + 1)}</strong>`
    else html += `<em>${inline(match[6]!, depth + 1)}</em>`
    offset = match.index! + match[0].length
  }
  return html + escapeReportHtml(text.slice(offset))
}

function cells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'))
}
function tableDivider(line: string): boolean {
  return line.includes('|') && cells(line).every(cell => /^:?-{3,}:?$/.test(cell))
}
function heading(line: string): { level: number; text: string } | null {
  const match = line.match(/^\s{0,3}(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/)
  return match ? { level: match[1]!.length, text: match[2]! } : null
}

/** Older agents also emit Chinese numbered sections in a single plain-text paragraph. */
export function normalizeAgentReport(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let fence: string | null = null
  return lines.map(line => {
    if (fence) {
      if (new RegExp(`^\\s*${fence[0]}{${fence.length},}\\s*$`).test(line)) fence = null
      return line
    }
    const opening = line.match(/^\s*(`{3,}|~{3,})/)
    if (opening) { fence = opening[1]!; return line }
    if (line.includes('|')) return line
    const summary = line.match(/^\s*(?:#{1,6}\s+|[-+*■●•▪]\s+)?(总体结论|本轮结论|结论|执行摘要|摘要|总结|summary|conclusion)[：:]\s*(.+)$/i)
    if (summary) return `## ${summary[1]}\n\n${summary[2]}`
    if (heading(line)) return line
    // A numbered section inside a bullet is still a section, not an empty bullet.
    return line.replace(/^\s*[-+*■●•▪]\s+(?=[一二三四五六七八九十]+、)/, '')
      .replace(/(^|\s)([一二三四五六七八九十]+、[^：:\n。]{2,120})[：:]/g, '\n\n## $2\n\n')
      .replace(/(?:^|\s)【(总体结论|本轮结论|结论|摘要|需人工处理|批次与范围|计数|高水位与未完成边界|实际 SQL 审计入口|重点三项逐项核实|其他非 PASS|交付物)】/g, '\n\n## $1\n\n')
  }).join('\n')
}

export function renderAgentReport(text: string): string {
  const lines = normalizeAgentReport(text).split('\n')
  const output: string[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    if (!line.trim()) { i++; continue }
    const fence = line.match(/^\s*(`{3,}|~{3,})/)
    if (fence) {
      const code: string[] = []
      const closing = new RegExp(`^\\s*${fence[1]![0]}{${fence[1]!.length},}\\s*$`)
      i++
      while (i < lines.length && !closing.test(lines[i]!)) code.push(lines[i++]!)
      if (i < lines.length) i++
      output.push(`<pre><code>${escapeReportHtml(code.join('\n'))}</code></pre>`)
      continue
    }
    const title = heading(line)
    if (title) { output.push(`<h${title.level}>${inline(title.text)}</h${title.level}>`); i++; continue }
    if (i + 1 < lines.length && line.includes('|') && tableDivider(lines[i + 1]!)) {
      const headers = cells(line)
      i += 2
      const rows: string[] = []
      while (i < lines.length && lines[i]!.trim() && lines[i]!.includes('|')) {
        const row = cells(lines[i++]!)
        rows.push(`<tr>${headers.map((_, index) => `<td>${inline(row[index] ?? '')}</td>`).join('')}</tr>`)
      }
      output.push(`<div class="report-table"><table><thead><tr>${headers.map(cell => `<th scope="col">${inline(cell)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`)
      continue
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { output.push('<hr>'); i++; continue }
    const list = line.match(/^\s*(?:([-+*])|\d+[.)])\s+(.+)/)
    if (list) {
      const ordered = !list[1], tag = ordered ? 'ol' : 'ul', items: string[] = []
      const matcher = ordered ? /^\s*\d+[.)]\s+(.+)/ : /^\s*[-+*]\s+(.+)/
      while (i < lines.length) {
        const item = lines[i]!.match(matcher)
        if (!item) break
        items.push(`<li>${inline(item[1]!)}</li>`); i++
      }
      const start = ordered ? ` start="${Number(line.trim().match(/^\d+/)?.[0]) || 1}"` : ''
      output.push(`<${tag}${start}>${items.join('')}</${tag}>`)
      continue
    }
    if (/^\s*>/.test(line)) {
      const quote: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i]!)) quote.push(inline(lines[i++]!.replace(/^\s*>\s?/, '')))
      output.push(`<blockquote>${quote.join('<br>')}</blockquote>`); continue
    }
    const paragraph = [inline(line)]
    i++
    while (i < lines.length && lines[i]!.trim() && !heading(lines[i]!) && !/^\s*(?:[-+*]\s|\d+[.)]\s|>|`{3,}|~{3,}|-{3,}$|\*{3,}$|_{3,}$)/.test(lines[i]!) && !(lines[i]!.includes('|') && tableDivider(lines[i + 1] ?? ''))) paragraph.push(inline(lines[i++]!))
    output.push(`<p>${paragraph.join('<br>')}</p>`)
  }
  return output.join('\n')
}

export const agentReportStyles = reportStyles

/** 导出单条回复或整个会话的 HTML：只有标题、元信息与正文，不再附加摘要和指标摘录。 */
export function buildAgentReportDocument(title: string, text: string, metadata: string[]): string {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeReportHtml(title)}</title><style>body{margin:0;background:#f3f6f7;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif}main{max-width:1080px;margin:32px auto;padding:36px;background:#fff;border-radius:14px}header{border-bottom:1px solid #e2e8ec;padding-bottom:20px;margin-bottom:24px}header h1{font-size:22px;color:#203e46}.meta{color:#637582;font-size:12px;line-height:1.8}@media(max-width:640px){main{margin:0;padding:20px;border-radius:0}}@media print{body{background:white}main{margin:0;padding:0}}${agentReportStyles}</style></head><body><main><header><h1>${escapeReportHtml(title)}</h1><div class="meta">${metadata.map(escapeReportHtml).join('<br>')}</div></header><article class="agent-report">${renderAgentReport(text)}</article></main></body></html>`
}
