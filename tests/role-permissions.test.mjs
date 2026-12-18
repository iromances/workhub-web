import assert from 'node:assert/strict'
import test from 'node:test'

import { canDisplayRolePermissions, changeRolePermission, sameRolePermissions } from '../src/views/system/rolePermissions.ts'

function permission(permissionCode, children) {
  return {
    permissionCode, permissionName: permissionCode, permissionType: children ? 'MENU' : 'BUTTON',
    enabled: true, sortOrder: 0, children,
  }
}

const tree = [
  permission('agent:view', [
    permission('agent:task:view'), permission('agent:task:operate'), permission('agent:manage'),
  ]),
  permission('intake:record:view', [permission('intake:record:detail'), permission('intake:record:update')]),
  permission('system:view', [
    permission('system:user:view', [permission('system:user:create'), permission('system:user:assign-role')]),
    permission('system:role:view', [permission('system:role:assign-permission')]),
    permission('ops:mcp-resource:view', [permission('ops:mcp-governance:manage')]),
  ]),
]

const testPermissions = [
  'agent:view', 'agent:task:view', 'intake:record:view', 'intake:record:detail',
  'system:view', 'system:user:view', 'system:role:view',
]

function checkSelection(codes, expected) {
  assert.deepEqual([...codes].sort(), [...expected].sort())
}

test('允许空授权，拒绝空树、加载失败和无法展示的已授权限', () => {
  assert.equal(canDisplayRolePermissions(tree, []), true)
  assert.equal(canDisplayRolePermissions(tree, testPermissions), true)
  assert.equal(canDisplayRolePermissions([], []), false)
  assert.equal(canDisplayRolePermissions(tree, null), false)
  assert.equal(canDisplayRolePermissions(tree, [...testPermissions, 'legacy:manage']), false)
})

test('显式勾选菜单只补祖先，不连带授予按钮或兄弟菜单', () => {
  checkSelection(changeRolePermission(tree, [], 'system:view', true), ['system:view'])
  checkSelection(changeRolePermission(tree, [], 'system:user:view', true), ['system:view', 'system:user:view'])
})

test('TEST 七项权限重开后重复勾选父菜单不扩权', () => {
  const selected = ['agent:task:view', 'intake:record:detail', 'system:user:view', 'system:role:view']
    .reduce((codes, code) => changeRolePermission(tree, codes, code, true), [])
  checkSelection(selected, testPermissions)
  const reopened = Object.freeze([...selected])
  for (const code of testPermissions) {
    checkSelection(changeRolePermission(tree, reopened, code, true), testPermissions)
  }
})

test('勾选按钮逐级补齐祖先，取消最后一个按钮保留菜单', () => {
  const selected = changeRolePermission(tree, ['agent:view'], 'system:user:create', true)
  checkSelection(selected, ['agent:view', 'system:view', 'system:user:view', 'system:user:create'])
  checkSelection(changeRolePermission(tree, selected, 'system:user:create', false),
    ['agent:view', 'system:view', 'system:user:view'])
})

test('取消菜单递归清除其后代，保留其他分支，可清空全部权限', () => {
  const selected = [...testPermissions, 'system:user:create', 'system:user:assign-role']
  checkSelection(changeRolePermission(tree, selected, 'system:user:view', false),
    testPermissions.filter(code => code !== 'system:user:view'))
  checkSelection(changeRolePermission(tree, selected, 'system:view', false),
    testPermissions.filter(code => !code.startsWith('system:')))
  checkSelection(changeRolePermission(tree, ['agent:view', 'agent:task:view'], 'agent:view', false), [])
})

test('未知目标不改变授权，重复项去重，不修改传入的权限数组', () => {
  const selected = Object.freeze(['agent:view', 'agent:view', 'legacy:view'])
  for (const checked of [true, false]) {
    checkSelection(changeRolePermission(tree, selected, 'missing:view', checked), ['agent:view', 'legacy:view'])
  }
  checkSelection(changeRolePermission(tree, selected, 'agent:task:view', true),
    ['agent:view', 'agent:task:view', 'legacy:view'])
})

test('权限快照比较忽略顺序和重复，能区分新增、移除与等长替换', () => {
  assert.equal(sameRolePermissions([], []), true)
  assert.equal(sameRolePermissions(testPermissions, [...testPermissions, 'system:view'].reverse()), true)
  assert.equal(sameRolePermissions(['a', 'b', 'a'], ['b', 'a']), true)
  assert.equal(sameRolePermissions(testPermissions, [...testPermissions, 'agent:manage']), false)
  assert.equal(sameRolePermissions(testPermissions, testPermissions.slice(1)), false)
  assert.equal(sameRolePermissions(['a', 'b'], ['a', 'c']), false)
})
