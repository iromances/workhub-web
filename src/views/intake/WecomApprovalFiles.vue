<script setup lang="ts">
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { fetchWecomApprovalFile } from '@/api/intake'
import type { WecomApprovalPreview } from '@/types/wecom-approval'
import { saveAttachment } from './saveAttachment'

const props = defineProps<{
  preview: WecomApprovalPreview
  files: { fileName: string; note?: string }[]
  disabled?: boolean
}>()

type ApprovalFile = Awaited<ReturnType<typeof fetchWecomApprovalFile>>
const pdfViewerAvailable = typeof navigator !== 'undefined' && navigator.pdfViewerEnabled !== false
const pdfUnavailable = '当前浏览器无法直接显示 PDF，可预览首页或下载原件'
type ReadAction = 'preview' | 'download' | 'firstPage'
const pending = ref<{ position: number; action: ReadAction }>()
const opened = shallowRef<(ApprovalFile & { position: number; url: string; firstPageUrl?: string }) | null>(null)
const showingFirstPage = ref(false)
let reader: AbortController | undefined

function closeFile() {
  if (opened.value?.url) URL.revokeObjectURL(opened.value.url)
  if (opened.value?.firstPageUrl) URL.revokeObjectURL(opened.value.firstPageUrl)
  showingFirstPage.value = false
  opened.value = null
}

function cancel() {
  reader?.abort()
  reader = undefined
  pending.value = undefined
  closeFile()
}

async function read(position: number, action: ReadAction) {
  if (props.disabled || reader || props.files[position - 1]?.note) return
  if (action === 'firstPage' && opened.value?.firstPageUrl) {
    showingFirstPage.value = true
    return
  }
  const { summary, fingerprint } = props.preview
  const current = new AbortController()
  reader = current
  pending.value = { position, action }
  try {
    const file = await fetchWecomApprovalFile({
      approvalCode: summary.approvalCode, fingerprint, position,
      pdfFirstPage: action === 'firstPage' || undefined,
    }, current.signal)
    if (current !== reader) return
    if (action === 'download') {
      saveAttachment(file.blob, file.fileName)
    } else if (action === 'firstPage') {
      if (!opened.value) return
      opened.value = { ...opened.value, firstPageUrl: URL.createObjectURL(file.blob) }
      showingFirstPage.value = true
    } else {
      closeFile()
      const inline = file.kind === 'image' || (file.kind === 'pdf' && pdfViewerAvailable)
      opened.value = { ...file, position, url: inline ? URL.createObjectURL(file.blob) : '' }
    }
  } catch (error) {
    if (current === reader) ElMessage.error(error instanceof Error ? error.message : '附件读取失败，请重新预览')
  } finally {
    if (current === reader) {
      reader = undefined
      pending.value = undefined
    }
  }
}

watch(() => props.preview, cancel, { flush: 'sync' })
onBeforeUnmount(cancel)
</script>

<template>
  <div v-for="(file, index) in files" :key="index" class="attachment-row">
    <span>{{ file.fileName }}</span>
    <div v-if="file.note" class="attachment-note">{{ file.note }}</div>
    <template v-else>
      <el-button link type="primary" :disabled="disabled || !!pending"
                 :loading="pending?.position === index + 1 && pending.action === 'preview'"
                 @click="read(index + 1, 'preview')">预览</el-button>
      <el-button link type="primary" :disabled="disabled || !!pending"
                 :loading="pending?.position === index + 1 && pending.action === 'download'"
                 @click="read(index + 1, 'download')">下载</el-button>
    </template>
  </div>
  <el-dialog v-if="opened" :model-value="true" :title="opened.fileName" append-to-body
             width="min(920px, 92vw)" top="6vh" @close="cancel">
    <img v-if="opened.kind === 'image'" class="preview-image" :src="opened.url" :alt="opened.fileName" />
    <img v-else-if="showingFirstPage" class="preview-image" :src="opened.firstPageUrl" alt="PDF 第 1 页" />
    <object v-else-if="opened.kind === 'pdf' && opened.url" class="preview-pdf"
            :data="opened.url" type="application/pdf" :aria-label="opened.fileName">
      <el-empty :description="pdfUnavailable" :image-size="80" />
    </object>
    <el-empty v-else-if="opened.kind === 'pdf'" :description="pdfUnavailable" :image-size="80" />
    <el-empty v-else description="该文件格式暂不支持在线预览，请下载后查看" :image-size="80" />
    <template #footer>
      <template v-if="opened.kind === 'pdf'">
        <span v-if="showingFirstPage" class="pdf-tip">仅显示第 1 页</span>
        <span v-else-if="opened.url" class="pdf-tip">如 PDF 未显示，可预览首页或下载原件</span>
        <el-button v-if="!showingFirstPage" :loading="pending?.action === 'firstPage'"
                   :disabled="disabled" @click="read(opened.position, 'firstPage')">预览首页</el-button>
        <el-button v-else-if="opened.url" @click="showingFirstPage = false">完整 PDF</el-button>
      </template>
      <el-button @click="cancel">关闭</el-button>
      <el-button type="primary" @click="saveAttachment(opened.blob, opened.fileName)">下载原件</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.attachment-row { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; padding-bottom: 4px; }
.attachment-row > span { overflow-wrap: anywhere; min-width: 0; }
.attachment-row .el-button { margin: 0; }
.attachment-note { width: 100%; color: var(--el-text-color-regular); font-size: 12px; }
.preview-image { display: block; margin: auto; max-width: 100%; max-height: 66vh; object-fit: contain; }
.preview-pdf { display: block; width: 100%; height: 66vh; border: 0; }
.pdf-tip { display: inline-block; margin: 4px 12px 4px 0; color: var(--el-text-color-regular); font-size: 13px; }
</style>
