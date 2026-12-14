// The private review server embeds its last saved revision in the page.
// Keep one request in flight and coalesce typing into the next snapshot.
export function reviewSync(page, initial, status) {
  const key = 'bloggie:pending:' + page
  let revision = initial.revision
  let pending, timer, sending = false, disposed = false
  let retries = 0

  function remember() {
    try {
      if (pending) localStorage.setItem(key, JSON.stringify({ revision, review: pending }))
      else localStorage.removeItem(key)
    } catch { /* Saving to the host also works without device storage. */ }
  }

  function change(review) {
    pending = review
    remember()
    status('Saving…')
    clearTimeout(timer)
    timer = setTimeout(flush, 400)
  }

  async function flush() {
    clearTimeout(timer)
    if (sending || !pending) return
    const review = pending
    sending = true
    status('Saving…')
    try {
      const body = JSON.stringify({ page, revision, review })
      const response = await fetch(initial.endpoint || './feedback', {
        method: 'POST', mode: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body, keepalive: new Blob([body]).size < 60000,
        signal: AbortSignal.timeout(12000),
      })
      if (response.status === 409) {
        status('Conflict', 'The saved notes changed in another tab or by your agent. Reload; unsaved notes come back in Notes.')
        return
      }
      if (!response.ok) throw new Error('Review save failed')
      const next = Number(await response.text())
      if (!Number.isSafeInteger(next) || next < revision) throw new Error('Invalid revision')
      revision = next
      retries = 0
      if (pending === review) pending = null
      remember()
      if (!pending) status('Saved')
    } catch {
      status('Unsaved', 'Could not save. Retrying automatically. You can copy a backup in Notes.')
      if (!disposed) timer = setTimeout(flush, Math.min(30000, 2000 * 2 ** retries++))
      return
    } finally { sending = false }
    if (pending) flush()
  }

  let recovery
  let notes = initial.review
  // A draft saved before the agent archived its notes must not bring them back.
  const noteKey = note => JSON.stringify([note.location, note.original, note.replacement, note.comment])
  const archived = new Set((initial.archived || []).map(noteKey))
  status(initial.revision ? 'Saved' : 'Autosave on')
  try {
    const draft = JSON.parse(localStorage.getItem(key))
    if (draft && Array.isArray(draft.review)) {
      draft.review = draft.review.filter(note => !archived.has(noteKey(note)))
      if (draft.revision === revision) {
        notes = draft.review
        change(notes)
      } else if (JSON.stringify(draft.review) === JSON.stringify(notes)) remember()
      else {
        // Offer the older draft for manual merging, without replacing the newer host version.
        recovery = draft.review
        status('Conflict', 'A newer review exists. Check your unsaved draft in Notes before editing.')
      }
    }
  } catch { /* The host copy is authoritative when device storage is unavailable. */ }
  window.addEventListener('online', flush)
  return {
    notes, recovery, change, flush,
    dispose() {
      disposed = true
      clearTimeout(timer)
      window.removeEventListener('online', flush)
    },
  }
}
