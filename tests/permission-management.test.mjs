import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ancestorsOf,
  bulkTargetCodes,
  copyTargetCodes,
  descendantsOf,
  diffCodes,
  eligibleParents,
  enabledTreeCodes,
  filterRows,
  flattenPermissionTree,
  isProtectedNode,
  mergeReplacedCodes,
  previewToggle,
  swapSortOrders,
  treeCodes,
  validatePermissionForm,
} from '../src/views/system/permissionManagement.ts'

const node = (permissionCode, permissionName, permissionType, parentCode, extra = {}) => ({
  permissionCode, permissionName, permissionType, parentCode, sortOrder: 10, enabled: true, visible: true, builtIn: true, children: [], ...extra,
})

// 迁移后的树（节选）：目录 → 菜单 → 按钮
const tree = [
  node('dashboard:view', '工作台', 'MENU', undefined, { routePath: '/dashboard' }),
  {
    ...node('intake:view', '需求管理', 'DIR', undefined),
    children: [
      {
        ...node('intake:record:view', '需求清单', 'MENU', 'intake:view', { routePath: '/demands/list' }),
        children: [
          node('intake:record:detail', '详情', 'BUTTON', 'intake:record:view'),
          node('intake:record:create', '需求录入', 'BUTTON', 'intake:record:view'),
        ],
      },
      node('intake:board:view', '需求看板', 'MENU', 'intake:view', { routePath: '/demands/board' }),
    ],
  },
  {
    ...node('system:view', '系统管理', 'DIR', undefined),
    children: [
      {
        ...node('system:role:view', '角色管理', 'MENU', 'system:view', { routePath: '/system/roles' }),
        children: [
          node('system:role:create', '新增角色', 'BUTTON', 'system:role:view'),
          node('system:role:assign-permission', '配置权限', 'BUTTON', 'system:role:view', { enabled: false }),
        ],
      },
      {
        ...node('system:permission:view', '权限管理', 'MENU', 'system:view', { routePath: '/system/permissions' }),
        children: [node('system:permission:manage', '维护菜单与按钮', 'BUTTON', 'system:permission:view')],
      },
    ],
  },
]

test('先序扁平化保留层级深度', () => {
  const rows = flattenPermissionTree(tree)
  assert.deepEqual(rows.map((row) => row.node.permissionCode), [
    'dashboard:view', 'intake:view', 'intake:record:view', 'intake:record:detail', 'intake:record:create', 'intake:board:view',
    'system:view', 'system:role:view', 'system:role:create', 'system:role:assign-permission', 'system:permission:view', 'system:permission:manage',
  ])
  assert.deepEqual(rows.map((row) => row.depth), [0, 0, 1, 2, 2, 1, 0, 1, 2, 2, 1, 2])
  assert.deepEqual(flattenPermissionTree(undefined), [])
})

test('上级与下级闭包包含自身', () => {
  assert.deepEqual(ancestorsOf(tree).get('intake:record:detail'), ['intake:record:detail', 'intake:record:view', 'intake:view'])
  assert.deepEqual(ancestorsOf(tree).get('dashboard:view'), ['dashboard:view'])
  assert.deepEqual(descendantsOf(tree).get('system:view'), [
    'system:view', 'system:role:view', 'system:role:create', 'system:role:assign-permission', 'system:permission:view', 'system:permission:manage',
  ])
  assert.deepEqual(descendantsOf(tree).get('system:role:create'), ['system:role:create'])
})

test('勾选按钮补齐上级，取消菜单清掉下级，树外的历史编码原样保留', () => {
  assert.deepEqual(
    previewToggle(tree, ['dashboard:view', 'legacy:removed:code'], 'intake:record:detail', true).sort(),
    ['dashboard:view', 'intake:record:detail', 'intake:record:view', 'intake:view', 'legacy:removed:code'],
  )
  assert.deepEqual(
    previewToggle(tree, ['intake:view', 'intake:record:view', 'intake:record:detail', 'intake:board:view'], 'intake:record:view', false).sort(),
    ['intake:board:view', 'intake:view'],
  )
  assert.deepEqual(previewToggle(tree, ['system:view', 'system:role:view', 'system:role:create'], 'system:role:create', false).sort(), ['system:role:view', 'system:view'])
  assert.deepEqual(previewToggle(tree, ['dashboard:view'], 'dashboard:view', true), ['dashboard:view'])
  assert.deepEqual(previewToggle(tree, null, 'dashboard:view', true), ['dashboard:view'])
})

