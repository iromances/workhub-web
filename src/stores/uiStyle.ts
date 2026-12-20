import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import {
  UI_STYLE_ATTRIBUTE,
  applyUiStyle,
  normalizeUiStyle,
  readUiStyle,
  watchUiStyleStorage,
  writeUiStyle,
} from '@/uiStyle'
import type { UiStyle } from '@/uiStyle'

/** 界面风格是跨页面共享的偏好，所以放在 Pinia 里；页面里只用 isHub 判断要不要渲染枢纽专有的元素。 */
export const useUiStyleStore = defineStore('uiStyle', () => {
  const style = ref<UiStyle>(readUiStyle())
  const isHub = computed(() => style.value === 'hub')

  /** 只在当前页面带着风格属性（也就是在登录后的页面里）时才落到 <html> 上，登录页等独立页面不受影响 */
  function syncRootElement() {
    if (document.documentElement.hasAttribute(UI_STYLE_ATTRIBUTE)) {
      applyUiStyle(style.value)
    }
  }

  function setStyle(next: UiStyle) {
    style.value = normalizeUiStyle(next)
    writeUiStyle(style.value)
    syncRootElement()
  }

  /** 路由切换后调用：进了登录后的页面就带上风格，离开就摘掉 */
  function applyForRoute(inShell: boolean) {
    applyUiStyle(inShell ? style.value : null)
  }

  watchUiStyleStorage((next) => {
    style.value = next
    syncRootElement()
  })

  return { style, isHub, setStyle, applyForRoute }
})
