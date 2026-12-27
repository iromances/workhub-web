<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { approveMcpRequest, fetchMcpApprovals, rejectMcpRequest } from '@/api/mcp'
import { businessLineLabel } from '@/constants/businessLine'
import type { McpApprovalItem } from '@/types/mcp'

const router = useRouter()
const loading = ref(false)
const submitting = ref(false)
const statusFilter = ref<string>('PENDING')
const items = ref<McpApprovalItem[]>([])
const activeItem = ref<McpApprovalItem | null>(null)
const detailVisible = ref(false)
const comment = ref('')

async function loadList() {
  loading.value = true
  try {
    items.value = await fetchMcpApprovals(statusFilter.value || undefined)
  } catch (error) {
    ElMessage.error('加载二次授权审批单失败')
    console.error(error)
  } finally {
    loading.value = false
  }
}

function openDetail(row: McpApprovalItem) {
  activeItem.value = row
  comment.value = ''
  detailVisible.value = true
}

function openStandalonePage(row: McpApprovalItem) {
  router.push(`/mcp/approvals/${row.approvalNo}`)
}

async function handleDecision(approved: boolean) {
  if (!activeItem.value) return
  submitting.value = true
  try {
    const updated = approved
      ? await approveMcpRequest(activeItem.value.approvalNo, comment.value.trim() || undefined)
      : await rejectMcpRequest(activeItem.value.approvalNo, comment.value.trim() || undefined)
    activeItem.value = updated
    if (!approved) {
      ElMessage.success('已拒绝该高风险操作')
    } else if (updated.status === 'EXECUTED') {
      ElMessage.success('已同意并执行冻结操作')
    } else if (updated.status === 'EXECUTION_FAILED') {
      ElMessage.warning(`已同意，但冻结操作执行失败：${updated.errorMessage || '请查看详情'}`)
    } else {
      ElMessage.success('审批状态已更新')
    }
    await loadList()
  } catch (error) {
    ElMessage.error('审批提交失败')
    console.error(error)
  } finally {
    submitting.value = false
  }
}

function statusLabel(status: string) {
  const map: Record<string, string> = {
    PENDING: '待确认',
    APPROVED_EXECUTING: '执行中',
    EXECUTED: '已同意并执行',
    EXECUTION_FAILED: '执行失败',
    REJECTED: '已拒绝',
    EXPIRED: '已过期',
  }
  return map[status] || status
}

function statusTagType(status: string) {
  if (status === 'PENDING') return 'warning'
  if (status === 'EXECUTED') return 'success'
  if (status === 'REJECTED' || status === 'EXECUTION_FAILED') return 'danger'
  return 'info'
}

onMounted(loadList)
</script>

<template>
  <div class="approval-panel">
    <div class="toolbar">
      <el-radio-group v-model="statusFilter" @change="loadList">
        <el-radio-button label="PENDING">待确认</el-radio-button>
        <el-radio-button label="">全部</el-radio-button>
        <el-radio-button label="EXECUTED">已执行</el-radio-button>
        <el-radio-button label="EXECUTION_FAILED">执行失败</el-radio-button>
        <el-radio-button label="REJECTED">已拒绝</el-radio-button>
        <el-radio-button label="EXPIRED">已过期</el-radio-button>
      </el-radio-group>
      <el-button type="primary" @click="loadList">查询</el-button>
    </div>

    <el-table v-loading="loading" :data="items">
      <el-table-column prop="approvalNo" label="审批单号" width="190" />
      <el-table-column prop="requesterUserName" label="发起员工" width="100" />
      <el-table-column prop="clientName" label="来源 AI" width="120" />
      <el-table-column prop="toolName" label="工具" width="170" />
      <el-table-column label="业务线 / 环境" min-width="240">
        <template #default="{ row }">
          {{ row.businessLineCode ? businessLineLabel(row.businessLineCode, row.businessLineName) : '-' }} / {{ row.environmentCode || '-' }}
        </template>
      </el-table-column>
      <el-table-column label="拦截来源" width="110">
        <template #default="{ row }">
          <el-tag size="small" :type="row.riskSource === 'AI_REVIEW' ? 'warning' : 'danger'">
            {{ row.riskSource === 'AI_REVIEW' ? 'AI 审查' : '硬性规则' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="riskReason" label="风控原因" min-width="220" show-overflow-tooltip />
      <el-table-column label="状态" width="120">
        <template #default="{ row }">
          <el-tag :type="statusTagType(row.status)">{{ statusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="expiresAt" label="过期时间" width="160" />
      <el-table-column label="操作" width="150" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openDetail(row)">{{ row.canApprove ? '核对审批' : '查看' }}</el-button>
          <el-button link type="info" @click="openStandalonePage(row)">独立页</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="detailVisible" title="MCP 二次授权核对" width="680px">
      <template v-if="activeItem">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="审批单号">{{ activeItem.approvalNo }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            <el-tag :type="statusTagType(activeItem.status)">{{ statusLabel(activeItem.status) }}</el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="发起员工">{{ activeItem.requesterUserName }}</el-descriptions-item>
          <el-descriptions-item label="来源 AI">{{ activeItem.clientName || '-' }} ({{ activeItem.clientTier }})</el-descriptions-item>
          <el-descriptions-item label="工具名称">{{ activeItem.toolName }}</el-descriptions-item>
          <el-descriptions-item label="业务线 / 环境">{{ activeItem.businessLineCode ? businessLineLabel(activeItem.businessLineCode, activeItem.businessLineName) : '-' }} / {{ activeItem.environmentCode || '-' }}</el-descriptions-item>
          <el-descriptions-item label="风控原因" :span="2">{{ activeItem.riskReason || '-' }}</el-descriptions-item>
          <el-descriptions-item label="参数指纹(SHA-256)" :span="2">
            <code>{{ activeItem.argumentsSha256 }}</code>
          </el-descriptions-item>
        </el-descriptions>

        <div class="block-title">冻结参数原文（同意后服务端仅执行此原文，不可被 AI 篡改）</div>
        <pre class="code-box">{{ activeItem.argumentsJson }}</pre>

        <template v-if="activeItem.resultJson">
          <div class="block-title">脱敏执行结果</div>
          <pre class="code-box">{{ activeItem.resultJson }}</pre>
        </template>
        <el-alert v-if="activeItem.errorMessage" :title="activeItem.errorMessage" type="error" :closable="false" />

        <el-form v-if="activeItem.canApprove" label-position="top" style="margin-top: 14px">
          <el-form-item label="审批意见（可选）">
            <el-input v-model="comment" placeholder="如：已核对 SQL 条件，同意执行" />
          </el-form-item>
        </el-form>
      </template>
      <template #footer>
        <el-button @click="detailVisible = false">关闭</el-button>
        <template v-if="activeItem?.canApprove">
          <el-button type="danger" :loading="submitting" @click="handleDecision(false)">拒绝</el-button>
          <el-button type="primary" :loading="submitting" @click="handleDecision(true)">同意并执行</el-button>
        </template>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 14px;
}

.block-title {
  margin: 14px 0 6px;
  font-size: 13px;
  font-weight: 600;
  color: #334155;
}

.code-box {
  margin: 0;
  padding: 12px;
  border-radius: 8px;
  background: #0f172a;
  color: #e2e8f0;
  font-size: 12px;
  max-height: 220px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
