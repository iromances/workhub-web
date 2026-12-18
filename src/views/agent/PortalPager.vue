<script setup lang="ts">
import type { usePortalPage } from './usePortalPage'
defineProps<{list:ReturnType<typeof usePortalPage>;label:string}>()
</script>

<template>
  <div :aria-label="label" class="portal-pages">
    <span v-if="list.loading.value">正在读取{{label}}…</span>
    <el-alert v-else-if="list.error.value" type="warning" :closable="false" :title="label+'读取失败，请核对权限并刷新'"/>
    <el-pagination v-else-if="list.total.value>20" :current-page="list.page.value" :total="list.total.value"
      :page-size="20" layout="total, prev, pager, next" @current-change="list.fetchPage"/>
  </div>
</template>
