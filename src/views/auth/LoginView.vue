<script setup lang="ts">
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { fetchWecomAuthorizeUrl, fetchWecomLoginEnabled } from '@/api/auth'
import { useAuthStore } from '@/stores/auth'
import { requestMessage } from '@/views/system/userManagement'

import { rememberRedirect } from './wecomLogin'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const formRef = ref<FormInstance>()
const loading = ref(false)
const wecomEnabled = ref(false)
const wecomRedirecting = ref(false)
const passwordVisible = ref(false)
const capsLockOn = ref(false)
const form = reactive({
  username: '',
  password: '',
})

/** 只在内容变化时校验：没动过的输入框失焦不报错，提交报错后一输入就清除提示。 */
const rules: FormRules<typeof form> = {
  username: [{ required: true, message: '请输入用户名', trigger: 'change' }],
  password: [{ required: true, message: '请输入密码', trigger: 'change' }],
}

/** 用户名和密码都填好后，舞台刻度盘上通向“你”的那条线亮起。 */
const ready = computed(() => form.username.trim() !== '' && form.password !== '')

async function submit() {
  if (loading.value) {
    return
  }
  if (!(await formRef.value?.validate().catch(() => false))) {
    focusFirstInvalidField()
    return
  }
  loading.value = true
  try {
    if (!(await signInWithPassword())) {
      return
    }
    await router.push(loginRedirect())
  } finally {
    loading.value = false
  }
}

/** 账号密码登录；失败时提示后端返回的原因，没有可展示文案（网络异常、服务端异常）时提示兜底文案。 */
async function signInWithPassword(): Promise<boolean> {
  try {
    await authStore.signIn(form)
    return true
  } catch (error) {
    ElMessage.error(requestMessage(error, '登录失败，请稍后再试'))
    console.error(error)
    return false
  }
}

function focusFirstInvalidField() {
  const formElement = formRef.value?.$el as HTMLElement | undefined
  formElement?.querySelector<HTMLElement>('.el-form-item.is-error input')?.focus()
}

/** 企业微信登录入口只在服务端配好 agentId 和回调地址时出现；点击后整页跳到企微的登录页。 */
async function signInWithWecom() {
  if (wecomRedirecting.value) {
    return
  }
  wecomRedirecting.value = true
  try {
    const url = await fetchWecomAuthorizeUrl()
    rememberRedirect(loginRedirect())
    window.location.assign(url)
  } catch (error) {
    wecomRedirecting.value = false
    ElMessage.error(requestMessage(error, '无法发起企业微信登录，请用账号密码登录'))
    console.error(error)
  }
}

function loginRedirect() {
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : ''
  return redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : '/'
}

function handlePageKeydown(event: KeyboardEvent) {
  // 按钮上的回车交给按钮自己处理（登录、显示密码、企业微信登录），输入框和其他位置的回车直接登录
  const onButton = event.target instanceof Element && event.target.closest('button') !== null
  if (event.key !== 'Enter' || onButton) {
    return
  }
  event.preventDefault()
  void submit()
}

/** 密码框里开着大写锁定时给出提示，避免大小写输错。 */
function trackCapsLock(event: KeyboardEvent) {
  capsLockOn.value = event.getModifierState('CapsLock')
}

onMounted(async () => {
  window.addEventListener('keydown', handlePageKeydown)
  try {
    wecomEnabled.value = await fetchWecomLoginEnabled()
  } catch (error) {
    console.error(error)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handlePageKeydown)
})
</script>

