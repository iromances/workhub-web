/**
 * 附件预览的类型判定与纯文本处理（REQ-ce377ad4）。
 * 这里只放不依赖第三方库的纯逻辑，方便 node --test 直接断言；Office 与 Markdown 的渲染组件
 * 在 attachmentPreviewRender.ts 里按需加载，不进首屏。
 */
export type OfficePreviewKind = 'docx' | 'xlsx' | 'pptx'
export type AttachmentPreviewKind =
  | 'image'
  | 'pdf'
  | OfficePreviewKind
  | 'markdown'
  | 'html'
  | 'csv'
  | 'text'
  | 'audio'
  | 'video'
  | ''

const OFFICE_CONTENT_TYPES: Record<OfficePreviewKind, string[]> = {
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
}
/** 旧版 .doc/.xls/.ppt 浏览器解析不了，含宏的 .docm/.xlsm/.pptm 不渲染：都只给下载。 */
const OFFICE_EXTENSIONS: Record<OfficePreviewKind, string[]> = {
  docx: ['.docx'],
  xlsx: ['.xlsx'],
  pptx: ['.pptx'],
}
/** 内容类型缺失或是 application/octet-stream 时，按扩展名认文本文件。 */
const TEXT_EXTENSIONS = [
  '.txt', '.log', '.json', '.xml', '.yml', '.yaml', '.properties', '.ini', '.conf', '.cfg', '.env', '.toml',
  '.sql', '.sh', '.bat', '.cmd', '.ps1', '.py', '.js', '.mjs', '.cjs', '.ts', '.java', '.go', '.rs',
  '.c', '.h', '.cpp', '.hpp', '.cs', '.rb', '.php', '.css', '.scss', '.less', '.vue', '.gradle',
]
const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac']
const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.ogv', '.mov', '.m4v', '.mkv']

/** 文本类预览最多显示的字符数；CSV 最多显示的行数。再大的文件只截断显示，下载不受影响。 */
export const TEXT_PREVIEW_MAX_CHARS = 1_000_000
export const CSV_PREVIEW_MAX_ROWS = 5000

function normalizeContentType(value: string | null | undefined) {
  return value?.trim().toLowerCase() || ''
}

function normalizeFileName(value: string | null | undefined) {
  return value?.trim().toLowerCase() || ''
}

function endsWithAny(fileName: string, extensions: string[]) {
  return extensions.some((extension) => fileName.endsWith(extension))
}

