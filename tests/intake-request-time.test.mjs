import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

// REQ-d4ba7da5：需求单相关时间的显示。需求域的时间是不带时区标记的本地时间，不能套数字员工域的 localTime（会当成 UTC 再加 8 小时）。
const mod = await loadTsModule(new URL('../src/views/intake/intakeRequests.ts', import.meta.url))

test('不带时区标记的本地时间原样显示，不换算', () => {
  assert.equal(mod.formatRequestTime('2026-12-24T06:40:07'), '2026/12/24 06:40:07')
  assert.equal(mod.formatRequestTime('2026-12-24T06:40'), '2026/12/24 06:40')
  assert.equal(mod.formatRequestTime('2026-12-24T06:40:07.123456'), '2026/12/24 06:40:07')
  assert.equal(mod.formatRequestTime('2026-12-24 06:40:07'), '2026/12/24 06:40:07')
  assert.equal(mod.formatRequestTime(' 2026-1-5T9:07 '), '2026/1/5 09:07', '去首尾空白，月日时补零')
})

test('纯日期只显示日期；空值显示破折号；认不出的格式原样显示', () => {
  assert.equal(mod.formatRequestTime('2026-12-24'), '2026/12/24')
  assert.equal(mod.formatRequestTime('2026-1-5'), '2026/1/5')
  assert.equal(mod.formatRequestTime(''), '—')
  assert.equal(mod.formatRequestTime('   '), '—')
  assert.equal(mod.formatRequestTime(null), '—')
  assert.equal(mod.formatRequestTime(undefined), '—')
  assert.equal(mod.formatRequestTime('待定'), '待定')
})

test('带时区标记的值按真正的时刻换算成本地时间', () => {
  const expected = new Date('2026-12-24T00:00:00Z').toLocaleString('zh-CN', { hour12: false })
  assert.equal(mod.formatRequestTime('2026-12-24T00:00:00Z'), expected)
  assert.equal(mod.formatRequestTime('2026-12-24T08:00:00+08:00'), expected, '东八区八点与 UTC 零点是同一时刻')
})
