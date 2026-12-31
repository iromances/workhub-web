import { fileURLToPath, URL } from 'node:url'

import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const proxyTarget = process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:8080'

/** 附件预览库（REQ-ce377ad4）只在打开对应预览时才动态引入：各自单独成块，不能落进首屏加载的 vendor。 */
const lazyPreviewLibraries = ['@vue-office/docx', '@vue-office/excel', '@vue-office/pptx', 'dompurify', 'marked']

export default defineConfig({
  plugins: [vue()],
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) {
            return undefined
          }
          const previewLibrary = lazyPreviewLibraries.find((library) => id.includes(`/node_modules/${library}/`))
          if (previewLibrary) {
            return `preview-${previewLibrary.split('/').pop()}`
          }
          if (id.includes('/node_modules/element-plus/')) {
            return 'vendor-element-plus'
          }
          if (id.includes('/node_modules/@element-plus/icons-vue/')) {
            return 'vendor-element-icons'
          }
          if (id.includes('/node_modules/vue/') || id.includes('/node_modules/vue-router/') || id.includes('/node_modules/pinia/')) {
            return 'vendor-vue'
          }
          if (id.includes('/node_modules/axios/')) {
            return 'vendor-axios'
          }
          return 'vendor'
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 9091,
    strictPort: true,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: proxyTarget,
        changeOrigin: true,
      },
      '/.well-known': {
        target: proxyTarget,
        changeOrigin: true,
      },
      '/oauth2': {
        target: proxyTarget,
        changeOrigin: true,
      },
    },
  },
})
