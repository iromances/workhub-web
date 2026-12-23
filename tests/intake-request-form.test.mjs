import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveWecomChoiceOwner, resolveWecomDefaultOwner } from '../src/views/intake/wecomApproval.ts'
import {
  INTAKE_REQUEST_LIMITS,
  createIntakeRequestFormValues,
  formatIntakeRequestFileSize,
  intakeRequestExpectedDateLabel,
  intakeRequestSummaryLabel,
  mergeIntakeRequestFiles,
  normalizeIntakeRequestForm,
  validateIntakeRequestFiles,
  validateIntakeRequestForm,
} from '../src/views/intake/intakeRequestForm.ts'

// REQ-d4ba7da5 T-09：新建需求单的前端校验，以及企微收录默认研发负责人的取值规则。
const DEV = '研发需求'
const OPS = '数据提取/运维'
const MB = 1024 * 1024

function valid(overrides = {}) {
  return {
    ...createIntakeRequestFormValues(DEV),
    title: '先行通设备宝付商户号协议支付授权材料SFTP对接',
    summary: '对接 SFTP，拉取授权材料',
    subsidiary: '嘉泰小贷',
    businessLineCode: 'BL000002',
    devOwnerUserName: 'shihao',
    ...overrides,
  }
}

test('研发需求的必填项逐个校验，提示语与接口契约一致', () => {
  assert.equal(validateIntakeRequestForm(valid()), '')
  assert.equal(validateIntakeRequestForm(valid({ title: '  ' })), '请填写需求名称')
  assert.equal(validateIntakeRequestForm(valid({ summary: '' })), '请填写需求简介')
  assert.equal(validateIntakeRequestForm(valid({ subsidiary: ' ' })), '请填写业务归属子公司')
  assert.equal(validateIntakeRequestForm(valid({ businessLineCode: '' })), '请选择业务线')
  assert.equal(validateIntakeRequestForm(valid({ devOwnerUserName: '' })), '请选择开发负责人')
})

test('数据提取/运维把需求简介换成需求描述；可选项不填也能过', () => {
  const operations = valid({ requirementType: OPS })
  assert.equal(validateIntakeRequestForm(operations), '')
  assert.equal(validateIntakeRequestForm({ ...operations, summary: '' }), '请填写需求描述')
  for (const etcBusiness of [true, false, null]) {
    assert.equal(validateIntakeRequestForm({
      ...operations, etcBusiness, qualityOwnerUserName: '', expectedDate: '', estimatedEffort: '', remark: '',
    }), '')
  }
  assert.equal(validateIntakeRequestForm(valid({ qualityOwnerUserName: '', expectedDate: '', estimatedEffort: '', remark: '' })), '')
})

test('字段叫法随需求类型切换：需求简介/需求描述，预估启动时间/预估完成时间', () => {
  assert.equal(intakeRequestSummaryLabel(DEV), '需求简介')
  assert.equal(intakeRequestSummaryLabel(OPS), '需求描述')
  assert.equal(intakeRequestExpectedDateLabel(DEV), '预估启动时间')
  assert.equal(intakeRequestExpectedDateLabel(OPS), '预估完成时间')
  assert.equal(createIntakeRequestFormValues().requirementType, DEV, '默认是研发需求')
  assert.equal(createIntakeRequestFormValues().etcBusiness, null)
})

test('长度超过上限时提示上限，恰好等于上限时通过', () => {
  const cases = [
    ['title', '需求名称', INTAKE_REQUEST_LIMITS.titleLength],
    ['summary', '需求简介', INTAKE_REQUEST_LIMITS.summaryLength],
    ['subsidiary', '业务归属子公司', INTAKE_REQUEST_LIMITS.subsidiaryLength],
    ['estimatedEffort', '预估工时', INTAKE_REQUEST_LIMITS.estimatedEffortLength],
    ['remark', '备注', INTAKE_REQUEST_LIMITS.remarkLength],
  ]
  for (const [field, label, max] of cases) {
    assert.equal(validateIntakeRequestForm(valid({ [field]: '字'.repeat(max) })), '', `${field} 等于上限`)
    assert.equal(validateIntakeRequestForm(valid({ [field]: '字'.repeat(max + 1) })), `${label}不能超过 ${max} 字`, `${field} 超过上限`)
  }
  assert.equal(
    validateIntakeRequestForm(valid({ requirementType: OPS, summary: '字'.repeat(INTAKE_REQUEST_LIMITS.summaryLength + 1) })),
    '需求描述不能超过 20000 字',
  )
  assert.equal(validateIntakeRequestForm(valid({ requirementType: '' })), '请选择需求类型')
})

test('附件个数与大小：最多 6 个，单个不超过 20 MB，合计不超过 50 MB', () => {
  const file = (name, size) => ({ name, size })
  assert.equal(validateIntakeRequestFiles([]), '')
  assert.equal(validateIntakeRequestFiles(Array.from({ length: 6 }, (_, i) => file(`${i}.txt`, 1))), '')
  assert.equal(validateIntakeRequestFiles([file('a.zip', 20 * MB), file('b.zip', 20 * MB), file('c.zip', 10 * MB)]), '')
  assert.equal(validateIntakeRequestFiles(Array.from({ length: 7 }, (_, i) => file(`${i}.txt`, 1))), '附件最多 6 个')
  assert.equal(validateIntakeRequestFiles([file('big.zip', 20 * MB + 1)]), '单个附件不能超过 20 MB')
  assert.equal(
    validateIntakeRequestFiles([file('a.zip', 20 * MB), file('b.zip', 20 * MB), file('c.zip', 10 * MB + 1)]),
    '附件总大小不能超过 50 MB',
  )
  assert.equal(validateIntakeRequestForm(valid(), [file('big.zip', 20 * MB + 1)]), '单个附件不能超过 20 MB')
  assert.equal(validateIntakeRequestForm(valid({ title: '' }), [file('big.zip', 20 * MB + 1)]), '请填写需求名称', '先提示必填，再提示附件')
  assert.equal(formatIntakeRequestFileSize(20 * MB), '20 MB')
  assert.equal(formatIntakeRequestFileSize(1536 * 1024), '1.5 MB')
  assert.equal(formatIntakeRequestFileSize(10), '1 KB')
})

