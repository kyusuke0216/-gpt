import { demoDecision, searchLibrary } from './data.mjs'

// The local search tool is shared by the agent and the library dialog.
// Only matching documents enter the single structured decision request.
export function interviewAgent({ snapshot, requestDecision, onSearch, onResult, onState }) {
  return interviewAnalysis({
    recent: () =>
      snapshot()
        .history.slice(0, 10)
        .map((x) => x.line),
    onState,
    analyze(input, signal) {
      const { items, cases, seconds } = snapshot()
      const results = searchLibrary(cases, (input.context + input.addition).slice(-220), true).slice(
        0,
        3,
      )
      onSearch(results, seconds)
      const payload = {
        ...input,
        checklist: items.map(({ label, done }) => ({ label, done })),
        references: results.map(({ title, body }) => ({ title, body })),
      }
      return requestDecision ? requestDecision(payload, signal) : demoDecision(payload)
    },
    onResult,
  })
}

// Feed this clock directly from transcript deltas, independently of speech
// boundaries, Live's output stream, React renders and manual tool requests.
export function interviewAnalysis({ analyze, recent, onResult, onState }, clock = globalThis) {
  let context = '',
    addition = '',
    timer,
    pending
  let started = false,
    enabled = true,
    closed = false

  async function tick(refresh = false) {
    if (closed || !enabled || pending || (!addition.trim() && !(refresh && context.trim()))) return
    const controller = new AbortController()
    pending = controller
    const input = addition.trim()
      ? { context, addition, recent: recent() }
      : { context: '', addition: context, recent: recent() }
    context = (context + addition).slice(-6000)
    addition = ''
    onState('分析中…')
    try {
      const result = await analyze(input, controller.signal)
      if (controller.signal.aborted) return
      onResult(result)
      onState('5秒ごとに分析')
    } catch (error) {
      if (!controller.signal.aborted) onState('分析失敗 ' + error.message)
    } finally {
      if (pending === controller) pending = null
    }
  }

  function stop() {
    clock.clearInterval(timer)
    timer = undefined
    pending?.abort()
    pending = null
  }

  function schedule() {
    if (!closed && started && enabled && timer === undefined) {
      timer = clock.setInterval(tick, 5000)
    }
  }

  return {
    tick,
    start() {
      started = true
      schedule()
    },
    append(delta) {
      if (enabled && !closed) addition = (addition + delta).slice(-6000)
    },
    enable(value) {
      if (enabled === value || closed) return
      enabled = value
      if (enabled) schedule()
      else stop()
      onState(enabled ? '5秒ごとに分析' : '停止中')
    },
    close() {
      closed = true
      stop()
      context = ''
      addition = ''
    },
  }
}
