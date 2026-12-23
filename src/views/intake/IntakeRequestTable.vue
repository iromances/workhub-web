<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { businessLineLabel } from '@/constants/businessLine'
import type { IntakeRequestAllowedAction, IntakeRequestScope, IntakeRequestSummary } from '@/types/intake-request'
import {
  formatRequestTime,
  INTAKE_REQUEST_ACTION_LABELS,
  intakeDemandPath,
  intakeRequestPersonText,
  intakeRequestRowEntries,
  intakeRequestStatusMeta,
} from './intakeRequests'

/**
 * 需求单列表（REQ-d4ba7da5），「我的需求单」「待我审批」「我已处理的」共用一张表，按范围切换列与操作入口。
 * 入口只是入口：点了交给页面，页面先取详情，能不能做以详情的 allowedActions 为准。
 */
const props = defineProps<{
  rows: IntakeRequestSummary[]
  scope: IntakeRequestScope
  loading?: boolean
  /** 能否打开关联需求：要能看需求清单才有「查看」入口，否则点过去也是 403。 */
  canOpenDemand?: boolean
}>()

const emit = defineEmits<{
  open: [id: number]
  action: [id: number, action: IntakeRequestAllowedAction]
}>()

const router = useRouter()

const isMine = computed(() => props.scope === 'mine')
const isPending = computed(() => props.scope === 'pending')
const actionWidth = computed(() => (isMine.value ? 210 : isPending.value ? 180 : 84))

const EMPTY_TEXT: Record<IntakeRequestScope, string> = {
  mine: '暂无需求单',
  pending: '没有轮到你审批的需求单',
  handled: '你还没有处理过需求单',
}

const ACTION_BUTTON_TYPE: Record<IntakeRequestAllowedAction, 'primary' | 'success' | 'danger'> = {
  APPROVE: 'success',
  REJECT: 'danger',
  WITHDRAW: 'primary',
  RESUBMIT: 'primary',
}

function entries(row: IntakeRequestSummary): IntakeRequestAllowedAction[] {
  return intakeRequestRowEntries(row, props.scope)
}

/** 关联需求的入口；没有生成需求、或当前登录人看不了需求清单时没有。 */
function demandLink(row: IntakeRequestSummary): string | null {
  return props.canOpenDemand ? intakeDemandPath(row.intakeId) : null
}

function openDemand(row: IntakeRequestSummary) {
  const path = demandLink(row)
  if (path) void router.push(path)
}
</script>

<template>
  <el-table v-loading="loading" :data="rows" row-key="id" @row-click="(row: IntakeRequestSummary) => emit('open', row.id)">
    <el-table-column label="单号" width="136">
      <template #default="{ row }">
        <span class="request-no">{{ row.requestNo }}</span>
      </template>
    </el-table-column>
    <el-table-column label="需求名称" min-width="220" show-overflow-tooltip>
      <template #default="{ row }">
        <span class="row-title">{{ row.title }}</span>
      </template>
    </el-table-column>
    <el-table-column label="需求类型" width="110">
      <template #default="{ row }">{{ row.requirementType || '—' }}</template>
    </el-table-column>
    <el-table-column label="业务线" min-width="150" show-overflow-tooltip>
      <template #default="{ row }">{{ businessLineLabel(row.businessLineCode, row.businessLineName) }}</template>
    </el-table-column>
    <el-table-column v-if="isMine" label="开发负责人" width="100" show-overflow-tooltip>
      <template #default="{ row }">{{ intakeRequestPersonText(row.devOwnerName, row.devOwnerUserName) }}</template>
    </el-table-column>
    <el-table-column v-if="isMine" label="质量负责人" width="100" show-overflow-tooltip>
      <template #default="{ row }">{{ intakeRequestPersonText(row.qualityOwnerName, row.qualityOwnerUserName) }}</template>
    </el-table-column>
    <el-table-column v-if="!isMine" label="提出人" width="100" show-overflow-tooltip>
      <template #default="{ row }">{{ intakeRequestPersonText(row.applicantName, row.applicantUserName) }}</template>
    </el-table-column>
    <el-table-column v-if="!isPending" label="状态" width="90">
      <template #default="{ row }">
        <el-tag :type="intakeRequestStatusMeta(row.status).tagType" size="small" effect="plain">
          {{ intakeRequestStatusMeta(row.status).label }}
        </el-tag>
      </template>
    </el-table-column>
    <el-table-column label="当前节点" width="150" show-overflow-tooltip>
      <template #default="{ row }">
        <!-- 待我审批：把当前节点突出出来，一眼看到该谁处理 -->
        <el-tag v-if="isPending && row.currentNodeName" type="warning" size="small">{{ row.currentNodeName }}</el-tag>
        <span v-else>{{ row.currentNodeName || '—' }}</span>
      </template>
    </el-table-column>
    <el-table-column label="提交时间" width="160">
      <template #default="{ row }">{{ formatRequestTime(row.submittedAt) }}</template>
    </el-table-column>
    <!-- 列表里没有研发阶段，只给「查看」入口；阶段在详情的研发进度里 -->
    <el-table-column v-if="isMine" label="关联需求阶段" width="120">
      <template #default="{ row }">
        <el-button v-if="demandLink(row)" link type="primary" @click.stop="openDemand(row)">查看</el-button>
        <span v-else>{{ row.intakeId ? '已生成' : '—' }}</span>
      </template>
    </el-table-column>
    <el-table-column label="操作" :width="actionWidth" fixed="right">
      <template #default="{ row }">
        <el-button link type="primary" @click.stop="emit('open', row.id)">详情</el-button>
        <el-button
          v-for="action in entries(row)"
          :key="action"
          link
          :type="ACTION_BUTTON_TYPE[action]"
          @click.stop="emit('action', row.id, action)"
        >
          {{ INTAKE_REQUEST_ACTION_LABELS[action] }}
        </el-button>
      </template>
    </el-table-column>
    <template #empty>
      <el-empty :description="EMPTY_TEXT[scope]" :image-size="68" />
    </template>
  </el-table>
</template>

<style scoped>
.request-no { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; color: #0f766e; font-size: 12px; }
.row-title { font-weight: 600; color: #0f172a; }
</style>