test('并入新附件时按文件去重；超限整批不并入并给出原因，单个过大的跳过', () => {
  const a = { name: 'a.pdf', size: 1024, lastModified: 1 }
  const dup = { name: 'a.pdf', size: 1024, lastModified: 1 }
  const sameNameOtherFile = { name: 'a.pdf', size: 2048, lastModified: 2 }
  const merged = mergeIntakeRequestFiles([a], [dup, sameNameOtherFile])
  assert.deepEqual(merged.files, [a, sameNameOtherFile])
  assert.equal(merged.error, '')

  const six = Array.from({ length: 6 }, (_, i) => ({ name: `${i}.pdf`, size: 1, lastModified: i }))
  const tooMany = mergeIntakeRequestFiles(six, [{ name: '7.pdf', size: 1, lastModified: 7 }])
  assert.deepEqual(tooMany.files, six, '超限时保持原列表')
  assert.equal(tooMany.error, '附件最多 6 个')

  const heavy = Array.from({ length: 3 }, (_, i) => ({ name: `${i}.zip`, size: 17 * MB, lastModified: i }))
  const tooHeavy = mergeIntakeRequestFiles(heavy.slice(0, 2), heavy.slice(2))
  assert.deepEqual(tooHeavy.files, heavy.slice(0, 2))
  assert.equal(tooHeavy.error, '附件总大小不能超过 50 MB')

  const skipped = mergeIntakeRequestFiles([], [{ name: 'huge.zip', size: 20 * MB + 1, lastModified: 0 }, a])
  assert.deepEqual(skipped.files, [a], '过大的不并入，其余照常')
  assert.equal(skipped.error, '单个附件不能超过 20 MB')
})

test('提交前去掉首尾空格；「是否属 ETC 业务」只对数据提取/运维生效', () => {
  const normalized = normalizeIntakeRequestForm(valid({
    title: '  标题  ', qualityOwnerUserName: ' zhanghongjun ', estimatedEffort: ' 3 人天 ', etcBusiness: true,
  }))
  assert.equal(normalized.title, '标题')
  assert.equal(normalized.qualityOwnerUserName, 'zhanghongjun')
  assert.equal(normalized.estimatedEffort, '3 人天')
  assert.equal(normalized.etcBusiness, null, '研发需求不适用')
  assert.equal(normalizeIntakeRequestForm(valid({ requirementType: OPS, etcBusiness: false })).etcBusiness, false)
  assert.equal(normalizeIntakeRequestForm(valid({ requirementType: OPS })).etcBusiness, null)
})

test('企微页签默认研发负责人：没手改时取预览建议，没有建议保持当前登录人，手改后不再被覆盖', () => {
  assert.equal(resolveWecomDefaultOwner({ value: 'shihao', edited: false }, 'wangwenlong', 'shihao'), 'wangwenlong')
  assert.equal(resolveWecomDefaultOwner({ value: 'wangwenlong', edited: false }, null, 'shihao'), 'shihao', '上一张单的建议不带到没有建议的单上')
  assert.equal(resolveWecomDefaultOwner({ value: 'wangwenlong', edited: false }, '  ', 'shihao'), 'shihao')
  assert.equal(resolveWecomDefaultOwner({ value: ' wangwenlong ', edited: false }, 'wangwenlong', 'shihao'), 'wangwenlong', '建议去掉首尾空格')
  assert.equal(resolveWecomDefaultOwner({ value: 'gengqingyang', edited: true }, 'wangwenlong', 'shihao'), 'gengqingyang')
  assert.equal(resolveWecomDefaultOwner({ value: '', edited: true }, 'wangwenlong', 'shihao'), '', '手改清空也算改过')
  assert.equal(resolveWecomDefaultOwner({ value: 'x', edited: false }, undefined, ''), '', '没有登录人也没有建议时为空')
})

test('批量收录的研发负责人：逐单指定 > 这张单预览的建议 > 表单默认值', () => {
  const choice = (developmentOwnerUserName, suggestedOwnerUserName) => ({
    developmentOwnerUserName,
    detail: suggestedOwnerUserName === undefined ? null : { suggestedOwnerUserName },
  })
  assert.equal(resolveWecomChoiceOwner(choice('bob', 'wangwenlong'), 'shihao'), 'bob')
  assert.equal(resolveWecomChoiceOwner(choice('', 'wangwenlong'), 'shihao'), 'wangwenlong')
  assert.equal(resolveWecomChoiceOwner(choice('  ', '  '), 'shihao'), 'shihao', '空白不算指定，空串建议不采用')
  assert.equal(resolveWecomChoiceOwner(choice('', undefined), ' shihao '), 'shihao')
  assert.equal(resolveWecomChoiceOwner(choice('', null), ''), '')
})