<template>
  <div class="login-page" :class="{ 'is-ready': ready }">
    <div class="stage">
      <!-- 项目和工作项接入同一个中心的枢纽图，纯装饰 -->
      <svg class="hub" viewBox="0 0 1000 1000" aria-hidden="true" focusable="false">
        <g class="hub__rings">
          <circle cx="500" cy="500" r="130" />
          <circle cx="500" cy="500" r="250" />
          <circle cx="500" cy="500" r="370" />
          <circle cx="500" cy="500" r="490" />
        </g>
        <g class="hub__ticks">
          <line x1="500" y1="258" x2="500" y2="242" />
          <line x1="621" y1="290.4" x2="629" y2="276.6" />
          <line x1="709.6" y1="379" x2="723.4" y2="371" />
          <line x1="742" y1="500" x2="758" y2="500" />
          <line x1="709.6" y1="621" x2="723.4" y2="629" />
          <line x1="621" y1="709.6" x2="629" y2="723.4" />
          <line x1="500" y1="742" x2="500" y2="758" />
          <line x1="379" y1="709.6" x2="371" y2="723.4" />
          <line x1="290.4" y1="621" x2="276.6" y2="629" />
          <line x1="258" y1="500" x2="242" y2="500" />
          <line x1="290.4" y1="379" x2="276.6" y2="371" />
          <line x1="379" y1="290.4" x2="371" y2="276.6" />
        </g>
        <g class="hub__links">
          <line class="hub__link" x1="500" y1="500" x2="500" y2="370" />
          <line class="hub__link" x1="500" y1="500" x2="716.5" y2="375" />
          <line class="hub__link" x1="500" y1="500" x2="625" y2="716.5" />
          <line class="hub__link" x1="500" y1="500" x2="179.6" y2="685" />
          <line class="hub__link" x1="500" y1="500" x2="152.3" y2="373.5" />
          <line class="hub__link" x1="500" y1="500" x2="622.2" y2="544.5" />
          <line class="hub__link hub__link--you" x1="500" y1="500" x2="308.5" y2="660.7" />
        </g>
        <g class="hub__leaves">
          <line x1="716.5" y1="375" x2="760" y2="356" />
          <circle cx="764" cy="354" r="3.5" />
          <line x1="716.5" y1="375" x2="762" y2="390" />
          <circle cx="766" cy="392" r="3.5" />
          <line x1="179.6" y1="685" x2="150" y2="722" />
          <circle cx="147.5" cy="725.5" r="3.5" />
          <line x1="179.6" y1="685" x2="196" y2="729" />
          <circle cx="197.5" cy="733" r="3.5" />
          <line x1="179.6" y1="685" x2="136" y2="676" />
          <circle cx="132" cy="675" r="3.5" />
          <line x1="625" y1="716.5" x2="668" y2="738" />
          <circle cx="672" cy="740" r="3.5" />
          <line x1="625" y1="716.5" x2="636" y2="763" />
          <circle cx="637.5" cy="767.5" r="3.5" />
          <line x1="308.5" y1="660.7" x2="272" y2="694" />
          <circle cx="269" cy="696.6" r="3.5" />
          <line x1="308.5" y1="660.7" x2="322" y2="707" />
          <circle cx="323.3" cy="711.5" r="3.5" />
        </g>
        <g class="hub__cross">
          <line x1="152.3" y1="373.5" x2="500" y2="370" stroke-dasharray="4 8" />
          <line x1="625" y1="716.5" x2="308.5" y2="660.7" stroke-dasharray="4 8" />
        </g>
        <g class="hub__nodes">
          <circle cx="500" cy="370" r="6" />
          <circle cx="716.5" cy="375" r="6" />
          <circle cx="625" cy="716.5" r="6" />
          <circle cx="179.6" cy="685" r="6" />
          <circle cx="152.3" cy="373.5" r="6" />
          <circle cx="622.2" cy="544.5" r="6" />
          <circle class="hub__you-halo" cx="308.5" cy="660.7" r="16" />
          <circle class="hub__you" cx="308.5" cy="660.7" r="8" />
        </g>
        <g class="hub__core">
          <circle cx="500" cy="500" r="44" />
          <circle cx="500" cy="500" r="24" />
          <circle class="hub__core-dot" cx="500" cy="500" r="9" />
        </g>
      </svg>
      <h1 class="stage__word">WORKHUB</h1>
    </div>

    <div class="login-side">
      <el-form
        ref="formRef"
        class="login-form"
        :model="form"
        :rules="rules"
        label-position="top"
        hide-required-asterisk
        @submit.prevent="submit"
      >
        <h2 class="login-form__title">登录工作台</h2>

        <el-form-item label="用户名" prop="username">
          <el-input v-model="form.username" name="username" autocomplete="username" placeholder="请输入用户名">
            <template #prefix>
              <svg class="login-form__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <circle cx="12" cy="8" r="3.6" />
                <path d="M5.2 19.4c0.7-3.7 3.5-5.6 6.8-5.6s6.1 1.9 6.8 5.6" />
              </svg>
            </template>
          </el-input>
        </el-form-item>

        <el-form-item label="密码" prop="password">
          <el-input
            v-model="form.password"
            :type="passwordVisible ? 'text' : 'password'"
            name="password"
            autocomplete="current-password"
            placeholder="请输入密码"
            @keydown="trackCapsLock"
            @keyup="trackCapsLock"
            @blur="capsLockOn = false"
          >
            <template #prefix>
              <svg class="login-form__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <rect x="5.5" y="10.5" width="13" height="9.5" rx="2" />
                <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
              </svg>
            </template>
            <template #suffix>
              <button
                type="button"
                class="password-toggle"
                :aria-pressed="passwordVisible"
                :aria-label="passwordVisible ? '隐藏密码' : '显示密码'"
                @click="passwordVisible = !passwordVisible"
              >
                <svg v-if="passwordVisible" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M2.8 12s3.4-6 9.2-6 9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6z" />
                  <circle cx="12" cy="12" r="2.6" />
                  <path d="M4.5 19.5l15-15" />
                </svg>
                <svg v-else viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M2.8 12s3.4-6 9.2-6 9.2 6 9.2 6-3.4 6-9.2 6-9.2-6-9.2-6z" />
                  <circle cx="12" cy="12" r="2.6" />
                </svg>
              </button>
            </template>
          </el-input>
          <p v-if="capsLockOn" class="caps-hint" role="status">大写锁定已开启</p>
        </el-form-item>

        <el-button type="primary" native-type="submit" :loading="loading" class="login-button">
          登录
          <kbd v-if="!loading" class="login-button__kbd">Enter</kbd>
        </el-button>
        <el-button
          v-if="wecomEnabled"
          class="login-button login-button--wecom"
          :loading="wecomRedirecting"
          @click="signInWithWecom"
        >
          <svg class="login-button__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
            <path d="M4 12h16" />
          </svg>
          企业微信扫码登录
        </el-button>
      </el-form>
    </div>
  </div>
