<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { PatrolSeverityStandard } from '@/types/patrol'
import type { PatrolLevel } from '@/types/patrol-assessment'
import { usePatrolStandardStore } from '@/stores/patrolStandard'
import { automaticState, automaticTargets, disabledTargets, newSeverityRule, validateStandard } from './productionSeverity'
import AutomaticSeverity from './AutomaticSeverity.vue'
import { failureMessage } from './patrolConfig'

const props = defineProps<{ standard: PatrolSeverityStandard; section: PatrolLevel | '' | 'risk'; ruleId?: string }>()
const emit = defineEmits<{ cancel: []; saved: []; reload: [] }>()
const standards = usePatrolStandardStore()
const initial = JSON.stringify(props.standard)
const draft = ref<PatrolSeverityStandard>(JSON.parse(initial))
const changed = computed(() => JSON.stringify(draft.value) !== initial)
const tab = ref(props.section)
const ruleId = ref(props.ruleId ?? '')
const level = computed(() => draft.value.content.levels.find(item => item.code === tab.value))
const rule = computed(() => level.value?.rules.find(item => item.id === ruleId.value))
const isNew = computed(() => !!rule.value && !props.standard.content.levels.find(item => item.code === tab.value)
  ?.rules.some(item => item.id === ruleId.value))
const saving = ref(false)
const conflict = ref(false)
const error = ref('')

function addRule() {
  if (!level.value || level.value.rules.length >= 99) return
  const added = newSeverityRule(level.value)
  level.value.rules.push(added)
  ruleId.value = added.id
}

function removeDraftRule() {
  if (!isNew.value || !rule.value || !level.value) return
  const rules = level.value.rules
  const index = rules.indexOf(rule.value)
  const targets = automaticTargets(draft.value)
  const linked = rules.slice(index).find(item => targets.has(item.id))
  if (linked) {
    ElMessage.warning('移除会影响 ' + linked.id + ' 的编号，请先调整关联的自动判级条件')
    return
  }
  const auto = draft.value.content.automatic
  const restricted = new Set(rules.filter(item => auto?.computedOnly.includes(item.id)))
  rules.splice(index, 1)
  // 只调整尚未发布的编号，已经生效的条款永久保留原编号。
  rules.forEach((item, i) => { item.id = tab.value + '-' + String(i + 1).padStart(2, '0') })
  if (auto) {
    auto.computedOnly = auto.computedOnly.filter(id => !id.startsWith(tab.value + '-'))
      .concat(rules.filter(item => restricted.has(item)).map(item => item.id))
  }
  ruleId.value = ''
}

async function canLeave() {
  if (saving.value) return false
  if (!changed.value) return true
  try {
    await ElMessageBox.confirm('未保存的分级标准修改将丢失。', '放弃本次修改？', {
      confirmButtonText: '放弃修改', cancelButtonText: '继续编辑', type: 'warning',
    })
    return true
  } catch {
    return false
  }
}

async function cancel() {
  if (!await canLeave()) return
  if (conflict.value) emit('reload')
  else emit('cancel')
}

async function save() {
  if (saving.value || !changed.value || conflict.value) return
  error.value = validateStandard(draft.value)
  if (error.value) return
  saving.value = true
  try {
    const saved = await standards.publish(draft.value)
    ElMessage.success('已保存分级标准 V' + saved.revision + '，' + automaticState(saved))
    emit('saved')
  } catch (err) {
    conflict.value = (err as { response?: { status?: number } })?.response?.status === 409
    error.value = conflict.value
      ? '其他人已更新标准。你的修改仍在这里，请先复制需要保留的内容，再重新加载。'
      : failureMessage(err, '保存失败，请重试')
  } finally {
    saving.value = false
  }
}

defineExpose({ canLeave })
</script>

