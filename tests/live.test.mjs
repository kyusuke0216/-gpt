import test from 'node:test'
import assert from 'node:assert/strict'
import { liveChannel } from '../app/live.mjs'
import { demoDecision, searchLibrary, topics, sample } from '../app/data.mjs'

test('Only streamed input drives the agent, pause and close stop delivery', () => {
  const rows = [],
    sent = []
  const live = liveChannel({
    channel: { readyState: 'open', send: (x) => sent.push(JSON.parse(x)) },
    onInput: (...x) => rows.push(x),
    onProgress() {},
    onError: assert.fail,
    onWarning: assert.fail,
  })
  const say = (delta, start_ms = 0) =>
    live.receive({ type: 'session.input_transcript.delta', delta, start_ms, end_ms: start_ms + 200 })
  live.open()
  live.receive({ type: 'session.started' })
  say('前')
  say('職')
  live.receive({ type: 'session.output_transcript.delta', delta: '無視' })
  say('仕事', 3000)
  live.pause(true)
  say('中断')
  live.pause(false)
  say('再開')
  live.close()
  say('終了')
  assert.deepEqual(rows, [
    ['前', 1, '前'],
    ['前職', 1, '職'],
    ['仕事', 2, '仕事'],
    ['再開', 3, '再開'],
  ])
  assert.deepEqual(sent, [{ type: 'session.close' }])
})

test('Manual lookup and automatic retrieval use registered cases and built-in tips', () => {
  const cases = [{ title: '物流DX', body: '配送計画の工夫' }]
  assert.deepEqual(searchLibrary(cases, '物流 ｄｘ'), cases)
  assert.deepEqual(searchLibrary(cases, '配送計画を作ります', true), cases)
  assert.ok(searchLibrary(cases, '定着率が向上', true)[0].title.includes('成果'))
  assert.deepEqual(searchLibrary(cases, 'こんにちは', true), [])
})

test('Demo questions alone do not confirm topics', () => {
  const checklist = topics.map(([label]) => ({ label, done: false }))
  const analyze = (addition) => demoDecision({ checklist, context: '', addition, recent: [] })
  assert.deepEqual(analyze('前職ではどんな役割を担当しましたか？').confirmed, [])
  assert.deepEqual(
    analyze(sample.map((x) => x.text).join('\n')).confirmed.map((c) => c.index),
    [0, 1, 2],
  )
})
