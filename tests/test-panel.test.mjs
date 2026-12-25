import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

const panel = await loadTsModule(new URL('../src/views/test/testPanel.ts', import.meta.url))

// saps 下：对账单管理(1) → 对账单(2) → 明细(4)；还款管理(3)。xxt 下：支付(9)
const candidates = {
  intakeId: 303, businessLineCode: 'BL1', businessLineLevelCount: 2,
  systems: [
    {
      systemName: 'saps', systemLevelCount: 5,
      modules: [
        { moduleId: 1, parentId: 0, ancestorPath: '/', moduleName: '对账单管理', path: '对账单管理', total: 4, regression: 3 },
        { moduleId: 2, parentId: 1, ancestorPath: '/1/', moduleName: '对账单', path: '对账单管理 / 对账单', total: 10, regression: 6 },
        { moduleId: 3, parentId: 0, ancestorPath: '/', moduleName: '还款管理', path: '还款管理', total: 7, regression: 0 },
        { moduleId: 4, parentId: 2, ancestorPath: '/1/2/', moduleName: '明细', path: '对账单管理 / 对账单 / 明细', total: 2, regression: 2 },
      ],
    },
    { systemName: 'xxt', systemLevelCount: 0, modules: [{ moduleId: 9, parentId: 0, ancestorPath: '/', moduleName: '支付', path: '支付', total: 1, regression: 1 }] },
  ],
}

test('按系统复用：勾了什么就查什么，回归集拆成 P0、P1 两条', () => {
  const selection = { ...panel.emptyReuseSelection(), businessLineLevel: true, systemLevel: ['saps'], moduleIds: [2, 9] }
  assert.deepEqual(panel.reuseQueries(candidates, selection), [
    { businessLineCode: 'BL1', leafLevel: true, priority: 'P0' },
    { businessLineCode: 'BL1', leafLevel: true, priority: 'P1' },
    { businessLineCode: 'BL1', systemName: 'saps', leafLevel: true, priority: 'P0' },
    { businessLineCode: 'BL1', systemName: 'saps', leafLevel: true, priority: 'P1' },
    { businessLineCode: 'BL1', systemName: 'saps', moduleIds: [2], priority: 'P0' },
    { businessLineCode: 'BL1', systemName: 'saps', moduleIds: [2], priority: 'P1' },
    { businessLineCode: 'BL1', systemName: 'xxt', moduleIds: [9], priority: 'P0' },
    { businessLineCode: 'BL1', systemName: 'xxt', moduleIds: [9], priority: 'P1' },
  ], '同一个模块编号只算在它所属的系统下')

  const all = { ...selection, regressionOnly: false, includeChildren: true }
  assert.deepEqual(panel.reuseQueries(candidates, all), [
    { businessLineCode: 'BL1', leafLevel: true },
    { businessLineCode: 'BL1', systemName: 'saps', leafLevel: true },
    { businessLineCode: 'BL1', systemName: 'saps', moduleIds: [2, 4] },  // 含下级：带上「明细」
    { businessLineCode: 'BL1', systemName: 'xxt', moduleIds: [9] },
  ])
})

test('模块含下级：按原始路径判断，不带堂兄弟', () => {
  const modules = candidates.systems[0].modules
  assert.deepEqual(panel.moduleWithDescendants(1, modules), [1, 2, 4], '对账单管理 → 对账单 → 明细')
  assert.deepEqual(panel.moduleWithDescendants(2, modules), [2, 4])
  assert.deepEqual(panel.moduleWithDescendants(3, modules), [3], '还款管理没有下级')
  assert.deepEqual(panel.moduleWithDescendants(99, modules), [99], '不存在的模块只返回自己')
})

test('测试点覆盖的文字', () => {
  assert.equal(panel.coverageText(null), '还没有测试点')
  assert.equal(panel.coverageText({ intakeId: 1, pending: 3, confirmed: 0, ignored: 0, covered: 0, coverageRate: null }), '已确认的测试点还没有；待确认 3 条')
  assert.equal(panel.coverageText({ intakeId: 1, pending: 0, confirmed: 4, ignored: 1, covered: 3, coverageRate: 75 }), '已确认 4 个测试点，3 个已有用例，覆盖 75%')
})