</template>

<style scoped>
/* 设计参数集中在这里；--el-* 一组是 Element Plus 组件在本页的取值，不影响其他页面 */
.login-page {
  --login-accent: #0f766e;
  --login-accent-bright: #2dd4bf;
  --login-stage-bg: #0f1a18;
  --login-stage-fg: #edf3f1;
  --login-stage-line: rgba(237, 243, 241, 0.21);
  --login-bg: #f3f6f5;
  --login-fg: #13201d;
  --login-muted: #566662;
  --login-border: #74857f;
  --login-danger: #b42318;
  --login-radius: 12px;
  --login-font-display: "Avenir Next", "SF Pro Display", "Helvetica Neue", "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  --login-ease: cubic-bezier(0.2, 0, 0, 1);

  --el-color-primary: var(--login-accent);
  --el-color-primary-light-3: #579f99;
  --el-color-primary-light-5: #87bbb6;
  --el-color-primary-light-7: #b7d6d3;
  --el-color-primary-light-8: #cfe4e2;
  --el-color-primary-light-9: #e7f1f0;
  --el-color-primary-dark-2: #0c5e58;
  --el-color-danger: var(--login-danger);

  display: grid;
  grid-template-columns: minmax(0, 58fr) minmax(440px, 42fr);
  min-height: 100vh;
  background: var(--login-bg);
  color: var(--login-fg);
}

.stage {
  position: relative;
  overflow: hidden;
  min-height: 100vh;
  background: var(--login-stage-bg);
  color: var(--login-stage-fg);
}

.stage__word {
  position: absolute;
  left: 64px;
  bottom: 48px;
  margin: 0;
  color: var(--login-stage-fg);
  font: 600 clamp(56px, 7.2vw, 124px)/1 var(--login-font-display);
  letter-spacing: 0.06em;
  white-space: nowrap;
}

.hub {
  position: absolute;
  left: 62%;
  top: 44%;
  width: min(96vh, 112%);
  aspect-ratio: 1 / 1;
  overflow: visible;
  transform: translate(-50%, -50%);
}

.hub circle,
.hub line {
  fill: none;
  stroke: var(--login-stage-line);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}

.hub__cross line {
  opacity: 0.75;
}

.hub__nodes circle {
  fill: var(--login-stage-bg);
  stroke: var(--login-stage-fg);
  opacity: 0.92;
}

.hub__leaves circle {
  fill: var(--login-stage-fg);
  stroke: none;
  opacity: 0.5;
}

.hub__core circle {
  stroke: var(--login-stage-fg);
  opacity: 0.5;
}

.hub .hub__core-dot {
  fill: var(--login-accent-bright);
  stroke: none;
  opacity: 1;
}

.hub .hub__you {
  fill: var(--login-stage-bg);
  stroke: var(--login-stage-fg);
  opacity: 1;
}

.hub .hub__you-halo {
  stroke: var(--login-accent-bright);
  opacity: 0;
  transition: opacity 150ms var(--login-ease);
}

.hub .hub__link {
  transition: stroke 150ms var(--login-ease);
}

.login-page.is-ready .hub__link--you {
  stroke: var(--login-accent-bright);
}

.login-page.is-ready .hub__you {
  fill: var(--login-accent-bright);
  stroke: var(--login-accent-bright);
}

.login-page.is-ready .hub__you-halo {
  opacity: 0.6;
}

.login-side {
  display: grid;
  place-items: center;
  padding: 48px;
}

.login-form {
  width: 360px;
  font-size: 18px;
}

