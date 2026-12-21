import test from 'node:test'
import assert from 'node:assert/strict'
import {appendReply} from '../app/replies.mjs'

test('Fragments form a single suggestion and preserve the original timestamp',()=>{
  const first=appendReply(undefined,'結果を',false,'10:01:00')
  const whole=appendReply(first,'教えてください。',false,'10:01:01')
  assert.deepEqual(whole,[{id:1,text:'結果を教えてください。',time:'10:01:00'}])
  assert.equal(first[0].text,'結果を')
})

test('New suggestions are prepended without overwriting the previous ones',()=>{
  const previous=appendReply([],'最初',true,'10:01:00')
  const next=appendReply(previous,'次',true,'10:02:00')
  const complete=appendReply(next,'の質問',false,'10:02:01')
  assert.deepEqual(complete.map(r=>r.text),['次の質問','最初'])
  assert.equal(previous.length,1)
})
