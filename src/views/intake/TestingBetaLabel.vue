<template>
  <span class="testing-beta"><slot /><el-tag size="small" type="warning" effect="light">Beta</el-tag></span>
</template>

<style scoped>
.testing-beta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
</style>
