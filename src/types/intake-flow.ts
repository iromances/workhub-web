import type { IntakeUserRef } from '@/types/intake-request'

/** 审批流配置（REQ-d4ba7da5）。类型码：DEVELOPMENT 研发需求、OPERATIONS 数据提取/运维。 */
export type IntakeFlowTypeCode = 'DEVELOPMENT' | 'OPERATIONS'

export type IntakeFlowApproveMode = 'OR' | 'AND'

/** 审批人来源：固定成员，或这张单的开发负责人。 */
export type IntakeFlowApproverSource = 'FIXED' | 'DEV_OWNER'

export interface IntakeFlowNode {
  seq: number
  name: string
  approveMode: IntakeFlowApproveMode
  approverSource: IntakeFlowApproverSource
  approvers: IntakeUserRef[]
}

/** 某个需求类型当前启用的流程版本。 */
export interface IntakeFlow {
  flowId: number
  version: number
  enabled: boolean
  nodes: IntakeFlowNode[]
  updatedBy: string | null
  updatedAt: string
}

/** 阶段处理人角色。 */
export type IntakeStageHandlerRole = 'APPLICANT' | 'DEV_OWNER' | 'TEST_OWNER' | 'ANY'

export interface IntakeStageHandler {
  actionCode: string
  actionName: string
  handlerRole: IntakeStageHandlerRole
  handlerRoleName: string
  updatedBy: string | null
  updatedAt: string
}

export interface IntakeFlowActionOption {
  actionCode: string
  actionName: string
}

/** 某个需求类型的审批流配置：启用的流程、阶段处理人、该类型的全部阶段动作。 */
export interface IntakeFlowConfig {
  requirementTypeCode: IntakeFlowTypeCode
  requirementType: string
  flow: IntakeFlow | null
  handlers: IntakeStageHandler[]
  actions: IntakeFlowActionOption[]
}

/** 保存节点链的请求；顺序即审批顺序。 */
export interface IntakeFlowNodeInput {
  name: string
  approveMode: IntakeFlowApproveMode
  approverSource: IntakeFlowApproverSource
  approvers: string[]
}
