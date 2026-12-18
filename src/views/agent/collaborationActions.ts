import type { Artifact, Detail } from '@/types/agentCollaboration'

/** 订阅办结或改为人工核对后，旧的轮询时间不再是下一次安排。 */
export function nextRemoteCheck(link: NonNullable<Detail['remoteTasks']>[number]) {
  return link.watch_status === 'ACTIVE' ? link.next_at : undefined
}

/** 允许接管人处理没有成果的事项，不能把上一轮报告当成本轮结果。 */
export function reviewChoices(detail?: Detail, artifact?: Artifact) {
  const current = !!artifact && detail?.activeArtifactId === artifact.id &&
    (detail.reviewState === 'PENDING' || detail.reviewState === 'ESCALATED') &&
    (detail.kind !== 'REMOTE_CHECK' || detail.attemptState === 'SUCCEEDED')
  return { accept: current && !artifact.gaps.length, return: current }
}
