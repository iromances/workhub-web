import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

const lib = await loadTsModule(new URL('../src/views/test/caseLibrary.ts', import.meta.url))

const module = (id, name, parentId, systemName, caseCount, children = []) => ({
  id, moduleName: name, parentId, systemName, caseCount, children,
  businessLineCode: 'BL1', path: '/', depth: 1, sortOrder: 0, status: 'ENABLED', version: 1, createdAt: null, updatedAt: null,
})

const source = {
  businessLines: [{ code: 'BL2', name: '智能柜' }, { code: 'BL1', name: '保费分期' }],
  systems: { BL1: ['ol-saps', 'scf'], BL2: [] },
  modules: { BL1: [module(1, '对账单管理', 0, 'scf', 4, [module(2, '对账单', 1, 'scf', 10), module(3, '还款管理', 1, 'scf', 6)]), module(4, '提现', 0, 'ol-saps', 2)] },
}

test('用例库左树：业务线 → 系统 → 模块树，按名称排序', () => {
  const tree = lib.buildLibraryTree(source, { 'BL1::': 3, 'BL1::scf': 5, 'BL1::ol-saps': 1 })

  assert.deepEqual(tree.map((node) => node.label), ['保费分期', '智能柜'], '业务线按名称排序')
  const line = tree[0]
  assert.equal(line.kind, 'line')
  assert.equal(line.caseCount, 3, '业务线节点只算直接挂在业务线下的用例')
  assert.deepEqual(line.children.map((node) => [node.label, node.caseCount]), [['ol-saps', 1], ['scf', 5]], '系统节点只算直接挂在系统下的用例')
  const scf = line.children[1]
  assert.deepEqual(scf.children.map((node) => node.label), ['对账单管理'], '只有顶层模块挂在系统下')
  assert.deepEqual(scf.children[0].children.map((node) => [node.label, node.moduleId]), [['对账单', 2], ['还款管理', 3]])
  assert.equal(scf.children[0].children[1].caseCount, 6)
  assert.equal(tree[1].caseCount, 0, '没有统计数据的节点显示 0')
})

test('选中节点对应的筛选：模块、系统、业务线三种，含下级与不含下级', () => {
  const tree = lib.buildLibraryTree(source)
  const line = tree[0]
  const scf = line.children[1]
  const bill = scf.children[0]

  assert.deepEqual(lib.filterForNode(line, false), { businessLineCode: 'BL1', leafLevel: true }, '业务线 + 不含下级 = 只看业务线级')
  assert.deepEqual(lib.filterForNode(line, true), { businessLineCode: 'BL1', leafLevel: false }, '含下级 = 整条业务线')
  assert.deepEqual(lib.filterForNode(scf, false), { businessLineCode: 'BL1', systemName: 'scf', leafLevel: true }, '系统 + 不含下级 = 只看系统级')
  assert.deepEqual(lib.filterForNode(scf, true), { businessLineCode: 'BL1', systemName: 'scf', leafLevel: false })
  assert.deepEqual(lib.filterForNode(bill, false), { businessLineCode: 'BL1', moduleIds: [1] }, '模块不含下级只带自己')
  assert.deepEqual(lib.filterForNode(bill, true), { businessLineCode: 'BL1', moduleIds: [1, 2, 3] }, '模块含下级带上全部下级')
})

test('新建和导入的默认归属跟着选中节点', () => {
  const tree = lib.buildLibraryTree(source)
  const scf = tree[0].children[1]
  const bill = scf.children[0]

  assert.deepEqual(lib.targetOfNode(null), { businessLineCode: '', systemName: '', moduleId: null })
  assert.deepEqual(lib.targetOfNode(tree[0]), { businessLineCode: 'BL1', systemName: '', moduleId: null }, '选业务线 = 业务线级')
  assert.deepEqual(lib.targetOfNode(scf), { businessLineCode: 'BL1', systemName: 'scf', moduleId: null }, '选系统 = 系统级')
  assert.deepEqual(lib.targetOfNode(bill.children[0]), { businessLineCode: 'BL1', systemName: 'scf', moduleId: 2 }, '选模块 = 模块级')
})

test('用例表单校验：标题、步骤、上限', () => {
  const form = lib.blankForm('BL1', 'tester')
  assert.equal(lib.validateCaseForm({ ...form, businessLineCode: '' }), '请选择业务线')
  assert.equal(lib.validateCaseForm(form), '请填写用例标题')
  assert.equal(lib.validateCaseForm({ ...form, title: '有标题' }), '操作步骤至少要有一步', '默认的空步骤不算一步')
  const ok = { ...form, title: '通汇并列对账单', steps: [{ no: 0, action: '  进入页面 ', expected: '' }, { no: 9, action: '选渠道', expected: '筛选生效' }] }
  assert.equal(lib.validateCaseForm(ok), null)
  assert.equal(lib.validateCaseForm({ ...ok, steps: Array.from({ length: 21 }, (_, index) => ({ no: index, action: `第${index}步`, expected: '' })) }), '操作步骤最多 20 步')
  assert.equal(lib.validateCaseForm({ ...ok, title: '长'.repeat(301) }), '用例标题最多 300 字')
})

test('步骤整理：去空白、丢空行、重新编号；从用例还原表单', () => {
  const steps = lib.normalizeSteps([
    { no: 5, action: '  进入页面  ', expected: ' 页面打开 ' },
    { no: 6, action: '   ', expected: '空行' },
    { no: 7, action: '选渠道', expected: '' },
  ])
  assert.deepEqual(steps, [
    { no: 1, action: '进入页面', expected: '页面打开' },
    { no: 2, action: '选渠道', expected: '' },
  ])
  assert.equal(lib.stepsAsText(steps), '1. 进入页面\n2. 选渠道')

  const form = lib.formFromResponse({
    businessLineCode: 'BL1', systemName: 'scf', moduleId: 2, title: '标题', preconditions: null,
    steps: [], expectedResult: null, dataRequirements: null, priority: 'P0', caseType: 'API', ownerUserName: 'wang',
  })
  assert.equal(form.moduleId, 2)
  assert.equal(form.preconditions, '')
  assert.equal(form.steps.length, 1, '没有步骤的用例给一行空步骤')
  assert.equal(form.priority, 'P0')
})

test('归属的文字', () => {
  assert.equal(lib.ownershipLabel({ systemName: '', modulePath: null }), '业务线级')
  assert.equal(lib.ownershipLabel({ systemName: 'scf', modulePath: null }), 'scf')
  assert.equal(lib.ownershipLabel({ systemName: 'scf', modulePath: '对账单管理 / 对账单' }), 'scf / 对账单管理 / 对账单')
})
