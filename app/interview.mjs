// Feed this clock directly from transcript deltas, independently of speech
// boundaries, Live's output stream, React renders and manual tool requests.
export function interviewAnalysis({analyze, recent, onResult, onState}, clock=globalThis) {
  let context='', addition='', timer, pending
  let started=false, enabled=true, closed=false

  async function tick() {
    if (closed || !enabled || pending || !addition.trim()) return
    const controller=new AbortController()
    pending=controller
    const input={context, addition, recent:recent()}
    context=(context+addition).slice(-6000)
    addition=''
    onState('分析中…')
    try {
      const result=await analyze(input,controller.signal)
      if (controller.signal.aborted) return
      if (result.line) onResult(result)
      onState('5秒ごとに分析')
    } catch {
      if (!controller.signal.aborted) onState('分析失敗・次の発言で再試行')
    } finally {
      if (pending===controller) pending=null
    }
  }

  function stop() {
    clock.clearInterval(timer)
    timer=undefined
    pending?.abort()
    pending=null
  }

  function schedule() {
    if (!closed && started && enabled && timer===undefined) {
      timer=clock.setInterval(tick,5000)
    }
  }

  return {
    start(){started=true; schedule()},
    append(delta){
      if(enabled && !closed) addition=(addition+delta).slice(-6000)
    },
    enable(value){
      if (enabled===value || closed) return
      enabled=value
      if (enabled) schedule()
      else stop()
      onState(enabled?'5秒ごとに分析':'停止中')
    },
    close(){closed=true;stop();context='';addition=''}
  }
}
