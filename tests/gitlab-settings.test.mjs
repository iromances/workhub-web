import assert from 'node:assert/strict'
import test from 'node:test'
import { gitlabForm, gitlabRequest, managedGitlabKey, needsGitlabToken, validateGitlabRequest } from '../src/views/system/gitlabSettings.ts'

const saved = {
  webApiUrl: 'https://git.example/team',
  sshHost: null,
  productionBranch: 'master',
  accessTokenConfigured: true,
  revisionRule: '每次核验',
}

test('只读键覆盖大小写和空白变体，保留业务线与交付配置', () => {
  for (const configKey of ['webApiUrl', 'sshHost', 'accessToken', 'productionBranch', 'ACCESSTOKEN']) {
    assert.ok(managedGitlabKey({ configGroup: ' GITLAB.Global ', configKey }))
    assert.equal(managedGitlabKey({ configGroup: 'gitlab.BL000000', configKey }), false)
  }
  assert.equal(managedGitlabKey({ configGroup: 'gitlab.global', configKey: 'other' }), false)
  assert.equal(managedGitlabKey({ configGroup: 'agent.gitlab', configKey: 'policy' }), false)
})

test('表单从响应仅提取管理字段，留空保留现有令牌，禁止提交只读策略', () => {
  const form = gitlabForm({ ...saved, accessToken: 'must-not-render' })
  assert.equal(form.accessToken, '')
  form.webApiUrl += '/'
  form.productionBranch = ' release/v2 '
  const request = gitlabRequest(form)
  assert.deepEqual(request, { webApiUrl: saved.webApiUrl, sshHost: null, accessToken: null, productionBranch: 'release/v2' })
  assert.equal(needsGitlabToken(saved, request), false)
  assert.equal(validateGitlabRequest(saved, request), '')
  assert.match(validateGitlabRequest(saved, { ...request, productionBranch: '' }), /生产默认分支/)
})

test('首次保存、改主机、改路径或协议都必须填写新令牌', () => {
  const form = gitlabForm(saved)
  assert.match(validateGitlabRequest({ ...saved, accessTokenConfigured: false }, gitlabRequest(form)), /首次/)
  for (const webApiUrl of ['https://other.example/team', 'https://git.example', 'http://git.example/team']) {
    const request = gitlabRequest({ ...form, webApiUrl, accessToken: '  ' })
    assert.equal(needsGitlabToken(saved, request), true)
    assert.match(validateGitlabRequest(saved, request), /更换服务地址/)
    assert.equal(validateGitlabRequest(saved, { ...request, accessToken: 'test-value' }), '')
  }
})
