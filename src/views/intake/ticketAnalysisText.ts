// 旧巡检证据按「来源：结果」逐行保存。定位信息仍在原报告中，阅读时只取有意义的结果。
const tool = /(?<![a-z0-9])(?:run_readonly_query|search_intakes|search_(?:business|service)_logs|run_business_monitor|repository_blame|get_intake_detail|describe_business_schema|describe_table|list_tables)\b/i
const dataSource = /(?<![a-z0-9])(?:db(?:prod)?\d*|database|datasource|mysql|mariadb|postgres(?:ql)?|oracle|sqlserver|jdbc|sql|schema)(?![a-z0-9])|数据库|库表|数据表|表名|库名|字段名|查库|数据源/i
const environment = /(?<![a-z0-9])(?:prod(?:uction)?|prd|preprod|uat|sit|dev|test)\d*(?![a-z0-9])(?:\s*(?:环境|库))?|(?:生产|正式|测试|预发)环境/gi
const sourceLabel = /^\s*(?:数据库|库表|(?:生产|正式|预发|测试|只读|主|从)库|(?:生产|正式|预发|测试)环境|(?:prod|prd|uat|test)(?:库|环境)?)\s*[：:]\s*/i
const metadata = /^\s*(?:数据库|库名|表名|数据表|库表|字段名?|数据源|连接名|查询语句|工具名|环境(?:编码)?|db|schema|database|jdbc)\s*[：:=]/i
const qualifiedName = /\b[a-z][\w-]*\.(?!(?:csv|xlsx?|pdf|docx?|txt|zip|json|java|ts|vue|md|xml|log)\b)[a-z_][\w-]*\b/i
const field = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b(?!\.\w+|\s*(?:服务|系统|应用|任务|接口|文件))/
const sql = /\b(?:select|join|where|group by|order by|limit\s+\d+|insert into|delete from|update\s+\w+\s+set|from\s+[\w.]+)\b/i
const endpoint = /(?:https?:\/\/[^\s，。；」）)]+|(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?)/gi
const rawLog = /(?:\bat [\w.$]+\(|\b(?:trigger|handle)\s+\d{3}\b|\bcron\s+[\d*?]|(?:日志|最新)\s*id\b|执行器组\s*[：:]|\d→[\d/:]+|^[a-z_][\w.-]*\s+类型\s*\d+)/i
const searchDetails = /\b(?:developmentBranchName|involvedSystems|releasedTime|acceptanceTime)\b/i

function isSource(text: string) {
  return tool.test(text) || dataSource.test(text) || qualifiedName.test(text)
}

function hasTrace(text: string) {
  return isSource(text) || sourceLabel.test(text) || field.test(text)
    || sql.test(text) || rawLog.test(text) || metadata.test(text) || searchDetails.test(text)
}

function withoutSource(part: string): string {
  const text = part.trim().replace(/^(?:证据来源|来源|查询结果|核验结果)\s*[：:]\s*/, '')
  if (sourceLabel.test(text)) {
    const result = text.replace(sourceLabel, '')
    return /^[\w.\x60-]+$/.test(result) ? '' : result
  }
  if (metadata.test(text.replaceAll('\x60', ''))) return ''
  // 旧格式有明确分隔符时才取右侧。不要按「查到」截取，以免把「未查到」反转成肯定。
  const separator = text.search(/：|(?<!\d):(?!\/)|:(?=\s)/)
  if (separator >= 0) {
    const prefix = text.slice(0, separator)
    if (isSource(prefix) && !/未|没|不|无法|可能|是否|若|除非/.test(prefix)) return text.slice(separator + 1).trim()
  }
  // 行内来源只移除开头可识别的路径，后续结论和限定词原样保留。
  return text.replace(/^(?:通过|使用|基于|从|在|据)?\s*([a-z][\w.-]*)\s*(?:中|内)?(?=[\u4e00-\u9fff])/i,
    (prefix, path: string) => isSource(path) ? '' : prefix).replace(/^查询发现\s*/, '')
}

function readablePart(part: string): string {
  // 在有明确边界时去掉地址、报错原文或环境标签。未知的查询和键值堆叠不猜测其业务含义。
  const plain = part.replace(/[（(【\[][^()（）【】\[\]]+[）)】\]]/g, tag => isSource(tag) ? '' : tag)
  let text = withoutSource(plain)
    .replace(/[「“][^「“」”]*?connection refused[^「“」”]*[」”]/gi, '“连接被拒绝”')
    .replace(/(?:服务)?监测项\s*id\s*=\s*\d+\s*/gi, '')
    .replace(/ERROR\s*「([^「」]+)」/g, '$1')
    .replace(/目标\s*(?=(?:\d{1,3}\.){3}\d{1,3})/g, '')
    .replace(endpoint, '')
    .replace(environment, '')
    .replace(/(?:【\s*】|\[\s*\]|（\s*）|\(\s*\))/g, '')
    .replace(/(?:数据库|库表|查库)(?:查询)?(?:结果|显示|发现)?(?=[\u4e00-\u9fff])/g, '')
    .replace(/条\s*\w+_msg\s*均含/gi, '条记录均提示')
    .replace(/\s+([，。；、！？）」])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
  // 表信息和原始记录号之后可能还有一句完整结论，不把裸表名或键值对带回正文。
  if (hasTrace(text) && text.includes('，')) {
    const clauses = text.split('，')
    if (clauses.some(clause => hasTrace(clause) && /若|如果|除非|是否|无法|未能|不确定/.test(clause))) return ''
    text = clauses.filter(clause => !hasTrace(clause.trim())).join('，')
  }
  if (hasTrace(text) || !/[\p{L}\p{N}]/u.test(text)) return ''
  return text
}

function readableLine(line: string): string {
  const original = line.replace(/^\s*(?:查询结果|核验结果)\s*[：:]\s*/, '')
  const body = original.replace(/[Ａ-Ｚａ-ｚ＿－．]/g, c => c.normalize('NFKC'))
  if (tool.test(body) && searchDetails.test(body)) return ''
  if (!hasTrace(body) && body.search(environment) < 0 && body.search(endpoint) < 0) return original
  // 先拆句再识别来源，避免后面一条查询把前一句事实吞掉。时间和金额里的标点保留。
  return body.split(/(?<=[。！？；;])/u).map(readablePart).join('').replace(/[；;]$/, '')
}

/** 阅读态兼容旧记录，不修改字段原文、手工编辑值或报告证据。 */
export function ticketAnalysisText(value: string | null | undefined): string {
  const lines = (value || '').replace(/(\x60{3}|~~~)(?:sql|mysql)\b[\s\S]*?(?:\1|$)/gi, '').split(/\r?\n/)
  return lines.flatMap(line => {
    const body = readableLine(line)
    return !body && line.trim() ? [] : [body]
  }).join('\n').trim()
}