/* 输入框的变量定义在 .el-input 自身上，继承下去会被盖掉，所以要写在输入框上 */
.login-form :deep(.el-input) {
  --el-input-height: 52px;
  --el-input-bg-color: #ffffff;
  --el-input-border-color: var(--login-border);
  --el-input-hover-border-color: var(--login-fg);
  --el-input-text-color: var(--login-fg);
  --el-input-placeholder-color: var(--login-muted);
  --el-input-icon-color: var(--login-muted);
  --el-input-border-radius: var(--login-radius);

  font-size: 18px;
}

.login-form__title {
  margin: 0 0 32px;
  font-size: 18px;
  font-weight: 600;
  line-height: 1.3;
}

.login-form :deep(.el-form-item) {
  margin-bottom: 28px;
}

.login-form :deep(.el-form-item__label) {
  height: auto;
  margin-bottom: 8px;
  color: var(--login-muted);
  font-size: 14px;
  font-weight: 500;
  letter-spacing: 0.02em;
  line-height: 1.5;
}

.login-form :deep(.el-form-item__content) {
  line-height: normal;
}

.login-form :deep(.el-form-item__error) {
  padding-top: 4px;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.5;
}

/* 上下和右侧各留 1px：外框的边框是画在内缘的 inset 阴影，input 压上去后，自动填充的白底会把它盖住 */
.login-form :deep(.el-input__wrapper) {
  padding: 1px 1px 1px 16px;
}

/* 焦点环用前景色，强调色留给刻度盘中心和登录按钮 */
.login-form :deep(.el-input__wrapper.is-focus) {
  box-shadow:
    0 0 0 1px var(--login-fg) inset,
    0 0 0 2px var(--login-bg),
    0 0 0 4px var(--login-fg);
}

.login-form :deep(.is-error .el-input__wrapper.is-focus) {
  box-shadow:
    0 0 0 1px var(--login-danger) inset,
    0 0 0 2px var(--login-bg),
    0 0 0 4px var(--login-danger);
}

.login-form :deep(.el-input__inner:-webkit-autofill) {
  box-shadow: 0 0 0 1000px #ffffff inset;
  -webkit-text-fill-color: var(--login-fg);
}

/* 自动填充的 input 是不透明白底，右侧圆角与外框同心，方角才不会从圆角处露出来 */
.login-form :deep(.el-input__inner) {
  border-radius: 0 calc(var(--login-radius) - 1px) calc(var(--login-radius) - 1px) 0;
}

.login-form :deep(.el-input__prefix-inner > :last-child),
.login-form :deep(.el-input__suffix-inner > :first-child) {
  margin: 0;
}

.login-form :deep(.el-input__wrapper.is-focus) .login-form__icon {
  stroke: var(--login-fg);
}

.login-form__icon {
  width: 20px;
  height: 20px;
  margin-right: 12px;
  fill: none;
  stroke: var(--login-muted);
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: stroke 100ms var(--login-ease);
}

.password-toggle {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-right: 4px;
  padding: 0;
  border: 0;
  border-radius: var(--login-radius);
  background: transparent;
  color: var(--login-muted);
  cursor: pointer;
  transition: color 100ms var(--login-ease);
}

.password-toggle:hover {
  color: var(--login-fg);
}

.password-toggle:focus-visible {
  outline: 2px solid var(--login-fg);
  outline-offset: -2px;
}

.password-toggle svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* 和校验错误占同一行位置，出现时不把下面的按钮顶走 */
.caps-hint {
  position: absolute;
  top: 100%;
  left: 0;
  margin: 4px 0 0;
  color: var(--login-muted);
  font-size: 14px;
  letter-spacing: 0.01em;
  line-height: 1.5;
}

.login-form :deep(.is-error) .caps-hint {
  display: none;
}

.login-button {
  --el-button-outline-color: var(--login-fg);

  position: relative;
  width: 100%;
  height: 52px;
  padding: 0 16px;
  border-radius: var(--login-radius);
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.login-button + .login-button {
  margin-top: 12px;
  margin-left: 0;
}

/* 回车键即可登录 */
.login-button__kbd {
  position: absolute;
  top: 50%;
  right: 10px;
  padding: 5px 8px;
  border: 1px solid #ffffff;
  border-radius: 9px;
  font-family: inherit;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.3;
  transform: translateY(-50%);
}

.login-button--wecom {
  --el-button-bg-color: transparent;
  --el-button-border-color: var(--login-fg);
  --el-button-text-color: var(--login-fg);
  --el-button-hover-bg-color: rgba(19, 32, 29, 0.07);
  --el-button-hover-border-color: var(--login-fg);
  --el-button-hover-text-color: var(--login-fg);
}

.login-button__icon {
  width: 20px;
  height: 20px;
  margin-right: 8px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
  vertical-align: -4px;
}

@media (prefers-reduced-motion: reduce) {
  .hub .hub__you-halo,
  .hub .hub__link,
  .login-form__icon,
  .password-toggle {
    transition-duration: 0.01ms;
  }
}
</style>
