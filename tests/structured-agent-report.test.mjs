import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

const source = readFileSync(new URL('../src/views/agent/structuredAgentReport.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText
const { renderStructuredReport, structuredReportDocument, reportNarrative, reportWindow, formatReportTime } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const fixture = JSON.parse(readFileSync(new URL('../../workhub-server/workhub-service/src/test/resources/agent/report-v2.json', import.meta.url), 'utf8')).report
const css = readFileSync(new URL('../src/views/agent/agentReport.css', import.meta.url), 'utf8')

const unescapeHtml = html => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")

test('fixed sections show checks findings linked evidence actions and scope', () => {
  const html = renderStructuredReport(fixture)
  for (const value of ['总体结论', '重点问题与处置', '后续行动与验收', '检查项与结果', '未验证事项与适用边界', '验证结果', '检查范围与统计口径', '证据索引', 'findings-1', 'evidence-1', 'BL000005']) {
    assert.ok(html.includes(value), value)
  }
})

test('inspection report follows human reading order, omits empty verification, and limits tables', () => {
  const r = structuredClone(fixture)
  r.evidence[0].type = 'QUERY'
  r.findings.push({
    key: 'F0', title: '最高级问题', severity: 'P0', verificationStatus: 'VERIFIED', disposition: 'OPEN',
    category: '系统预警', trigger: 't', analysis: 'a', impact: 'i', recommendation: 'r',
  })
  r.findings.push({
    key: 'F-done', title: '已解决高优问题', severity: 'P0', verificationStatus: 'VERIFIED', disposition: 'RESOLVED',
    category: '系统预警', trigger: 't', analysis: 'a', impact: 'i', recommendation: 'r',
  })
  const html = renderStructuredReport(r)
  const body = html.slice(html.indexOf('</header>'))
  const positions = ['<h2>总体结论</h2>', '<h2>重点问题与处置', '<h2>后续行动与验收', '<h2>检查项与结果', '<h2>未验证事项与适用边界', '检查范围与统计口径', '<h2>证据索引'].map(s => body.indexOf(s))
  assert.ok(positions.every(p => p >= 0), 'missing section')
  for (let i = 1; i < positions.length; i++) assert.ok(positions[i] > positions[i - 1], `section order ${i}`)
  assert.ok(!html.includes('验证结果'), 'INSPECTION without TEST evidence should omit empty verification')
  assert.equal((html.match(/<table\b/g) || []).length, 1, 'inspection without repos should only use 1 table for finding index')
  // 未解决按 P0 -> P1，已解决排在后面
  const cardRegion = html.slice(html.indexOf('report-finding-cards'))
  const idxP0 = cardRegion.indexOf('最高级问题')
  const idxP1 = cardRegion.indexOf('findings-1')
  const idxResolved = cardRegion.indexOf('已解决高优问题')
  assert.ok(idxP0 >= 0 && idxP1 > idxP0 && idxResolved > idxP1)
})

test('code review report still shows repositories table and verification section', () => {
  const r = structuredClone(fixture)
  r.reportType = 'CODE_REVIEW'
  r.evidence = []
  r.scope.repositories = [{ name: 'workhub-server', branch: 'main', commit: 'abc', baseline: 'def' }]
  const html = renderStructuredReport(r)
  assert.ok(html.includes('代码审查报告'))
  assert.ok(html.includes('验证结果'))
  assert.ok(html.includes('workhub-server'))
})

test('PARTIAL check outcome and PARTIAL finding disposition show distinct labels', () => {
  const r = structuredClone(fixture)
  r.checks[0].outcome = 'PARTIAL'
  r.findings[0].disposition = 'PARTIAL'
  const html = renderStructuredReport(r)
  assert.ok(html.includes('部分完成'))
  assert.ok(html.includes('部分处理'))
})

test('export and page render identical complete report, including long evidence and light theme', () => {
  const r = structuredClone(fixture)
  r.evidence[0].result = '完整证据'.repeat(30000)
  const body = renderStructuredReport(r)
  const doc = structuredReportDocument(r, css, { notes: ['数字员工：测试', '提交时间：2026-12-14 09:00'] })
  assert.ok(doc.includes(body))
  assert.ok(body.includes(r.evidence[0].result))
  assert.ok(doc.includes('color-scheme:light'))
  assert.ok(doc.includes('background:#f2f5f7'))
  assert.ok(doc.includes('PingFang SC'))
  assert.ok(doc.includes('数字员工：测试'))
  assert.ok(!doc.includes('<script'))
})

test('idPrefix scopes anchors and ids across multiple reports on the same page', () => {
  const htmlA = renderStructuredReport(fixture, { idPrefix: 'rep1-' })
  const htmlB = renderStructuredReport(fixture, { idPrefix: 'rep2-' })
  assert.ok(htmlA.includes('id="rep1-finding-0"') && htmlA.includes('href="#rep1-evidence-0"'))
  assert.ok(htmlB.includes('id="rep2-finding-0"') && htmlB.includes('href="#rep2-evidence-0"'))
  assert.ok(!htmlA.includes('rep2-'))
})

test('all generated content is escaped including titles evidence and table cells', () => {
  const r = structuredClone(fixture)
  r.title = '<script>alert(1)</script>'
  r.findings[0].analysis = '<img src=x onerror=alert(1)>'
  r.evidence[0].locator = 'javascript:alert(1)'
  const html = structuredReportDocument(r, css, { notes: ['<script>bad</script>'] })
  assert.ok(!html.includes('<script>'))
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;script&gt;'))
  assert.ok(!html.includes('href="javascript:'))
})

test('empty unknown report does not claim all checks passed', () => {
  const r = structuredClone(fixture)
  r.assessment = 'INCONCLUSIVE'
  r.checks = []; r.findings = []; r.evidence = []; r.actions = []
  const html = renderStructuredReport(r)
  assert.ok(html.includes('尚不能下结论'))
  assert.ok(html.includes('无记录'))
  assert.ok(!html.includes('检查范围内正常'))
})

if (process.env.REPORT_PREVIEW_PATH) writeFileSync(process.env.REPORT_PREVIEW_PATH, structuredReportDocument(fixture, css))

test('FULL requires explicit report evidence; ISO timestamps become readable while plain dates stay intact', () => {
  assert.equal(reportWindow({ from: null, to: null, basis: 'FULL（全量分析，查询与结论不受时间窗限制）' }), '全量分析（不限制时间范围）')
  assert.equal(reportWindow({ from: null, to: null, basis: '历史范围未知' }), '未记录时间范围')
  assert.equal(reportWindow({ from: null, to: null, basis: 'FULL' }), '未记录时间范围')
  assert.equal(reportWindow({ from: '2026-11-01', to: null, basis: 'FULL' }), '2026-11-01 — 结束时间未记录')
  assert.equal(reportWindow({ from: null, to: '2026-11-22', basis: '' }), '起始时间未记录 — 2026-11-22')
  assert.equal(reportWindow({ from: '2026-11-01', to: '2026-11-22', basis: 'FULL 不限制时间范围' }), '2026-11-01 — 2026-11-22')
  assert.equal(formatReportTime('2026-12-10T15:00:00'), '2026-12-10 15:00')
  assert.equal(formatReportTime('2026-12-10T15:06:05'), '2026-12-10 15:06:05')
  assert.match(formatReportTime('2026-12-10T15:00:00+08:00'), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
})

test('business names and status counts are shared by page and export', () => {
  const r = structuredClone(fixture)
  r.scope.businessLines = ['BL000005', 'BL999999', '智能柜（BL000005）']
  r.checks = ['PASS', 'FAIL', 'PARTIAL', 'NOT_VERIFIED', 'NOT_APPLICABLE'].map((outcome, i) => ({ key: String(i), category: '分类', title: '检查', outcome, result: '情况一；情况二' }))
  const context = { businessLines: [{ businessLineCode: 'BL000005', businessLineName: '智能柜' }] }
  const html = renderStructuredReport(r, context)
  assert.ok(html.includes('智能柜（BL000005）、BL999999、智能柜（BL000005）'))
  for (const tone of ['success', 'danger', 'warning', 'muted', 'neutral']) assert.ok(html.includes('report-status--' + tone))
  const checkCountsHtml = html.match(/<div class="report-check-counts">[\s\S]*?<\/div>/)?.[0] || ''
  assert.equal((checkCountsHtml.match(/1 项/g) || []).length, 5)
  assert.ok(structuredReportDocument(r, css, context).includes(html))
})

test('narrative examples and enumerations become distinct complete items without shredding numbered entries', () => {
  for (const input of ['第一，情况甲；第二，情况乙。', '样例：①慢查询；②通知失败。', '事项：1. 检查甲；2. 检查乙', '事项：（1）甲；（2）乙', '事项：一、甲；二、乙']) {
    const html = reportNarrative(input)
    assert.ok((html.match(/<li>/g) || []).length >= 2, input)
    assert.equal(unescapeHtml(html).replace(/\s/g, ''), input.replace(/\s/g, ''))
  }
  const numbered = '本轮发现问题：1) 甲差 1 元；乙差 2 元；丙需复核。2) 丁已恢复。'
  const numberedHtml = reportNarrative(numbered)
  assert.ok(numberedHtml.includes('<p class="report-lead">本轮发现问题：</p>'))
  assert.ok(numberedHtml.includes('report-points--numbered'))
  assert.equal((numberedHtml.match(/<li>/g) || []).length, 2)
  assert.equal(unescapeHtml(numberedHtml).replace(/\s/g, ''), numbered.replace(/\s/g, ''))
  // 普通多句正文不被按句号硬拆成圆点列表
  const prose = '退款单异常。批次样本来自 run 5。仅此 1 笔。'
  assert.ok(!reportNarrative(prose).includes('<li>'))
})

test('quoted SQL logs URLs decimals times and bracketed caveats remain intact', () => {
  for (const value of ['SQL：SELECT 1; SELECT 2;', '日志：“失败;重试；仍未完成”', '链接 https://example.test/a;b?x=1.2', '金额 1.25，时间 19:15:06', '系统预警至 2026-11-22 19:15、XXL-JOB 全量', '说明（内部（情况甲）；情况乙）', '说明（线索；不是定论）', '`SELECT 1; SELECT 2;`', '```sql\nSELECT 1;\nSELECT 2;\n```']) {
    assert.ok(!reportNarrative(value).includes('<li>'), value)
  }
})

test('narrative fields throughout report are formatted without executing markup', () => {
  const r = structuredClone(fixture)
  const value = '情况甲；情况乙<script>alert(1)</script>'
  r.conclusion = value; r.scope.window.basis = value; r.scope.included = [value]; r.limitations = [value]
  r.checks[0].result = value; r.findings[0].analysis = value; r.evidence[0].result = value; r.actions[0].acceptanceCriteria = value
  const html = renderStructuredReport(r)
  assert.ok((html.match(/report-points/g) || []).length >= 8)
  assert.ok(!html.includes('<script>'))
  assert.ok(html.includes('&lt;script&gt;'))
})

test('v3 改进排在待定级前，处置附注不改写报告建议，导出转义所有附注', () => {
  const r = structuredClone(fixture)
  r.schemaVersion = 3
  const base = { ...r.findings[0], disposition: 'OPEN' }
  r.findings = [{ ...base, key: 'waiting', title: '未知项', severity: 'UNASSESSED' },
    { ...base, key: 'improve', title: '改进项', severity: 'P3' }, { ...base, key: 'fault', title: '故障项', severity: 'P1' }]
  r.actions.push({ ...r.actions[0], priority: 'P3', findingKey: 'improve', key: 'schedule' })
  r.decisions = [{ findingKey: 'improve', currentSeverity: 'P1', assessmentId: 7, assessedAt: '2026-12-21T01:02:03Z',
    action: 'REPORT', matchedRules: ['T01'], ruleVersion: '1.17', reason: '<script>invalid()</script>' }]
  const body = renderStructuredReport(r)
  const cards = body.slice(body.indexOf('report-finding-cards'))
  assert.ok(cards.indexOf('故障项') < cards.indexOf('改进项') && cards.indexOf('改进项') < cards.indexOf('未知项'))
  assert.match(body, /原建议 P3 · 处置决定 P1/)
  assert.match(body, /report-action--P3/)
  assert.match(body, /T01/)
  assert.equal(r.findings[1].severity, 'P3')
  const html = structuredReportDocument(r, css)
  assert.ok(!html.includes('<script>invalid()'))
  assert.ok(html.includes('&lt;script&gt;invalid()'))
  assert.ok(!renderStructuredReport(fixture).includes('处置决定'))
})
