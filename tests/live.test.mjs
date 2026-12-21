import test from 'node:test'
import assert from 'node:assert/strict'
import { liveChannel } from '../app/live.mjs'

function setup(t, options={}) {
  let audio
  const inputs=[], outputs=[], sent=[], warnings=[]
  const saved=globalThis.Audio
  globalThis.Audio=class {
    constructor(){audio=this;this.playCount=0}
    async play(){this.playCount++}
    pause(){this.paused=true}
  }
  const live=liveChannel({
    ...options,
    channel:{readyState:'open',send:data=>sent.push(JSON.parse(data))},
    onInput:(...args)=>inputs.push(args), onOutput:(...args)=>outputs.push(args),
    onError:assert.fail, onWarning:text=>warnings.push(text), onProgress:()=>{},
    onTool:async()=>({line:'詳細な提案'})
  })
  t.after(()=>{live.close();globalThis.Audio=saved})
  const emit=(type,data={})=>live.receive({type:'session.'+type,...data})
  live.open()
  emit('started')
  return {live,emit,inputs,outputs,sent,audio,warnings}
}

test('Input and output stream independently before silence, keeping Japanese fragments',t=>{
  const {emit,inputs,outputs}=setup(t)
  emit('input_transcript.delta',{delta:'見積',start_ms:20,end_ms:200})
  emit('output_transcript.delta',{delta:'予算',start_ms:210,end_ms:300})
  assert.deepEqual(outputs,[['予算',true]])
  emit('input_transcript.delta',{delta:'もり',start_ms:260,end_ms:390})
  emit('output_transcript.delta',{delta:'は？',start_ms:300,end_ms:450})
  emit('input_transcript.delta',{delta:'次',start_ms:2500,end_ms:2800})
  assert.deepEqual(inputs,[['見積',1],['見積もり',1],['次',2]])
  assert.deepEqual(outputs.at(-1),['は？',false])
})

test('No playback by default, pause mutes and close releases the media stream',t=>{
  const {live,audio,sent,emit,outputs}=setup(t)
  live.track({streams:[{}]})
  assert.equal(audio.muted,true)
  assert.equal(audio.playCount,0)
  live.setSound(true)
  assert.equal(audio.muted,false)
  live.pause(true)
  assert.equal(audio.muted,true)
  emit('output_transcript.delta',{delta:'一時停止'})
  assert.equal(outputs.length,0)
  live.pause(false)
  assert.equal(audio.muted,false)
  live.setSound(false)
  assert.equal(audio.muted,true)
  live.close()
  assert.equal(audio.srcObject,null)
  assert.deepEqual(sent,[{type:'session.close'}])
})

test('Only delegated advice returns commentary to the live model',async t=>{
  const {emit,sent}=setup(t)
  emit('input_transcript.delta',{delta:'価格が高い'})
  assert.equal(sent.length,0)
  emit('delegation.created',{delegation:{id:'d',target:'client'}})
  await Promise.resolve()
  assert.deepEqual(sent,[{type:'session.commentary.append',delegation_id:'d',content:'詳細な提案'}])
})

test('Paired mode keeps instant output, holds it during self speech, resumes for the other person',async t=>{
  const {emit,live,outputs,sent,audio}=setup(t,{onSegments(){},onSpeaker(){}})
  live.setSound(true)
  emit('output_transcript.delta',{delta:'即時',start_ms:0,end_ms:100})
  assert.equal(outputs.length,1)
  live.observe(true,performance.now())
  assert.equal(audio.muted,true)
  live.prioritize()
  emit('delegation.created',{delegation:{id:'mine',target:'client'}})
  emit('output_transcript.delta',{delta:'非表示',start_ms:2200,end_ms:2300})
  await Promise.resolve()
  assert.equal(outputs.length,1)
  assert.equal(sent.length,1)
  live.observe(false,performance.now())
  live.prioritize()
  assert.equal(sent.at(-1).type,'session.instructions.append')
  emit('output_transcript.delta',{delta:'回答',start_ms:2500,end_ms:2600})
  assert.equal(audio.muted,false)
  assert.deepEqual(outputs.at(-1),['回答',true])
})
