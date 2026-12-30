/**
 * REQ-78c9b901：K8s 只读诊断页的表单规则。与服务端同一口径，先把明显的问题在页面上说清楚；服务端仍然逐项校验。
 */

/** 服务端的缺省读取限额。 */
export const DEFAULT_K8S_PROFILE = { key: 'diagnostic', maxLines: 200, timeoutSeconds: 10, maxBytes: 65536, maxEvents: 50 }

const LABEL = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/
const WORKLOAD = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/

/** K8s 的 DNS-1123 标签：小写字母、数字、中划线，首尾为字母或数字，最长 63。命名空间、Pod、容器都用它。 */
export function isK8sLabel(value: string): boolean {
  return value.length <= 63 && LABEL.test(value)
}

/** 工作负载名称在标签之外还允许用点号分段，最长 253。 */
export function isWorkloadName(value: string): boolean {
  return value.length <= 253 && WORKLOAD.test(value)
}

/** 多行、逗号或空格分隔的工作负载名称：去空白、去重，顺序不变。 */
export function parseWorkloads(text: string): string[] {
  const result: string[] = []
  for (const item of text.split(/[\s,，、]+/)) {
    const name = item.trim()
    if (name && !result.includes(name)) result.push(name)
  }
  return result
}

export interface K8sClusterFormInput {
  name: string
  apiBaseUrl: string
  token: string
  caCertPem: string
  /** 修改时令牌可以留空，表示沿用已保存的 */
  editing: boolean
}

/** 第一条错误；空串表示可以提交。 */
export function clusterFormError(form: K8sClusterFormInput): string {
  const address = form.apiBaseUrl.trim()
  if (!form.name.trim()) return '请填写集群名称'
  if (!address) return '请填写 K8s API 地址'
  if (!/^https:\/\/[^\s/?#]+/i.test(address)) {
    return 'K8s API 地址必须是 HTTPS 基础地址，例如 https://rancher.example.com:30443/k8s/clusters/集群ID'
  }
  if (address.includes('@')) return 'K8s API 地址不能带用户信息，访问令牌单独填写'
  if (/[?#]/.test(address)) return 'K8s API 地址只填到集群路径，不带查询串和片段'
  if (!form.editing && !form.token.trim()) return '请填写只读访问令牌'
  if (/[\r\n\0]/.test(form.token)) return '访问令牌不能有换行'
  const certificate = form.caCertPem.trim()
  if (certificate && !certificate.startsWith('-----BEGIN CERTIFICATE-----')) return 'CA 证书请粘贴 PEM 格式，以 -----BEGIN CERTIFICATE----- 开头'
  return ''
}

export interface K8sTargetFormInput {
  clusterId: number | null
  businessLineCodes: string[]
  environmentCode: string
  namespace: string
  workloadsText: string
}

/** 第一条错误；空串表示可以提交。 */
export function targetFormError(form: K8sTargetFormInput): string {
  if (!form.clusterId) return '请选择集群'
  if (!form.businessLineCodes.length) return '请选择业务线'
  if (!form.environmentCode) return '请选择环境'
  const namespace = form.namespace.trim()
  if (!namespace) return '请填写命名空间'
  if (!isK8sLabel(namespace)) return '命名空间只能用小写字母、数字和中划线，首尾为字母或数字，最长 63 个字符'
  const workloads = parseWorkloads(form.workloadsText)
  if (!workloads.length) return '至少登记一个工作负载（Deployment 名称），不支持通配'
  const invalid = workloads.find((name) => !isWorkloadName(name))
  return invalid ? `工作负载名称不符合 K8s 命名规则：${invalid}` : ''
}

/** 所选业务线共同支持的环境；某条业务线没登记支持环境时不构成限制。 */
export function sharedEnvironments(lines: Array<{ supportedEnvironments?: string[] | null }>): string[] {
  const sets = lines.map((line) => (line.supportedEnvironments || []).filter(Boolean))
  const all = Array.from(new Set(sets.flat()))
  return all.filter((code) => sets.every((set) => !set.length || set.includes(code)))
}

/** 与服务端自动生成 key 的规则一致，只用于提示；重名时服务端会加序号，以保存结果为准。 */
export function targetKeyPreview(businessLineCode: string, environmentCode: string, namespace: string): string {
  const owner = businessLineCode.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return [owner, environmentCode.toLowerCase(), 'k8s', namespace.trim()].join('-')
}
