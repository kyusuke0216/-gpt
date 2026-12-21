import test from 'node:test'
import assert from 'node:assert/strict'
import { microphone } from '../app/realtime.js'

function setup(t) {
  const channel = {readyState:'open', close(){}, send(){}}
  const text=[], warnings=[], calls=[], progress=[]
  const nav=Object.getOwnPropertyDescriptor(globalThis,'navigator')
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{
    mediaDevices:{getUserMedia:()=>new Promise(()=>{})}
  }})
  const original=globalThis.RTCPeerConnection
  globalThis.RTCPeerConnection=class {
    createDataChannel(){return channel}
    close(){}
  }
  const mic=microphone('営業', s=>text.push(s), (...args)=>calls.push(args), assert.fail,
    (...args)=>progress.push(args), w=>warnings.push(w))
  t.after(()=>{
    mic.close()
    globalThis.RTCPeerConnection=original
    if(nav)Object.defineProperty(globalThis,'navigator',nav)
    else delete globalThis.navigator
  })
  channel.onopen()
  const emit=(type,fields={})=>channel.onmessage({data:JSON.stringify({type,...fields})})
  return {emit,text,warnings,calls,progress}
}

const transcript='conversation.item.input_audio_transcription.'
test('Speech detection, partial text and completed transcript',t=>{
  const {emit,text,progress}=setup(t)
  emit('input_audio_buffer.speech_started')
  assert.equal(progress.at(-1)[0],'発話を検出')
  emit('input_audio_buffer.speech_stopped',{item_id:'a'})
  emit(transcript+'delta',{item_id:'a',delta:'営業'})
  emit(transcript+'delta',{item_id:'a',delta:'です'})
  assert.equal(progress.at(-1)[1],'営業です')
  emit(transcript+'completed',{item_id:'a',transcript:'営業です。'})
  assert.deepEqual(text,['営業です。'])
  assert.deepEqual(progress.at(-1),['発話待ち',''])
})

test('Transcription failure does not discard subsequent turns',t=>{
  const {emit,text,warnings}=setup(t)
  emit(transcript+'failed',{item_id:'a',error:{code:'invalid_model'}})
  assert.match(warnings[0],/invalid_model/)
  emit(transcript+'completed',{item_id:'b',transcript:'再開'})
  assert.deepEqual(text,['再開'])
})

test('Handle final tool output once even when argument event arrives first',t=>{
  const {emit,calls}=setup(t)
  const call={type:'function_call',name:'advice',call_id:'1',arguments:'{"query":"質問"}'}
  emit('response.function_call_arguments.done',{...call,type:'response.function_call_arguments.done'})
  emit('response.done',{response:{status:'completed',output:[call]}})
  emit('response.done',{response:{status:'completed',output:[{...call,call_id:'2'}]}})
  assert.deepEqual(calls,[['advice','質問'],['advice','質問']])
})
