import type { PatrolLevel } from '@/types/patrol-assessment'

// 与 workhub-server/docs/生产巡检分级判定规则.md 逐条校对。仅供查阅，不从工单正文推断命中。
export const PRODUCTION_EDITION = 'R1.1'
export const productionLevels: Record<PatrolLevel, { label: string; summary: string }> = {
  P0: { label: '紧急', summary: '已触发生产红线，立即通报并止损。关键 XXL-JOB 首次确认异常即报 P0，不等重试。' },
  P1: { label: '严重', summary: '必须立即干预。生产服务实例非计划宕机至少 P1，即使备用实例已接管流量。' },
  P2: { label: '一般', summary: '有明确故障或风险，影响可控，可以安排修复。普通任务失败可安全补跑且不阻塞关键流程。' },
  P3: { label: '改进', summary: '业务结果正确，保护有效，存在可排期的改进。正常现象无需定级。' },
}

export interface ProductionRule {
  id: `${PatrolLevel}-${string}`
  title: string
  basis: string
}

export const productionRules: readonly ProductionRule[] = [
  { id: 'P0-01', title: '已造成其他灾难性影响', basis: '具体影响范围、重大损失或不可逆后果。只在更具体的条目无法覆盖时使用' },
  { id: 'P0-02', title: '核心业务链路中断且没有可用替代', basis: '端到端支付、还款、放款等关键操作无法完成，备用路径不可用' },
  { id: 'P0-03', title: '真实重复扣款、错误交易金额、重复支付', basis: '对照应付金额、业务单号、渠道成功流水及实际资金变动。确认一笔即可' },
  { id: 'P0-04', title: '关键 XXL-JOB 任务异常', basis: '直接承担缴费单、客户账单、资方账单、对账单、交易、代偿、回购、清分结算、资金业务的关键作业，出现执行失败、调度失败、卡死、静默或已确认的业务结果错误，首次识别立即报 P0。无需等待重试或损失出现' },
  { id: 'P0-05', title: '核心数据不可逆丢失', basis: '交易记录、合同或资产等关键数据被破坏，无法可靠恢复' },
  { id: 'P0-06', title: '已确认敏感数据泄露', basis: '未授权主体已获取客户身份、银行卡、合同或交易等敏感信息' },
  { id: 'P0-07', title: '资金去向错误', basis: '实际收款方、结算户或商户归属错误，确认一笔即可' },
  { id: 'P0-08', title: '严重账务错误影响真实资金或可用余额', basis: '重复入账、余额凭空增加或减少、资金账实不符并影响可支用金额' },
  { id: 'P0-09', title: '核心业务批量计算错误且已生效', basis: '大批账单、利息、逾期或还款计划错误并投入业务使用' },
  { id: 'P0-10', title: '交易真实结果与平台状态冲突，已造成或可直接造成错误资金处理', basis: '已扣款仍允许再次扣款，未支付却已放行履约。已锁定的待核账单按 P1 判断' },
  { id: 'P0-11', title: '关键资金授权或风控失效', basis: '已证实可未经授权扣款、放款、提现或退款。已被有效拦截的单次尝试不直接命中' },
  { id: 'P0-12', title: '生产控制权失守或关键凭据泄露', basis: '已确认生产管理员被接管、系统被入侵、支付签名密钥泄露等' },
  { id: 'P0-13', title: '核心数据大范围被污染或篡改', basis: '批量错误更新资产归属、交易或客户关键数据，并已影响业务' },
  { id: 'P0-14', title: '不可补救的关键业务窗口失守，造成重大损害', basis: '关键清算、结算或代偿未完成，无法补救。关键任务异常按 P0-04 立即判级' },
  { id: 'P0-15', title: '重大事故迫近，已无安全等待时间', basis: '可信证据表明即将发生灾难性后果，剩余时间已不足以完成处置和验证' },
  { id: 'P1-01', title: '生产服务实例非计划宕机', basis: '例如 3 台中 1 台宕机，流量已切走仍为 P1。若核心链路中断且无替代，升 P0' },
  { id: 'P1-02', title: '核心功能部分不可用或性能严重下降', basis: '某区域、渠道、商户群体无法正常交易，或必须人工切流才可维持服务' },
  { id: 'P1-03', title: '资金结果异常待核实，需立即核账或止损', basis: '渠道已受理但最终状态未知，重复交易已锁定。仅有正常处理中的异步状态不命中' },
  { id: 'P1-04', title: '核心账务出现无法解释的差异，错误传播已被阻断', basis: '对账差异超出已约定容差，需要值班介入确认，不含正常在途差异' },
  { id: 'P1-05', title: '普通任务或上下游依赖异常，已阻塞重要业务', basis: '重要流程已被阻断，必须立即补跑、切换或人工接管，例如财务结账已无法继续。关键 XXL-JOB 异常直接 P0' },
  { id: 'P1-06', title: '关键数据通道或中间件严重异常', basis: '核心回调堆积、数据库连接耗尽、锁等待扩散，重要业务明显受阻' },
  { id: 'P1-07', title: '关键保护措施失效', basis: '最后一个可用备份超出容许的数据回退范围，或关键主备切换能力丧失' },
  { id: 'P1-08', title: '关键业务监测、采集或通报全面中断', basis: '资金链路没有可用的独立监控或告警渠道，需要立即恢复可见性' },
  { id: 'P1-09', title: '已发现高危访问异常，需立即隔离或核查', basis: '生产高权限账号存在可信异常操作迹象。证实接管或敏感数据外泄时升 P0' },
  { id: 'P1-10', title: '重大故障风险迫近，尚有处置余量', basis: '核心数据库、证书、存储、容量等必须立即安排处置。适用下方非任务风险规则' },
  { id: 'P2-01', title: '普通 XXL-JOB 执行失败、调度失败、卡死、静默', basis: '可安全补跑，无关键流程受阻。例如 EAS 财务凭证生成或推送失败，但可补制且不影响结账。已确认的关键任务不走此规则' },
  { id: 'P2-02', title: '个别订单或非核心功能真实失败', basis: '已确认无错扣、错付和账务差异，可安全重试，仍有程序缺陷需修复' },
  { id: 'P2-03', title: 'ELK 捕获到明确的局部程序异常', basis: '可定位的空指针、转换错误等导致部分请求失败，未影响核心链路整体可用性' },
  { id: 'P2-04', title: '局部性能问题或慢 SQL', basis: '少量请求明显延迟，连接、线程和核心链路仍可正常工作' },
  { id: 'P2-05', title: '局部消息积压、同步延迟或非核心数据缺口', basis: '可以追平、重放或补齐，业务结果可核验，未产生资金影响' },
  { id: 'P2-06', title: '单个监测、采集、通知来源故障', basis: '有经验证的替代监测或通知途径，仍需修复原通道' },
  { id: 'P2-07', title: '备份、容量、证书等存在可验证的维护风险', basis: '已发现具体失效路径，有充分处理余量及有效保护，不满足 P1' },
  { id: 'P2-08', title: '权限、配置或防护存在已确认的局部缺陷', basis: '有独立控制阻断实际影响，需安排整改。如已有越权或外泄迹象则立即重评' },
  { id: 'P3-01', title: '日志质量改进', basis: '调整误用的错误日志级别、补充可用于关联排查的标识、减少重复堆栈' },
  { id: 'P3-02', title: '告警质量改进', basis: '同一问题重复通知、告警文本不清晰、缺少处置指引，实际监控覆盖正常' },
  { id: 'P3-03', title: '性能和资源优化', basis: '接口符合业务要求，仍可减少冗余查询、优化批量大小、降低资源消耗' },
  { id: 'P3-04', title: '任务可维护性改进', basis: '任务按预期完成，可补充统计、补偿说明、执行结果核对能力' },
  { id: 'P3-05', title: '操作体验或展示瑕疵', basis: '非关键文案、布局、展示顺序问题，金额、状态和实际操作均正确' },
  { id: 'P3-06', title: '可靠性与可维护性优化', basis: '已有有效保护与恢复手段，可进一步完善演练、自动化核验或操作文档' },
]

