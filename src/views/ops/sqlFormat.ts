/**
 * REQ-7f26a063：SQL 展示格式化（纯前端，只改引号外的空白，不改语义）。
 * 规则：单引号字符串（含 '' 转义）与反引号标识符整段原样保留；行内连续空白折叠为单空格；
 * 顶层（括号深度 0）的关键字前换行；活跃 SELECT 列表层的逗号后换行（函数参数逗号不拆）；
 * 深度 ≤1 的 AND/OR 放到下一行行首；每行按行首括号深度缩进。
 */
const LINE_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'GROUP BY', 'ORDER BY', 'HAVING', 'LIMIT',
  'UNION', 'UNION ALL', 'LEFT JOIN', 'RIGHT JOIN', 'INNER JOIN', 'CROSS JOIN', 'JOIN', 'ON',
])
const COMPOUND_SECOND: Record<string, string> = { GROUP: 'BY', ORDER: 'BY', UNION: 'ALL', LEFT: 'JOIN', RIGHT: 'JOIN', INNER: 'JOIN', CROSS: 'JOIN' }
const SELECT_LIST_END = new Set(['FROM', 'GROUP BY', 'ORDER BY', 'HAVING', 'LIMIT', 'UNION', 'UNION ALL'])

export function formatSql(sql: string): string {
  if (!sql) return sql
  const out: string[] = []
  const selectStack: number[] = []
  let line = ''
  let lineDepth = 0
  let depth = 0
  let i = 0

  const newline = () => {
    if (line) out.push('  '.repeat(Math.min(lineDepth, 8)) + line)
    line = ''
  }
  const appendRaw = (text: string) => {
    if (!line) lineDepth = depth
    line += text
  }
  const appendSpace = () => {
    if (line && !line.endsWith(' ')) line += ' '
  }
  const peekCompound = (first: string) => {
    const second = COMPOUND_SECOND[first]
    if (!second) return null
    const match = new RegExp(`^\\s+${second}\\b`, 'i').exec(sql.slice(i + first.length))
    return match ? second : null
  }
  const inSelectList = () => selectStack.length > 0 && selectStack[selectStack.length - 1] === depth

  while (i < sql.length) {
    const ch = sql[i]
    // 字符串字面量（'' 转义）与反引号标识符：整段原样搬运，内部空白不动
    if (ch === "'" || ch === '`') {
      let literal = ch
      i++
      while (i < sql.length) {
        literal += sql[i]
        if (sql[i] === ch) {
          if (ch === "'" && sql[i + 1] === "'") {
            literal += sql[i + 1]
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      appendRaw(literal)
      continue
    }
    if (/\s/.test(ch)) {
      appendSpace()
      i++
      continue
    }
    if (ch === '(') {
      appendRaw(ch)
      depth++
      i++
      continue
    }
    if (ch === ')') {
      depth = Math.max(0, depth - 1)
      while (selectStack.length > 0 && selectStack[selectStack.length - 1] > depth) selectStack.pop()
      appendRaw(ch)
      i++
      continue
    }
    if (ch === ',' && inSelectList()) {
      appendRaw(',')
      newline()
      i++
      continue
    }
    const word = /^[A-Za-z]+/.exec(sql.slice(i))
    // 关键字必须是整词：前后都不能是标识符字符，避免 transaction 里的 on、limit_x 里的 limit 误判
    const wordStart = i === 0 || !/[A-Za-z0-9_]/.test(sql[i - 1])
    const wordWhole = word != null && wordStart && !/[A-Za-z0-9_]/.test(sql[i + word[0].length] ?? '')
    if (word && wordWhole && depth <= 1) {
      const upper = word[0].toUpperCase()
      const second = peekCompound(upper)
      const keyword = second ? `${upper} ${second}` : upper
      const compoundWhole = !second || !/[A-Za-z0-9_]/.test(
        sql[i + word[0].length + new RegExp(`^\\s+${second}`, 'i').exec(sql.slice(i + word[0].length))![0].length] ?? '')
      if (!compoundWhole) {
        appendRaw(ch)
        i++
        continue
      }
      if (keyword === 'SELECT') {
        if (line) newline()
        selectStack.push(depth)
        appendRaw(keyword)
        i += word[0].length
        continue
      }
      if (LINE_KEYWORDS.has(keyword)) {
        if (line) newline()
        appendRaw(keyword)
        i += word[0].length + (second ? new RegExp(`^\\s+${second}`, 'i').exec(sql.slice(i + word[0].length))![0].length : 0)
        if (inSelectList() && SELECT_LIST_END.has(keyword)) selectStack.pop()
        continue
      }
      if ((upper === 'AND' || upper === 'OR') && line) {
        newline()
        appendRaw(upper)
        i += word[0].length
        continue
      }
    }
    appendRaw(ch)
    i++
  }
  newline()
  return out.join('\n')
}