<template>
  <div class="editor">
    <p class="scope" v-if="draft.content.automatic">
      {{ automaticState(draft) }}。保存后，试算和已启用范围的下一次判级立即使用新标准，历史结论不变。
    </p>
    <p class="scope" v-else>当前服务仅支持维护巡检复核标准。</p>
    <el-radio-group v-model="tab" class="tabs" aria-label="编辑范围" :disabled="saving" @change="ruleId = ''">
      <el-radio-button value="">判定原则</el-radio-button>
      <el-radio-button v-for="item in draft.content.levels" :key="item.code" :value="item.code">{{ item.code }}</el-radio-button>
      <el-radio-button value="risk">{{ draft.content.automatic ? '自动判级' : '非任务风险' }}</el-radio-button>
    </el-radio-group>
    <el-form :key="tab" label-position="top" class="fields" :disabled="saving" @submit.prevent>
      <el-form-item v-if="tab === ''" label="判定原则" required>
        <el-input v-model="draft.content.guidance" type="textarea" :rows="5" :maxlength="1000" />
      </el-form-item>
      <AutomaticSeverity v-else-if="tab === 'risk' && draft.content.automatic" :standard="draft" editable />
      <template v-else-if="tab === 'risk'">
        <el-form-item label="非任务风险说明" required>
          <el-input v-model="draft.content.riskGuidance" type="textarea" :rows="3" :maxlength="1000" />
        </el-form-item>
        <div v-for="item in draft.content.levels" :key="item.code" class="pair">
          <el-form-item :label="item.code + ' · 能预测失效时间'" required>
            <el-input v-model="item.time" type="textarea" :rows="3" :maxlength="800" />
          </el-form-item>
          <el-form-item :label="item.code + ' · 无法预测失效时间'" required>
            <el-input v-model="item.likelihood" type="textarea" :rows="3" :maxlength="800" />
          </el-form-item>
        </div>
      </template>
      <template v-else-if="level">
        <div class="choose">
          <el-select v-model="ruleId" filterable :empty-values="[null, undefined]" aria-label="选择要编辑的条款">
            <el-option value="" label="级别名称与说明" />
            <el-option v-for="item in level.rules" :key="item.id" :value="item.id"
              :label="item.id + '  ' + (item.title || '新条款') + (item.enabled ? '' : '（已停用）')" />
          </el-select>
          <el-button :disabled="level.rules.length >= 99" @click="addRule">新增条款</el-button>
        </div>
        <div v-if="rule" :key="rule.id">
          <div class="status">
            <strong>{{ rule.id }}</strong>
            <el-switch v-model="rule.enabled" active-text="启用" inactive-text="停用" aria-label="启用条款" />
            <el-button v-if="isNew" type="danger" link @click="removeDraftRule">移除新条款</el-button>
          </div>
          <el-checkbox-group v-if="draft.content.automatic" v-model="draft.content.automatic.computedOnly">
            <el-checkbox :value="rule.id">仅由结构化事实判定</el-checkbox>
          </el-checkbox-group>
          <p v-if="disabledTargets(draft).includes(rule.id)" class="warning">该条款关联自动判级条件，停用后对应结果将转为待核实。</p>
          <p v-else-if="draft.content.automatic?.computedOnly.includes(rule.id)" class="scope">
            {{ automaticTargets(draft).has(rule.id) ? '须提交对应事实、预测或概率，由系统计算。' : '尚未关联自动判级条件。关联前本条不会自动命中。' }}
          </p>
          <p v-else-if="draft.content.automatic" class="scope">巡检按本条核实证据和排除情形，服务端核对版本及证据后采用所属级别。数值条件在「自动判级」中设置。</p>
          <el-form-item label="判定条件" required>
            <el-input v-model="rule.title" :maxlength="160" />
          </el-form-item>
          <el-form-item label="判定依据" required>
            <el-input v-model="rule.basis" type="textarea" :rows="3" :maxlength="1200" />
          </el-form-item>
          <el-form-item label="补充说明">
            <el-input v-model="rule.note" type="textarea" :rows="3" :maxlength="1200" />
          </el-form-item>
          <el-form-item label="排除情形">
            <el-input v-model="rule.exclusion" type="textarea" :rows="3" :maxlength="1200" />
          </el-form-item>
        </div>
        <template v-else>
          <el-form-item :label="level.code + ' 名称'" required>
            <el-input v-model="level.label" :maxlength="16" show-word-limit />
          </el-form-item>
          <el-form-item label="级别说明" required>
            <el-input v-model="level.summary" type="textarea" :rows="4" :maxlength="500" />
          </el-form-item>
        </template>
      </template>
    </el-form>
    <footer>
      <span v-if="error" role="alert">{{ error }}</span>
      <div>
        <el-button :disabled="saving" @click="cancel">{{ conflict ? '重新加载' : '取消' }}</el-button>
        <el-button type="primary" :disabled="!changed || conflict" :loading="saving" @click="save">保存并生效</el-button>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.editor { display: flex; flex-direction: column; gap: 14px; max-height: 76vh; }
.scope { margin: 0; font-size: 13px; line-height: 1.55; color: var(--el-text-color-regular); }
.tabs { row-gap: 5px; }
.fields { overflow-y: auto; overscroll-behavior: contain; padding: 1px 6px 0 1px; }
.fields :deep(.el-form-item) { margin-bottom: 12px; }
.fields :deep(.el-form-item__label) { margin-bottom: 4px; }
.choose, .status, footer { display: flex; align-items: center; gap: 12px; }
.choose, .status { margin-bottom: 10px; }
.choose :deep(.el-select) { min-width: 0; flex: 1; }
.status strong { color: var(--el-text-color-primary); }
.warning { color: var(--el-color-warning-dark-2); }
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
footer { border-top: 1px solid var(--el-border-color-lighter); padding-top: 12px; justify-content: flex-end; flex-wrap: wrap; }
footer span { color: var(--el-color-danger); margin-right: auto; font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
@media (max-width: 600px) {
  .editor { gap: 9px; }
  .tabs :deep(.el-radio-button__inner) { padding: 8px; font-size: 12px; }
  .pair { grid-template-columns: minmax(0, 1fr); gap: 0; }
}
</style>
