import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_K8S_PROFILE,
  clusterFormError,
  isK8sLabel,
  isWorkloadName,
  parseWorkloads,
  sharedEnvironments,
  targetFormError,
  targetKeyPreview,
} from '../src/views/system/mcpKubernetes.ts'
import {
  initialTestTargetId,
  testTargetLabel,
  testTargetPlaceholder,
  testTargetSummary,
} from '../src/views/intake/testDeploymentTarget.ts'

/**
 * REQ-78c9b901：WorkHub 适配测试环境 K8s。
 * 提测面板在 K8s 与旧环境目标并存时不默认选中；MCP 的 K8s 目标表单先把明显的问题说清楚。
 */

const binding = (overrides) => ({
  id: 'b1', businessLineCode: 'BL000005', systemName: 'ol-gateway', environmentCode: 'TEST',
  jobName: 'ol-gateway', deployTarget: 'test-ol', serverAddress: '10.10.116.142', publicBranch: 'master', ...overrides,
})

test('提测目标：只有一个时直接选中，K8s 与旧环境并存时留给用户选择', () => {
  assert.equal(initialTestTargetId([]), '')
  assert.equal(initialTestTargetId([binding({ id: 'only' })]), 'only')
  assert.equal(initialTestTargetId([binding({ id: 'vm' }), binding({ id: 'k8s', platform: 'K8S' })]), '')
})

test('提测目标的占位提示：并存时点明选平台，只有 K8s 目标时只说选系统', () => {
  const vm = binding({ id: 'vm' })
  const k8s = binding({ id: 'k8s', platform: 'K8S' })
  assert.equal(testTargetPlaceholder([]), '')
  assert.equal(testTargetPlaceholder([vm]), '')
  assert.equal(testTargetPlaceholder([vm, k8s]), '该环境有 2 个测试目标，请选择发布到 K8s 还是旧环境')
  assert.equal(testTargetPlaceholder([k8s, binding({ id: 'k8s-2', platform: 'K8S', systemName: 'ol-order' })]),
    '该环境有 2 个测试目标，请选择要发布到 K8s 的系统')
  assert.equal(testTargetPlaceholder([vm, binding({ id: 'vm-2', systemName: 'ol-order' })]),
    '该环境有 2 个测试目标，请选择发布目标')
})

test('提测目标名称区分平台：K8s 写命名空间，旧环境写主机；平台字段为空即旧环境', () => {
  const vm = binding({})
  assert.equal(testTargetLabel(vm), 'ol-gateway · TEST · 10.10.116.142')
  assert.equal(testTargetSummary(vm), 'ol-gateway / 10.10.116.142')
  const k8s = binding({ platform: 'K8S', serverAddress: '', jobName: 'ol-gateway-k8s' })
  assert.equal(testTargetLabel(k8s), 'ol-gateway · TEST · K8s test-ol')
  assert.equal(testTargetSummary(k8s), 'ol-gateway / K8s 命名空间 test-ol（TEST）')
  assert.equal(testTargetLabel(binding({ platform: 'k8s' })), 'ol-gateway · TEST · K8s test-ol', '平台值不分大小写')
  assert.equal(testTargetLabel(binding({ platform: null })), 'ol-gateway · TEST · 10.10.116.142')
})

test('工作负载输入：多行、逗号、空格都能分隔，去空白去重并保持顺序', () => {
  assert.deepEqual(parseWorkloads('ol-gateway\nol-order-api, ol-gateway\n  ol-risk '), ['ol-gateway', 'ol-order-api', 'ol-risk'])
  assert.deepEqual(parseWorkloads(''), [])
  assert.deepEqual(parseWorkloads(' ，、\n'), [])
  assert.equal(isWorkloadName('ol-gateway'), true)
  assert.equal(isWorkloadName('ol.gateway-api'), true)
  assert.equal(isWorkloadName('OL-Gateway'), false)
  assert.equal(isWorkloadName('-ol'), false)
  assert.equal(isWorkloadName('ol gateway'), false)
  assert.equal(isWorkloadName('ol-gateway?x=1'), false)
  assert.equal(isWorkloadName(`a${'b'.repeat(253)}`), false)
})

