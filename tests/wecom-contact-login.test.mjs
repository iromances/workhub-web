import assert from 'node:assert/strict'
import test from 'node:test'

import {
  callbackProblem,
  parseWecomCallback,
  rememberRedirect,
  safeRedirect,
  takeRememberedRedirect,
} from '../src/views/auth/wecomLogin.ts'
import { candidateText, enrichLinkedUsers, needsWecomProfile, syncActionLabel, syncPreviewTruncated, syncSummary, wecomActiveLabel } from '../src/views/system/userManagement.ts'

function fakeStorage() {
  const values = new Map()
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  }
}

test('企微回调参数：code、state、error 取到就是字符串，缺失或空串为 undefined', () => {
  assert.deepEqual(parseWecomCallback({ code: 'c1', state: 's1' }), { code: 'c1', state: 's1', error: undefined })
  assert.equal(parseWecomCallback({ code: '', state: 's1' }).code, undefined)
  assert.equal(parseWecomCallback({ error_description: 'user denied' }).error, 'user denied')
  assert.deepEqual(parseWecomCallback({}), { code: undefined, state: undefined, error: undefined })
})

test('回调参数不完整时给出原因，齐全时返回空串', () => {
  assert.match(callbackProblem({ error: 'access_denied' }), /没有完成（access_denied）/)
  assert.match(callbackProblem({ code: 'c1' }), /没有返回登录凭证/)
  assert.match(callbackProblem({ state: 's1' }), /没有返回登录凭证/)
  assert.equal(callbackProblem({ code: 'c1', state: 's1' }), '')
})

test('登录后只跳回站内路径，拒绝外链、协议相对地址和登录页自身', () => {
  assert.equal(safeRedirect('/system/users?page=2'), '/system/users?page=2')
  assert.equal(safeRedirect('/'), '/')
  for (const unsafe of ['https://evil.example.com', '//evil.example.com/path', 'system/users', '/login', '/login?redirect=/x', '/login/wecom', '', undefined, 42]) {
    assert.equal(safeRedirect(unsafe), '/', `应拒绝 ${String(unsafe)}`)
  }
})

test('登录前的页面记在会话存储里，取一次即清除；没有存储时回到首页', () => {
  const storage = fakeStorage()
  rememberRedirect('/intake/records?tab=1', storage)
  assert.equal(takeRememberedRedirect(storage), '/intake/records?tab=1')
  assert.equal(takeRememberedRedirect(storage), '/', '取过一次后不再保留')

  rememberRedirect('https://evil.example.com', storage)
  assert.equal(takeRememberedRedirect(storage), '/', '记的时候就只记站内路径')

  rememberRedirect('/system/users', undefined)
  assert.equal(takeRememberedRedirect(undefined), '/')
})

test('企微在职状态与同步动作的展示文案', () => {
  assert.equal(wecomActiveLabel('ACTIVE'), '在职')
  assert.equal(wecomActiveLabel('LEFT'), '已离开')
  assert.equal(wecomActiveLabel('NONE'), '-')
  assert.equal(wecomActiveLabel('NONE', 'user-a'), '已关联')
  assert.equal(wecomActiveLabel(undefined), '-')
  assert.equal(syncActionLabel('CREATE'), '自动建号')
  assert.equal(syncActionLabel('WOULD_DISABLE'), '触发保护线，未停用')
  assert.equal(syncActionLabel('SOMETHING_NEW'), 'SOMETHING_NEW', '服务端新增的动作原样展示')
})

test('只补当前页已绑定且没有镜像的启用账号，既有资料、账号名和离职状态不被覆盖', () => {
  const current = { id: 1, status: 'ACTIVE', displayName: '本地姓名', wecomUserid: 'a', wecomActive: 'NONE' }
  const others = [
    { ...current, id: 2, wecomUserid: 'b', wecomActive: 'LEFT' },
    { ...current, id: 3, wecomUserid: 'c', wecomActive: 'ACTIVE', position: '镜像职位' },
    { ...current, id: 4, wecomUserid: 'd', status: 'DISABLED' },
    { ...current, id: 5, wecomUserid: undefined },
  ]
  assert.deepEqual([current, ...others].filter(needsWecomProfile), [current])
  const profiles = ['a', 'b', 'c', 'd'].map((userid) =>
    ({ userid, name: '企微姓名', position: '研发', departmentNames: ['开发组', '产品组'] }))
  const result = enrichLinkedUsers([current, ...others], profiles)
  assert.deepEqual(result[0], { ...current, position: '研发', departmentNames: ['开发组', '产品组'], wecomActive: 'ACTIVE' })
  assert.deepEqual(result.slice(1), others)
  assert.equal(enrichLinkedUsers([current], [profiles[1]])[0], current, '没有返回的账号不能标为离职')
})

test('同步摘要区分预览和完成，警示由页面单独展示', () => {
  const result = {
    dryRun: true,
    departmentCount: 72,
    memberCount: 84,
    created: 65,
    disabled: 0,
    suggestedLinks: 5,
    warnings: ['有 1 名企微成员无法确定对应关系'],
    preview: [],
  }
  assert.deepEqual(syncSummary(result), [
    '预览：部门 72 个，在职成员 84 人',
    '自动建号 65 个，停用账号 0 个，建议关联 5 个',
  ])
  assert.equal(syncSummary({ ...result, dryRun: false })[0], '同步完成：部门 72 个，在职成员 84 人')
})

test('明细被服务端截断时给出提示：合计多于列出的条数才算截断', () => {
  const base = { dryRun: true, departmentCount: 72, memberCount: 84, created: 0, disabled: 0, suggestedLinks: 0, warnings: [] }
  const preview = Array.from({ length: 50 }, (_, i) => ({ userid: String(i), name: `成员${i}`, action: 'CREATE' }))
  // 67 + 0 + 3 = 70 条变更，明细只有 50 条
  assert.equal(syncPreviewTruncated({ ...base, created: 67, suggestedLinks: 3, preview }), true)
  // 警示类明细不计入合计，所以合计不超过明细条数时不算截断
  assert.equal(syncPreviewTruncated({ ...base, created: 20, suggestedLinks: 2, preview: preview.slice(0, 22) }), false)
  assert.equal(syncPreviewTruncated({ ...base, preview: [] }), false)
})

test('候选成员按「姓名 · 部门 · 职位」展示，空字段不占位', () => {
  assert.equal(candidateText({ userid: '20001', name: '尹军', departmentNames: ['研发中心', '平台组'], position: '工程师' }),
    '尹军 · 研发中心、平台组 · 工程师')
  assert.equal(candidateText({ userid: '20002', name: '王五', departmentNames: [], position: null }), '王五')
})
