<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import IntakeRequestCreatePanel from './IntakeRequestCreatePanel.vue'
import IntakeRequestDetailDialog from './IntakeRequestDetailDialog.vue'
import IntakeRequestTable from './IntakeRequestTable.vue'
import { useIntakeRequestList } from './IntakeRequestListState'
import { INTAKE_REQUEST_STATUS_META } from './intakeRequests'

/**
 * 需求管理 · 我的需求单（REQ-d4ba7da5）：提出人看自己提的需求单。
 * 审批中且允许时可以撤回，已驳回、已撤回的可以修改并重新提交；已通过的在这里能看到研发进度。
 * 从站内信点进来带 ?requestId=，会直接打开对应需求单的详情。
 */
const auth = useAuthStore()
const {
  loading,
  rows,
  total,
  page,
  pageSize,
  status,
  detailVisible,
  detailRef,
  loadList,
  refresh,
  reload,
  openDetail,
  runAction,
  navigateAway,
} = useIntakeRequestList('demands-my-requests', 'mine')

/** 「关联需求阶段」的「查看」入口：能看需求清单才有。 */
const canOpenDemand = computed(() => auth.hasPermission('intake:record:view'))

/** 新建需求单：只有提出人角色的账号进不了需求清单，提单入口放在这里。 */
const canCreateRequest = computed(() => auth.hasPermission('intake:request:create'))
const createVisible = ref(false)
const requestPanel = ref<InstanceType<typeof IntakeRequestCreatePanel> | null>(null)
const createBusy = computed(() => requestPanel.value?.submitting === true)

function resetStatus() {
  status.value = ''
  reload()
}

/** 提交按钮在弹窗页脚，实际提交与成功提示在面板里。 */
function submitCreateRequest() {
  void requestPanel.value?.submit()
}

function onCreated() {
  createVisible.value = false
  reload()
}
</script>

<template>
  <section class="page-card request-page">
    <div class="page-header">
      <div>
        <h2>我的需求单</h2>
        <p class="subtitle">这里是你提出的需求单。审批通过后自动进入需求清单；被驳回或撤回后，可以修改并重新提交。</p>
      </div>
      <div class="header-actions">
        <el-button v-if="canCreateRequest" type="primary" @click="createVisible = true">新建需求单</el-button>
      </div>
    </div>

    <!-- 筛选：状态 -->
    <div class="filter-bar">
      <el-select v-model="status" clearable placeholder="全部状态" style="width: 150px" @change="refresh">
        <el-option v-for="item in INTAKE_REQUEST_STATUS_META" :key="item.code" :label="item.label" :value="item.code" />
      </el-select>
      <el-button type="primary" @click="refresh">查询</el-button>
      <el-button v-if="status" link @click="resetStatus">重置</el-button>
    </div>

    <!-- 我提的需求单 -->
    <IntakeRequestTable
      :rows="rows"
      scope="mine"
      :loading="loading"
      :can-open-demand="canOpenDemand"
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

    <!-- 新建需求单：与需求清单录入弹窗里的同一个表单，每次打开都是空表单 -->
    <el-dialog
      v-model="createVisible"
      title="新建需求单"
      width="min(1100px, 94vw)"
      class="request-create-dialog"
      :show-close="!createBusy"
      :close-on-click-modal="!createBusy"
      :close-on-press-escape="!createBusy"
    >
      <IntakeRequestCreatePanel v-if="createVisible" ref="requestPanel" @created="onCreated" />
      <template #footer>
        <el-button :disabled="createBusy" @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="createBusy" :disabled="!requestPanel" @click="submitCreateRequest">
          提交
        </el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.request-page { padding: 22px; display: grid; gap: 16px; }
.page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.page-header h2 { margin: 0; font-size: 20px; color: #0f172a; }
.subtitle { margin: 4px 0 0; font-size: 13px; color: #64748b; }
.header-actions { display: flex; gap: 8px; flex-shrink: 0; }
.header-actions .el-button + .el-button { margin-left: 0; }
.filter-bar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.pagination-bar { display: flex; justify-content: flex-end; }
/* 新建需求单的表单较长，只在弹窗正文内滚动，标题和页脚的按钮始终可见。 */
:global(.request-create-dialog .el-dialog__body) { max-height: 72vh; overflow-y: auto; }
</style>
