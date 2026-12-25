<script setup lang="ts">
import { defineAsyncComponent } from 'vue'

import { useAuthStore } from '@/stores/auth'
import McpPersonalTokenTab from './McpPersonalTokenTab.vue'

// 管理页挂载时会读取资源和堡垒机。自助账号只挂载 MCP 令牌页签。
const McpResourceView = defineAsyncComponent(() => import('./McpResourceView.vue'))
const auth = useAuthStore()
</script>

<template>
  <McpResourceView v-if="auth.mcp.canViewResources" />
  <div v-else class="page-card personal-page">
    <el-tabs model-value="PERSONAL">
      <el-tab-pane label="MCP 令牌" name="PERSONAL">
        <McpPersonalTokenTab />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
.personal-page {
  padding: 16px 24px 24px;
}
</style>
