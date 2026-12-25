import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

const form = await loadTsModule(new URL('../src/views/skill/skillForm.ts', import.meta.url))

const markdown = `---
name: test-case-review
description: 要评审一批用例时用：逐条检查用例是否独立、完整、可执行。
---

# 测试用例评审

先看覆盖，再看步骤。
`

test('拆 SKILL.md：文件头和正文分开；没有文件头的整份当正文', () => {
  assert.deepEqual(form.splitSkillMarkdown(markdown), {
    name: 'test-case-review',
    description: '要评审一批用例时用：逐条检查用例是否独立、完整、可执行。',
    bodyMd: '# 测试用例评审\n\n先看覆盖，再看步骤。',
  })
  assert.deepEqual(form.splitSkillMarkdown('# 没有文件头\n\n正文'), { name: '', description: '', bodyMd: '# 没有文件头\n\n正文' })
  assert.equal(form.splitSkillMarkdown(markdown.replace(/\n/g, '\r\n')).bodyMd, '# 测试用例评审\n\n先看覆盖，再看步骤。', 'Windows 换行也认')
})

test('拼 SKILL.md，拆回来内容不变', () => {
  const text = form.toSkillMarkdown('test-case-review', '什么时候用', '正文第一行\n第二行')
  assert.equal(text, '---\nname: test-case-review\ndescription: 什么时候用\n---\n\n正文第一行\n第二行\n')
  const parsed = form.splitSkillMarkdown(text)
  assert.equal(parsed.name, 'test-case-review')
  assert.equal(parsed.bodyMd, '正文第一行\n第二行')
})

test('技能表单校验：目录名、名称、正文、归属', () => {
  const ok = { skillCode: 'test-case-review', name: '测试用例评审', description: '', bodyMd: '正文', scope: 'PERSONAL' }
  assert.equal(form.validateSkillForm(ok, true), null)
  assert.equal(form.validateSkillForm({ ...ok, skillCode: 'Test_Case' }, true), '目录名只能用小写字母、数字和连字符，例如 test-case-review')
  assert.equal(form.validateSkillForm({ ...ok, skillCode: '不改目录名' }, false), null, '修改时目录名不可改，不再校验')
  assert.equal(form.validateSkillForm({ ...ok, name: ' ' }, false), '请填写技能名称')
  assert.equal(form.validateSkillForm({ ...ok, bodyMd: ' ' }, false), '请填写技能正文')
  assert.equal(form.validateSkillForm({ ...ok, scope: 'OTHER' }, false), '请选择归属')
  assert.equal(form.validateSkillForm({ ...ok, skillCode: 'a'.repeat(65) }, false), '目录名最多 64 个字符')
})

test('从粘贴的 SKILL.md 预填表单', () => {
  assert.deepEqual(form.formFromMarkdown(markdown), {
    skillCode: 'test-case-review',
    name: '',
    description: '要评审一批用例时用：逐条检查用例是否独立、完整、可执行。',
    bodyMd: '# 测试用例评审\n\n先看覆盖，再看步骤。',
  })
  assert.equal(form.formFromMarkdown('只是正文').skillCode, '')
})
