import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

const sourceUrl = new URL('../src/views/agent/agentReportPresentation.ts', import.meta.url)
const css = readFileSync(new URL('../src/views/agent/agentReport.css', import.meta.url), 'utf8')
const source = readFileSync(sourceUrl, 'utf8').replace("import reportStyles from './agentReport.css?raw'", `const reportStyles = ${JSON.stringify(css)}`)
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText
const { renderAgentReport, buildAgentReportDocument } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

test('formats report headings, emphasis, lists, tables, quotes and code without losing text', () => {
  const html = renderAgentReport('# 报告\n\n## 结论\n**需关注**\n\n- 第一项\n- 第二项\n\n3. 第三项\n\n| 指标 | 值 |\n| --- | --- |\n| 次数 | 0 |\n\n> 待核实\n\n```sql\nselect a < 2;\n```')
  for (const expected of ['<h1>报告</h1>', '<h2>结论</h2>', '<strong>需关注</strong>', '<li>第一项</li>', '<ol start="3">', '<th scope="col">指标</th>', '<td>0</td>', '<blockquote>待核实</blockquote>', 'select a &lt; 2;']) assert.ok(html.includes(expected), expected)
})

test('escapes raw HTML and attributes and blocks executable and local links', () => {
  const html = renderAgentReport('<img src=x onerror=alert(1)>\n<script>alert(1)</script>\n[x](javascript:alert) [x](data:text/html,evil) [x](file:///etc/passwd) [safe](https://example.com/"onmouseover="evil)')
  assert.ok(!/<(?:img|script)\b/.test(html))
  assert.ok(!/href="(?:javascript:|data:|file:)/.test(html))
  assert.ok(html.includes('href="https://example.com/&quot;onmouseover=&quot;evil"'))
  assert.ok(html.includes('rel="noopener noreferrer"'))
})

test('does not parse markdown inside a fence; an unclosed fence remains code', () => {
  const html = renderAgentReport('~~~\n## 总体结论\n正常\n## 指标：999\n')
  assert.ok(html.includes('<pre><code>## 总体结论'))
  assert.ok(!html.includes('<h2>'))
})

test('older single-paragraph reports gain sections without changing identifiers', () => {
  const text = '巡检窗口说明。 一、系统预警：窗口内新增0条（ops_system_alert_event）；两源一致。 二、账务监测：未配置任何场景，无法判断差异。 【需人工处理】请核实配置。'
  const html = renderAgentReport(text)
  assert.ok(html.includes('<h2>一、系统预警</h2>'))
  assert.ok(html.includes('<h2>二、账务监测</h2>'))
  assert.ok(html.includes('<h2>需人工处理</h2>'))
  assert.ok(html.includes('ops_system_alert_event'))
  assert.ok(html.includes('未配置任何场景，无法判断差异。'))
})

test('long replies are rendered complete', () => {
  const text = '文'.repeat(1000)
  assert.ok(renderAgentReport(text).includes(text))
})

test('cabinet bullet report promotes inline conclusion and long numbered section labels', () => {
  const report = '【智能柜巡检报告】窗口说明。\n\n■ 总体结论：窗口内持续慢 SQL；账务未覆盖，需人工决策。\n\n■ 一、系统预警（workhub.ops_system_alert_event，按 created_at 增量）：共70条新预警，全部 ERROR 级。\n\n1. SLOW_SQL 64 条。'
  const html = renderAgentReport(report)
  assert.ok(html.includes('<h2>总体结论</h2>'))
  assert.ok(!html.includes('<li></li>'))
  assert.ok(!html.includes('<p>■</p>'))
  assert.ok(html.includes('SLOW_SQL 64 条。'))
  assert.equal(renderAgentReport(report.replace(/■/g, '-')), html)
})

test('export shares body rendering, escapes the title and metadata and adds no excerpt', () => {
  const text = '## 结论\n**待核实**\n\n- 第一项'
  const exported = buildAgentReportDocument('<script>x</script>', text, ['<img src=x>'])
  assert.ok(exported.includes(renderAgentReport(text)))
  assert.ok(exported.includes(css.trim()))
  assert.ok(!exported.includes('<script>'))
  assert.ok(!exported.includes('<img'))
  assert.ok(!exported.includes('报告摘录'))
  assert.ok(!exported.includes('关键指标'))
})

const monitorSource = readFileSync(new URL('../src/views/agent/agentMonitorEvidence.ts', import.meta.url), 'utf8')
const monitorCompiled = ts.transpileModule(monitorSource, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText
const { monitorEvidence } = await import(`data:text/javascript;base64,${Buffer.from(monitorCompiled).toString('base64')}`)

test('monitor evidence keeps each rule result with failed and skipped rules distinct', () => {
  const event = { kind: 'BUSINESS_MONITOR_RESULT', payloadJson: JSON.stringify({ configId: 7, monitorRunId: 4, status: 'PARTIAL', run: { runNo: 'AS4', status: 'PARTIAL' }, rules: [
    { ruleCode: 'a', ruleName: '规则甲', status: 'ERROR', anomalyCount: 2, differenceAmount: 150000, message: '差异' },
    { ruleCode: 'b', ruleName: '规则乙', status: 'FAILED', anomalyCount: 0, differenceAmount: 4500000, message: '执行失败' },
    { ruleCode: 'c', ruleName: '规则丙', status: 'SKIPPED', anomalyCount: 0, differenceAmount: 0, message: '无样本' },
  ] }) }
  const evidence = monitorEvidence([event, event, { ...event, kind: 'CLI_RESULT' }])
  assert.equal(evidence.length, 1)
  assert.equal(evidence[0].run.runNo, 'AS4')
  assert.deepEqual(evidence[0].rules.map(rule => [rule.ruleCode, rule.status, rule.differenceAmount]), [['a', 'ERROR', 150000], ['b', 'FAILED', 4500000], ['c', 'SKIPPED', 0]])
})

test('missing or malformed monitor evidence is dropped and never means a clean run', () => {
  assert.deepEqual(monitorEvidence([{ kind: 'BUSINESS_MONITOR_RESULT', payloadJson: 'bad json' }]), [])
  assert.deepEqual(monitorEvidence([{ kind: 'BUSINESS_MONITOR_RESULT', payloadJson: JSON.stringify({ run: { runNo: 'AS4' }, rules: [] }) }]), [])
  assert.deepEqual(monitorEvidence([{ kind: 'CLI_RESULT', payloadJson: JSON.stringify({ monitorRunId: 4, run: { runNo: 'AS4' }, rules: [] }) }]), [])
})

test('current monitor report sections become headings without changing content', () => {
  const html = renderAgentReport('【批次与范围】全量\n\n【计数】67 条规则\n\n【实际 SQL 审计入口】批次4')
  assert.ok(html.includes('<h2>批次与范围</h2>'))
  assert.ok(html.includes('<h2>计数</h2>'))
  assert.ok(html.includes('67 条规则'))
})
