import { speakerTimeline } from './speakers.mjs'
// Live sends timed transcript fragments, not Realtime's final turn events.
export function liveChannel({channel, onInput, onOutput, onProgress, onError, onWarning, onTool, onSegments, onSpeaker, analysis}) {
  const audio = new Audio()
  audio.muted = true
  let closed = false, started = false, paused = false, sound = false
  const timeline = onSegments ? speakerTimeline(onSegments) : null
  let origin, selfSpeaking=false, suppressOutput=false, speakerTimer, role=null
  let current = '', inputId = 0, inputEnd, outputEnd
  let inputTimer, outputTimer, startupTimer

  function send(command) {
    if (!closed && started && channel.readyState === 'open') {
      channel.send(JSON.stringify(command))
    }
  }

  function resetSpeaker(){
    clearTimeout(speakerTimer)
    role=null
    selfSpeaking=false
    onSpeaker?.(null)
  }

  function playback() {
    audio.muted = !sound || paused || selfSpeaking || suppressOutput
    if (!audio.muted && audio.srcObject) {
      audio.play().catch(() => {
        if (!closed && !audio.muted) onWarning('音声を再生できません。音声出力をオフにしてから再度オンにしてください。')
      })
    }
  }

  function finishInput() {
    clearTimeout(inputTimer)
    current = ''
    if (!closed) onProgress('発話待ち', '')
  }

  async function delegate(id) {
    if (selfSpeaking) return
    const advice = await onTool('advice', current || '直近の会話について詳しく助言してください')
    if (closed || paused || selfSpeaking) return
    send({type:'session.commentary.append', delegation_id:id,
          content:advice?.line?.slice(0,200) || '詳細な助言を取得できませんでした。'})
  }

  function receive(event) {
    if (closed) return
    switch (event.type) {
      case 'session.started':
        clearTimeout(startupTimer)
        origin = performance.now()
        started = true
        analysis?.start()
        onProgress('発話待ち', '')
        return
      case 'session.closed':
        onError('GPT-Live セッションが終了しました。新規セッションから再接続してください。')
        return
      case 'error':
        onWarning('GPT-Live エラー（' + (event.error?.code || 'unknown') + '）')
        return
    }
    if (paused || !started) return
    if (event.type === 'session.input_transcript.delta' && event.delta) {
      if (event.start_ms - inputEnd > 1000) current = ''
      analysis?.append((!current && inputId ? '\n' : '') + event.delta)
      if (!current) inputId++
      current += event.delta
      inputEnd = event.end_ms
      if(timeline)timeline.append(inputId,event.delta,event.start_ms,event.end_ms)
      else onInput(current, inputId)
      onProgress('発話を検出', '')
      clearTimeout(inputTimer)
      inputTimer = setTimeout(finishInput, 1400)
    } else if (event.type === 'session.output_transcript.delta' && event.delta) {
      const fresh = outputEnd === undefined || event.start_ms - outputEnd > 1200
      outputEnd = event.end_ms
      if(fresh){
        suppressOutput=selfSpeaking
        if(timeline)playback()
      }
      if(!selfSpeaking&&!suppressOutput)onOutput(event.delta, fresh)
      clearTimeout(outputTimer)
      outputTimer = setTimeout(() => { outputEnd = undefined }, 1800)
    } else if (event.type === 'session.delegation.created' && event.delegation?.target === 'client') {
      delegate(event.delegation.id).catch(() => {
        if (!closed) onWarning('詳細な助言の取得に失敗しました。')
      })
    }
  }

  return {
    receive,
    observe(me,at) {
      if(!timeline||!started||paused||closed)return
      timeline.observe(me,at-origin)
      clearTimeout(speakerTimer)
      if(me!==role){
        role=me
        selfSpeaking=me===true
        if(selfSpeaking)suppressOutput=true
        if(me===false){suppressOutput=false;outputEnd=undefined}
        playback()
        onSpeaker(me)
        if(me!==null)send({type:'session.thinking.append',delegation_id:null,
          content:me?'現在は本人が発言中です。新たな提案は控えてください。':'現在は相手が発言中です。有益な提案がある場合だけ、未回答の質問への回答候補を優先してください。'})
      }
      if(me!==null)speakerTimer=setTimeout(resetSpeaker,2200)
    },
    prioritize(){
      if(!selfSpeaking)send({type:'session.instructions.append',delegation_id:null,
        content:'直前の相手の質問が未回答で本人が話していない場合だけ、短い回答候補を優先してください。分からない事実は補わないでください。'})
    },
    open() {
      if (!started) startupTimer = setTimeout(() => {
        if (!closed && !started) onError('GPT-Live の開始応答がありません。接続を確認してください。')
      }, 15000)
    },
    track(event) {
      audio.srcObject = event.streams[0] || new MediaStream([event.track])
      playback()
    },
    setSound(value) {
      sound = value
      playback()
    },
    pause(value) {
      paused = value
      if (paused) {
        resetSpeaker()
        finishInput()
        outputEnd = undefined
      }
      playback()
    },
    close() {
      if (closed) return
      send({type:'session.close'})
      closed = true
      analysis?.close()
      clearTimeout(speakerTimer)
      clearTimeout(startupTimer)
      clearTimeout(inputTimer)
      clearTimeout(outputTimer)
      audio.pause()
      audio.srcObject = null
    }
  }
}
