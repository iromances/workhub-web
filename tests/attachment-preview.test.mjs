import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { loadTsModule } from './load-ts-module.mjs'

// REQ-ce377ad4：需求清单附件预览扩展。类型判定、文本解码、CSV、沙箱 HTML 是纯逻辑，直接加载断言；
// Office 与 Markdown 的渲染依赖按需加载，只断言接入方式。
const page = readFileSync(new URL('../src/views/intake/IntakeListView.vue', import.meta.url), 'utf8')
const render = readFileSync(new URL('../src/views/intake/attachmentPreviewRender.ts', import.meta.url), 'utf8')
const {
  attachmentPreviewKind,
  buildSandboxedHtmlDoc,
  buildTextPreview,
  decodeTextBlob,
  parseCsv,
  CSV_PREVIEW_MAX_ROWS,
  TEXT_PREVIEW_MAX_CHARS,
} = await loadTsModule(new URL('../src/views/intake/attachmentPreview.ts', import.meta.url))

test('按内容类型或扩展名判定预览方式；旧版 Office、含宏格式与其他二进制只给下载', () => {
  const cases = [
    ['image/png', 'a.png', 'image'],
    [null, '截图.JPG', 'image'],
    [null, 'logo.svg', 'image'],
    ['application/pdf', null, 'pdf'],
    [null, '方案.pdf', 'pdf'],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', null, 'docx'],
    [null, '需求说明.docx', 'docx'],
    ['application/octet-stream', '清单.XLSX', 'xlsx'],
    [null, '汇报.pptx', 'pptx'],
    ['text/markdown', null, 'markdown'],
    [null, 'README.md', 'markdown'],
    ['text/html', null, 'html'],
    [null, 'page.htm', 'html'],
    ['text/csv', null, 'csv'],
    [null, 'data.csv', 'csv'],
    ['text/plain', null, 'text'],
    ['application/json', null, 'text'],
    [null, 'app.log', 'text'],
    ['application/octet-stream', 'config.yml', 'text'],
    ['audio/mpeg', null, 'audio'],
    [null, 'ring.mp3', 'audio'],
    ['video/mp4', null, 'video'],
    [null, 'demo.mov', 'video'],
    ['application/msword', null, ''],
    [null, '旧文档.doc', ''],
    [null, '旧表格.xls', ''],
    [null, '旧幻灯片.ppt', ''],
    [null, 'macro.docm', ''],
    [null, 'macro.xlsm', ''],
    ['application/zip', null, ''],
    ['application/octet-stream', null, ''],
    ['application/octet-stream', 'blob.bin', ''],
  ]
  for (const [contentType, fileName, expected] of cases) {
    assert.equal(attachmentPreviewKind(contentType, fileName), expected, `${contentType} / ${fileName}`)
  }
})

test('文本解码：UTF-8 原样、去 BOM、GBK 回退、UTF-16 看 BOM', async () => {
  assert.equal(await decodeTextBlob(new Blob(['需求说明'])), '需求说明')
  assert.equal(await decodeTextBlob(new Blob(['\uFEFF需求'])), '需求')
  // 「需求」的 GBK 编码；按 UTF-8 解会出现替换符，于是回退 GBK
  assert.equal(await decodeTextBlob(new Blob([new Uint8Array([0xd0, 0xe8, 0xc7, 0xf3])])), '需求')
  assert.equal(
    await decodeTextBlob(new Blob([new Uint8Array([0xff, 0xfe]), Buffer.from('需求', 'utf16le')])),
    '需求',
  )
})

test('文本预览：JSON 美化，超长只显示前一段并记下原长度', () => {
  assert.deepEqual(buildTextPreview('{"a":1}', 'x.json'), { text: '{\n  "a": 1\n}', truncatedChars: 0 })
  assert.deepEqual(buildTextPreview('{"a":1}', 'x.txt'), { text: '{"a":1}', truncatedChars: 0 })
  assert.deepEqual(buildTextPreview('{bad', 'x.json'), { text: '{bad', truncatedChars: 0 })
  const long = 'x'.repeat(TEXT_PREVIEW_MAX_CHARS + 10)
  assert.deepEqual(buildTextPreview(long, 'x.txt'), { text: 'x'.repeat(TEXT_PREVIEW_MAX_CHARS), truncatedChars: TEXT_PREVIEW_MAX_CHARS + 10 })
})

