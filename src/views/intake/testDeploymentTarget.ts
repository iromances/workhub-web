import type { TestDeploymentBinding } from '@/types/test-deployment'

/** 平台字段为空即旧环境任务：进程部署在主机上。 */
export function isKubernetesTarget(binding: Pick<TestDeploymentBinding, 'platform'>): boolean {
 return (binding.platform ?? '').toUpperCase() === 'K8S'
}

/** 下拉里的目标名称：K8s 目标写明命名空间，旧环境目标写明主机。 */
export function testTargetLabel(binding: TestDeploymentBinding): string {
 return isKubernetesTarget(binding)
  ? `${binding.systemName} · ${binding.environmentCode} · K8s ${binding.deployTarget}`
  : `${binding.systemName} · ${binding.environmentCode} · ${binding.serverAddress}`
}

/** 发布确认与提示里的目标说明。 */
export function testTargetSummary(binding: TestDeploymentBinding): string {
 return isKubernetesTarget(binding)
  ? `${binding.systemName} / K8s 命名空间 ${binding.deployTarget}（${binding.environmentCode}）`
  : `${binding.systemName} / ${binding.serverAddress}`
}

/** 只有一个可选目标时直接选中；多个（K8s 与旧环境并存，或同一需求涉及多个系统）时留给用户选择。 */
export function initialTestTargetId(bindings: readonly TestDeploymentBinding[]): string {
 return bindings.length === 1 ? bindings[0]!.id : ''
}

/** 多个目标时的占位提示：K8s 与旧环境并存时点明要选平台，都是同一类目标时只说要选系统。 */
export function testTargetPlaceholder(bindings: readonly TestDeploymentBinding[]): string {
 if (bindings.length <= 1) return ''
 const kubernetes = bindings.some(isKubernetesTarget)
 const legacy = bindings.some((b) => !isKubernetesTarget(b))
 const count = `该环境有 ${bindings.length} 个测试目标`
 if (kubernetes && legacy) return `${count}，请选择发布到 K8s 还是旧环境`
 return kubernetes ? `${count}，请选择要发布到 K8s 的系统` : `${count}，请选择发布目标`
}
