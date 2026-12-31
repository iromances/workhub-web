export interface ApprovalFileRequest {
  approvalCode: string
  fingerprint: string
  position: number
  pdfFirstPage?: boolean
}

/** 下载响应可能是网关包装的业务错误，禁止把错误页当作附件保存。 */
export async function approvalFileError(data: unknown) {
  if (data instanceof Blob && data.size <= 64 * 1024) {
    try {
      data = JSON.parse(await data.text())
    } catch {
      // 代理返回的非 JSON 内容不直接展示。
    }
  }
  const message = (data as { message?: unknown } | undefined)?.message
  return new Error(typeof message === 'string' && message.trim() ? message : '附件读取失败，请重新预览审批单')
}

export async function decodeApprovalFile(blob: Blob, disposition: string, position: number, pdfFirstPage = false) {
  if (!blob?.size || !/^attachment\s*;/i.test(disposition) || /json|text\/html/i.test(blob.type)) {
    throw await approvalFileError(blob)
  }
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition)?.[1]
  let name = ''
  try {
    name = encoded ? decodeURIComponent(encoded) : /filename="([^"]+)"/i.exec(disposition)?.[1] || ''
  } catch {
    // 文件名编码不完整时使用序号。
  }
  const safe = name.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f\u007f]/g, '').trim()
  const fileName = safe && !/^\.\.?$/.test(safe) ? safe : '附件' + position
  const mime = blob.type.split(';')[0].toLowerCase()
  if (pdfFirstPage && mime !== 'image/png') throw new Error('无法预览 PDF 首页，请下载原件查看')
  const kind = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(mime)
    ? 'image' : mime === 'application/pdf' ? 'pdf' : 'other'
  return { blob, fileName, kind }
}
