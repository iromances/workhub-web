<script setup lang="ts">
import { onActivated, onMounted } from 'vue'

import { useAuthStore } from '@/stores/auth'
import McpPersonalTokenTab from './McpPersonalTokenTab.vue'

/**
 * 「我的」页面里的「MCP 令牌」（REQ-d3447596）：个人访问令牌只保留这一个入口，面板本身不变。
 * 自助账号不再经过 MCP 页的守卫，原来由守卫完成的本人令牌资格查询改在这里做，每次打开都重新取；没有资格时显示面板原有的空状态。
 */
const { mcp } = useAuthStore()

function refresh() {
  void mcp.refresh()
}

onMounted(refresh)
onActivated(refresh)
</script>

<template>
  <section class="personal-mcp-tokens" aria-labelledby="personal-mcp-tokens-title">
    <div class="card-header">
      <div>
        <h3 id="personal-mcp-tokens-title">MCP 令牌</h3>
        <p class="subtitle">管理你自己的 MCP 访问令牌；令牌的开通与授权由管理员在 MCP 页配置。</p>
      </div>
    </div>
    <McpPersonalTokenTab />
  </section>
</template>

<style scoped>
.personal-mcp-tokens { display: flex; flex-direction: column; gap: 16px; }
.card-header h3 { margin: 0; font-size: 16px; }
.card-header .subtitle { margin: 4px 0 0; color: var(--el-text-color-secondary); font-size: 13px; }
</style>
