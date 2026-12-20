import 'element-plus/dist/index.css'
import './assets/main.css'
import './styles/hub/index.css'

import { createPinia } from 'pinia'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import ElementPlus from 'element-plus'
import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import { useUiStyleStore } from './stores/uiStyle'
import { syncUiStyleWithRouter } from './uiStyle'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
// 登录后的页面带上界面风格，登录页等独立页面不带；要在路由器接管初始地址之前登记
syncUiStyleWithRouter(router, (inShell) => useUiStyleStore(pinia).applyForRoute(inShell))
app.use(router)
app.use(ElementPlus, { locale: zhCn })

app.mount('#app')
