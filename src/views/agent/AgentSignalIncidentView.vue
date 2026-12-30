<script setup lang="ts">
/**
 * 信号事件是「运维」下的独立菜单（/agents/signal-incidents，agent:signal-incident:view）。
 * 页面只是外壳，表单、列表与填写提示都在原来的面板里；增改删仍用系统预警的权限码。
 */
import SignalIncidentPanel from '@/views/ops/patrol/SignalIncidentPanel.vue'
</script>

<template>
  <div class="page-card page-card--padded">
    <SignalIncidentPanel />
  </div>
</template>
