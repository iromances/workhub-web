<script setup lang="ts">
/**
 * 值班与责任表是「运维」下的独立菜单（/agents/oncall，agent:oncall:view）。
 * 页面只是外壳，表单、列表与填写提示都在原来的面板里；增改删仍用系统预警的权限码。
 */
import OncallRosterPanel from '@/views/ops/patrol/OncallRosterPanel.vue'
</script>

<template>
  <div class="page-card page-card--padded">
    <OncallRosterPanel />
  </div>
</template>
