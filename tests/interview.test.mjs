import test from 'node:test'
import assert from 'node:assert/strict'
import { interviewAnalysis } from '../app/interview.mjs'

function setup(t, respond) {
  const requests = [],
    results = [],
    states = []
  let task
  const clock = {
    setInterval(callback, delay) {
      assert.equal(delay, 5000)
      task = callback
      return 1
    },
    clearInterval() {
      task = undefined
    },
  }
  const analysis = interviewAnalysis(
    {
      analyze(input, signal) {
        requests.push({ input, signal })
        return respond()
      },
      recent: () => [' prior '],
      onResult: (r) => results.push(r),
      onState: (s) => states.push(s),
    },
    clock,
  )
  t.after(() => analysis.close())
  analysis.start()
  return { analysis, requests, results, states, tick: () => task?.() }
}

test('Five-second windows consume fragments during one continuous turn and skip silence', async (t) => {
  const { analysis, requests, results, tick } = setup(t, () => ({ line: '', reason: '' }))
  await tick()
  analysis.append('課題は')
  analysis.append('人員不足で')
  await tick()
  analysis.append('まず工程を分けて')
  await tick()
  await tick()
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[1].input, {
    context: '課題は人員不足で',
    addition: 'まず工程を分けて',
    recent: [' prior '],
  })
  assert.equal(results.length, 2)
})

test('A slow analysis cannot overlap the next request or drop new fragments', async (t) => {
  let resolve
  const { analysis, requests, results, tick } = setup(
    t,
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  analysis.append('A')
  const first = tick()
  analysis.append('B')
  await tick()
  assert.equal(requests.length, 1)
  resolve({ line: '質問' })
  await first
  analysis.append('C')
  const second = tick()
  assert.equal(requests[1].input.addition, 'BC')
  analysis.close()
  assert.ok(requests[1].signal.aborted)
  resolve({ line: '古い助言' })
  await second
  assert.deepEqual(results, [{ line: '質問' }])
})

test('Pause or mute cancels pending analysis and resume handles new content', async (t) => {
  const { analysis, requests, results, tick } = setup(t, async () => ({ line: '提案' }))
  analysis.append('送信')
  const first = tick()
  analysis.enable(false)
  await first
  assert.ok(requests[0].signal.aborted)
  assert.equal(results.length, 0)
  analysis.append('除外')
  await tick()
  analysis.enable(true)
  analysis.append('再開')
  await tick()
  assert.equal(requests.length, 2)
  assert.equal(requests[1].input.addition, '再開')
  assert.equal(results.length, 1)
})

test('An error does not cause a retry loop or stop future analysis', async (t) => {
  let fail = true
  const { analysis, results, requests, tick, states } = setup(t, async () => {
    if (fail) throw Error()
    return { line: '質問' }
  })
  analysis.append('発言')
  await tick()
  assert.match(states.at(-1), /失敗/)
  fail = false
  await tick()
  assert.equal(requests.length, 1)
  analysis.append('続き')
  await tick()
  assert.equal(results.length, 1)
})

test('Manual refresh reuses context and does not restart automatic analysis during silence', async (t) => {
  const { analysis, requests, tick } = setup(t, () => ({ line: '', confirmed: [] }))
  analysis.append('前職での担当')
  await tick()
  await analysis.tick(true)
  await tick()
  assert.equal(requests.length, 2)
  assert.equal(requests[1].input.addition, '前職での担当')
})
