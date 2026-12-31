import assert from 'node:assert/strict'
import test from 'node:test'
import {
  chooseTarget, deploymentStatus, inheritEnvironment, isDeploying, publicDefaults, republishRequest,
  selectionFor, systemChoices,
} from '../src/views/intake/testDeploymentTarget.ts'

const host = (id, environmentCode = 'TEST') => ({
  id, environmentCode, systemName: 'order', businessLineCode: 'APP', jobName: 'test-order',
  serverAddress: '192.0.2.' + id, publicBranch: 'master', projectPath: 'app/order',
})
const mid = {
  id: 'pay', systemName: 'pay', businessLineCode: 'MID', environmentCode: 'SIT', platform: 'K8S',
  deployTarget: 'sit-pay', jobName: 'test-pay', projectPath: 'middle/pay',
  jobParameters: { publicBranches: { PAY_PUBLIC: 'main', CORE: 'master' } },
}
const catalog = {
  businessLineCode: 'APP', developmentBranch: 'feature/order', systems: ['order', 'unbound'],
  bindings: [host('51'), host('53'), host('54', 'SIT'), mid],
}

test('同一环境有多个主机不猜目标，未绑定项留在清单，获授权的中台可以追加', () => {
  const rows = systemChoices(catalog, 'TEST')
  assert.deepEqual(rows.map(row => [row.name, row.checked, row.target]), [
    ['order', true, ''], ['unbound', false, ''], ['pay', false, ''],
  ])
  assert.match(selectionFor(7, rows).error, /order/)
  chooseTarget(rows[0], '53')
  assert.equal(selectionFor(7, rows).requests[0].bindingId, '53')
  rows[2].checked = true
  assert.deepEqual(selectionFor(7, rows).requests, [], '不能默默丢弃目标不完整的系统')
  chooseTarget(rows[2], 'pay')
  rows[2].source = ' fix/pay '
  rows[2].merge = 'test/pay'
  rows[2].dependencies.CORE = 'feature/shared'
  rows[2].others = [8]
  const result = selectionFor(7, rows)
  assert.deepEqual(result.requests, [
    { bindingId: '53', intakeIds: [7], sourceBranch: 'feature/order', mergeBranch: undefined, publicBranches: { thctay_public_branch: 'master' } },
    { bindingId: 'pay', intakeIds: [7,8], sourceBranch: 'fix/pay', mergeBranch: 'test/pay', publicBranches: { PAY_PUBLIC: 'main', CORE: 'feature/shared' } },
  ])
  assert.match(result.summaries[0], /192.0.2.53/)
  assert.match(result.summaries[1], /K8s sit-pay/)
  assert.equal(mid.jobParameters.publicBranches.CORE, 'master')
})

test('主环境只改变尚未独立选择的系统，保留每行的编辑和勾选', () => {
  const rows = systemChoices(catalog, 'SIT')
  assert.equal(rows[0].target, '54')
  chooseTarget(rows[2], 'pay')
  rows[2].checked = true
  rows[2].dependencies.CORE = 'fix/keep'
  rows[0].checked = false
  inheritEnvironment(rows, 'TEST')
  assert.equal(rows[0].target, '')
  assert.equal(rows[0].checked, false)
  assert.equal(rows[2].target, 'pay')
  assert.equal(rows[2].dependencies.CORE, 'fix/keep')
  assert.deepEqual(selectionFor(10,rows).systems, ['pay'])
  assert.deepEqual(systemChoices({ ...catalog, bindings: [], systems: [] }), [])
})

test('阻止误用生产基线、保留分支或空依赖，允许不需要 public 的任务', () => {
  const rows = systemChoices(catalog, 'SIT')
  for (const invalid of ['master', 'test/', 'test/workhub-other']) {
    rows[0].merge = invalid
    assert.match(selectionFor(7,rows).error, /非保护/)
  }
  rows[0].merge = ''
  rows[0].dependencies.thctay_public_branch = ' '
  assert.match(selectionFor(7,rows).error, /public/)
  assert.deepEqual(publicDefaults({ ...mid, jobParameters: { publicBranches: {} } }), {})
})

test('单发只传原记录引用和重试模式，版本由后端选择，不包含工时或禅道操作', () => {
  const deployment = { id: 'first', plan: { binding: mid, sources: [{ intakeId: 7 },{ intakeId: 8 }] } }
  for (const retryOriginal of [true, false]) {
    assert.deepEqual(republishRequest(deployment, retryOriginal),
      { bindingId: 'pay', previousId: 'first', intakeIds: [7,8], retryOriginal })
  }
})

test('仅后端汇总 READY 显示可测试，成功、待健康检查和待核实均不提前标记', () => {
  for (const state of ['UNKNOWN', 'HEALTH', 'SUCCESS', 'FAILED', 'SUPERSEDED', 'EMPTY']) {
    assert.equal(isDeploying(state),false)
    assert.notEqual(deploymentStatus(state),'可测试')
  }
  assert.equal(deploymentStatus('READY'),'可测试')
  for (const state of ['PENDING','PREPARING','SUBMITTING','QUEUED','RUNNING']) assert.equal(isDeploying(state),true)
})
