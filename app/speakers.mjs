// WeSpeaker returns unit vectors. Only the browser holds the two references.
export function similarity(a,b){
  return a.reduce((sum,x,i)=>sum+x*b[i],0)
}

export function identify(vector, profiles){
  if (!vector) return null
  const mine=similarity(vector,profiles[0]), other=similarity(vector,profiles[1])
  if (Math.max(mine,other)<0.38 || Math.abs(mine-other)<0.13) return null
  return mine>other
}

export function isQuestion(text){
  return /[?？]|(?:ですか|ますか|でしょうか|ませんか|教えてください|教えて下さい|聞かせてください|どう思います|いかがです|伺えますか)[。！\s]*$/.test(text)
}

async function vectorFor(blocks, signal){
  const response=await fetch('/api/speaker',{
    method:'POST', headers:{'Content-Type':'application/octet-stream'},
    body:new Blob(blocks), signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])
  })
  const data=await response.json()
  if (!response.ok) throw Error(data.detail||'話者の照合に失敗しました')
  return data.vector
}

async function listen(stream, signal, push){
  const context=new AudioContext({sampleRate:16000})
  let node
  function close(){
    if (node) {node.port.onmessage=null;node.disconnect()}
    context.close().catch(()=>{})
  }
  if (signal.aborted) return close()
  signal.addEventListener('abort',close,{once:true})
  try {
    await context.resume()
    await context.audioWorklet.addModule('/voice-pcm.js')
    if (signal.aborted) return
    node=new AudioWorkletNode(context,'voice-pcm',{channelCount:1,channelCountMode:'explicit'})
    node.port.onmessage=e=>push(e.data)
    context.createMediaStreamSource(stream).connect(node)
    node.connect(context.destination) // processor outputs silence
  } catch (err) {
    if (!signal.aborted) close()
    throw err
  }
}

export async function enroll(signal,onProgress){
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})
  const release=()=>stream.getTracks().forEach(t=>t.stop())
  const capture=new AbortController()
  const timeout=AbortSignal.timeout(12000)
  try {
    signal.throwIfAborted()
    const blocks=await new Promise((resolve,reject)=>{
      const chunks=[]
      const cancel=()=>reject(Error('録音できませんでした。マイクを確認してください。'))
      AbortSignal.any([signal,timeout]).addEventListener('abort',cancel,{once:true})
      listen(stream,capture.signal,block=>{
        chunks.push(block)
        onProgress(chunks.length/40)
        if (chunks.length===40) resolve(chunks)
      }).catch(reject)
    })
    capture.abort()
    release()
    const vector=await vectorFor(blocks,signal)
    if (!vector) throw Error('声を十分に検出できませんでした。近くで話して再登録してください。')
    return vector
  } finally {
    capture.abort()
    release()
  }
}

// Independent of WebRTC. Back pressure drops windows instead of queueing audio.
export function monitor(stream,profiles,observe,warn){
  const abort=new AbortController()
  let frames=[],busy=false,tick=0,quiet=0,enabled=true,generation=0,failed=false
  const report=()=>{
    if(abort.signal.aborted||failed)return
    failed=true
    observe(null,performance.now())
    warn('話者の照合に失敗しました。GPT-Live は継続します。')
  }
  async function frame(block){
    if (!enabled||abort.signal.aborted) return
    let sum=0
    for(const x of block) sum+=x*x
    quiet=sum/block.length<10000 ? quiet+1 : 0
    if(quiet>=5){
      if(quiet===5){
        generation++
        frames=[]
        observe(null,performance.now())
      }
      return
    }
    frames.push(block)
    if(frames.length>14)frames.shift()
    if(++tick%4||busy||frames.length<8)return
    const version=generation
    const center=performance.now()-frames.length*50
    busy=true
    try {
      const vector=await vectorFor(frames,abort.signal)
      if(version!==generation||abort.signal.aborted)return
      failed=false
      observe(identify(vector,profiles),center)
    } catch {
      if(version===generation)report()
    } finally {busy=false}
  }
  listen(stream,abort.signal,frame).catch(report)
  return {
    enable(value){
      enabled=value
      if(!value){frames=[];generation++;quiet=0;observe(null,performance.now())}
    },
    close(){generation++;frames=[];abort.abort()}
  }
}

// Use the nearest audio window on the Live session timeline. Revisit recent
// fragments as matching results arrive, without blocking the first render.
export function speakerTimeline(update){
  let windows=[], turns=[]
  function render(turn){
    const parts=[]
    for(const chunk of turn.chunks){
      let distance=800, me=null
      if(chunk.frozen)me=chunk.role
      else for(const sample of windows){
        const gap=Math.abs(chunk.at-sample.at)
        if(gap<distance){me=sample.me;distance=gap}
      }
      chunk.role=me
      const previous=parts.at(-1)
      if(previous && previous.me===me)previous.text+=chunk.text
      else parts.push({me,text:chunk.text,index:chunk.index})
    }
    const json=JSON.stringify(parts)
    if(json!==turn.last){turn.last=json;update(turn.id,parts)}
  }
  return {
    observe(me,at){
      windows.push({me,at})
      for(const turn of turns)render(turn)
      // Retain the current turn even if transcript delivery lags recognition.
      turns=turns.filter(turn=>turn===turns.at(-1)||turn.chunks.at(-1).at>at-3000)
      // Freeze historical assignments before discarding old observation windows.
      for(const turn of turns){
        for(const chunk of turn.chunks){
          if(chunk.at<at-10000)chunk.frozen=true
        }
      }
      windows=windows.filter(w=>w.at>=at-12000)
    },
    append(id,text,start,end){
      let turn=turns.at(-1)
      if(turn?.id!==id){turn={id,chunks:[]};turns.push(turn)}
      turn.chunks.push({text,at:(start+end)/2,index:turn.chunks.length})
      render(turn)
    }
  }
}

export function mergeTurn(messages,id,parts,time){
  const first=messages.findIndex(m=>m.inputId===id)
  const prior=messages.filter(m=>m.inputId===id)
  const replacements=parts.map(({text,index,me})=>{
    const old=prior.find(m=>m.segment===index)
    return {inputId:id,segment:index,text,time:old?.time||prior[0]?.time||time,
      me:old?.corrected?old.me:me,corrected:!!old?.corrected}
  })
  if(first===-1)return [...messages,...replacements]
  return [...messages.slice(0,first),...replacements,...messages.slice(first+prior.length)]
}
