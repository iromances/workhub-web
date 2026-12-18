import assert from 'node:assert/strict'
import test from 'node:test'

import {
  copyTextToClipboard, formatDateTime, passwordChangeError, requestMessage, wecomLinkFailure, wecomLinkNotice,
} from '../src/views/system/userManagement.ts'

test('最后登录时间去掉 T 并截到秒，空值显示短横线', () => {
  assert.equal(formatDateTime('2026-12-18T10:30:00'), '2026-12-18 10:30:00')
  assert.equal(formatDateTime('2026-12-18T10:30:00.123456'), '2026-12-18 10:30:00')
  assert.equal(formatDateTime(''), '-')
  assert.equal(formatDateTime(null), '-')
  assert.equal(formatDateTime(undefined), '-')
})

test('没有 Clipboard API（HTTP 加 IP 访问）时走降级复制', async () => {
  const copied = []
  await copyTextToClipboard('OneTimePass12', { legacyCopy: (text) => { copied.push(text); return true } })
  assert.deepEqual(copied, ['OneTimePass12'])
})

test('Clipboard API 被拒绝时同样退回降级复制', async () => {
  const copied = []
  const originalWarn = console.warn
  console.warn = () => {}
  try {
    await copyTextToClipboard('OneTimePass12', {
      clipboardWriteText: async () => { throw new Error('NotAllowedError: Document is not focused') },
      legacyCopy: (text) => { copied.push(text); return true },
    })
  } finally {
    console.warn = originalWarn
  }
  assert.deepEqual(copied, ['OneTimePass12'])
})

test('Clipboard API 可用时不再走降级', async () => {
  const copied = []
  await copyTextToClipboard('OneTimePass12', {
    clipboardWriteText: async (text) => { copied.push(text) },
    legacyCopy: () => { throw new Error('不应调用降级复制') },
  })
  assert.deepEqual(copied, ['OneTimePass12'])
})

test('两条路都不可用时抛错，由页面提示手动复制', async () => {
  await assert.rejects(copyTextToClipboard('OneTimePass12', { legacyCopy: () => false }), /剪贴板/)
})

test('请求错误优先展示后端的 400 文案，服务端异常只给兜底文案', () => {
  assert.equal(
    requestMessage({ response: { status: 400, data: { message: '企业微信用户 u1 已关联账号 other' } } }, '保存账号失败'),
    '企业微信用户 u1 已关联账号 other')
  assert.equal(requestMessage({ response: { status: 500, data: { message: 'Duplicate entry ... for key' } } }, '保存账号失败'), '保存账号失败')
  assert.equal(requestMessage(new Error('Network Error'), '保存账号失败'), '保存账号失败')
  assert.equal(requestMessage(null, '保存账号失败'), '保存账号失败')
})

test('管理员修改密码的前端校验与本人改密一致', () => {
  assert.equal(passwordChangeError('', ''), '请填写新密码和确认新密码')
  assert.equal(passwordChangeError('Abcdefgh123', ''), '请填写新密码和确认新密码')
  assert.equal(passwordChangeError('short', 'short'), '新密码至少 8 位')
  assert.equal(passwordChangeError('Abcdefgh123', 'Abcdefgh124'), '两次输入的新密码不一致')
  assert.equal(passwordChangeError('Abcdefgh123', 'Abcdefgh123'), '')
})

test('新建账号自动关联企业微信的各种结果提示', () => {
  assert.deepEqual(wecomLinkNotice({ status: 'LINKED', userid: 'zhangsan' }),
    { type: 'success', text: '已自动关联企业微信用户 zhangsan' })
  assert.deepEqual(wecomLinkNotice({ status: 'NOT_FOUND' }),
    { type: 'warning', text: '未找到匹配的企业微信成员，请核对手机号或邮箱后编辑账号手工关联' })
  assert.deepEqual(wecomLinkNotice({ status: 'SKIPPED' }),
    { type: 'info', text: '未填写手机号或邮箱，没有自动关联企业微信用户' })
  assert.equal(wecomLinkNotice({ status: 'LINKED', userid: null }).type, 'warning', '状态为已匹配却没有 userid 时按未匹配提示')
  assert.deepEqual(wecomLinkFailure('未配置企微通讯录凭据'),
    { type: 'warning', text: '企业微信自动关联未完成：未配置企微通讯录凭据' })
})
