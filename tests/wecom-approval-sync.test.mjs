import assert from 'node:assert/strict'
import test from 'node:test'
import { useWecomApprovals } from '../src/views/intake/wecomApproval.ts'

// REQ-1a5980f6：审批人筛选（默认「我」）与立即同步。
const row = code => ({
  approvalCode: code, templateType: 'DEVELOPMENT', templateName: '研发需求', status: 2,
  applicant: '模拟申请人', applyTime: 1800000000, alreadyImported: false,
})
const approval = code => ({
  summary: row(code), department: '演示部门', fields: [], opinions: [], comments: [], attachments: [], fingerprint: 'v1',
})
const me = { userid: 'u-me', name: '石浩' }
const other = { userid: 'u2', name: '张三' }
const synced = (overrides = {}) => ({
  lastFinishedAt: 1800000060, lastStatus: 'SUCCESS', lastMessage: '新增 3，更新 1，失败 0；历史回溯完成',
  historyComplete: true, historyCoveredUntil: 1766000000, running: false, ...overrides,
})
const ran = (overrides = {}) => ({
  skipped: false, message: '新增 2，更新 1，失败 0；历史回溯完成', finishedAt: 1800000300, created: 2, updated: 1,
  failed: 0, historyComplete: true, historyCoveredUntil: 1790000000, ...overrides,
})
const active = () => true

test('默认按「我」查询，记住候选审批人、我和同步状态；未绑定时回退为全部并提示', async () => {
  const requests = []
  const picker = useWecomApprovals({
    async search(query) {
      requests.push(query)
      return { items: [row('001')], nextCursor: null, approvers: [me, other], me, sync: synced() }
    },
  })
  await picker.search('', null)
  assert.equal(requests[0].mineOnly, true)
  assert.equal(requests[0].approverUserid, undefined)
  assert.equal(picker.approver.value, '@me')
  assert.deepEqual(picker.approvers.value, [me, other])
  assert.equal(picker.me.value.userid, 'u-me')
  assert.equal(picker.syncState.value.lastFinishedAt, 1800000060)
  assert.equal(picker.approverHint.value, '')

  const unbound = useWecomApprovals({
    async search(query) {
      requests.push(query)
      return { items: [row('001')], nextCursor: null, approvers: [], me: null, sync: synced() }
    },
  })
  await unbound.search('', null)
  assert.equal(unbound.approver.value, '', '没绑定企微账号时下拉改成全部')
  assert.match(unbound.approverHint.value, /未绑定/)
  assert.deepEqual(unbound.items.value.map(item => item.approvalCode), ['001'], '后端按全部返回')
})

test('切换审批人沿用上一次的模板、时间和收录状态，按账号传条件', async () => {
  const requests = []
  const picker = useWecomApprovals({
    async search(query) {
      requests.push(query)
      return { items: [], nextCursor: null, me, sync: synced() }
    },
  })
  await picker.search('DEVELOPMENT', null, 'all')
  await picker.searchByApprover('u2')
  assert.equal(requests[1].approverUserid, 'u2')
  assert.equal(requests[1].mineOnly, undefined)
  assert.equal(requests[1].templateType, 'DEVELOPMENT')
  assert.equal(requests[1].alreadyImported, undefined)
  assert.equal(picker.approver.value, 'u2')
  await picker.searchByApprover('')
  assert.equal(requests[2].approverUserid, undefined)
  assert.equal(requests[2].mineOnly, undefined)
  assert.equal(picker.approver.value, '')
  // REQ-84c3c058：清除申请时间后不带时间字段，由后端按不限时间返回。
  assert.deepEqual(Object.keys(requests[2]).sort(), ['cursor', 'templateType'])
})

test('立即同步执行后按当前条件重新查询，跳过时只返回说明', async () => {
  const calls = { search: 0, sync: 0 }
  const picker = useWecomApprovals({
    async search() {
      calls.search++
      // 同步完成后后端返回的同步状态随之更新。
      return {
        items: [], nextCursor: null, me,
        sync: calls.sync ? synced({ lastFinishedAt: 1800000300, lastMessage: ran().message })
          : synced({ historyComplete: false, historyCoveredUntil: 1790000000 }),
      }
    },
    async sync() {
      calls.sync++
      return calls.sync === 1 ? ran() : ran({ skipped: true, message: '刚刚已同步过（15:30:00），无需重复', created: 0, updated: 0 })
    },
  })
  await picker.search('', null)
  assert.equal(picker.syncState.value.historyComplete, false)
  const first = await picker.syncNow()
  assert.equal(first.skipped, false)
  assert.equal(calls.search, 2, '真正执行后重新查询')
  assert.equal(picker.syncState.value.lastFinishedAt, 1800000300)
  assert.equal(picker.syncState.value.historyComplete, true)
  assert.equal(picker.syncState.value.lastMessage, first.message)
  const second = await picker.syncNow()
  assert.equal(second.skipped, true)
  assert.equal(calls.search, 2, '跳过时不重新查询')
  assert.equal(picker.syncing.value, false)
})

test('同步进行中不重复触发，期间不能发起收录，失败给出原因', async () => {
  let release
  let syncs = 0
  const picker = useWecomApprovals({
    search: async () => ({ items: [], nextCursor: null, me, sync: synced() }),
    preview: async code => approval(code),
    sync: () => {
      syncs++
      return new Promise(resolve => { release = resolve })
    },
  })
  await picker.search('', null)
  const once = picker.syncNow()
  assert.equal(picker.syncing.value, true)
  assert.equal(await picker.syncNow(), null)
  assert.equal(syncs, 1)
  await assert.rejects(picker.collect({ projectGroup: 'DEMO', developmentOwnerUserName: 'dev', developmentStandard: '', aiAgentId: '' }, async () => {}, active), /同步完成/)
  release(ran({ skipped: true, message: '同步正在进行中，请稍后刷新列表', finishedAt: null, created: 0, updated: 0, historyCoveredUntil: null }))
  await once
  assert.equal(picker.syncing.value, false)

  const failing = useWecomApprovals({
    search: async () => ({ items: [], nextCursor: null, me, sync: synced() }),
    sync: async () => { throw new Error('企微应用凭据无效，请联系管理员') },
  })
  await failing.search('', null)
  assert.equal(await failing.syncNow(), null)
  assert.match(failing.syncError.value, /凭据无效/)
  assert.equal(failing.syncing.value, false)
})

test('没有同步入口或收录进行中时不触发同步；旧后端不返回同步状态时保持为空', async () => {
  let syncs = 0
  const legacy = useWecomApprovals({
    search: async () => ({ items: [row('001')], nextCursor: null }),
    sync: async () => { syncs++; return ran() },
  })
  await legacy.search('', null)
  assert.equal(legacy.syncState.value, null, '旧后端不返回 sync')
  assert.equal(legacy.me.value, null)
  assert.equal(legacy.approverHint.value, '')
  legacy.progress.value = '收录中 1/2'
  assert.equal(await legacy.syncNow(), null)
  assert.equal(syncs, 0, '收录进行中不同步')
})