export function isImagePreview(contentType: string | null | undefined, fileName: string | null | undefined) {
  return normalizeContentType(contentType).startsWith('image/')
    || endsWithAny(normalizeFileName(fileName), ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg'])
}

export function isPdfPreview(contentType: string | null | undefined, fileName: string | null | undefined) {
  return normalizeContentType(contentType) === 'application/pdf' || normalizeFileName(fileName).endsWith('.pdf')
}

/** 判定附件用什么方式预览；返回空串表示只提供下载。内容类型优先，扩展名兜底（上传时内容类型常缺失）。 */
export function attachmentPreviewKind(
  contentType: string | null | undefined,
  fileName: string | null | undefined,
): AttachmentPreviewKind {
  const type = normalizeContentType(contentType)
  const name = normalizeFileName(fileName)
  if (isImagePreview(type, name)) return 'image'
  if (isPdfPreview(type, name)) return 'pdf'
  for (const kind of Object.keys(OFFICE_CONTENT_TYPES) as OfficePreviewKind[]) {
    if (OFFICE_CONTENT_TYPES[kind].includes(type) || endsWithAny(name, OFFICE_EXTENSIONS[kind])) return kind
  }
  if (type === 'text/markdown' || type === 'text/x-markdown' || endsWithAny(name, ['.md', '.markdown'])) return 'markdown'
  if (type === 'text/html' || type === 'application/xhtml+xml' || endsWithAny(name, ['.html', '.htm', '.xhtml'])) return 'html'
  if (type === 'text/csv' || name.endsWith('.csv')) return 'csv'
  if (
    type.startsWith('text/')
    || ['application/json', 'application/xml', 'application/x-yaml', 'application/javascript', 'application/x-sh'].includes(type)
    || endsWithAny(name, TEXT_EXTENSIONS)
  ) {
    return 'text'
  }
  if (type.startsWith('audio/') || endsWithAny(name, AUDIO_EXTENSIONS)) return 'audio'
  if (type.startsWith('video/') || endsWithAny(name, VIDEO_EXTENSIONS)) return 'video'
  return ''
}

export function isOfficePreviewKind(kind: AttachmentPreviewKind): kind is OfficePreviewKind {
  return kind === 'docx' || kind === 'xlsx' || kind === 'pptx'
}

export interface PreviewText {
  text: string
  /** 文本按字符截断时的原字符数；未截断为 0。 */
  truncatedChars: number
}

function detectUtf16Bom(view: Uint8Array): 'utf-16le' | 'utf-16be' | '' {
  if (view.length >= 2 && view[0] === 0xff && view[1] === 0xfe) return 'utf-16le'
  if (view.length >= 2 && view[0] === 0xfe && view[1] === 0xff) return 'utf-16be'
  return ''
}

/** 把文本类附件解码成字符串：UTF-16 看 BOM，其余按 UTF-8（BOM 自动去掉）；出现替换符就回退 GBK（Windows 上常见的中文编码）。 */
export async function decodeTextBlob(blob: Blob): Promise<string> {
  const bytes = await blob.arrayBuffer()
  const utf16Encoding = detectUtf16Bom(new Uint8Array(bytes))
  if (utf16Encoding) return new TextDecoder(utf16Encoding).decode(bytes)
  const utf8 = new TextDecoder('utf-8').decode(bytes)
  if (!utf8.includes('\uFFFD')) return utf8
  try {
    return new TextDecoder('gbk').decode(bytes)
  } catch {
    return utf8
  }
}

/** 文本类预览：JSON 能解析就缩进美化；超过上限只显示前面一段。 */
export function buildTextPreview(text: string, fileName: string | null | undefined): PreviewText {
  const name = normalizeFileName(fileName)
  const body = name.endsWith('.json') ? prettyJson(text) : text
  if (body.length <= TEXT_PREVIEW_MAX_CHARS) return { text: body, truncatedChars: 0 }
  return { text: body.slice(0, TEXT_PREVIEW_MAX_CHARS), truncatedChars: body.length }
}

function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

export interface PreviewCsv {
  rows: string[][]
  /** 超过上限被截掉时为 true。 */
  truncated: boolean
}

/**
 * 把 CSV 解析成二维数组：字段可以用双引号包住，里面的双引号写成两个，引号内可以换行；空行跳过。
 * 全部按字符串返回，不做类型推断。
 */
export function parseCsv(text: string, maxRows = CSV_PREVIEW_MAX_ROWS): PreviewCsv {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const pushRow = () => {
    if (row.some((cell) => cell !== '')) rows.push(row)
    row = []
  }
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char !== '"') {
        field += char
      } else if (text[index + 1] === '"') {
        field += '"'
        index += 1
      } else {
        quoted = false
      }
      continue
    }
    if (char === '"') {
      quoted = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1
      row.push(field)
      field = ''
      pushRow()
      if (rows.length >= maxRows) return { rows, truncated: text.slice(index).trim() !== '' }
    } else {
      field += char
    }
  }
  row.push(field)
  pushRow()
  return { rows, truncated: false }
}

const SANDBOX_CSP = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:; media-src data:">'

/**
 * 给 HTML 附件拼出在沙箱 iframe（sandbox 为空、不执行脚本）里显示的文档：注入只放开内联样式和 data: 资源的 CSP，
 * 页面里引用的任何外部资源都不会去请求。
 */
export function buildSandboxedHtmlDoc(html: string): string {
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (tag) => `${tag}${SANDBOX_CSP}`)
  // 没有 head 时接在文档类型声明之后，放在最前面会把浏览器切到怪异模式
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0]
  if (doctype) return html.replace(doctype, () => `${doctype}${SANDBOX_CSP}`)
  return `${SANDBOX_CSP}${html}`
}
