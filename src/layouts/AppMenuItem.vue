<script setup lang="ts">
import type { MenuItem } from '@/types/menu'

defineProps<{ item: MenuItem }>()
</script>

<template>
  <el-sub-menu v-if="item.children?.length" :index="item.key">
    <template #title>{{ item.label }}</template>
    <AppMenuItem v-for="child in item.children" :key="child.key" :item="child" />
  </el-sub-menu>
  <el-menu-item v-else :index="item.path || item.key">
    {{ item.label }}
  </el-menu-item>
</template>
