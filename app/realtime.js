export async function post(path,body,plain=false) {
  const r=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  if(!r.ok) throw Error((await r.json().catch(()=>null))?.detail || 'APIへの接続に失敗しました')
  return plain?r.text():r.json()
}

export function microphone(mode,onText,onTool,onError,onOpen){
  const pc=new RTCPeerConnection()
  const dc=pc.createDataChannel('oai-events')
  let stream,closed=false,enabled=true
  function close(){
    closed=true
    stream?.getTracks().forEach(t=>t.stop())
    dc.close()
    pc.close()
  }
  dc.onopen=()=>{if(!closed)onOpen()}
  dc.onclose=()=>{if(!closed)onError("音声接続が切れました")}
  dc.onmessage=async ({data})=>{
    if(closed)return
    const event=JSON.parse(data)
    if(event.type==='conversation.item.input_audio_transcription.completed' && event.transcript.trim()) onText(event.transcript)
    if(event.type==='response.function_call_arguments.done'){
      let result
      try{
        result=await onTool(event.name,JSON.parse(event.arguments).query)
      }catch{result={error:'tool failed'}}
      if(dc.readyState==='open') dc.send(JSON.stringify({type:'conversation.item.create',item:{type:'function_call_output',call_id:event.call_id,output:JSON.stringify(result)}}))
    }
    if(event.type==='error'||event.type.endsWith('transcription.failed')||event.response?.status==='failed') onError('Realtime API の応答に失敗しました')
  }
  pc.onconnectionstatechange=()=>{
    if(!closed && pc.connectionState==='failed')onError('音声接続が切れました')
  }
  async function start(){
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:true})
      if(closed)return close()
      const track=stream.getAudioTracks()[0]
      track.enabled=enabled
      pc.addTrack(track,stream)
      const offer=await pc.createOffer()
      await pc.setLocalDescription(offer)
      const sdp=await post('connect',{mode,sdp:offer.sdp},true)
      if(!closed)await pc.setRemoteDescription({type:'answer',sdp})
    }catch(e){
      if(!closed)onError(e.name==='NotAllowedError'?'マイクの使用を許可してください':e.message)
      close()
    }
  }
  start()
  return {close,enable(value){enabled=value;stream?.getTracks().forEach(t=>t.enabled=value)}}
}
