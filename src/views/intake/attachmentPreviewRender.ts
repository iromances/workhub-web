/**
 * Office 与 Markdown 预览的渲染依赖按需加载（REQ-ce377ad4）。这几个库体积大（excel 解包 13MB 以上），
 * 只在第一次打开对应类型的预览时才下载，不进首屏。类型判定与纯文本处理在 attachmentPreview.ts。
 */
import type { Component } from 'vue'
import type { OfficePreviewKind } from './attachmentPreview'

const officeLoaders: Record<OfficePreviewKind, () => Promise<{ default: Component }>> = {
  docx: () => import('@vue-office/docx'),
  xlsx: () => import('@vue-office/excel'),
  pptx: () => import('@vue-office/pptx'),
}
/** docx 与 xlsx 的组件靠自带样式排版；pptx 没有 */
const officeStyles: Partial<Record<OfficePreviewKind, () => Promise<unknown>>> = {
  docx: () => import('@vue-office/docx/lib/index.css'),
  xlsx: () => import('@vue-office/excel/lib/index.css'),
}
const officeComponents = new Map<OfficePreviewKind, Component>()

export async function loadOfficePreviewComponent(kind: OfficePreviewKind): Promise<Component> {
  const cached = officeComponents.get(kind)
  if (cached) return cached
  const [module] = await Promise.all([officeLoaders[kind](), officeStyles[kind]?.()])
  officeComponents.set(kind, module.default)
  return module.default
}

type MarkedModule = typeof import('marked')
type DomPurifyModule = typeof import('dompurify')
let markedPromise: Promise<MarkedModule> | null = null
let domPurifyPromise: Promise<DomPurifyModule> | null = null
let domPurifyHooksInstalled = false

/** Markdown 转 HTML 并消毒。附件是任何人都能上传的内容：脚本、事件属性、javascript: 链接一律去掉，外链图片不加载。 */
export async function renderMarkdown(text: string): Promise<string> {
  if (!markedPromise) markedPromise = import('marked')
  if (!domPurifyPromise) domPurifyPromise = import('dompurify')
  const [marked, domPurify] = await Promise.all([markedPromise, domPurifyPromise])
  const purifier = domPurify.default
  if (!domPurifyHooksInstalled) {
    purifier.addHook('afterSanitizeAttributes', (node) => {
      if (node.tagName === 'A') {
        node.setAttribute('target', '_blank')
        node.setAttribute('rel', 'noopener noreferrer')
      }
      if (node.tagName === 'IMG' && !node.getAttribute('src')?.startsWith('data:')) {
        node.removeAttribute('src')
      }
    })
    domPurifyHooksInstalled = true
  }
  const html = marked.marked.parse(text) as string
  return purifier.sanitize(html, { ADD_ATTR: ['target'], FORBID_TAGS: ['style', 'iframe', 'form', 'object', 'embed'] })
}