test('CSV 解析：引号、转义双引号、引号内换行、空行跳过、超限截断', () => {
  const csv = parseCsv('a,b,c\r\n"x,y","he said ""hi""",z\r\n\r\n"line1\nline2",,end')
  assert.deepEqual(csv.rows, [['a', 'b', 'c'], ['x,y', 'he said "hi"', 'z'], ['line1\nline2', '', 'end']])
  assert.equal(csv.truncated, false)
  assert.deepEqual(parseCsv('1\n2\n3\n4', 2), { rows: [['1'], ['2']], truncated: true })
  assert.deepEqual(parseCsv('1\n2', 2), { rows: [['1'], ['2']], truncated: false })
  assert.deepEqual(parseCsv(''), { rows: [], truncated: false })
  assert.equal(CSV_PREVIEW_MAX_ROWS, 5000)
})

test('HTML 附件在沙箱里显示：注入禁外链的 CSP，有 head 放进 head，没有就接在文档类型声明之后', () => {
  const csp = '<meta http-equiv="Content-Security-Policy"'
  const withHead = buildSandboxedHtmlDoc('<!DOCTYPE html><html><head><title>t</title></head><body>hi</body></html>')
  assert.ok(withHead.startsWith(`<!DOCTYPE html><html><head>${csp}`))
  const noHead = buildSandboxedHtmlDoc('<!DOCTYPE html><html><body>hi</body></html>')
  assert.ok(noHead.startsWith(`<!DOCTYPE html>${csp}`))
  assert.ok(buildSandboxedHtmlDoc('<p>hi</p>').startsWith(csp))
  assert.ok(buildSandboxedHtmlDoc('<p>hi</p>').includes("default-src 'none'; style-src 'unsafe-inline'; img-src data:"))
})

test('预览按钮按前端类型判定显示；HTML 用空 sandbox 的 iframe；Markdown 消毒后渲染；Office 组件按需加载', () => {
  assert.match(page, /v-if="canPreviewAttachment\(row\)"/)
  assert.ok(!page.includes('v-if="row.previewable"'), '不再只认后端的 previewable（它只覆盖图片与 PDF）')
  assert.match(
    page,
    /function canPreviewAttachment\(item: IntakeAttachment\) \{\s*return attachmentPreviewKind\(item\.contentType, item\.fileName\) !== ''/,
  )
  assert.match(
    page,
    /<iframe\s+v-else-if="previewKind === 'html'"\s+:srcdoc="previewHtmlDocument"\s+class="preview-frame"\s+sandbox=""/,
    'HTML 附件：sandbox 为空即不执行脚本、独立源',
  )
  assert.match(page, /previewKind === 'markdown'" class="preview-document preview-markdown" v-html="previewMarkdownHtml"/)
  assert.match(page, /previewMarkdownHtml\.value = await renderMarkdown\(text\)/, 'Markdown 先经 renderMarkdown 再进 v-html')
  assert.match(page, /previewHtmlDocument\.value = buildSandboxedHtmlDoc\(text\)/, 'HTML 附件先注入 CSP 再进 iframe')
  assert.match(page, /previewOfficeComponent\.value = await loadOfficePreviewComponent\(kind\)/, 'Office 组件按需加载')
  assert.match(page, /@error="onOfficePreviewError"/, 'Office 组件解析失败有兜底')

  assert.match(render, /docx: \(\) => import\('@vue-office\/docx'\)/)
  assert.match(render, /xlsx: \(\) => import\('@vue-office\/excel'\)/)
  assert.match(render, /pptx: \(\) => import\('@vue-office\/pptx'\)/)
  assert.match(
    render,
    /return purifier\.sanitize\(html, \{ ADD_ATTR: \['target'\], FORBID_TAGS: \['style', 'iframe', 'form', 'object', 'embed'\] \}\)/,
    'Markdown 的 HTML 必须经 dompurify 消毒',
  )
  assert.match(render, /node\.tagName === 'IMG' && !node\.getAttribute\('src'\)\?\.startsWith\('data:'\)/, '外链图片不加载')
  assert.ok(!/from '@vue-office\//.test(page), '主页面不静态引入预览库')
  assert.ok(!/from 'marked'|from 'dompurify'/.test(page), '主页面不静态引入 Markdown 库')
})
