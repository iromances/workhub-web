<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { useAuthStore } from '@/stores/auth'
import { requestMessage } from '@/views/system/userManagement'

import { callbackProblem, parseWecomCallback, safeRedirect, takeRememberedRedirect } from './wecomLogin'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const working = ref(true)
const failure = ref('')

/** 企微跳回这个页面时带着 code 和 state：换登录态后回到登录前的页面；任何失败都停在这里说明原因。 */
onMounted(async () => {
  const params = parseWecomCallback(route.query as Record<string, unknown>)
  const problem = callbackProblem(params)
  if (problem) {
    failure.value = problem
    working.value = false
    return
  }
  try {
    await authStore.signInWithWecom({ code: params.code ?? '', state: params.state ?? '' })
    await router.replace(safeRedirect(takeRememberedRedirect()))
  } catch (error) {
    failure.value = requestMessage(error, '企业微信登录失败，请用账号密码登录')
    working.value = false
  }
})
</script>

<template>
  <div class="login-page">
    <div class="login-panel page-card">
      <div class="eyebrow">WORKHUB</div>
      <h1>企业微信登录</h1>
      <p v-if="working">正在确认登录，请稍候…</p>
      <template v-else>
        <el-alert :title="failure" type="error" :closable="false" show-icon />
        <router-link class="fallback" to="/login">使用账号密码登录</router-link>
      </template>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  display: grid;
  min-height: 100vh;
  place-items: center;
  padding: 32px;
  background:
    radial-gradient(circle at top left, rgba(16, 185, 129, 0.25), transparent 26%),
    radial-gradient(circle at bottom right, rgba(14, 165, 233, 0.18), transparent 24%),
    linear-gradient(180deg, #ecfeff 0%, #eff6ff 100%);
}

.login-panel {
  width: 480px;
  padding: 40px;
}

.eyebrow {
  display: inline-block;
  padding: 6px 10px;
  border-radius: 999px;
  background: rgba(15, 118, 110, 0.08);
  color: #0f766e;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.12em;
}

h1 {
  margin: 18px 0 16px;
  font-size: 28px;
  line-height: 1.2;
}

p {
  margin: 0;
  color: #475569;
  line-height: 1.7;
}

.fallback {
  display: inline-block;
  margin-top: 18px;
  color: var(--el-color-primary);
}
</style>
