'use client'
import { useState, useRef, useEffect } from 'react'
import {
  AudioLines,
  BookOpen,
  Plus,
  Pause,
  Play,
  Square,
  Send,
  MessagesSquare,
  Clock3,
  History,
  Sparkles,
  Lightbulb,
  RefreshCw,
  ListChecks,
  Check,
  ChevronRight,
  Search,
  X,
  Trash2,
  Mic,
  FileText,
  Activity,
} from 'lucide-react'
import { microphone, post } from './realtime.mjs'
import { sample, topics, searchLibrary } from './data.mjs'
import { interviewAgent } from './interview.mjs'

const storageKey = 'talkpilot.cases.v1'
const labels = topics.map((t) => t[0])
const stamp = (t) => [Math.floor(t / 60), t % 60].map((n) => String(n).padStart(2, '0')).join(':')
const initial = { name: 'プロダクトマネージャー 一次面接', type: 'demo', labels, seed: true }

export default function Page() {
  const [session, setSession] = useState(initial)
  const [cases, setCases] = useState([])
  const [status, setStatus] = useState({})
  useEffect(() => {
    fetch('/api/status')
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => setStatus({ error: 'API に接続できません' }))
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey))
      if (Array.isArray(saved))
        setCases(saved.filter((d) => typeof d?.title === 'string' && typeof d.body === 'string'))
    } catch {}
  }, [])
  return <Interview key={session.id || 0} {...{ session, cases, setCases, status, setSession }} />
}

