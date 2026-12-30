<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { TestCaseReuseResponse } from '@/types/test'
import { fetchReuseCandidates, fetchTestCases, linkTestCasesBatch } from '@/api/test'
import { emptyReuseSelection, reuseQueries, type ReuseSelection } from './testPanel'
import { testErrorText } from './caseLibrary'

/**
 * 「按系统复用」（REQ-e28a2785，AC-16）：列出需求涉及的系统下已有的用例，可以只勾某个模块，
 * 勾选后加入这个需求，记为复用。默认只带回归集（P0、P1）。
 */
const props = defineProps<{ intakeId: number }>()
const visible = defineModel<boolean>({ default: false })
const emit = defineEmits<{ linked: [count: number] }>()

const loading = ref(false)
const submitting = ref(false)
const candidates = ref<TestCaseReuseResponse | null>(null)
const selection = ref<ReuseSelection>(emptyReuseSelection())

/** 勾了几个范围：业务线级算一处，每个系统级一处，每个模块一处。 */
const totalSelected = computed(() =>
  (selection.value.businessLineLevel ? 1 : 0) + selection.value.systemLevel.length + selection.value.moduleIds.length,
)

watch(visible, async (open) => {
  if (!open) return
  selection.value = emptyReuseSelection()
  candidates.value = null
  loading.value = true
  try {
    candidates.value = await fetchReuseCandidates(props.intakeId)
  } catch (error) {
    ElMessage.error(testErrorText(error, '读取可复用的用例失败'))
  } finally {
    loading.value = false
  }
})

/** 模块缩进的层数：原始路径里有几个「/」就是第几层的下级。 */
function depth(ancestorPath: string): number {
  return Math.max(0, ancestorPath.split('/').filter(Boolean).length - 1)
}

function toggle<T>(list: T[], value: T) {
  const index = list.indexOf(value)
  if (index >= 0) list.splice(index, 1)
  else list.push(value)
}

async function submit() {
  if (!candidates.value) return
  if (!totalSelected.value) {
    ElMessage.warning('先勾选要带入的范围')
    return
  }
  submitting.value = true
  try {
    const ids = new Set<number>()
    for (const query of reuseQueries(candidates.value, selection.value)) {
      const page = await fetchTestCases({ ...query, pageSize: 200 })
      for (const item of page.items) {
        if (item.status !== 'DEPRECATED') ids.add(item.id)
      }
    }
    if (!ids.size) {
      ElMessage.warning('勾选的范围里没有可复用的在用用例')
      return
    }
    const linked = await linkTestCasesBatch(props.intakeId, [...ids], 'REUSE')
    ElMessage.success(`带入 ${linked} 条用例${linked < ids.size ? `（另有 ${ids.size - linked} 条本来就挂着）` : ''}`)
    visible.value = false
    emit('linked', linked)
  } catch (error) {
    ElMessage.error(testErrorText(error, '带入用例失败'))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="按系统复用" width="720px" destroy-on-close>
    <div v-loading="loading" class="reuse">
      <p class="muted">这个需求涉及的系统下已有的用例。勾选后加入本需求，记为「复用」。数字是直接挂在节点下的在用用例数。</p>
      <template v-if="candidates">
        <div class="options">
          <el-switch v-model="selection.regressionOnly" active-text="只带回归集（P0、P1）" />
          <el-switch v-model="selection.includeChildren" active-text="模块含下级" />
        </div>
        <el-checkbox v-model="selection.businessLineLevel" class="row">
          整个业务线通用的用例（直接挂在业务线下，{{ candidates.businessLineLevelCount }} 条）
        </el-checkbox>
        <div v-for="system in candidates.systems" :key="system.systemName" class="system">
          <el-checkbox :model-value="selection.systemLevel.includes(system.systemName)" class="row" @change="toggle(selection.systemLevel, system.systemName)">
            <strong>{{ system.systemName }}</strong> 系统级（{{ system.systemLevelCount }} 条）
          </el-checkbox>
          <p v-if="!system.modules.length" class="muted indent">这个系统下还没有建模块</p>
          <el-checkbox
            v-for="module in system.modules"
            :key="module.moduleId"
            :model-value="selection.moduleIds.includes(module.moduleId)"
            class="row module"
            :style="{ paddingLeft: `${depth(module.ancestorPath) * 18}px` }"
            @change="toggle(selection.moduleIds, module.moduleId)"
          >
            {{ module.moduleName }}
            <span class="muted">共 {{ module.total }} 条<template v-if="module.regression">，回归集 {{ module.regression }} 条</template></span>
          </el-checkbox>
        </div>
      </template>
    </div>
    <template #footer>
      <span class="muted footer-note">已勾 {{ totalSelected }} 处</span>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" :disabled="!candidates" @click="submit">带入</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.reuse { min-height: 200px; }
.muted { color: #94a3b8; font-size: 12px; }
.options { display: flex; gap: 18px; margin: 10px 0 6px; }
.row { display: flex; height: 30px; }
.system { margin-top: 8px; }
.indent { margin: 0 0 4px 24px; }
.module { height: 28px; }
.footer-note { margin-right: 10px; }
</style>
