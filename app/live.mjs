// Group continuous transcript fragments for display. Only the navigation
// endpoint produces advice, even if the transport emits output events.
export function liveChannel({ channel, onInput, onProgress, onError, onWarning }) {
  let started = false,
    closed = false,
    paused = false,
    text = '',
    id = 0,
    end
  let startup, silence
  function finish() {
    clearTimeout(silence)
    text = ''
    onProgress('発話待ち')
  }
  return {
    open() {
      if (!started) startup = setTimeout(() => onError('GPT-Live の開始応答がありません'), 15000)
    },
    receive(event) {
      if (closed) return
      if (event.type === 'session.started') {
        clearTimeout(startup)
        started = true
        finish()
      }
      if (event.type === 'session.closed') return onError('GPT-Live の接続が終了しました')
      if (event.type === 'error')
        return onWarning('GPT-Live エラー（' + (event.error?.code || 'unknown') + '）')
      if (!started || paused || event.type !== 'session.input_transcript.delta' || !event.delta) return
      if (event.start_ms - end > 1000) text = ''
      if (!text) id++
      text += event.delta
      end = event.end_ms
      onInput(text, id, event.delta)
      onProgress('文字起こし中')
      clearTimeout(silence)
      silence = setTimeout(finish, 1400)
    },
    pause(value) {
      paused = value
      if (paused) finish()
    },
    close() {
      if (!closed && started && channel.readyState === 'open')
        channel.send(JSON.stringify({ type: 'session.close' }))
      closed = true
      clearTimeout(startup)
      clearTimeout(silence)
    },
  }
}
