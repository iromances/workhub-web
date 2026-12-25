import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../src/views/intake/IntakeListView.vue', import.meta.url), 'utf8')
const api = readFileSync(new URL('../src/api/intake.ts', import.meta.url), 'utf8')

test('需求清单在提出人后单列研发负责人，显示名优先、空值显示 -', () => {
  const ownerColumn = page.indexOf('<el-table-column label="研发负责人" width="120">')
  const proposerColumn = page.indexOf('prop="proposerName" label="提出人"')
  const statusColumn = page.indexOf('label="需求状态" width="150"')
  assert.ok(proposerColumn > 0)
  assert.ok(ownerColumn > proposerColumn, '负责人列在提出人之后')
  assert.ok(ownerColumn < statusColumn, '负责人列在需求状态之前')
  assert.match(page, /ownerDisplay\(row\.developmentOwnerUserName\) \|\| '-'/)
  assert.match(page, /function ownerDisplay\(developmentOwnerUserName: string \| null\)/)
})

test('查询表单增加研发负责人下拉，取自账号管理并随查询提交', () => {
  const ownerFilter = page.indexOf('label="研发负责人">')
  const proposerFilter = page.indexOf('label="提出人">')
  const nameFilter = page.indexOf('label="需求名称">')
  assert.ok(proposerFilter > 0 && ownerFilter > proposerFilter, '负责人筛选在提出人之后')
  assert.ok(ownerFilter < nameFilter, '负责人筛选在需求名称之前')
  assert.match(page, /v-model="filters\.developmentOwnerUserName"/)
  assert.match(page, /developmentDeveloperSelectOptions\(\)/)
  assert.match(page, /developmentOwnerUserName: filters\.developmentOwnerUserName \|\| undefined/)
  assert.match(api, /developmentOwnerUserName\?: string/)
})

test('查询单值控件宽度统一 180px，不再混用 160/240px', () => {
  assert.ok(!page.includes('width: 160px'), '查询控件不再用 160px')
  assert.ok(!page.includes('width: 240px'), '查询控件不再用 240px')
  const widths = page.match(/style="width: 180px"/g) ?? []
  assert.ok(widths.length >= 7, `单值控件统一 180px（实际 ${widths.length} 处）`)
})
