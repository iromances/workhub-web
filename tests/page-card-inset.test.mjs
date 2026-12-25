import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

/**
 * 2026-12-25 全站排查卡片贴边：.page-card 只画边框、圆角和底色，不留内边距，
 * 卡片里直接放页签、筛选或表格的页面要自己留，否则第一行内容贴着卡片左上角的边线。
 * 这里核对这些页面的静态结构：只多一层外壳的页面带 .page-card--padded，有根类样式的页面在根类里写了 padding。
 */
const read = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8')

test('全局样式给外壳页的卡片留 24px 内边距', () => {
  const main = read('../src/assets/main.css')
  assert.match(main, /\.page-card--padded\s*\{\s*padding: 24px;/)
})

test('巡检团队四个外壳页的卡片带 page-card--padded', () => {
  for (const view of ['AgentOncallView', 'AgentNotifyPolicyView', 'AgentSignalIncidentView', 'AgentSignalConfigView']) {
    const page = read(`../src/views/agent/${view}.vue`)
    assert.ok(page.includes('class="page-card page-card--padded"'), `${view} 的外壳卡片要留内边距`)
  }
})

test('系统预警、Function Call、Job 管理的根类写了内边距', () => {
  for (const [file, root] of [
    ['../src/views/ops/SystemAlertView.vue', 'system-alert-page'],
    ['../src/views/system/FunctionCallView.vue', 'function-call-page'],
    ['../src/views/system/JobManagementView.vue', 'job-admin-page'],
  ]) {
    const rule = read(file).match(new RegExp(`\\.${root}\\s*{([^}]*)}`))
    assert.ok(rule, `${file} 里有 .${root} 规则`)
    assert.match(rule[1], /padding: 24px;/, `.${root} 要留内边距`)
  }
})