test('命名空间按 K8s 标签规则校验', () => {
  for (const value of ['test-ol', 'sit-ol', 'a', 'dev-ol']) assert.equal(isK8sLabel(value), true, value)
  for (const value of ['', 'Test_OL', '-test', 'test-', 'test ol', 'a'.repeat(64)]) assert.equal(isK8sLabel(value), false, value)
})

test('集群表单：地址必须是 HTTPS 基础地址，新建必须给令牌，修改时令牌可留空', () => {
  const ok = { name: '测试集群', apiBaseUrl: 'https://rancher.example.com:30443/k8s/clusters/c-1', token: 't', caCertPem: '', editing: false }
  assert.equal(clusterFormError(ok), '')
  assert.match(clusterFormError({ ...ok, name: ' ' }), /集群名称/)
  assert.match(clusterFormError({ ...ok, apiBaseUrl: '' }), /K8s API 地址/)
  assert.match(clusterFormError({ ...ok, apiBaseUrl: 'http://rancher.example.com' }), /HTTPS/)
  assert.match(clusterFormError({ ...ok, apiBaseUrl: 'https://user:pass@rancher.example.com' }), /用户信息/)
  assert.match(clusterFormError({ ...ok, apiBaseUrl: 'https://rancher.example.com?token=abc' }), /查询串/)
  assert.match(clusterFormError({ ...ok, token: '' }), /只读访问令牌/)
  assert.equal(clusterFormError({ ...ok, token: '', editing: true }), '', '修改时留空表示沿用')
  assert.match(clusterFormError({ ...ok, token: 't\r\nX: 1' }), /换行/)
  assert.match(clusterFormError({ ...ok, caCertPem: 'not-a-cert' }), /PEM/)
  assert.equal(clusterFormError({ ...ok, caCertPem: '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----' }), '')
})

test('目标表单：集群、业务线、环境、命名空间逐项必填，至少一个工作负载', () => {
  const ok = { clusterId: 7, businessLineCodes: ['BL000005'], environmentCode: 'TEST', namespace: 'test-ol', workloadsText: 'ol-gateway' }
  assert.equal(targetFormError(ok), '')
  assert.match(targetFormError({ ...ok, clusterId: null }), /集群/)
  assert.match(targetFormError({ ...ok, businessLineCodes: [] }), /业务线/)
  assert.match(targetFormError({ ...ok, environmentCode: '' }), /环境/)
  assert.match(targetFormError({ ...ok, namespace: 'Test_OL' }), /命名空间/)
  assert.match(targetFormError({ ...ok, workloadsText: ' ' }), /至少登记一个工作负载/)
  assert.match(targetFormError({ ...ok, workloadsText: 'ol-gateway\nOL-ORDER' }), /不符合 K8s 命名规则：OL-ORDER/)
})

test('环境取所选业务线共同支持的；没登记支持环境的业务线不构成限制', () => {
  assert.deepEqual(
    sharedEnvironments([
      { supportedEnvironments: ['TEST', 'DEV', 'SIT', 'PROD'] },
      { supportedEnvironments: ['SIT', 'PROD'] },
    ]),
    ['SIT', 'PROD'],
  )
  assert.deepEqual(sharedEnvironments([{ supportedEnvironments: ['TEST'] }, { supportedEnvironments: [] }]), ['TEST'])
  assert.deepEqual(sharedEnvironments([{ supportedEnvironments: null }, { supportedEnvironments: ['SIT'] }]), ['SIT'])
})

test('自动生成的目标 key 提示与服务端规则一致', () => {
  assert.equal(targetKeyPreview('BL000005', 'TEST', 'test-ol'), 'bl000005-test-k8s-test-ol')
  assert.equal(targetKeyPreview('BL000008', 'sit', ' sit-ol '), 'bl000008-sit-k8s-sit-ol')
  assert.equal(DEFAULT_K8S_PROFILE.key, 'diagnostic')
})
