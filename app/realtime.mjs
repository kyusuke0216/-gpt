import { liveChannel } from './live.mjs'

export async function post(path, body, plain = false, signal) {
  const r = await fetch('/api/' + path, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw Error((await r.json().catch(() => null))?.detail || 'APIへの接続に失敗しました')
  return plain ? r.text() : r.json()
}

export function microphone({ voiceApi, onInput, onError, onProgress, onWarning }) {
  const pc = new RTCPeerConnection()
  const dc = pc.createDataChannel('oai-events')
  const live =
    voiceApi === 'live' ? liveChannel({ channel: dc, onInput, onProgress, onError, onWarning }) : null
  let stream,
    closed = false,
    enabled = true
  function close() {
    live?.close()
    closed = true
    clearTimeout(watchdog)
    stream?.getTracks().forEach((t) => t.stop())
    dc.close()
    pc.close()
  }
  const partials = new Map()

  let speaking = false,
    watchdog
  function progress(label, timeoutLabel) {
    clearTimeout(watchdog)
    onProgress(label, [...partials.values()].join(' '))
    if (timeoutLabel)
      watchdog = setTimeout(() => {
        if (!closed && enabled) onProgress(timeoutLabel, [...partials.values()].join(' '))
      }, 15000)
  }
  function waiting() {
    progress('発話待ち', '音声未検出・マイクを確認')
  }
  dc.onopen = () => {
    if (!closed) live ? live.open() : waiting()
  }
  dc.onclose = () => {
    if (!closed) onError('音声接続が切れました')
  }
  dc.onmessage = ({ data }) => {
    if (closed || (!enabled && !live)) return
    const event = JSON.parse(data)
    if (live) return live.receive(event)
    const { type, item_id, response } = event
    if (type === 'input_audio_buffer.speech_started') {
      speaking = true
      progress('発話を検出', '発話中・少し間を空けてください')
    }
    if (type === 'input_audio_buffer.speech_stopped' || type === 'input_audio_buffer.committed') {
      speaking = false
      partials.set(item_id, partials.get(item_id) || '')
      progress('文字起こし中…', '文字起こし応答待ち')
    }
    if (type === 'conversation.item.input_audio_transcription.delta') {
      partials.set(item_id, (partials.get(item_id) || '') + (event.delta || ''))
      progress('文字起こし中…', '文字起こし応答待ち')
    }
    if (
      type === 'conversation.item.input_audio_transcription.completed' ||
      type === 'conversation.item.input_audio_transcription.failed'
    ) {
      const text = (event.transcript || partials.get(item_id) || '').trim()
      partials.delete(item_id)
      if (speaking) progress('発話を検出')
      else if (partials.size) progress('文字起こし中…', '文字起こし応答待ち')
      else progress('発話待ち')
      if (type.endsWith('.completed')) {
        if (text) onInput(text, item_id, text)
        else onWarning('音声を認識できませんでした。マイクの入力を確認してください。')
      }
    }
    if (
      type === 'error' ||
      type.endsWith('transcription.failed') ||
      response?.status === 'failed' ||
      response?.status === 'incomplete'
    ) {
      const err = event.error || response?.status_details?.error
      const reason = err?.code || response?.status_details?.reason || type
      const label = type.endsWith('transcription.failed') ? '文字起こし' : 'Realtime'
      onWarning(label + ' エラー（' + reason + '）' + (err?.param || ''))
    }
  }
  pc.onconnectionstatechange = () => {
    if (!closed && pc.connectionState === 'failed') onError('音声接続が切れました')
  }
  async function start() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      })
      if (closed) return close()
      const track = stream.getAudioTracks()[0]
      track.onended = () => {
        if (!closed) onError('マイクの入力が終了しました')
      }
      track.enabled = enabled
      pc.addTrack(track, stream)
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      const sdp = await post('connect', { mode: '面接', voiceApi, sdp: offer.sdp }, true)
      if (!closed) await pc.setRemoteDescription({ type: 'answer', sdp })
    } catch (e) {
      if (!closed) onError(e.name === 'NotAllowedError' ? 'マイクの使用を許可してください' : e.message)
      close()
    }
  }
  start()
  return {
    close,
    enable(value) {
      if (!live && !enabled && value && !closed && dc.readyState === 'open') waiting()
      live?.pause(!value)
      enabled = value
      stream?.getTracks().forEach((t) => (t.enabled = value))
    },
  }
}
