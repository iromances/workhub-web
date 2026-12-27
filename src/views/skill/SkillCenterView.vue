<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import type { SkillDetail, SkillForm, SkillRefTarget, SkillSummary, SkillVersion } from '@/types/skill'
import {
  addSkillRef,
  copySkill,
  createSkill,
  fetchSkill,
  fetchSkillRefs,
  fetchSkillRefTargets,
  fetchSkillVersionBody,
  fetchSkillVersions,
  fetchSkills,
  publishSkill,
  removeSkillRef,
  rollbackSkill,
  setSkillStatus,
  updateSkill,
} from '@/api/skill'
import { testErrorText } from '@/views/test/caseLibrary'
import {
  REF_TYPE_LABELS,
  SKILL_CODE_PATTERN,
  SKILL_SCOPE_LABELS,
  SKILL_SOURCE_LABELS,
  SKILL_STATUS_LABELS,
  formFromMarkdown,
  toSkillMarkdown,
  validateSkillForm,
} from './skillForm'

/**
 * 技能中心（REQ-e28a2785）：公开技能全员可用、人人可发布；私人技能只有作者可用。
 * 技能的格式和 ZCode 一致：目录名 + SKILL.md（文件头写名称和「什么时候用」，正文写「怎么做」）。
 */
const authStore = useAuthStore()
const canEdit = computed(() => authStore.hasPermission('skill:edit'))

const scope = ref<'COMPANY' | 'PERSONAL'>('COMPANY')
const keyword = ref('')
const loading = ref(false)
const rows = ref<SkillSummary[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)

async function load() {
  loading.value = true
  try {
    const response = await fetchSkills({ scope: scope.value, keyword: keyword.value || undefined, page: page.value, pageSize: pageSize.value })
    rows.value = response.items
    total.value = response.total
  } catch (error) {
    ElMessage.error(testErrorText(error, '加载技能失败'))
  } finally {
    loading.value = false
  }
}

function reload() {
  page.value = 1
  void load()
}

onMounted(load)
watch(scope, reload)

// ---- 详情 ----

const detailVisible = ref(false)
const detail = ref<SkillDetail | null>(null)
const versions = ref<SkillVersion[]>([])
const detailLoading = ref(false)
/** 已经取到正文的旧版本：版本号 → 正文。展开某一版时才去取。 */
const versionBodies = ref<Record<number, string>>({})

async function openDetail(row: SkillSummary) {
  detailVisible.value = true
  detailLoading.value = true
  detail.value = null
  versions.value = []
  versionBodies.value = {}
  try {
    const [item, history] = await Promise.all([fetchSkill(row.id), fetchSkillVersions(row.id)])
    detail.value = item
    versions.value = history
  } catch (error) {
    ElMessage.error(testErrorText(error, '读技能失败'))
  } finally {
    detailLoading.value = false
  }
}

/** 展开某一版时再取它的正文，回退前能先看一眼那一版写的是什么。 */
async function loadVersionBody(version: SkillVersion, event: Event) {
  if (!(event.target as HTMLDetailsElement).open || versionBodies.value[version.versionNo] !== undefined || !detail.value) return
  try {
    versionBodies.value[version.versionNo] = (await fetchSkillVersionBody(detail.value.id, version.versionNo)).bodyMd
  } catch (error) {
    ElMessage.error(testErrorText(error, '读取这一版的内容失败'))
  }
}

async function run(action: () => Promise<unknown>, success: string, failure: string) {
  try {
    await action()
    ElMessage.success(success)
    await load()
    if (detailVisible.value && detail.value) await openDetail(detail.value)
  } catch (error) {
    ElMessage.error(testErrorText(error, failure))
  }
}

async function toggleStatus(row: SkillSummary) {
  const disable = row.status !== 'DISABLED'
  try {
    await ElMessageBox.confirm(
      disable ? `停用「${row.name}」后，引用它的 AI 场景和数字员工就解析不到它了。` : `启用「${row.name}」？`,
      disable ? '停用技能' : '启用技能',
      { type: 'warning' },
    )
  } catch {
    return
  }
  await run(() => setSkillStatus(row.id, disable ? 'DISABLED' : 'ENABLED', row.version), disable ? '已停用' : '已启用', '操作失败')
}

async function publish(row: SkillSummary) {
  if (!detail.value || detail.value.id !== row.id) {
    ElMessage.warning('请先打开这条技能的详情')
    return
  }
  await run(() => publishSkill(row.id, row.version), '已发布为公开技能', '发布失败')
}

