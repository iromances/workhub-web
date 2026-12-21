/**
 * 业务线展示写法（REQ-a4dda753）：凡是给人看的业务线一律写「名称（编码）」，全角括号、中间没有空格，
 * 例如「保费分期（BL000001）」。名称来自接口或该页已加载的选项，这里只管写法、不取名称；后端的 BusinessLineLabels.format 与这里逐条一致。
 */

/** 表示「全部业务线」的业务线编码：它对所有业务线生效，某条业务线自己配了就优先用它的。 */
export const ALL_BUSINESS_LINES = '*'
export const ALL_BUSINESS_LINES_LABEL = '全部业务线'

/** 业务线在列表与下拉里显示的名称：全部业务线；其余是「名称（编码）」，没有名称时只显示编码。 */
export function businessLineLabel(code: string, name: string | null | undefined): string {
  if (code === ALL_BUSINESS_LINES) return ALL_BUSINESS_LINES_LABEL
  return name && name !== code ? `${name}（${code}）` : code
}
