<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { approveMcpRequest, fetchMcpApprovalDetail, rejectMcpRequest } from '@/api/mcp'
import { businessLineLabel } from '@/constants/businessLine'
import type { McpApprovalItem } from '@/types/mcp'

const route = useRoute()
const router = useRouter()

const loading = ref(true)
const submitting = ref(false)
const errorMessage = ref('')
const approval = ref<McpApprovalItem | null>(null)
const comment = ref('')

const approvalNo = computed(() => String(route.params.approvalNo || ''))

async function loadDetail() {
  loading.value = true
  errorMessage.value = ''
  try {
    approval.value = await fetchMcpApprovalDetail(approvalNo.value)
  } catch (error) {
    errorMessage.value = '加载审批单失败或无权查看'
    console.error(error)
  } finally {
    loading.value = false
  }
}

async function submit(approved: boolean) {
  if (!approval.value) return
  submitting.value = true
  try {
    approval.value = approved
      ? await approveMcpRequest(approval.value.approvalNo, comment.value.trim() || undefined)
      : await rejectMcpRequest(approval.value.approvalNo, comment.value.trim() || undefined)
    if (!approved) {
      ElMessage.success('已拒绝该高风险操作')
    } else if (approval.value.status === 'EXECUTED') {
      ElMessage.success('已同意并完成冻结参数执行')
    } else if (approval.value.status === 'EXECUTION_FAILED') {
      ElMessage.warning(`已同意，但冻结参数执行失败：${approval.value.errorMessage || '请查看失败原因'}`)
    } else {
      ElMessage.success('审批状态已更新')
    }
  } catch (error) {
    ElMessage.error('提交审批决定失败')
    console.error(error)
  } finally {
    submitting.value = false
  }
}

function statusLabel(status: string) {
  const map: Record<string, string> = {
    PENDING: '待人工二次确认',
    APPROVED_EXECUTING: '执行中',
    EXECUTED: '已同意并执行成功',
    EXECUTION_FAILED: '同意后执行失败',
    REJECTED: '已拒绝',
    EXPIRED: '已过期失效',
  }
  return map[status] || status
}

onMounted(loadDetail)
</script>

<template>
  <div class="approval-page">
    <el-card v-loading="loading" class="approval-card">
      <div class="header-row">
        <div>
          <div class="eyebrow">WORKHUB MCP 二次授权</div>
          <h2>高风险 AI 调用人工确认</h2>
        </div>
        <el-button link type="primary" @click="router.push('/system/mcp-resources')">返回 MCP 控制台</el-button>
      </div>

      <el-alert v-if="errorMessage" :title="errorMessage" type="error" :closable="false" show-icon />
      <template v-else-if="approval">
        <el-alert
          :title="`当前状态：${statusLabel(approval.status)}`"
          :type="approval.status === 'PENDING' ? 'warning' : approval.status === 'EXECUTED' ? 'success' : 'error'"
          :closable="false"
          show-icon
          style="margin-bottom: 16px"
        />

        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="审批单号">{{ approval.approvalNo }}</el-descriptions-item>
          <el-descriptions-item label="有效期至">{{ approval.expiresAt }}</el-descriptions-item>
          <el-descriptions-item label="发起员工">{{ approval.requesterUserName }}</el-descriptions-item>
          <el-descriptions-item label="来源 AI">{{ approval.clientName || '-' }} ({{ approval.clientTier }})</el-descriptions-item>
          <el-descriptions-item label="调用工具">{{ approval.toolName }}</el-descriptions-item>
          <el-descriptions-item label="业务线 / 环境">{{ approval.businessLineCode ? businessLineLabel(approval.businessLineCode, approval.businessLineName) : '-' }} / {{ approval.environmentCode || '-' }}</el-descriptions-item>
          <el-descriptions-item label="拦截来源">{{ approval.riskSource === 'AI_REVIEW' ? '独立 AI 风控审查' : '硬性风控规则' }}（{{ approval.riskLevel }}）</el-descriptions-item>
          <el-descriptions-item label="审批模式">{{ approval.approvalMode === 'SELF_CONFIRM' ? '发起人本人确认' : '指定审批角色确认' }}</el-descriptions-item>
          <el-descriptions-item label="风控原因" :span="2">{{ approval.riskReason || '-' }}</el-descriptions-item>
          <el-descriptions-item label="冻结参数指纹" :span="2"><code>{{ approval.argumentsSha256 }}</code></el-descriptions-item>
        </el-descriptions>

        <div class="section-title">待执行完整参数原文（服务端已冻结，同意后按原参数直接执行，防篡改）</div>
        <pre class="code-box">{{ approval.argumentsJson }}</pre>

        <template v-if="approval.resultJson">
          <div class="section-title">执行结果（已脱敏）</div>
          <pre class="code-box">{{ approval.resultJson }}</pre>
        </template>
        <el-alert v-if="approval.errorMessage" :title="approval.errorMessage" type="error" :closable="false" style="margin-top: 12px" />

        <template v-if="approval.canApprove">
          <el-form label-position="top" style="margin-top: 16px">
            <el-form-item label="审批意见（可选）">
              <el-input v-model="comment" placeholder="填写核对备注" />
            </el-form-item>
          </el-form>
          <div class="actions">
            <el-button type="danger" :loading="submitting" @click="submit(false)">拒绝执行</el-button>
            <el-button type="primary" :loading="submitting" @click="submit(true)">确认无误，同意执行</el-button>
          </div>
        </template>
      </template>
    </el-card>
  </div>
</template>

<style scoped>
.approval-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
  background: linear-gradient(180deg, #f8fafc 0%, #eff6ff 100%);
}

.approval-card {
  width: 100%;
  max-width: 760px;
  border-radius: 16px;
}

.header-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 12px;
}

.eyebrow {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(217, 119, 6, 0.12);
  color: #b45309;
  font-size: 12px;
  font-weight: 700;
}

h2 {
  margin: 10px 0 0;
}

.section-title {
  margin: 16px 0 6px;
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
  max-height: 260px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-all;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 12px;
}
</style>
