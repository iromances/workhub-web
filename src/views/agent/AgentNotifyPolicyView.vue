<script setup lang="ts">
/**
 * 通报策略是「运维」下的独立菜单（/agents/notify-policy，agent:notify-policy:view）。
 * 页面只是外壳，表单、列表与填写提示都在原来的面板里；增改删仍用系统预警的权限码。
 */
import NotifyPolicyPanel from '@/views/ops/patrol/NotifyPolicyPanel.vue'
</script>

<template>
  <div class="page-card page-card--padded">
    <NotifyPolicyPanel />
  </div>
</template>
