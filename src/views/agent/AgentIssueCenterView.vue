<script setup lang="ts">
import { computed, onActivated, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { fetchAgentIssues, fixAgentIssues, reviewAgentIssue, deployAgentIssue } from '@/api/agent'
import type { AgentIssue } from '@/types/agent'
import { issueDomainLabels, issueStatusLabels, localTime } from './agentPresentation'
import { useAuthStore } from '@/stores/auth'
import { errorText } from './agentPresentation'

/**
 * 工单中心：数字员工发现的问题（巡检报告自动建单、对话内建单）。
 * 修复由数字员工在修复会话里完成——勾选工单「发起修复」会新开修复会话并排队一轮；审核与测试确认是人工流程，平台只记录结论。
 */
const router = useRouter()
const auth = useAuthStore()
const canManage = auth.hasPermission('agent:manage')
const issues = ref<AgentIssue[]>([])
const loading = ref(false)
const busy = ref(false)
const selected = ref<AgentIssue[]>([])
const filter = ref({ status: '', domain: '', severity: '' })
/** 可以发起修复的工单：尚未进入修复流程，且分析里带仓库定位。 */
function fixable(issue: AgentIssue): boolean {
  return ['OPEN', 'ANALYZED', 'REJECTED'].includes(issue.status) && !!issue.analysis?.repos?.length
}
const selectedAgentId = computed(() => (selected.value.length ? selected.value[0]!.agentId : ''))

async function load() {
  loading.value = true
  try {
    issues.value = await fetchAgentIssues({ status: filter.value.status || undefined, domain: filter.value.domain || undefined, limit: 300 })
  } finally { loading.value = false }
}
onMounted(load)
onActivated(load)

function severityTone(severity: string) {
  return severity === 'P0' ? 'danger' : severity === 'P1' ? 'warning' : 'info'
}
function onSelectionChange(rows: AgentIssue[]) { selected.value = rows }
function openFixConversation(issue: AgentIssue) {
  if (issue.fix?.conversationId) void router.push({ name: 'agent-conversations', params: { agentId: issue.agentId, conversationId: issue.fix.conversationId } })
}
async function fix() {
  const rows = selected.value
  if (!rows.length) return
  if (rows.some(issue => issue.agentId !== rows[0]!.agentId)) { ElMessage.warning('一次只能修复同一数字员工的工单'); return }
  try {
    await ElMessageBox.confirm(
      `将为 ${rows.length} 个工单新开一个修复会话，数字员工会在研发分支上完成修复并提交核验；全部仓库核验通过且带 MR 后转待审核。`,
      '发起修复', { type: 'warning', confirmButtonText: '发起', cancelButtonText: '取消' },
    )
  } catch { return }
  busy.value = true
  try {
    const updated = await fixAgentIssues(rows.map(issue => issue.id))
    ElMessage.success('已发起修复，可在工单的「修复对话」里查看进度')
    const conversationId = updated[0]?.fix?.conversationId
    if (conversationId) void router.push({ name: 'agent-conversations', params: { agentId: updated[0]!.agentId, conversationId } })
    else await load()
  } catch (cause) { ElMessage.error(errorText(cause)); await load() } finally { busy.value = false }
}
async function review(issue: AgentIssue, decision: 'APPROVE' | 'REJECT') {
  let note = ''
  try {
    const { value } = await ElMessageBox.prompt(
      decision === 'APPROVE' ? '审核通过后工单进入测试中。请自行合并 MR 并完成测试部署，再回来确认测试结果。' : '拒绝将退回开放，请填写拒绝原因。', '工单审核',
      { confirmButtonText: '确认', cancelButtonText: '取消', inputPlaceholder: decision === 'REJECT' ? '拒绝原因（必填）' : '审核意见（可选）', inputValidator: v => decision === 'APPROVE' || (v && v.trim()) ? true : '拒绝原因必填' })
    note = value || ''
  } catch { return }
  busy.value = true
  try { await reviewAgentIssue(issue, decision, note); ElMessage.success('审核完成'); await load() }
  catch (cause) { ElMessage.error(errorText(cause)) } finally { busy.value = false }
}
async function deploy(issue: AgentIssue, outcome: 'PASS' | 'FAIL') {
  try {
    await ElMessageBox.confirm(
      outcome === 'PASS' ? '确认测试通过？工单将标记为已修复，请确认生产发布已完成或已安排。' : '确认测试失败？工单将退回。',
      '测试确认', { type: 'warning' })
  } catch { return }
  busy.value = true
  try { await deployAgentIssue(issue, outcome); ElMessage.success('测试结论已记录'); await load() }
  catch (cause) { ElMessage.error(errorText(cause)) } finally { busy.value = false }
}
</script>

<template>
  <section class="page-card issue-center">
    <div class="page-header">
      <div><h2>工单中心</h2><p class="description">数字员工发现的问题：巡检报告自动建单或对话内建单；修复在数字员工的修复会话里完成，审核与测试确认由人工完成。</p></div>
      <div class="header-actions">
        <el-button v-if="canManage" type="primary" plain :disabled="!selected.length" :loading="busy" @click="fix">发起修复（{{ selected.length }}）</el-button>
        <el-button @click="load">刷新</el-button>
      </div>
    </div>
    <div class="filters">
      <el-select v-model="filter.status" placeholder="状态" clearable style="width: 130px" @change="load">
        <el-option v-for="(label, key) in issueStatusLabels" :key="key" :value="key" :label="label" />
      </el-select>
      <el-select v-model="filter.domain" placeholder="域" clearable style="width: 130px" @change="load">
        <el-option v-for="(label, key) in issueDomainLabels" :key="key" :value="key" :label="label" />
      </el-select>
    </div>
    <el-table v-loading="loading" :data="issues" row-key="id" @selection-change="onSelectionChange">
      <el-table-column v-if="canManage" type="selection" width="44" :selectable="fixable" />
      <el-table-column label="级别" width="70"><template #default="{ row }"><el-tag :type="severityTone(row.severity)" size="small">{{ row.severity }}</el-tag></template></el-table-column>
      <el-table-column label="问题" min-width="260"><template #default="{ row }"><strong>{{ row.title }}</strong><div class="muted">{{ issueDomainLabels[row.domain] || row.domain }} · {{ row.businessLineCode }}/{{ row.environmentCode }}</div></template></el-table-column>
      <el-table-column label="状态" width="100"><template #default="{ row }"><el-tag size="small" effect="plain">{{ issueStatusLabels[row.status] || row.status }}</el-tag></template></el-table-column>
      <el-table-column label="观测" width="130"><template #default="{ row }">{{ row.occurrenceCount }} 次<template v-if="row.unseenRounds"> · {{ row.unseenRounds }} 轮未见</template><template v-if="row.reopenCount"> · 复发{{ row.reopenCount }}</template></template></el-table-column>
      <el-table-column label="最近" width="160"><template #default="{ row }">{{ localTime(row.lastSeenAt) }}</template></el-table-column>
      <el-table-column label="修复 / MR" min-width="170">
        <template #default="{ row }">
          <el-button v-if="row.fix?.conversationId" link type="primary" @click="openFixConversation(row)">修复对话</el-button>
          <a v-if="row.fix?.mrUrl" :href="row.fix.mrUrl" target="_blank" class="muted">查看 MR</a>
          <span v-else-if="row.fix?.branch && !row.fix?.conversationId" class="muted">{{ row.fix.branch.slice(0, 14) }}…</span>
          <span v-if="!row.fix?.conversationId && !row.fix?.mrUrl && !row.fix?.branch" class="muted">—</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="210" fixed="right">
        <template #default="{ row }">
          <template v-if="canManage && row.status === 'PENDING_REVIEW'">
            <el-button link type="success" :disabled="busy" @click="review(row, 'APPROVE')">通过</el-button>
            <el-button link type="danger" :disabled="busy" @click="review(row, 'REJECT')">拒绝</el-button>
          </template>
          <template v-else-if="canManage && row.status === 'TESTING'">
            <el-button link type="success" :disabled="busy" @click="deploy(row, 'PASS')">确认测试通过</el-button>
            <el-button link type="danger" :disabled="busy" @click="deploy(row, 'FAIL')">测试失败退回</el-button>
          </template>
          <span v-else-if="row.status === 'FIXING'" class="muted">修复中，等待数字员工交付</span>
        </template>
      </el-table-column>
      <template #empty><el-empty description="暂无工单——数字员工提交巡检报告或在对话里建单后自动出现" :image-size="60" /></template>
    </el-table>
  </section>
</template>

<style scoped>
.issue-center { padding: 22px; }
.header-actions { display: flex; gap: 8px; }
.header-actions .el-button + .el-button { margin-left: 0; }
.filters { display: flex; gap: 12px; margin-bottom: 14px; }
.muted { color: #6b7280; font-size: 12px; }
</style>
