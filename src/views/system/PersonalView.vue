<script setup lang="ts">
import PersonalAiKeyCard from './PersonalAiKeyCard.vue'
import PersonalMcpTokensCard from './PersonalMcpTokensCard.vue'

/**
 * 「我的」（REQ-d3447596）：每个人自己的配置，目前是个人 AI 密钥与 MCP 个人访问令牌。
 * 与「系统配置」平级：系统配置只有管理员有，这个页面所有登录用户都有。两块各自取本人的数据，互不依赖。
 */
</script>

<template>
  <div class="page-card personal-page">
    <PersonalAiKeyCard />
    <PersonalMcpTokensCard />
  </div>
</template>

<style scoped>
.personal-page {
  display: grid;
  align-content: start;
  gap: 32px;
  padding: 24px;
}
</style>
