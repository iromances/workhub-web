<script setup lang="ts">
/**
 * 通报策略（REQ-8537152e v1.4）：数字员工巡检团队的配置页，从「系统预警」的页签移到「Agent团队」下的独立菜单（/agents/notify-policy，agent:notify-policy:view）。
 * 页面只是外壳，表单、列表与填写提示都在原来的面板里；增改删仍用系统预警的权限码。
 */
import NotifyPolicyPanel from '@/views/ops/patrol/NotifyPolicyPanel.vue'
</script>

<template>
  <div class="page-card page-card--padded">
    <NotifyPolicyPanel />
  </div>
</template>
