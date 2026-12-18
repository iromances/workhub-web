import type { IntegrationGitlabConfig, IntegrationGitlabSave } from '@/types/integration'

const managedKeys = new Set(['webapiurl', 'sshhost', 'accesstoken', 'productionbranch'])

function normalized(value: string) {
  return value.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '').trim().toLowerCase()
}

export function managedGitlabKey(item: { configGroup: string; configKey: string }) {
  return normalized(item.configGroup) === 'gitlab.global' && managedKeys.has(normalized(item.configKey))
}

export function gitlabForm(config: IntegrationGitlabConfig) {
  return {
    webApiUrl: config.webApiUrl ?? '',
    sshHost: config.sshHost ?? '',
    productionBranch: config.productionBranch,
    accessToken: '',
  }
}

export function gitlabRequest(form: ReturnType<typeof gitlabForm>): IntegrationGitlabSave {
  return {
    webApiUrl: form.webApiUrl.trim().replace(/\/$/, ''),
    sshHost: form.sshHost.trim() || null,
    productionBranch: form.productionBranch.trim(),
    accessToken: form.accessToken.trim() || null,
  }
}

export function needsGitlabToken(saved: IntegrationGitlabConfig, request: IntegrationGitlabSave) {
  return !saved.accessTokenConfigured || !saved.webApiUrl ||
    saved.webApiUrl.replace(/\/$/, '') !== request.webApiUrl
}

export function validateGitlabRequest(saved: IntegrationGitlabConfig, request: IntegrationGitlabSave) {
  if (!request.webApiUrl) return '请填写 GitLab 服务地址'
  if (!request.productionBranch) return '请填写生产默认分支'
  if (!request.accessToken && needsGitlabToken(saved, request)) {
    return saved.accessTokenConfigured ? '更换服务地址时须重新填写访问令牌' : '首次配置须填写访问令牌'
  }
  return ''
}
