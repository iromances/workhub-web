import type { AgentConversationStreamEvent, AgentConversationStreamListener, AgentConversationStreamSession } from '@/api/agent'
import { denied, responseStatus } from './agentProcess'

interface TurnHooks {
  runId: string
  messageId: string
  connect: (listener: AgentConversationStreamListener) => AgentConversationStreamSession
  apply: (event: AgentConversationStreamEvent) => void
  poll: (current: () => boolean) => Promise<void>
  onDone: (through: number, current: () => boolean) => Promise<void>
  onDenied: () => void
  connectionChanged?: (offline: boolean) => void
  reset: () => void
}

/** 每次订阅独立持有连接、降级定时器和代次，避免重发或切换后旧回调清掉新连接。 */
export function watchAgentTurn(hooks: TurnHooks): AgentConversationStreamSession {
  let stream: AgentConversationStreamSession | undefined
  let watchdog: number | undefined
  let reconnect: number | undefined
  let polling: number | undefined
  let reading = false
  let generation = 0
  let failures = 0
  let resetOnce = false
  let closed = false
  let pollEpoch = 0

  function stopPolling() {
    if (polling === undefined) return
    window.clearInterval(polling)
    polling = undefined
    pollEpoch++
  }

  function close() {
    closed = true
    generation++
    stream?.close()
    window.clearTimeout(watchdog)
    window.clearTimeout(reconnect)
    stopPolling()
  }

  function reject() {
    close()
    hooks.onDenied()
  }

  async function poll() {
    if (reading || closed) return
    reading = true
    const epoch = pollEpoch
    const current = () => !closed && pollEpoch === epoch
    try {
      await hooks.poll(current)
    } catch (failure) {
      if (current() && denied(failure)) reject()
      else if (current() && responseStatus(failure) === 400) hooks.reset()
    } finally {
      reading = false
    }
  }

  function startPolling() {
    if (polling !== undefined) return
    polling = window.setInterval(() => void poll(), 3000)
    void poll()
  }

  function open() {
    if (closed) return
    const epoch = ++generation
    const current = () => !closed && epoch === generation
    let version = 0
    let through = 0

    function fail(error?: unknown) {
      if (!current()) return
      if (denied(error)) return reject()
      hooks.connectionChanged?.(true)
      generation++
      stream?.close()
      window.clearTimeout(watchdog)
      if (responseStatus(error) === 400 && !resetOnce) {
        resetOnce = true
        hooks.reset()
      }
      startPolling()
      reconnect = window.setTimeout(open, Math.min(15000, 1000 * 2 ** failures++))
    }

    function alive() {
      window.clearTimeout(watchdog)
      // 旧服务的心跳是 SSE 注释，长时间安静只补查状态，保留原连接。
      watchdog = window.setTimeout(() => {
        if (current()) version === 1 ? startPolling() : fail()
      }, version ? 19000 : 10000)
    }
    alive()
    stream = hooks.connect({
      onEvent(event) {
        if (!current() || event.type === 'error') return
        const payload = event.type === 'step' ? event.step : event
        if (('runId' in payload && payload.runId && payload.runId !== hooks.runId)
          || ('messageId' in payload && payload.messageId !== hooks.messageId)) return fail()
        if (event.type === 'snapshot') {
          version = event.processVersion === 2 ? 2 : 1
          if (version === 2 && !event.runId) return fail()
          hooks.connectionChanged?.(false)
        }
        if (!version || (version === 2 && (!('runId' in payload) || !payload.runId))) return fail()
        if (event.type === 'step' && version !== 2) return
        if (event.type === 'done') through = event.through
        if (event.type !== 'snapshot' || version === 1) failures = 0
        stopPolling()
        alive()
        hooks.apply(event)
      },
      onFailure: fail,
      onDone() {
        if (!current()) return
        window.clearTimeout(watchdog)
        stopPolling()
        void hooks.onDone(through, current).catch(fail)
      },
    })
  }
  open()
  return { close }
}
