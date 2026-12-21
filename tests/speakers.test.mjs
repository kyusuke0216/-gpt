import assert from 'node:assert/strict'
import test from 'node:test'
import {identify,isQuestion,mergeTurn,speakerTimeline} from '../app/speakers.mjs'

test('Requires both a good match and a margin over the other profile',()=>{
  const profiles=[[1,0,0],[0,1,0]]
  assert.equal(identify(profiles[0],profiles),true)
  assert.equal(identify(profiles[1],profiles),false)
  assert.equal(identify([0.7,0.71,0],profiles),null)
  assert.equal(identify([0.1,0.2,0.975],profiles),null)
  assert.equal(identify(null,profiles),null)
})

test('Late recognition updates provisional text and splits a speaker change without a pause',()=>{
  let messages=[]
  const tracker=speakerTimeline((id,parts)=>{messages=mergeTurn(messages,id,parts,'10:00')})
  tracker.append(1,'こんにちは',100,450)
  assert.equal(messages[0].me,null)
  tracker.observe(true,300)
  assert.equal(messages[0].me,true)
  tracker.append(1,'いつ',1100,1200)
  tracker.observe(false,1200)
  tracker.append(1,'ですか？',1300,1600)
  assert.deepEqual(messages.map(m=>[m.text,m.me]),[['こんにちは',true],['いつですか？',false]])
  messages[1]={...messages[1],me:null,corrected:true}
  tracker.append(1,'具体的には',1600,1700)
  assert.equal(messages[1].me,null)
  assert.equal(messages[1].text,'いつですか？具体的には')
})

test('Do not assign voices to a distant fragment',()=>{
  let result
  const tracker=speakerTimeline((id,parts)=>{result=parts})
  tracker.observe(true,500)
  tracker.append(1,'ええ',3500,3700)
  assert.equal(result[0].me,null)
})

test('Japanese questions and requests are recognized without punctuation',()=>{
  for(const s of ['いくら？','導入できますか。','ご経験を教えてください'])assert.ok(isQuestion(s))
  assert.equal(isQuestion('確認します。'),false)
})
