import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeApprovalFile, approvalFileError } from '../src/api/wecomApprovalFile.ts'
import { saveAttachment } from '../src/views/intake/saveAttachment.ts'
import { intakeTitle } from '../src/views/intake/intakePresentation.ts'

test('附件保留后端提供的中文文件名，只内嵌允许的二进制类型', async () => {
  const name = '设计说明 1.pdf'
  const disposition = "attachment; filename=other; filename*=UTF-8''" + encodeURIComponent('../' + name)
  for (const [type, kind] of [
    ['application/pdf', 'pdf'], ['image/png', 'image'], ['image/jpeg', 'image'],
    ['image/gif', 'image'], ['image/webp', 'image'], ['image/svg+xml', 'other'], ['application/octet-stream', 'other'],
  ]) {
    const file = await decodeApprovalFile(new Blob(['x'], { type }), disposition, 1)
    assert.equal(file.fileName, name)
    assert.equal(file.kind, kind)
  }
})

test('PDF 首页只接受 PNG，旧服务返回的原件不会当作缩略图', async () => {
  const disposition = 'attachment; filename="preview.png"'
  const png = new Blob(['png'], { type: 'image/png' })
  assert.equal((await decodeApprovalFile(png, disposition, 1, true)).blob, png)
  for (const type of ['application/pdf', 'image/svg+xml', 'application/octet-stream']) {
    await assert.rejects(decodeApprovalFile(new Blob(['x'], { type }), disposition, 1, true), /请下载原件/)
  }
})

test('审批附件业务错误以文字提示，代理错误页不会当作原件下载', async () => {
  const error = new Blob([JSON.stringify({ code: 1, message: '审批单已变更' })], { type: 'application/json' })
  await assert.rejects(decodeApprovalFile(error, '', 1), /审批单已变更/)
  assert.equal((await approvalFileError(error)).message, '审批单已变更')
  await assert.rejects(decodeApprovalFile(new Blob(['<html>'], { type: 'text/html' }), '', 1), /附件读取失败/)
})

test('无名称时只展示完整描述首行，其次显示审批编号和记录 ID', () => {
  const row = { requirementName: '原名', requirementSummary: ' \n 第一行\n第二行', approvalCode: '00001', id: 7 }
  assert.equal(intakeTitle(row), '原名')
  assert.equal(intakeTitle({ ...row, requirementName: ' ' }), '第一行')
  assert.equal(intakeTitle({ approvalCode: row.approvalCode, id: 7 }), '00001')
  assert.equal(intakeTitle({ id: 7 }), '7')
})

test('下载只触发一次原件保存，文件名和内容一致，异步释放链接', (t) => {
  const blob = new Blob(['approval bytes'])
  const events = []
  const anchor = {
    click() { events.push([this.download, this.href]) },
    remove() { events.push('removed') },
  }
  const original = globalThis.document
  globalThis.document = {
    createElement(tag) { assert.equal(tag, 'a'); return anchor },
    body: { appendChild(el) { assert.equal(el, anchor); events.push('attached') } },
  }
  t.after(() => {
    if (original === undefined) delete globalThis.document
    else globalThis.document = original
  })
  t.mock.method(URL, 'createObjectURL', (data) => { assert.equal(data, blob); return 'blob:original' })
  t.mock.method(URL, 'revokeObjectURL', (url) => events.push('released ' + url))
  let release
  t.mock.method(globalThis, 'setTimeout', (callback) => { release = callback })
  saveAttachment(blob, '说明 1.xlsx')
  assert.deepEqual(events, ['attached', ['说明 1.xlsx', 'blob:original'], 'removed'])
  release()
  assert.equal(events.at(-1), 'released blob:original')
})
