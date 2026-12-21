// Newest first. Only the current item changes while its fragments arrive.
export function appendReply(replies = [], delta, fresh, time) {
  const [latest, ...earlier] = replies
  if (!latest || fresh) return [{id: replies.length + 1, time, text: delta}, ...replies]
  return [{...latest, text: latest.text + delta}, ...earlier]
}
