import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

const sourceUrl = new URL('../src/views/ops/sqlFormat.ts', import.meta.url)
const compiled = ts.transpileModule(readFileSync(sourceUrl, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext },
}).outputText
const { formatSql } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)

const SUMMARY = "WITH q AS (SELECT p.id,p.bill_no,p.total_amount,(SELECT COUNT(*) FROM ol_saps.bill_fee_detail d WHERE d.bill_no=p.bill_no AND COALESCE(d.is_delete,0)=0) AS fee_n,(SELECT COALESCE(SUM(total_amount),0) FROM ol_saps.bill_fee_detail d WHERE d.bill_no=p.bill_no) AS fee_total FROM ol_saps.customer_bill p WHERE p.id BETWEEN :startId AND :endId AND (:startDateTime IS NULL OR p.create_time>=:startDateTime)) SELECT COUNT(*) AS checked_count,SUM(CASE WHEN NOT(p.total_amount<=>fee_total) THEN 1 ELSE 0 END) AS TOTAL_DETAILS_n,SUM(CASE WHEN NOT(p.total_amount<=>fee_total) THEN ABS(p.total_amount-fee_total) ELSE 0 END) AS TOTAL_DETAILS_diff FROM q LIMIT 1"

/** 语义等价判据：引号外所有空白删除后必须完全一致，引号内（含转义）原样保留。 */
const strip = (text) => {
  let result = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === "'" || ch === '`') {
      let literal = ch
      i++
      while (i < text.length) {
        literal += text[i]
        if (text[i] === ch) {
          if (ch === "'" && text[i + 1] === "'") { literal += text[i + 1]; i += 2; continue }
          i++
          break
        }
        i++
      }
      result += literal
    } else if (/\s/.test(ch)) {
      i++
    } else {
      result += ch
      i++
    }
  }
  return result
}

test('formatting only changes whitespace, never string literals', () => {
  const withLiteral = "SELECT a FROM t WHERE name='two  spaces' AND day>='2026-11-19 00:00:00' AND note='it''s'"
  const formatted = formatSql(withLiteral)
  assert.equal(strip(formatted), strip(withLiteral), '引号外去空白后必须一致')
  assert.ok(formatted.includes("'two  spaces'"), '字符串内空格不动')
  assert.ok(formatted.includes("'2026-11-19 00:00:00'"), '日期字面量不动')
  assert.ok(formatted.includes("'it''s'"), '转义引号不动')
})

test('top-level keywords, commas and AND get their own lines with depth indent', () => {
  const formatted = formatSql(SUMMARY)
  assert.equal(strip(formatted), strip(SUMMARY), '语义等价（仅空白变化）')
  const lines = formatted.split('\n')
  assert.ok(lines.length >= 10, '长 SQL 应拆成多行')
  assert.ok(lines.some(line => line.trimStart().startsWith('WITH q AS')), 'WITH 段保留')
  assert.ok(lines.some(line => line.trimStart().startsWith('SELECT COUNT(*)')), '汇总 SELECT 独立成行')
  assert.ok(lines.some(line => line.trimStart().startsWith('AND ')), '顶层 AND 换行')
  const caseLine = lines.find(line => line.includes('TOTAL_DETAILS_diff'))
  assert.ok(caseLine.includes('ELSE 0 END)'), 'CASE 表达式保持在同一行')
})

test('backtick identifiers survive untouched', () => {
  const formatted = formatSql('SELECT a,b FROM `ol_saps`.`customer_bill` WHERE x=1 AND y=2')
  assert.ok(formatted.includes('`ol_saps`.`customer_bill`'))
  assert.equal(strip(formatted), strip('SELECT a,b FROM `ol_saps`.`customer_bill` WHERE x=1 AND y=2'))
})

test('empty input passes through', () => {
  assert.equal(formatSql(''), '')
})
