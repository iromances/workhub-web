<script setup lang="ts">
import { onActivated, onMounted } from 'vue'

import { useAuthStore } from '@/stores/auth'
import McpPersonalTokensPanel from './McpPersonalTokensPanel.vue'

const { mcp } = useAuthStore()

// 自助入口已由路由守卫检查。管理页仅在打开个人页签时查询本人状态。
function refreshManagementTab() {
  if (mcp.canViewResources) void mcp.refresh()
}
onMounted(refreshManagementTab)
onActivated(refreshManagementTab)
</script>

<template>
  <el-alert v-if="mcp.failed" type="warning" :closable="false" show-icon>
    <template #title>
      MCP 令牌权限获取失败
      <el-button link type="primary" @click="mcp.refresh">重试</el-button>
    </template>
  </el-alert>
  <McpPersonalTokensPanel
    v-if="mcp.context && mcp.canEnter"
    :context="mcp.context"
    @refresh="mcp.refresh"
  />
  <el-empty v-else-if="mcp.context" description="当前账号没有 MCP 令牌权限" />
  <el-skeleton v-else-if="!mcp.failed" animated :rows="4" />
</template>