/** 复制成自己的私人技能。目录名可以改：公开技能里已经有同目录名的技能时，发布前先复制一份换个目录名。 */
async function copy(row: SkillSummary) {
  let skillCode: string
  try {
    const answer = await ElMessageBox.prompt(
      `把「${row.name}」复制成你的私人技能。目录名默认沿用原目录名；你自己已经占用它，或者打算发布成一个公开技能里已有人用的目录名时，换一个。`,
      '复制技能',
      { inputValue: row.skillCode, inputPattern: SKILL_CODE_PATTERN, inputErrorMessage: '目录名只能用小写字母、数字和连字符，例如 test-case-review' },
    )
    skillCode = answer.value.trim()
  } catch {
    return
  }
  await run(() => copySkill(row.id, { skillCode }), '已复制成你的私人技能', '复制失败')
}

async function rollback(version: SkillVersion) {
  if (!detail.value) return
  await run(
    () => rollbackSkill(detail.value!.id, version.versionNo, `回退到第 ${version.versionNo} 版`, detail.value!.version),
    `已回退到第 ${version.versionNo} 版`,
    '回退失败',
  )
}

async function download(row: SkillSummary) {
  try {
    const detailRow = detail.value && detail.value.id === row.id ? detail.value : await fetchSkill(row.id)
    const blob = new Blob([toSkillMarkdown(detailRow.skillCode, detailRow.description, detailRow.bodyMd)], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${detailRow.skillCode}.md`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  } catch (error) {
    ElMessage.error(testErrorText(error, '下载失败'))
  }
}

// ---- 引用（要「管理全部技能」权限才能改）----

const canManage = computed(() => authStore.hasPermission('skill:manage'))
const refTargets = ref<SkillRefTarget[]>([])
const refType = ref<'AI_SCENE' | 'AGENT'>('AI_SCENE')
const refKey = ref('')

async function loadRefTargets() {
  if (!canManage.value) return
  try {
    refTargets.value = await fetchSkillRefTargets()
  } catch (error) {
    ElMessage.error(testErrorText(error, '读取可引用的场景和员工失败'))
  }
}

const refOptions = computed(() => refTargets.value.filter((target) => target.type === refType.value))

async function addRef() {
  if (!detail.value || !refKey.value) return
  await run(() => addSkillRef(detail.value!.id, refType.value, refKey.value), '已添加引用', '添加引用失败')
  refKey.value = ''
  if (detail.value) detail.value = { ...detail.value, refs: await fetchSkillRefs(detail.value.id) }
}

async function removeRef(refId: number) {
  if (!detail.value) return
  await run(() => removeSkillRef(detail.value!.id, refId), '已取消引用', '取消引用失败')
  if (detail.value) detail.value = { ...detail.value, refs: await fetchSkillRefs(detail.value.id) }
}

watch(detailVisible, (open) => {
  if (open) void loadRefTargets()
})

// ---- 新建 / 修改 ----

const editVisible = ref(false)
const saving = ref(false)
const editing = ref<SkillDetail | null>(null)
const form = ref<SkillForm>(blankForm())

function blankForm(): SkillForm {
  return { skillCode: '', name: '', description: '', scope: 'COMPANY', bodyMd: '', changeNote: '' }
}

function openCreate() {
  editing.value = null
  form.value = blankForm()
  editVisible.value = true
}

async function openEdit(row: SkillSummary) {
  try {
    const item = await fetchSkill(row.id)
    editing.value = item
    form.value = { skillCode: item.skillCode, name: item.name, description: item.description, scope: item.scope as SkillForm['scope'], bodyMd: item.bodyMd, changeNote: '' }
    editVisible.value = true
    detailVisible.value = false
  } catch (error) {
    ElMessage.error(testErrorText(error, '读技能失败'))
  }
}

/** 粘贴一份 SKILL.md，预填表单。 */
const importVisible = ref(false)
const importText = ref('')

function applyImport() {
  if (!importText.value.trim()) {
    ElMessage.warning('把 SKILL.md 的内容粘贴进来')
    return
  }
  Object.assign(form.value, formFromMarkdown(importText.value), { scope: form.value.scope })
  importVisible.value = false
}

async function save() {
  const error = validateSkillForm(form.value, !editing.value)
  if (error) {
    ElMessage.warning(error)
    return
  }
  saving.value = true
  try {
    const payload: SkillForm = { ...form.value, name: form.value.name.trim(), description: form.value.description.trim(), bodyMd: form.value.bodyMd.trim() }
    const saved = editing.value ? await updateSkill(editing.value.id, editing.value.version, payload) : await createSkill(payload)
    ElMessage.success(editing.value ? `已保存，现在是第 ${saved.currentVersionNo} 版` : `已新建 ${saved.skillCode}`)
    editVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(testErrorText(error, '保存失败'))
  } finally {
    saving.value = false
  }
}

const codeHint = computed(() => (form.value.skillCode && !SKILL_CODE_PATTERN.test(form.value.skillCode) ? '只能用小写字母、数字和连字符' : ''))
</script>

<template>
  <section class="page-card skill-page">
    <div class="page-header">
      <div>
        <h2>技能中心</h2>
        <p class="subtitle">把专业经验写成技能：文件头写「什么时候用」，正文写「怎么做」。公开技能人人可发布、全员可用；私人技能只有自己可用。</p>
      </div>
      <div v-if="canEdit" class="header-actions">
        <el-button @click="importVisible = true; openCreate()">从 SKILL.md 导入</el-button>
        <el-button type="primary" @click="openCreate">新建技能</el-button>
      </div>
    </div>

    <el-tabs v-model="scope" class="scope-tabs">
      <el-tab-pane label="公开技能" name="COMPANY" />
      <el-tab-pane label="我的私人技能" name="PERSONAL" />
    </el-tabs>

    <div class="toolbar">
      <el-input v-model="keyword" size="small" clearable placeholder="搜名称、目录名或什么时候用" style="width: 280px" @keyup.enter="reload" @clear="reload" />
      <el-button size="small" @click="reload">查询</el-button>
    </div>

    <el-table v-loading="loading" :data="rows" border>
      <el-table-column label="技能" min-width="260">
        <template #default="{ row }">
          <el-link type="primary" @click="openDetail(row)">{{ row.name }}</el-link>
          <span class="muted code">{{ row.skillCode }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="description" label="什么时候用" min-width="260" show-overflow-tooltip />
      <el-table-column prop="createdBy" label="作者" width="110" show-overflow-tooltip />
      <el-table-column label="版本" width="70">
        <template #default="{ row }">第 {{ row.currentVersionNo }} 版</template>
      </el-table-column>
      <el-table-column label="引用" width="60" align="center">
        <template #default="{ row }">{{ row.refCount }}</template>
      </el-table-column>
      <el-table-column label="来源" width="110">
        <template #default="{ row }">{{ SKILL_SOURCE_LABELS[row.source] ?? row.source }}</template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.status === 'ENABLED' ? 'success' : 'info'" size="small" disable-transitions>{{ SKILL_STATUS_LABELS[row.status] ?? row.status }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="260" fixed="right">
        <template #default="{ row }">
          <el-button link size="small" @click="download(row)">下载</el-button>
          <el-button v-if="canEdit && row.editable" link size="small" type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button v-if="canEdit" link size="small" @click="copy(row)">复制</el-button>
          <el-button v-if="canEdit && row.editable && row.scope === 'PERSONAL'" link size="small" type="warning" @click="publish(row)">发布为公开技能</el-button>
          <el-button v-if="canEdit && row.editable" link size="small" :type="row.status === 'ENABLED' ? 'danger' : 'success'" @click="toggleStatus(row)">
            {{ row.status === 'ENABLED' ? '停用' : '启用' }}
          </el-button>
        </template>
      </el-table-column>
    </el-table>

    <div class="pagination-bar">
      <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :total="total" :page-sizes="[10, 20, 50]" layout="total, sizes, prev, pager, next" @current-change="load" @size-change="reload" />
    </div>

    <el-drawer v-model="detailVisible" title="技能详情" size="640px">
      <div v-loading="detailLoading" class="detail">
        <template v-if="detail">
          <el-descriptions :column="2" border size="small">
            <el-descriptions-item label="目录名">{{ detail.skillCode }}</el-descriptions-item>
            <el-descriptions-item label="归属">{{ SKILL_SCOPE_LABELS[detail.scope] ?? detail.scope }}</el-descriptions-item>
            <el-descriptions-item label="名称" :span="2">{{ detail.name }}</el-descriptions-item>
            <el-descriptions-item label="什么时候用" :span="2">{{ detail.description }}</el-descriptions-item>
            <el-descriptions-item label="作者">{{ detail.createdBy }}</el-descriptions-item>
            <el-descriptions-item label="状态">{{ SKILL_STATUS_LABELS[detail.status] ?? detail.status }} · 第 {{ detail.currentVersionNo }} 版</el-descriptions-item>
          </el-descriptions>

          <h4>正文（SKILL.md）</h4>
          <pre class="body">{{ detail.bodyMd }}</pre>

          <h4>版本历史</h4>
          <div v-if="!versions.length" class="muted">还没有版本记录</div>
          <details v-for="version in versions" :key="version.id" class="version" @toggle="loadVersionBody(version, $event)">
            <summary>
              第 {{ version.versionNo }} 版 · {{ version.createdAt || '' }} · {{ version.createdBy }}
              <span v-if="version.changeNote" class="muted"> · {{ version.changeNote }}</span>
              <el-button
                v-if="canEdit && detail.editable && version.versionNo !== detail.currentVersionNo"
                link
                size="small"
                type="primary"
                @click.prevent="rollback(version)"
              >
                回退到这一版
              </el-button>
            </summary>
            <pre v-if="versionBodies[version.versionNo] !== undefined" class="body version-body">{{ versionBodies[version.versionNo] }}</pre>
          </details>

          <h4>被谁引用</h4>
          <div v-if="!detail.refs.length" class="muted">还没有 AI 场景或数字员工引用它</div>
          <el-tag v-for="ref in detail.refs" :key="ref.id" size="small" :closable="canManage" class="ref" @close="removeRef(ref.id)">
            {{ REF_TYPE_LABELS[ref.refType] ?? ref.refType }}：{{ ref.refKey }}
          </el-tag>
          <div v-if="canManage" class="ref-form">
            <el-select v-model="refType" size="small" style="width: 110px">
              <el-option v-for="(label, value) in REF_TYPE_LABELS" :key="value" :label="label" :value="value" />
            </el-select>
            <el-select v-model="refKey" size="small" filterable placeholder="选场景或员工" style="width: 260px">
              <el-option v-for="target in refOptions" :key="target.key" :label="`${target.label}（已绑 ${target.skillIds.length} 个技能）`" :value="target.key" />
            </el-select>
            <el-button size="small" type="primary" plain :disabled="!refKey" @click="addRef">添加引用</el-button>
          </div>

          <div class="detail-actions">
            <el-button v-if="canEdit && detail.editable" type="primary" @click="openEdit(detail)">编辑</el-button>
          </div>
        </template>
      </div>
    </el-drawer>

    <el-dialog v-model="editVisible" :title="editing ? `修改技能 ${editing.skillCode}` : '新建技能'" width="860px" destroy-on-close>
      <el-form label-width="110px" :model="form">
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item label="目录名" :error="codeHint">
              <el-input v-model="form.skillCode" :disabled="!!editing" maxlength="64" placeholder="例如 test-case-review" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="名称">
              <el-input v-model="form.name" maxlength="128" placeholder="例如 测试用例评审" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item label="什么时候用">
          <el-input v-model="form.description" type="textarea" :rows="2" maxlength="1024" show-word-limit placeholder="一句话：什么情况下该用这个技能" />
        </el-form-item>
        <el-form-item label="归属">
          <el-radio-group v-model="form.scope" :disabled="!!editing">
            <el-radio value="COMPANY">公开技能（全员可用）</el-radio>
            <el-radio value="PERSONAL">私人技能（只有自己可用）</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="正文">
          <el-input v-model="form.bodyMd" type="textarea" :rows="14" class="mono" placeholder="怎么做：步骤、规则、检查清单、输出格式" />
        </el-form-item>
        <el-form-item v-if="editing" label="修改说明">
          <el-input v-model="form.changeNote" maxlength="500" placeholder="这次改了什么（可不强填）" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="importVisible = true">粘贴 SKILL.md</el-button>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="importVisible" title="粘贴一份 SKILL.md" width="720px" append-to-body>
      <el-input v-model="importText" type="textarea" :rows="14" class="mono" placeholder="---&#10;name: ...&#10;description: ...&#10;---&#10;正文" />
      <template #footer>
        <el-button @click="importVisible = false">取消</el-button>
        <el-button type="primary" @click="applyImport">填到表单里</el-button>
      </template>
    </el-dialog>
  </section>
</template>

<style scoped>
.skill-page { padding: 22px; display: grid; gap: 16px; }
.page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.page-header h2 { margin: 0; font-size: 20px; color: #0f172a; }
.subtitle { margin: 4px 0 0; font-size: 13px; color: #64748b; max-width: 760px; }
.header-actions { display: flex; gap: 8px; flex-shrink: 0; }
.scope-tabs { margin-bottom: -6px; }
.toolbar { display: flex; gap: 10px; align-items: center; }
.pagination-bar { display: flex; justify-content: flex-end; }
.muted { color: #94a3b8; font-size: 12px; }
.code { margin-left: 8px; font-family: ui-monospace, Consolas, monospace; }
.detail h4 { margin: 16px 0 6px; font-size: 14px; color: #0f172a; }
.body { white-space: pre-wrap; font-size: 13px; line-height: 1.7; max-height: 360px; overflow: auto; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px; }
.version { font-size: 12px; margin-bottom: 4px; }
.version-body { margin-top: 6px; max-height: 240px; }
.ref { margin: 0 6px 6px 0; }
.ref-form { display: flex; gap: 8px; margin-top: 8px; }
.detail-actions { margin-top: 16px; display: flex; gap: 8px; }
.mono :deep(textarea) { font-family: ui-monospace, Consolas, monospace; font-size: 12px; }
</style>
