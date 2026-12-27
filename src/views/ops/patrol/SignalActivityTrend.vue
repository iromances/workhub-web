<script setup lang="ts">
import { computed, ref } from 'vue'
import { fetchSignalTrend, type SignalTrend } from '@/api/signal'
import { formatUtc, utcMillis } from './signalConfig'

const props = defineProps<{ id: number; recordedAt?: string | null; missingStopTime?: boolean }>()
const visible = ref(false)
const loading = ref(false)
const error = ref('')
const data = ref<SignalTrend>()
const cursor = ref(0)
const total = computed(() => data.value?.counts.reduce((sum, count) => sum + count, 0) ?? 0)
const max = computed(() => Math.max(1, ...(data.value?.counts ?? [])))
const ticks = computed(() => {
  const unit = Math.ceil(max.value / 4)
  return Array.from({ length: Math.ceil(max.value / unit) + 1 }, (_, i) => i * unit)
})
const start = computed(() => utcMillis(data.value?.start))
const end = computed(() => utcMillis(data.value?.end))
const beforeRegistration = computed(() => start.value < utcMillis(props.recordedAt))
const duration = computed(() => Math.max(1, end.value - start.value))
const step = computed(() => (data.value?.intervalSeconds ?? 60) * 1000)
const interval = computed(() => {
  const minutes = step.value / 60000
  if (minutes % 1440 === 0) return minutes / 1440 + ' 天'
  return minutes % 60 === 0 ? minutes / 60 + ' 小时' : minutes + ' 分钟'
})
const time = (ms: number) => formatUtc(new Date(ms).toISOString())
const axis = computed(() => {
  const count = Math.min(5, data.value?.counts.length ?? 0)
  return Array.from({ length: count }, (_, i) => {
    const ratio = count === 1 ? 0.5 : i / (count - 1)
    const label = time(start.value + ratio * (end.value - start.value))
    return { x: 64 + ratio * 704, label: duration.value < 86400000 ? label.slice(11) : label.slice(5, 16) }
  })
})
const x = (i: number) => data.value?.counts.length === 1 ? 416 : 64 + 704 * i * step.value / duration.value
const y = (value: number) => 240 - 204 * value / (ticks.value.at(-1) || 1)
const points = computed(() => data.value?.counts.map((value, i) => x(i) + ',' + y(value)).join(' '))
const range = computed(() => {
  const from = start.value + cursor.value * step.value
  return time(from) + ' 至 ' + time(Math.min(end.value, from + step.value))
})
function select(index: number) {
  cursor.value = Math.min((data.value?.counts.length ?? 1) - 1, Math.max(0, index))
}
function hover(event: PointerEvent) {
  const bounds = (event.currentTarget as SVGSVGElement).getBoundingClientRect()
  select(Math.round(((event.clientX - bounds.left) * 832 / bounds.width - 64) / 704 * duration.value / step.value))
}
async function show() {
  if (loading.value) return
  visible.value = true
  loading.value = true
  error.value = ''
  try {
    data.value = await fetchSignalTrend(props.id)
    select(data.value.counts.indexOf(max.value))
  } catch {
    error.value = '暂时无法加载活跃变化，请重试'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <el-button link type="primary" @click="show">查看</el-button>
  <el-dialog v-model="visible" title="活跃变化" width="min(920px, 96vw)" append-to-body destroy-on-close>
    <div v-loading="loading" class="trend">
      <el-alert v-if="error" type="error" :closable="false" :title="error"><el-button link @click="show">重试</el-button></el-alert>
      <template v-else-if="data && !loading">
        <div class="caption">
          {{ formatUtc(data.start) }} 至 {{ formatUtc(data.end) }} · 每 {{ interval }} 统计异常次数
          <div v-if="beforeRegistration">首批信号早于事件登记，已从最早的信号开始统计。</div>
          <div v-if="missingStopTime">历史记录缺少处理时间，统计截至本轮最后一次出现。</div>
        </div>
        <el-alert v-if="total !== data.expectedCount" type="warning" :closable="false"
          :title="'可查明细 ' + total + ' 次，事件累计 ' + data.expectedCount + ' 次。折线仅反映可查明细。'" />
        <el-empty v-if="!total" description="暂无可绘制的异常明细" />
        <template v-else>
          <div class="metrics"><span>累计 <b>{{ total }}</b> 次</span><span>区间峰值 <b>{{ max }}</b> 次</span></div>
          <svg viewBox="0 0 832 300" tabindex="0" role="img" aria-label="横轴为时间，纵轴为异常次数。左右方向键查看各时段"
            @pointermove="hover" @keydown.left.prevent="select(cursor - 1)" @keydown.right.prevent="select(cursor + 1)">
            <text x="64" y="17">异常次数</text>
            <g v-for="tick in ticks" :key="tick">
              <line x1="64" x2="768" :y1="y(tick)" :y2="y(tick)" stroke="var(--el-border-color-lighter)" />
              <text x="54" :y="y(tick) + 4" text-anchor="end">{{ tick }}</text>
            </g>
            <text v-for="tick in axis" :key="tick.x" :x="tick.x" y="262" text-anchor="middle">{{ tick.label }}</text>
            <text x="416" y="290" text-anchor="middle">时间</text>
            <polyline :points="points" fill="none" stroke="var(--el-color-primary)" stroke-width="2.5" stroke-linejoin="round" />
            <line :x1="x(cursor)" :x2="x(cursor)" y1="36" y2="240" stroke="var(--el-color-primary)" stroke-dasharray="4 4" />
            <circle :cx="x(cursor)" :cy="y(data.counts[cursor])" r="5" fill="var(--el-color-primary)" stroke="white" stroke-width="2" />
          </svg>
          <div class="reading" aria-live="polite">{{ range }} · <b>{{ data.counts[cursor] }} 次</b></div>
        </template>
      </template>
    </div>
  </el-dialog>
</template>

<style scoped>
.trend { min-height: 200px; font-variant-numeric: tabular-nums; }
.caption { margin-bottom: 12px; color: var(--el-text-color-secondary); }
.metrics { display: flex; gap: 24px; margin: 14px 0; }
.metrics b { font-size: 20px; }
svg { display: block; width: 100%; cursor: crosshair; }
text { fill: var(--el-text-color-regular); font-size: 13px; }
.reading { background: var(--el-fill-color-light); padding: 12px; text-align: center; border-radius: 6px; }
</style>