function Interview({ session, cases, setCases, status, setSession }) {
  const demo = session.type === 'demo'
  const [rows, setRows] = useState(session.seed ? sample : [])
  const [items, setItems] = useState(() => session.labels.map((label) => ({ label, done: false })))
  const [history, setHistory] = useState([])
  const [found, setFound] = useState([])
  const [query, setQuery] = useState('')
  const [modal, setModal] = useState('')
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')
  const [state, setState] = useState('待機中')
  const [voice, setVoice] = useState(session.type === 'mic' ? '接続中' : 'テキスト入力')
  const [partial, setPartial] = useState('')
  const [phase, setPhase] = useState('active')
  const [seconds, setSeconds] = useState(session.seed ? 112 : 0)
  const [last, setLast] = useState(null)
  const [searched, setSearched] = useState(null)
  const [draft, setDraft] = useState('')
  const agent = useRef(),
    mic = useRef(),
    log = useRef(),
    dialog = useRef()
  const current = useRef({})
  current.current = { items, cases, history, seconds }
  const active = phase === 'active',
    ended = phase === 'ended',
    busy = state === '分析中…'
  const done = items.filter((x) => x.done).length
  const advice = history[0]
  const libraryResults = modal === 'library' ? searchLibrary(cases, query) : []

  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setSeconds((t) => t + 1), 1000)
    return () => clearInterval(id)
  }, [active])
  useEffect(() => {
    const node = log.current
    node.scrollTop = node.scrollHeight
  }, [rows, partial])
  useEffect(() => {
    setFormError('')
    if (modal) dialog.current.showModal()
    else dialog.current.close()
  }, [modal])

  useEffect(() => {
    const runner = interviewAgent({
      snapshot: () => current.current,
      requestDecision: demo
        ? null
        : (payload, signal) => post('interview/analyze', payload, false, signal),
      onSearch(results, time) {
        setFound(results)
        setSearched(time)
      },
      onState: setState,
      onResult({ confirmed, line, reason }) {
        const time = current.current.seconds
        setItems((prev) =>
          prev.map((x, i) => {
            const proof = confirmed.find((c) => c.index === i)
            return proof && !x.manual ? { ...x, done: true, quote: proof.quote } : x
          }),
        )
        setLast({ time, line })
        if (line)
          setHistory((prev) =>
            prev.some((x) => x.line === line) ? prev : [{ line, reason, time }, ...prev],
          )
      },
    })
    agent.current = runner
    runner.start()
    if (session.seed) {
      runner.append(sample.map((x) => x.text).join('\n'))
      runner.tick()
    }
    if (session.type === 'mic') {
      let previous
      const onError = (message) => {
        mic.current?.close()
        setVoice('マイク停止')
        setError(message)
      }
      try {
        mic.current = microphone({
          voiceApi: session.voiceApi,
          onError,
          onWarning: setError,
          onProgress(label, text = '') {
            setVoice(label)
            setPartial(text)
          },
          onInput(text, id, delta) {
            const time = current.current.seconds
            runner.append((previous === id ? '' : '\n') + delta)
            previous = id
            setRows((prev) =>
              prev.some((x) => x.id === id)
                ? prev.map((x) => (x.id === id ? { ...x, text } : x))
                : [...prev, { id, text, time }],
            )
          },
        })
      } catch (e) {
        onError(e.message)
      }
    }
    return () => {
      runner.close()
      mic.current?.close()
    }
  }, [session, demo])

  function pause() {
    agent.current.enable(!active)
    mic.current?.enable(!active)
    setPhase(active ? 'paused' : 'active')
  }
  function end() {
    agent.current.close()
    mic.current?.close()
    setPartial('')
    setPhase('ended')
    setState('終了')
    setModal('')
  }
  function submit(e) {
    e.preventDefault()
    if (!active || !draft.trim()) return
    setRows((prev) => [...prev, { time: seconds, id: 'manual' + prev.length, text: draft.trim() }])
    agent.current.append('\n' + draft.trim() + '\n')
    agent.current.tick()
    setDraft('')
  }
  function saveCases(next) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      setFormError('保存できません。ブラウザの保存設定と空き容量を確認してください。')
      return
    }
    setCases(next)
    setFound((prev) => prev.filter((x) => !x.id || next.includes(x)))
    setQuery('')
    setModal('library')
  }
  function start(e) {
    e.preventDefault()
    const form = new FormData(e.target)
    const list = [
      ...new Set(
        form
          .get('list')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ]
    if (!list.length || list.length > 20 || list.some((x) => x.length > 80))
      return setFormError('確認項目は1〜20件、各80文字以内で入力してください。')
    setSession({
      id: Date.now(),
      type: form.get('type'),
      voiceApi: status.voiceApi,
      name: form.get('name').trim() || '採用面接',
      labels: list,
    })
  }
  function docRow(doc) {
    return (
      <button className="doc" key={doc.id || doc.title} onClick={() => setModal(doc)}>
        <span className={doc.id ? 'case' : 'tip'}>
          {doc.id ? <FileText /> : <Lightbulb />}
          {doc.id ? '登録事例' : '面接ヒント'}
        </span>
        <b>{doc.title}</b>
        <ChevronRight className="arrow" />
      </button>
    )
  }
  const progress = ended ? '面接終了' : active ? voice : '一時停止中'
  const failure = state.startsWith('分析失敗')
  const lastTime = last ? stamp(last.time) : '未分析'
  return (
    <>
      <header>
        <nav>
          <strong>
            <i>
              <AudioLines />
            </i>
            TalkPilot
          </strong>
          <span className="subtitle">面接ナビ</span>
          <button
            className="plain library"
            onClick={() => {
              setQuery('')
              setModal('library')
            }}
          >
            <BookOpen />
            ナレッジ
          </button>
          <button className="primary" onClick={() => setModal('new')}>
            <Plus />
            新しい面接
          </button>
        </nav>
      </header>
      <main>
        <div className="bar">
          <h1>{session.name}</h1>
          {demo && <span className="badge">デモ</span>}
          <div className="controls">
            <span className="timer">
              <em className={active ? 'green' : ''} />
              {stamp(seconds)}
            </span>
            {!ended && (
              <>
                <button onClick={pause}>
                  {active ? <Pause /> : <Play />}
                  {active ? '一時停止' : '再開'}
                </button>
                <button className="red" onClick={() => setModal('end')}>
                  <Square />
                  終了
                </button>
              </>
            )}
          </div>
        </div>
        {(error || failure) && (
          <div role="alert">
            {error || state}
            <button onClick={() => (error ? setError('') : agent.current.tick(true))}>
              {error ? '閉じる' : '再試行'}
            </button>
          </div>
        )}
        <div className="workspace">
          <section className="transcript">
            <div className="heading">
              <h2>
                <MessagesSquare />
                会話履歴
              </h2>
              <small>
                {session.type === 'mic' ? <Mic /> : <Clock3 />}
                {progress}
              </small>
            </div>
            <div className="log" ref={log}>
              {!rows.length && <p>面接の会話がここに表示されます。</p>}
              {rows.map((row) => (
                <article key={row.id}>
                  <time>{stamp(row.time)}</time>
                  <div>{row.text}</div>
                </article>
              ))}
              {partial && <p>{partial}</p>}
            </div>
            {!ended && (
              <form className="composer" onSubmit={submit}>
                <input
                  placeholder="発言を入力…"
                  aria-label="発言を入力"
                  disabled={!active}
                  value={draft}
                  maxLength={5000}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button className="primary" disabled={!active || !draft.trim()} aria-label="送信">
                  <Send />
                </button>
              </form>
            )}
          </section>
          <div className="right">
            <section className="agent">
              <div className="heading">
                <h2>
                  <i>
                    <Sparkles />
                  </i>
                  面接エージェント
                </h2>
                <small aria-live="polite">
                  <Activity />
                  {!active
                    ? progress
                    : busy
                      ? '分析中'
                      : failure
                        ? '分析失敗'
                        : demo
                          ? 'デモ動作中'
                          : state}
                </small>
                <button className="plain" onClick={() => setModal('history')}>
                  <History />
                  助言履歴
                </button>
              </div>
              <div className="advice">
                <svg viewBox="0 0 320 180" preserveAspectRatio="none" aria-hidden>
                  {Array.from({ length: 30 }, (_, i) => (
                    <path
                      key={i}
                      d={`M0 ${150 + i} C130 ${230 - i * 5} 180 ${-72 + i * 8} 340 ${45 + i * 3}`}
                    />
                  ))}
                </svg>
                <div className="caption">
                  <Lightbulb />
                  {last && !last.line && advice ? '前回の提案' : '次に聞く質問'}{' '}
                  <time>{advice && stamp(advice.time)}</time>
                  <button
                    className="plain"
                    disabled={busy || !active || !rows.length}
                    onClick={() => agent.current.tick(true)}
                    aria-label="再分析"
                  >
                    <RefreshCw className={busy ? 'spin' : ''} />
                  </button>
                </div>
                <h3>{advice?.line || '新しい質問の提案を待っています'}</h3>
                <p>{advice?.reason || '会話に沿って、未確認の内容を深掘りする質問を提案します。'}</p>
              </div>
              <div className="foot">
                {busy
                  ? '質問を検討中…'
                  : failure
                    ? '分析失敗'
                    : last
                      ? '最終分析 ' + lastTime + (last.line ? '' : ' ・ 新しい提案なし')
                      : '会話待ち'}
                <span>{demo ? 'ルールベースのデモ' : '新しい発言を5秒ごとに分析'}</span>
              </div>
            </section>
            <div className="tools">
              <section>
                <div className="heading">
                  <h2>
                    <ListChecks />
                    チェックリスト
                  </h2>
                  <b className="count">
                    {done} / {items.length}
                  </b>
                </div>
                <div className="meter">
                  <div style={{ width: (done / items.length) * 100 + '%' }} />
                </div>
                <small>
                  {busy
                    ? '回答を確認中…'
                    : failure
                      ? '確認失敗'
                      : lastTime + ' ・ 残り' + (items.length - done) + '項目'}
                </small>
                <div className="checks">
                  {items.map((item, i) => (
                    <div key={i}>
                      <button
                        disabled={ended}
                        role="checkbox"
                        aria-checked={item.done}
                        onClick={() =>
                          setItems((prev) =>
                            prev.map((x, j) => (i === j ? { ...x, done: !x.done, manual: true } : x)),
                          )
                        }
                      >
                        <span>{item.done && <Check />}</span>
                        {item.label}
                      </button>
                      {(item.quote || item.manual) && (
                        <button
                          className="plain"
                          aria-label={item.label + 'の根拠'}
                          onClick={() => setModal({ item, i })}
                        >
                          <ChevronRight />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
              <section>
                <div className="heading">
                  <h2>
                    <BookOpen />
                    関連ナレッジ
                  </h2>
                  <button
                    className="plain"
                    aria-label="ナレッジを検索"
                    onClick={() => {
                      setQuery('')
                      setModal('library')
                    }}
                  >
                    <Search />
                  </button>
                </div>
                <small>
                  {searched === null
                    ? '会話待ち'
                    : stamp(searched) + ' ・ 自動検索で' + found.length + '件を表示'}
                </small>
                {found.map(docRow)}
                {!found.length && (
                  <p>
                    {searched === null
                      ? '会話に関連する事例やヒントがここに表示されます。'
                      : '関連する資料はありません。'}
                  </p>
                )}
                <button className="plain link" onClick={() => setModal('add')}>
                  <Plus />
                  事例を登録
                </button>
              </section>
            </div>
          </div>
        </div>
      </main>
      <dialog ref={dialog} onCancel={() => setModal('')}>
        <button className="plain close" aria-label="閉じる" onClick={() => setModal('')}>
          <X />
        </button>
        {modal === 'new' && (
          <form onSubmit={start}>
            <h2>新しい面接</h2>
            <label>
              面接名
              <input name="name" maxLength={60} defaultValue="採用面接" />
            </label>
            <label>
              入力方法
              <select name="type" defaultValue={status.ready ? 'mic' : 'demo'}>
                <option value="mic" disabled={!status.ready}>
                  マイクで文字起こし
                </option>
                <option value="text" disabled={!status.ready}>
                  テキスト入力でAI分析
                </option>
                <option value="demo">デモ（手入力・API不要）</option>
              </select>
            </label>
            <p>
              {status.ready
                ? '録音・外部送信の同意を得てから開始してください。AI分析時に会話と関連資料を ' +
                  status.provider +
                  ' に送信します。'
                : status.error || '接続設定を確認中'}
            </p>
            <label>
              確認項目（1行に1つ）
              <textarea name="list" rows="6" defaultValue={labels.join('\n')} />
            </label>
            <p>開始すると現在の会話と助言履歴は消去されます。</p>
            <button className="primary">面接を開始</button>
          </form>
        )}
        {modal === 'end' && (
          <>
            <h2>面接を終了しますか？</h2>
            <p>入力と分析を停止します。会話と助言は次の面接開始または再読み込みまで確認できます。</p>
            <button className="red" onClick={end}>
              面接を終了
            </button>
          </>
        )}
        {modal === 'history' && (
          <>
            <h2>助言履歴</h2>
            {!history.length && <p>まだ提案はありません。</p>}
            {history.map((x) => (
              <article key={x.line}>
                <time>{stamp(x.time)}</time>
                <b>{x.line}</b>
                <p>{x.reason}</p>
              </article>
            ))}
          </>
        )}
        {modal === 'library' && (
          <>
            <h2>ナレッジ検索</h2>
            <input
              aria-label="検索語"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="事例やヒントを検索"
            />
            <button className="plain link" onClick={() => setModal('add')}>
              <Plus />
              事例を登録
            </button>
            {libraryResults.map(docRow)}
            {!libraryResults.length && <p>一致する資料はありません。</p>}
          </>
        )}
        {modal === 'add' && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const form = new FormData(e.target)
              const title = form.get('title').trim(),
                body = form.get('body').trim()
              if (!title || !body) return setFormError('タイトルと内容を入力してください。')
              saveCases([{ id: Date.now(), title, body }, ...cases])
            }}
          >
            <h2>事例を登録</h2>
            <p>
              このブラウザに保存します。AI分析時は関連する資料が最大3件、設定先のAIに送信されます。個人情報や機密情報は除いてください。
            </p>
            <label>
              タイトル
              <input name="title" required maxLength={80} />
            </label>
            <label>
              事例の内容
              <textarea name="body" rows="6" required maxLength={1000} />
            </label>
            <button className="primary">保存</button>
          </form>
        )}
        {modal.title && (
          <>
            <h2>{modal.title}</h2>
            <p>{modal.body}</p>
            <button onClick={() => setModal('library')}>一覧へ</button>
            {modal.id && (
              <button
                className="red"
                onClick={() => {
                  if (confirm('この事例を削除しますか？'))
                    saveCases(cases.filter((x) => x.id !== modal.id))
                }}
              >
                <Trash2 />
                削除
              </button>
            )}
          </>
        )}
        {modal.item && (
          <>
            <h2>{modal.item.label}</h2>
            <p>{modal.item.manual ? '手動で設定中' : '確認した発言'}</p>
            {modal.item.quote && <p>「{modal.item.quote}」</p>}
            {modal.item.manual && !ended && (
              <button
                onClick={() => {
                  setItems((prev) =>
                    prev.map((x, i) => (i === modal.i ? { label: x.label, done: false } : x)),
                  )
                  setModal('')
                  setTimeout(() => agent.current.tick(true), 0)
                }}
              >
                自動判定に戻す
              </button>
            )}
          </>
        )}
        {formError && <p role="alert">{formError}</p>}
      </dialog>
    </>
  )
}
