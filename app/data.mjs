export const topics = [
  [
    'これまでの職務経験',
    /前職|勤務|経験|働いて/,
    'これまでのご経験を簡単に教えてください。',
    '今回の職務に関連する経験を確認します。',
  ],
  [
    'チームでの役割',
    /担当|リード|役割|責任者/,
    'その中で、ご自身はどの部分を担当しましたか？',
    'チーム全体の仕事と本人の担当を区別します。',
  ],
  [
    '課題と解決への行動',
    /取り組み|実施|導入|見直し|改善し|変更し/,
    'その課題に対して、具体的にどんな行動を取りましたか？',
    '課題の捉え方と実際の行動を確認します。',
  ],
  [
    '成果と検証方法',
    /測定|比較し|検証し|計測/,
    '施策の効果を、どのような指標で検証しましたか？',
    '結果の大きさに加えて、成果の測り方を確認します。',
  ],
  [
    '転職理由・志望動機',
    /志望し|転職理由は|応募し/,
    '今回の応募を決めたきっかけは何ですか？',
    '仕事選びで重視する点を確認します。',
  ],
  [
    '今後のキャリア像',
    /将来は|目指して|挑戦したい/,
    '今後どんな仕事に挑戦したいですか？',
    '職務と本人の希望の接点を探ります。',
  ],
]
export const sample = [
  [0, '本日はよろしくお願いします。まずは、これまでのご経験を簡単にお聞かせください。'],
  [
    18,
    '前職では、法人向けのプロダクト開発に約4年間携わっていました。直近は新規ユーザーの定着率改善に取り組んでいました。',
  ],
  [43, 'そのプロジェクトでは、どのような役割を担当されていましたか？'],
  [
    57,
    'エンジニアとデザイナーを含む6名のチームで、私は課題の特定と施策の優先順位づけを担当していました。',
  ],
  [82, '具体的にはどんな課題があり、どう解決されたのでしょうか？'],
  [
    97,
    '初期設定で離脱する方が多かったので、ユーザーインタビューを実施しました。設定フローを見直した結果、定着率が15％向上しました。',
  ],
].map(([time, text], id) => ({ time, text, id }))

export const tips = [
  [
    '成果を数字で深掘りする',
    '改善率だけでなく、比較期間や母数、測定方法を聞きます。他の要因の影響をどう切り分けたかも確認できます。',
    '定着率 数値 ％ 指標 KPI 向上 検証 改善率',
  ],
  [
    'STAR法で行動を整理する',
    '状況・課題・行動・結果の順に整理し、抜けている要素を一つずつ質問します。',
    '課題 解決 結果 行動 施策',
  ],
  [
    '個人の貢献を見極める',
    'チームで決めたことと、本人が提案して動いたことを具体的に聞き分けます。',
    '役割 担当 チーム リード 貢献',
  ],
  [
    '志望動機を具体化する',
    '他の選択肢と比べて、この仕事のどの点に惹かれたかを尋ねます。',
    '志望 転職 応募 キャリア',
  ],
  [
    '意見の違いをどう扱ったか',
    '対立があった場面で、相手の意見をどのように理解し、合意に至ったのかを尋ねます。',
    '対立 意見 合意 調整',
  ],
  [
    '失敗からの学びを聞く',
    '想定通りに進まなかった経験の後で、具体的に変えた行動を聞きます。',
    '失敗 挫折 学び 反省',
  ],
].map(([title, body, tags]) => ({ title, body, tags }))

const normalize = (s) => s.normalize('NFKC').toLowerCase()
export function searchLibrary(cases, query, automatic = false) {
  const q = normalize(query.trim())
  const terms = q.split(/\s+/)
  const tokens = new Set([...q.matchAll(/(?=([一-龯々ァ-ヶa-z0-9]{2}))/g)].map((m) => m[1]))
  return [...cases, ...tips]
    .map((doc) => {
      const text = normalize([doc.title, doc.body, doc.tags].join(' '))
      if (!automatic) return { doc, score: terms.every((t) => text.includes(t)) ? 1 : 0 }
      const tags = (doc.tags || '').split(' ').filter((t) => t && q.includes(normalize(t)))
      const hits = [...tokens].filter((t) => text.includes(t))
      // Give registered cases a chance to outrank generic tags when several words match.
      const score = tags.length * 3 + hits.length * (doc.id ? 3 : 1)
      return { doc, score }
    })
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.doc)
}

export function demoDecision(input) {
  const answers = (input.context + input.addition)
    .split(/[。\n]/)
    .filter((x) => !/[?？]|ですか$|ますか$|ください$/.test(x))
  const confirmed = []
  for (const [index, item] of input.checklist.entries()) {
    if (item.done) continue
    const topic = topics.find((t) => t[0] === item.label)
    const quote = answers.find((x) => (topic ? topic[1].test(x) : x.includes(item.label)))
    if (quote) confirmed.push({ index, quote })
  }
  const next = input.checklist.find((item, i) => !item.done && !confirmed.some((c) => c.index === i))
  const topic = topics.find((t) => t[0] === next?.label)
  const line = topic?.[2] || (next ? '「' + next.label + '」について具体的に教えてください。' : '')
  return {
    confirmed,
    line: input.recent.includes(line) ? '' : line,
    reason: topic?.[3] || '未確認の項目を確認します。',
  }
}
