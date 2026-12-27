<script setup lang="ts">
import { defineAsyncComponent } from 'vue'

// 管理页挂载时会读取资源和 SSH 隧道。REQ-d3447596：个人访问令牌只在「我的」页面里配置，
// 没有资源查看权限的账号在路由守卫处就被带到 /personal，这里只剩管理页。
const McpResourceView = defineAsyncComponent(() => import('./McpResourceView.vue'))
</script>

<template>
  <McpResourceView />
</template>