test('批量操作的目标集合只含启用编码；复制只带树内启用的编码', () => {
  assert.equal(bulkTargetCodes(tree, 'all').length, 11, '停用的「配置权限」不在全选里')
  assert.deepEqual(bulkTargetCodes(tree, 'view'), ['dashboard:view', 'intake:view', 'intake:record:view', 'intake:board:view', 'system:view', 'system:role:view', 'system:permission:view'])
  assert.deepEqual(enabledTreeCodes(tree).includes('system:role:assign-permission'), false)
  assert.deepEqual(
    copyTargetCodes(tree, ['dashboard:view', 'legacy:removed:code', 'system:role:assign-permission', 'intake:view']).sort(),
    ['dashboard:view', 'intake:view'],
  )
  assert.deepEqual(copyTargetCodes(tree, undefined), [])
  assert.deepEqual(treeCodes(tree, { types: ['BUTTON'] }).length, 5, '类型过滤时不过滤启用状态')
})

test('授权差异与全量替换后的合并', () => {
  assert.deepEqual(diffCodes(['a', 'b', 'legacy'], ['b', 'c', 'legacy']), { added: ['c'], removed: ['a'] })
  assert.deepEqual(
    mergeReplacedCodes(['a', 'legacy', 'disabled:code'], ['a', 'b'], ['b']).sort(),
    ['b', 'disabled:code', 'legacy'],
    '树外与停用的编码沿用原值，启用编码以替换结果为准',
  )
})

test('关键字过滤保留命中行的上级和下级', () => {
  const rows = flattenPermissionTree(tree)
  assert.deepEqual(filterRows(rows, ''), rows)
  assert.deepEqual(filterRows(rows, '详情').map((row) => row.node.permissionCode), ['intake:view', 'intake:record:view', 'intake:record:detail'])
  assert.deepEqual(filterRows(rows, 'system:role:view').map((row) => row.node.permissionCode), [
    'system:view', 'system:role:view', 'system:role:create', 'system:role:assign-permission',
  ])
  assert.deepEqual(filterRows(rows, 'ROLE:CREATE').map((row) => row.node.permissionCode).length, 3)
  assert.deepEqual(filterRows(rows, '不存在'), [])
})

test('保护节点是两个入口及其上级', () => {
  for (const code of ['system:view', 'system:role:view', 'system:permission:view']) {
    assert.equal(isProtectedNode(tree, code), true, code)
  }
  for (const code of ['system:role:create', 'system:permission:manage', 'dashboard:view']) {
    assert.equal(isProtectedNode(tree, code), false, code)
  }
})

const form = (extra = {}) => ({
  permissionType: 'MENU', permissionCode: 'x:y:view', permissionName: 'X', parentCode: '', routePath: '/x', visible: true, remark: '', ...extra,
})

test('新增合法的目录、菜单、按钮通过校验', () => {
  assert.equal(validatePermissionForm(tree, form(), false), '')
  assert.equal(validatePermissionForm(tree, form({ parentCode: 'intake:view' }), false), '')
  assert.equal(validatePermissionForm(tree, form({ permissionType: 'dir', permissionCode: 'x:y', permissionName: 'Y', routePath: '', parentCode: 'system:view' }), false), '')
  assert.equal(validatePermissionForm(tree, form({ permissionType: 'BUTTON', permissionCode: 'x:y:create', parentCode: 'dashboard:view', routePath: '' }), false), '')
  assert.equal(validatePermissionForm(tree, form({ visible: false, routePath: '/system/roles' }), false), '', '不进侧边栏的菜单可以复用路由')
})