// 排除项只用于解释边界，不用于检索正向命中，以免搜索 EAS 时把 P0 当成适用级别。
export const productionExclusions: Partial<Record<ProductionRule['id'], string>> = {
  'P0-04': 'EAS 仅为财务生成或推送凭证，相关作业不属于关键 XXL-JOB，不触发 P0-04。',
}

export const productionNotes: Partial<Record<ProductionRule['id'], string>> = {
  'P0-02': '例如支付仅剩的实例退出且备用路径不可用，所有支付均失败。',
  'P0-04': '例如客户账单自动代扣、应收付对账单生成和专项对账监控。采集连接失败或正常作业查出差异需另行判定。',
  'P1-01': '单实例宕机已触发明确规则。计划重启、心跳超时或采集连接失败不能单独证明宕机。',
  'P1-04': '对账任务正常完成并发现差异时，按实际账务影响判断。',
  'P2-01': 'EAS（thctay-eas）读取业务数据用于制证。仅在重要流程已阻断且需立即介入时按 P1-05 处理。其他事故按实际证据另行判定。',
  'P2-06': '例如采集账号失效，但仍有独立渠道核对任务结果。',
  'P3-01': '预期业务校验拒绝被反复记作 ERROR 时，仅记录日志改进事项。',
}

/** 关键词允许直接输入编号和任务名，也支持“xxljob”“XXL-JOB”等常见写法。 */
function normalizeSearch(value: string): string {
  return value.toLowerCase().replace(/[\s_-]+/g, '')
}

export function findProductionRules(level: PatrolLevel | '', keyword = ''): ProductionRule[] {
  const terms = keyword.trim().split(/\s+/).map(normalizeSearch)
  return productionRules.filter(rule => {
    if (level && !rule.id.startsWith(level + '-')) return false
    const text = normalizeSearch([rule.id, rule.title, rule.basis, productionNotes[rule.id]].join(' '))
    return terms.every(term => text.includes(term))
  })
}

export function includesProduction(environment?: string | null): boolean {
  const env = environment?.trim().toUpperCase()
  return !env || env === 'PROD'
}
