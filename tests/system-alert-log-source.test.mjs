import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

const form = await loadTsModule(new URL('../src/views/ops/systemAlertScopeForm.ts', import.meta.url))

/** REQ-ac608c0d：预警范围的日志来源可选 ELK 或华为云 LTS，这里测表单里与来源有关的纯逻辑。 */

test('日志来源的显示名：没传或传空都按 ELK，与存量范围一致', () => {
  assert.equal(form.logSourceLabel('ELK'), 'ELK')
  assert.equal(form.logSourceLabel('LTS'), '华为云 LTS')
  assert.equal(form.logSourceLabel(undefined), 'ELK')
  assert.equal(form.logSourceLabel(null), 'ELK')
  assert.equal(form.isLtsSource('LTS'), true)
  assert.equal(form.isLtsSource('ELK'), false)
  assert.equal(form.isLtsSource(undefined), false)
})

test('ELK 来源至少一个索引模式，索引模式的校验文案不变', () => {
  assert.equal(form.validateReadTargets('ELK', ['amp-*'], []), '')
  assert.equal(form.validateReadTargets('ELK', ['  '], []), '请至少填写一个日志索引模式')
  // 切到 LTS 之后，索引模式空着也不拦：LTS 不按索引找日志。
  assert.equal(form.validateReadTargets('LTS', [''], [{ logGroupId: 'group-1', logStreamId: 'stream-1' }]), '')
})

test('LTS 来源至少一个日志流，日志组 ID 和日志流 ID 都要填且格式合法', () => {
  assert.equal(form.validateReadTargets('LTS', [], []), '日志来源为华为云 LTS 时至少填写一个日志流')
  assert.equal(form.validateReadTargets('LTS', [], [{ logGroupId: 'group-1', logStreamId: '' }]), '请把日志组 ID 和日志流 ID 都填写完整')
  assert.equal(
    form.validateReadTargets('LTS', [], [{ logGroupId: 'group/1', logStreamId: 'stream-1' }]),
    '日志组 ID 和日志流 ID 只能包含字母、数字和连字符，最长 64 个字符',
  )
  assert.equal(
    form.validateReadTargets('LTS', [], [{ logGroupId: 'a'.repeat(65), logStreamId: 'stream-1' }]),
    '日志组 ID 和日志流 ID 只能包含字母、数字和连字符，最长 64 个字符',
  )
  assert.equal(form.validateReadTargets('LTS', [], [{ logGroupId: '071fe245-9cf6', logStreamId: 'stream-1' }]), '')
})

test('提交的日志流去掉首尾空白、丢掉空行、完全相同的只留一条', () => {
  assert.deepEqual(
    form.logStreamsForRequest([
      { logGroupId: ' group-1 ', logStreamId: ' stream-1 ' },
      { logGroupId: '', logStreamId: '' },
      { logGroupId: 'group-1', logStreamId: 'stream-1' },
      { logGroupId: 'group-1', logStreamId: 'stream-2' },
    ]),
    [
      { logGroupId: 'group-1', logStreamId: 'stream-1' },
      { logGroupId: 'group-1', logStreamId: 'stream-2' },
    ],
  )
})

test('打开编辑时拷贝日志流，不改到列表里的数据；旧版后端没有这些字段也照常', () => {
  const scope = { logStreams: [{ id: 1, logGroupId: 'group-1', logStreamId: 'stream-1' }] }
  const drafts = form.streamsFromScope(scope)
  assert.deepEqual(drafts, [{ logGroupId: 'group-1', logStreamId: 'stream-1' }])
  drafts[0].logStreamId = 'changed'
  assert.equal(scope.logStreams[0].logStreamId, 'stream-1')
  assert.deepEqual(form.streamsFromScope({}), [])
  assert.deepEqual(form.streamsFromScope({ logStreams: undefined }), [])
})

test('列表的读取目标按范围当前使用的来源取：LTS 显示日志组/日志流，ELK 显示索引模式', () => {
  assert.deepEqual(
    form.scopeReadTargets({
      sourceType: 'LTS',
      indexPatterns: ['amp-*'],
      logStreams: [{ id: 1, logGroupId: 'group-1', logStreamId: 'stream-1' }],
    }),
    ['group-1/stream-1'],
  )
  // 没传来源的存量范围按 ELK：即使它留着日志流（曾经切过去又切回来），也显示索引模式。
  assert.deepEqual(
    form.scopeReadTargets({
      indexPatterns: ['amp-*'],
      logStreams: [{ id: 1, logGroupId: 'group-1', logStreamId: 'stream-1' }],
    }),
    ['amp-*'],
  )
  assert.deepEqual(form.scopeReadTargets({ sourceType: 'LTS', indexPatterns: [], logStreams: [] }), [])
  assert.equal(form.MAX_LOG_STREAMS, 20)
})