test('表单校验的错误文案与后端一致', () => {
  const cases = [
    ['权限编码格式不正确', form({ permissionCode: 'System:View' })],
    ['权限编码格式不正确', form({ permissionCode: 'novendor' })],
    ['权限编码格式不正确', form({ permissionCode: ' ' })],
    ['权限编码已存在', form({ permissionCode: 'dashboard:view' })],
    ['权限名称不能为空', form({ permissionName: ' ' })],
    ['按钮只能挂在菜单下', form({ permissionType: 'BUTTON', parentCode: '' })],
    ['按钮只能挂在菜单下', form({ permissionType: 'BUTTON', parentCode: 'intake:view' })],
    ['菜单的上级只能是目录', form({ parentCode: 'dashboard:view' })],
    ['目录的上级只能是目录', form({ permissionType: 'DIR', parentCode: 'dashboard:view', routePath: '' })],
    ['上级权限点不存在', form({ parentCode: 'no:such:code' })],
    ['菜单必须填写路由', form({ routePath: ' ' })],
    ['路由格式不正确', form({ routePath: 'system/roles' })],
    ['路由格式不正确', form({ routePath: '/system roles' })],
    ['路由格式不正确', form({ routePath: '/system/roles?x=1' })],
    ['该路由已被菜单「角色管理」使用', form({ routePath: '/system/roles' })],
    ['权限类型不正确', form({ permissionType: 'PAGE' })],
    ['备注过长', form({ remark: 'a'.repeat(256) })],
  ]
  for (const [message, value] of cases) {
    assert.equal(validatePermissionForm(tree, value, false), message, JSON.stringify(value))
  }
  // 修改时编码不参与格式与重复校验；路由查重排除自己
  assert.equal(validatePermissionForm(tree, form({ permissionCode: 'dashboard:view', routePath: '/dashboard' }), true), '')
  assert.equal(validatePermissionForm(tree, form({ permissionCode: 'intake:view', permissionType: 'DIR', permissionName: '需求管理', parentCode: 'intake:record:detail', routePath: '' }), true), '上级不能是自身或下级')
  assert.equal(validatePermissionForm(tree, form({ permissionCode: 'intake:view', permissionType: 'DIR', permissionName: '需求管理', parentCode: 'intake:view', routePath: '' }), true), '上级不能是自身或下级')
})

test('上级下拉只给出符合层级规则的节点，其余置灰保留层级', () => {
  const flat = (options) => options.flatMap((option) => [option, ...flat(option.children ?? [])])
  const codes = (options) => flat(options).map((option) => option.permissionCode)
  const selectable = (options) => flat(options).filter((option) => !option.ineligible).map((option) => option.permissionCode)

  const forButton = eligibleParents(tree, 'BUTTON')
  assert.deepEqual(selectable(forButton), ['dashboard:view', 'intake:record:view', 'intake:board:view', 'system:role:view', 'system:permission:view'])
  assert.equal(forButton.find((option) => option.permissionCode === 'intake:view').ineligible, true, '目录只为展示层级')

  const forMenu = eligibleParents(tree, 'MENU')
  assert.deepEqual(selectable(forMenu), ['intake:view', 'system:view'])
  assert.deepEqual(codes(forMenu), ['intake:view', 'system:view'])

  const forDir = eligibleParents(tree, 'DIR', 'system:view')
  assert.deepEqual(codes(forDir), ['intake:view'], '自己不作为自己的上级')
})

test('上移下移与相邻同级交换排序值，到头时不可用', () => {
  const swaps = (orders) => orders.map((order) => `${order.permissionCode}=${order.sortOrder}`)
  assert.deepEqual(swaps(swapSortOrders(tree, 'intake:record:detail', 1)), ['intake:record:detail=10', 'intake:record:create=10'])
  const ordered = [
    { ...node('a:view', 'A', 'MENU', undefined, { sortOrder: 10 }) },
    { ...node('b:view', 'B', 'MENU', undefined, { sortOrder: 20 }) },
    { ...node('c:view', 'C', 'MENU', undefined, { sortOrder: 30 }) },
  ]
  assert.deepEqual(swapSortOrders(ordered, 'c:view', -1), [
    { permissionCode: 'c:view', sortOrder: 20 }, { permissionCode: 'b:view', sortOrder: 30 },
  ])
  assert.equal(swapSortOrders(ordered, 'a:view', -1), null)
  assert.equal(swapSortOrders(ordered, 'c:view', 1), null)
  assert.equal(swapSortOrders(ordered, 'missing', 1), null)
})
