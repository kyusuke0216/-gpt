// A periodic suggestion can arrive between two fragments of one Live reply.
export function appendReply(replies = [], delta, fresh, time) {
  const current=fresh ? -1 : replies.findIndex(item=>!item.periodic)
  if (current<0) return [{id: replies.length + 1, time, text: delta}, ...replies]
  return replies.map((item,i)=>i===current ? {...item,text:item.text+delta} : item)
}

function normalize(text){
  return text.normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase()
}

export function appendAnalysis(replies=[], {line,reason}, time, manualLine=''){
  const text=line.trim()
  const key=normalize(text)
  if (!key || normalize(manualLine)===key || replies.some(r=>normalize(r.text)===key)) return replies
  return [{id:replies.length+1, time, periodic:true, text, reason}, ...replies]
}
