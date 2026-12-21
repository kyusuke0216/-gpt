import { interviewAnalysis } from './interview.mjs'
import { monitor } from './speakers.mjs'
import { liveChannel } from './live.mjs'

export async function post(path,body,plain=false,signal) {
  const r=await fetch('/api/'+path,{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  if(!r.ok) throw Error((await r.json().catch(()=>null))?.detail || 'APIへの接続に失敗しました')
  return plain?r.text():r.json()
}

export function microphone(mode,onText,onTool,onError,onProgress,onWarning,options={}){
  const pc=new RTCPeerConnection()
  const dc=pc.createDataChannel('oai-events')
  const voiceApi=options.voiceApi||'realtime'
  const analysis=voiceApi==='live'&&mode==='面接' ? interviewAnalysis({
    ...options.analysis,
    analyze:(input,signal)=>post('interview/analyze',input,false,signal)
  }) : null
  const live=voiceApi==='live'?liveChannel({
    analysis,
    onSegments:options.onSegments, onSpeaker:options.onSpeaker,
    channel:dc, onInput:options.onInput, onOutput:options.onOutput,
    onProgress, onError, onWarning, onTool
  }):null
  if(live) pc.ontrack=event=>{if(!closed)live.track(event)}
  let matcher,stream,closed=false,enabled=true
  function close(){
    matcher?.close()
    live?.close()
    closed=true
    clearTimeout(watchdog)
    stream?.getTracks().forEach(t=>t.stop())
    dc.close()
    pc.close()
  }
  const partials=new Map()
  const calls=new Set()
  let speaking=false,watchdog
  function progress(label,timeoutLabel){
    clearTimeout(watchdog)
    onProgress(label,[...partials.values()].join(' '))
    if(timeoutLabel) watchdog=setTimeout(()=>{
      if(!closed&&enabled)onProgress(timeoutLabel,[...partials.values()].join(' '))
    },15000)
  }
  function waiting(){
    progress('発話待ち','音声未検出・マイクを確認')
  }
  dc.onopen=()=>{if(!closed)live?live.open():waiting()}
  dc.onclose=()=>{if(!closed)onError("音声接続が切れました")}
  async function invoke(call){
    if(!call.call_id||calls.has(call.call_id))return
    calls.add(call.call_id)
    let result
    try{
      const {query}=JSON.parse(call.arguments)
      if(!['advice','search'].includes(call.name)||typeof query!=='string')throw Error()
      result=await onTool(call.name,query)
    }catch{
      result={error:'tool failed'}
      if(!closed)onWarning('Realtime のツール呼び出しを処理できませんでした')
    }
    if(!closed&&dc.readyState==='open')dc.send(JSON.stringify({type:'conversation.item.create',item:{type:'function_call_output',call_id:call.call_id,output:JSON.stringify(result)}}))
  }
  dc.onmessage=({data})=>{
    if(closed)return
    const event=JSON.parse(data)
    if(live)return live.receive(event)
    const {type,item_id,response}=event
    if(type==='input_audio_buffer.speech_started'){
      speaking=true
      progress('発話を検出','発話中・少し間を空けてください')
    }
    if(type==='input_audio_buffer.speech_stopped'||type==='input_audio_buffer.committed'){
      speaking=false
      partials.set(item_id,partials.get(item_id)||'')
      progress('文字起こし中…','文字起こし応答待ち')
    }
    if(type==='conversation.item.input_audio_transcription.delta'){
      partials.set(item_id,(partials.get(item_id)||'')+(event.delta||''))
      progress('文字起こし中…','文字起こし応答待ち')
    }
    if(type==='conversation.item.input_audio_transcription.completed'||type==='conversation.item.input_audio_transcription.failed'){
      const text=(event.transcript||partials.get(item_id)||'').trim()
      partials.delete(item_id)
      if(speaking)progress('発話を検出')
      else if(partials.size)progress('文字起こし中…','文字起こし応答待ち')
      else progress('発話待ち')
      if(type.endsWith('.completed')){
        if(text)onText(text)
        else onWarning('音声を認識できませんでした。マイクの入力を確認してください。')
      }
    }
    if(type==='response.function_call_arguments.done')invoke(event)
    if(type==='response.done'&&response?.status==='completed'){
      const tools=response.output?.filter(item=>item.type==='function_call')||[]
      tools.forEach(invoke)
      if(!tools.length)onWarning('助言ツールが呼ばれませんでした。「アドバイスを更新」で再試行できます。')
    }
    if(type==='error'||type.endsWith('transcription.failed')||response?.status==='failed'||response?.status==='incomplete'){
      const err=event.error||response?.status_details?.error
      const reason=err?.code||response?.status_details?.reason||type
      const label=type.endsWith('transcription.failed')?'文字起こし':'Realtime'
      onWarning(label+' エラー（'+reason+'）'+(err?.param||''))
    }
  }
  pc.onconnectionstatechange=()=>{
    if(!closed && pc.connectionState==='failed')onError('音声接続が切れました')
  }
  async function start(){
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})
      if(closed)return close()
      const track=stream.getAudioTracks()[0]
      track.onended=()=>{if(!closed)onError("マイクの入力が終了しました")}
      track.enabled=enabled
      pc.addTrack(track,stream)
      if(live&&options.profiles){
        matcher=monitor(stream,options.profiles,live.observe,onWarning)
        matcher.enable(enabled)
      }
      const offer=await pc.createOffer()
      await pc.setLocalDescription(offer)
      const sdp=await post('connect',{mode,voiceApi,sdp:offer.sdp},true)
      if(!closed)await pc.setRemoteDescription({type:'answer',sdp})
    }catch(e){
      if(!closed)onError(e.name==='NotAllowedError'?'マイクの使用を許可してください':e.message)
      close()
    }
  }
  start()
  return {
    close,
    setSound(value){live?.setSound(value)},
    prioritize(){live?.prioritize()},
    enable(value,paused=false){
      if(!live&&!enabled&&value&&!closed&&dc.readyState==='open')waiting()
      analysis?.enable(value&&!paused)
      live?.pause(paused)
      matcher?.enable(value)
      enabled=value
      stream?.getTracks().forEach(t=>t.enabled=value)
    }
  }
}
