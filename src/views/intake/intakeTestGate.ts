import { ElMessage, ElMessageBox } from 'element-plus'
import type { TestGateResult } from '@/types/testRound'
import { fetchTestGate } from '@/api/testRound'
import { decideGate, gateText, waiverReasonError, type TestWaiver } from '@/views/test/roundLogic'

export { decideGate, waiverReasonError, type TestWaiver }

/**
 * 「测试通过」前先问一次测试门禁（REQ-e28a2785）。
 * 门禁接口自己出错时不在这里拦，照常提交，由后端在同一个规则上把关。
 */
export async function requestTestWaiver(intakeId: number): Promise<TestWaiver> {
  let gate: TestGateResult
  try {
    gate = await fetchTestGate(intakeId)
  } catch {
    return { kind: 'ALLOWED' }
  }
  const decision = decideGate(gate)
  if (decision === 'ALLOWED') return { kind: 'ALLOWED' }
  if (decision === 'STOPPED') {
    ElMessage.warning(gateText(gate))
    return { kind: 'STOPPED' }
  }
  try {
    const answer = await ElMessageBox.prompt(gateText(gate), '测试门禁', {
      inputType: 'textarea',
      inputPlaceholder: '为什么带着没关闭的 P0/P1 测试缺陷通过（至少 5 个字，会记在最近一轮测试里）',
      // Element Plus 只认 true / false：返回任何字符串（包括空串）都算不通过，所以合格时要给 true
      inputValidator: (value: string) => waiverReasonError(value || '') || true,
    })
    return { kind: 'WAIVED', reason: answer.value.trim() }
  } catch {
    return { kind: 'STOPPED' }
  }
}
