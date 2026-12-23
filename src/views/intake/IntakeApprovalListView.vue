<script setup lang="ts">
import IntakeRequestDetailDialog from './IntakeRequestDetailDialog.vue'
import IntakeRequestTable from './IntakeRequestTable.vue'
import { useIntakeRequestList } from './IntakeRequestListState'

/**
 * 需求管理 · 待我审批（REQ-d4ba7da5）：立项审批里当前轮到我的需求单，以及我处理过的。
 * 「待我审批」可以在行内直接同意、驳回；处理完这一行会消失，出现在「我已处理的」里。
 * 从站内信点进来带 ?requestId=，会直接打开对应需求单的详情。
 */
const {
  loading,
  rows,
  total,
  page,
  pageSize,
  scope,
  detailVisible,
  detailRef,
  loadList,
  refresh,
  reload,
  changeScope,
  openDetail,
  runAction,
  navigateAway,
} = useIntakeRequestList('demands-pending-approvals', 'pending')

function onTabChange(name: string | number) {
  changeScope(name)
}
</script>

<template>
  <section class="page-card request-page">
    <div class="page-header">
      <div>
        <h2>待我审批</h2>
        <p class="subtitle">立项审批里当前轮到你的需求单。同意或驳回后，这一行会从「待我审批」移到「我已处理的」。</p>
      </div>
      <div class="header-actions">
        <el-button @click="refresh">刷新</el-button>
      </div>
    </div>

    <el-tabs :model-value="scope" class="scope-tabs" @tab-change="onTabChange">
      <el-tab-pane label="待我审批" name="pending" />
      <el-tab-pane label="我已处理的" name="handled" />
    </el-tabs>

    <!-- 待我审批：行内有「同意」「驳回」；我已处理的：只有「详情」 -->
    <IntakeRequestTable
      :rows="rows"
      :scope="scope"
      :loading="loading"
      @open="openDetail"
      @action="runAction"
    />

    <div class="pagination-bar">
      <el-pagination
        v-model:current-page="page"
        v-model:page-size="pageSize"
        :total="total"
        :page-sizes="[10, 20, 50, 100]"
        layout="total, sizes, prev, pager, next"
        @current-change="loadList"
        @size-change="reload"
      />
    </div>

    <!-- 详情，以及从详情或列表入口打开的审批、重新提交 -->
    <IntakeRequestDetailDialog
      ref="detailRef"
      v-model="detailVisible"
      @updated="refresh"
      @stale="refresh"
      @navigate="navigateAway"
    />
  </section>
</template>

<style scoped>
.request-page { padding: 22px; display: grid; gap: 16px; }
.page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.page-header h2 { margin: 0; font-size: 20px; color: #0f172a; }
.subtitle { margin: 4px 0 0; font-size: 13px; color: #64748b; }
.header-actions { display: flex; gap: 8px; flex-shrink: 0; }
.header-actions .el-button + .el-button { margin-left: 0; }
.scope-tabs { margin-bottom: -6px; }
.pagination-bar { display: flex; justify-content: flex-end; }
</style>
