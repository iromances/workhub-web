import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

const { ALL_BUSINESS_LINES, ALL_BUSINESS_LINES_LABEL, businessLineLabel } =
  await loadTsModule(new URL('../src/constants/businessLine.ts', import.meta.url))
const config = await loadTsModule(new URL('../src/views/ops/patrol/patrolConfig.ts', import.meta.url))
const organization = await loadTsModule(new URL('../src/views/agent/agentOrganization.ts', import.meta.url))

const lines = [
  { businessLineCode: 'BL000001', businessLineName: '保费分期', environments: ['TEST', 'PROD'] },
  { businessLineCode: 'BL000002', businessLineName: '账单管理', environments: ['PROD'] },
]

test('展示写法表（Design §2）：有名称是「名称（编码）」；名称为空、与编码相同或查不到时只写编码；* 是全部业务线', () => {
  assert.equal(businessLineLabel('BL000001', '保费分期'), '保费分期（BL000001）')
  // 名称为空：null、空串、没带都是编码
  assert.equal(businessLineLabel('BL000012', null), 'BL000012')
  assert.equal(businessLineLabel('BL000012', ''), 'BL000012')
  assert.equal(businessLineLabel('BL000012', undefined), 'BL000012')
  // 名称也是编码
  assert.equal(businessLineLabel('BL000001', 'BL000001'), 'BL000001')
  // 编码不在主数据里：页面拿不到它的名称（对照里没有这一条），只写编码本身
  assert.equal(organization.scopeText('BL000012', 'PROD', lines), 'BL000012/PROD')
  assert.equal(businessLineLabel('BL000012', undefined), 'BL000012')
  // * 不看名称，一律是「全部业务线」
  assert.equal(ALL_BUSINESS_LINES, '*')
  assert.equal(ALL_BUSINESS_LINES_LABEL, '全部业务线')
  assert.equal(businessLineLabel(ALL_BUSINESS_LINES, null), '全部业务线')
  assert.equal(businessLineLabel(ALL_BUSINESS_LINES, '保费分期'), '全部业务线')
})

test('全站共用一个写法：patrolConfig 原样再导出，巡检面板与它的单测不用改', () => {
  assert.equal(config.ALL_BUSINESS_LINES, '*')
  assert.equal(config.ALL_BUSINESS_LINES_LABEL, '全部业务线')
  assert.equal(config.businessLineLabel('*', '全部业务线'), '全部业务线')
  for (const [code, name] of [['BL000001', '保费分期'], ['BL000012', null], ['BL000001', 'BL000001'], ['BL000012', undefined]]) {
    assert.equal(config.businessLineLabel(code, name), businessLineLabel(code, name))
  }
})

test('范围文字：对照里有名称是「名称（编码）/环境」，没有名称或对照里没有这条业务线时是「编码/环境」', () => {
  assert.equal(organization.scopeText('BL000001', 'PROD', lines), '保费分期（BL000001）/PROD')
  assert.equal(organization.scopeText('BL000002', 'TEST', lines), '账单管理（BL000002）/TEST')
  // 选项还没读到或读取失败：对照是空的
  assert.equal(organization.scopeText('BL000001', 'PROD', []), 'BL000001/PROD')
  // 对照里有这条业务线但没有名称
  assert.equal(organization.scopeText('BL000003', 'PROD', [{ businessLineCode: 'BL000003', businessLineName: '' }]), 'BL000003/PROD')
  assert.equal(organization.scopeText('BL000003', 'PROD', [{ businessLineCode: 'BL000003', businessLineName: 'BL000003' }]), 'BL000003/PROD')
})

test('范围文字只有一种写法：业务线与环境之间是不带空格的「/」，与后端工位指引的范围文字一致', () => {
  assert.equal(organization.scopeText('BL000001', 'PROD', lines), '保费分期（BL000001）/PROD')
  assert.equal(organization.scopeText('BL000012', 'PROD', lines), 'BL000012/PROD')
  // 不再提供改分隔的参数，避免各页又写出不同的样子
  assert.equal(organization.scopeText.length, 3)
})
