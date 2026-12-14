import { reviewSync } from './review-sync.js'
import { agentText, parseReview } from './review-backup.js'

// A review is a set of proposed text replacements and comments, keyed to the original article.
// Keep the original DOM intact so equations, citations and live figures still work in Read mode.
const prose = 'h1,h2,h3,h4,h5,h6,p,li,figcaption,blockquote,dt,dd'
const objects = '[id^="eq-"],.katex-display,figure,[id^="fig-"],astro-island,.viz,table,pre,img,video,canvas,svg,[data-review-target]'

function textOf(el) {
  const copy = el.cloneNode(true)
  copy.querySelectorAll('.heading-anchor,.citation-preview,script,style,[data-review-ui],ul,ol').forEach(node => node.remove())
  // KaTeX renders each formula twice, for accessibility and for display. Keep its original TeX once.
  for (const math of copy.querySelectorAll('.katex')) {
    const tex = math.querySelector('annotation')?.textContent
    if (tex) math.replaceWith('$' + tex + '$')
  }
  if (el.matches('pre')) return copy.textContent.trim()
  for (const cell of copy.querySelectorAll('th,td')) cell.append(' | ')
  return copy.textContent.trim().replace(/\s+/g, ' ')
}

function targets(root) {
  const items = []
  let section = 'Introduction'
  for (const el of root.querySelectorAll(prose + ',' + objects)) {
    if (el.closest('nav,[data-review-ui],.role-key,.byline,button,template,[data-review-ignore]')) continue
    // Treat a figure as a single target, even while its component replaces the controls inside it.
    const parentObject = el.parentElement.closest(objects)
    if (parentObject && root.contains(parentObject)) continue
    if (el.matches('svg,img') && el.closest(prose) && textOf(el.closest(prose))) continue
    if (el.matches('li,blockquote') && el.querySelector(':scope > p')) continue
    const editable = el.matches(prose) && !el.closest('[data-bibliography],[data-review-target]')
    const equation = el.matches('.katex-display,[id^="eq-"]')
    const kind = el.matches('h1,h2,h3,h4,h5,h6') ? 'Heading' : el.matches('table') ? 'Table'
      : equation ? 'Equation' : el.matches('pre') ? 'Code' : el.matches('li') ? 'List item'
      : el.matches(prose) ? 'Paragraph' : 'Figure'
    if (el.matches('h2,h3')) section = textOf(el)
    const source = el.closest('[data-src-file]')
    const at = el.dataset.src || el.querySelector('[data-src]')?.dataset.src
    const file = source?.dataset.srcFile || el.querySelector('[data-src-file]')?.dataset.srcFile
    const anchor = el.id || el.closest('[id]')?.id
    const label = el.dataset.reviewTarget || el.getAttribute('aria-label') || el.getAttribute('alt') || el.querySelector('figcaption')?.textContent.trim()
    const original = kind === 'Figure' ? label || el.querySelector('img')?.alt || anchor || textOf(el).slice(0, 180) : textOf(el)
    if (!original && editable) continue
    const position = file && at ? file + ':' + at : 'block ' + (items.length + 1)
    const location = [section, kind, anchor && '#' + anchor, position].filter(Boolean).join(' · ')
    items.push({ el, editable, kind, original, location, section, tabIndex: el.getAttribute('tabindex') })
  }
  return items
}

// For direct integration, import jottie/style.css and pass an article element and a stable page name.
export function mountReview(root, { page = root.dataset.shareUrl || location.pathname, onSubmit, initial } = {}) {
  const bar = document.createElement('aside')
  bar.dataset.reviewUi = ''
  bar.className = 'br-bar'
  bar.setAttribute('aria-label', 'Jottie review')
  bar.innerHTML = `
    <div class="br-tools">
      <div class="br-modes" role="group" aria-label="Review mode">
        <button data-mode="read">Read</button>
        <button data-mode="edit">Edit</button>
      </div>
      <span class="br-sync" role="status" hidden></span>
      <div class="br-lists">
        <button class="br-notes" aria-expanded="false">Notes <span>0</span></button>
        <button class="br-archived" aria-expanded="false" hidden>Archived <span>0</span></button>
      </div>
    </div>
    <div class="br-warning" role="alert"></div>
    <div class="br-guide" role="status"></div>
    <div class="br-list" hidden>
      <div class="br-actions"><strong>For your agent</strong><button class="br-copy br-primary">Copy review</button></div>
      <p class="br-storage"></p>
      <textarea aria-label="Review to paste into chat" rows="5" readonly hidden></textarea>
      <details class="br-restore">
        <summary>Restore from a copy</summary>
        <textarea aria-label="Paste a copied review" placeholder="Paste the entire review here" rows="3"></textarea>
        <button>Restore review</button>
      </details>
      <div class="br-links"></div>
    </div>
    <div class="br-list br-archive" hidden></div>`
  if (root === document.body) root.prepend(bar)
  else root.before(bar)
  const find = selector => bar.querySelector(selector)
  const guide = find('.br-guide'), panel = find('.br-list'), output = find('textarea')
  const notesButton = find('.br-notes'), copy = find('.br-copy')
  const archivedButton = find('.br-archived'), archivePanel = find('.br-archive')
  if (onSubmit) copy.textContent = 'Send review'
  const key = 'bloggie:review:' + page
  const notes = new Map()
  const sync = initial && reviewSync(page, initial, (label, warning) => {
    const indicator = find('.br-sync')
    indicator.hidden = false
    indicator.textContent = label
    indicator.classList.toggle('br-error', !!warning)
    find('.br-warning').textContent = warning || ''
  })
  // Notes the agent addressed. They stay readable, but no longer mark the article.
  const archived = (sync && initial.archived) || []
  archivedButton.hidden = !archived.length
  archivedButton.querySelector('span').textContent = archived.length
  let persistent = false
  let mode = 'read', active = null, items
  const instructions = {
    read: '',
    edit: 'Tap a passage to edit or comment.',
  }

  // A sandboxed attachment may deny both storage and clipboard access.
  if (sync) {
    for (const note of sync.notes) notes.set(note.location, note)
    // Keep recovery tools below the notes when the host already has a copy.
    panel.prepend(find('.br-links'))
    find('.br-actions strong').textContent = 'Backup'
    copy.classList.remove('br-primary')
    if (sync.recovery) {
      find('.br-restore textarea').value = agentText(page, sync.recovery)
      find('.br-restore').open = true
    }
  } else {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '[]')
      for (const note of saved) notes.set(note.location, note)
      // Reading can succeed even when a private tab or a quota prevents writes.
      localStorage.setItem(key + ':probe', '1')
      localStorage.removeItem(key + ':probe')
      persistent = true
    } catch { /* Keep recovered notes available for copying. */ }
  }

  function matching(note) {
    return items.find(item => item.location === note.location && item.original === note.original)
  }

  function hint() {
    if (sync) return !active && !notes.size ? instructions[mode] : ''
    if (!persistent && (active || notes.size)) return 'Temporary preview. Copy all notes before switching apps.'
    return instructions[mode] || (!persistent ? 'Temporary preview. Restore a copy in Notes.' : '')
  }

  function status() {
    notesButton.querySelector('span').textContent = notes.size
    if (panel.hidden && archivePanel.hidden && guide.textContent !== hint()) guide.textContent = hint()
    copy.disabled = !notes.size
    output.hidden = true
    const storage = persistent ? 'Changes save in this browser as you type.' : 'Temporary preview. Switching apps can erase all notes.'
    const message = find('.br-storage')
    message.hidden = !!sync && notes.size > 0
    message.textContent = sync ? 'Tap a passage to start a note.' : storage + (onSubmit ? '' : ' Copy and paste into chat.')
    if (active) {
      active.backup.hidden = !!sync || persistent || !!onSubmit
      active.backup.disabled = !notes.size
      active.done.classList.toggle('br-primary', active.backup.hidden)
    }
  }

  function refresh() {
    status()
    const links = find('.br-links')
    links.replaceChildren()
    for (const note of notes.values()) {
      const item = matching(note)
      const row = document.createElement('button')
      row.className = 'br-link'
      const label = document.createElement('small')
      label.textContent = item ? item.section + ' · ' + item.kind : 'Source changed · Check original'
      row.append(label, noteText(note))
      row.onclick = () => {
        if (item) open(item)
        else {
          output.value = agentText(page, [{ ...note, stale: true }])
          output.hidden = false
          output.scrollIntoView({ block: 'nearest' })
        }
      }
      links.append(row)
      if (!item) {
        const remove = document.createElement('button')
        remove.textContent = 'Remove outdated note'
        remove.onclick = () => { notes.delete(note.location); persist() }
        links.append(remove)
      }
    }
  }

  function persist() {
    if (sync) {
      sync.change([...notes.values()])
      if (!active) sync.flush()
    } else if (persistent) {
      try {
        if (notes.size) localStorage.setItem(key, JSON.stringify([...notes.values()]))
        else localStorage.removeItem(key)
      } catch { persistent = false }
    }
    // Typing should not rebuild the entire list or move focus out of the editor.
    if (active) status()
    else refresh()
  }

  const restore = find('.br-restore')
  restore.querySelector('button').onclick = () => {
    const input = restore.querySelector('textarea')
    let incoming
    try { incoming = parseReview(page, input.value) }
    catch (error) { guide.textContent = error.message; return }
    let added = 0, conflicts = 0
    for (const note of incoming) {
      const current = notes.get(note.location)
      if (current) {
        if (['original', 'replacement', 'comment'].some(key => current[key] !== note[key])) conflicts++
        continue
      }
      notes.set(note.location, note)
      const item = matching(note)
      if (item) mark(item)
      added++
    }
    persist()
    guide.textContent = 'Restored ' + added + (conflicts ? '. Conflicts kept the current version (' + conflicts + ').' : '.')
    if (!conflicts) {
      input.value = ''
      restore.open = false
    }
    panel.scrollTop = 0
  }

  function togglePanel(show) {
    panel.hidden = !show
    notesButton.setAttribute('aria-expanded', String(show))
    archivePanel.hidden = true
    archivedButton.setAttribute('aria-expanded', 'false')
    guide.textContent = show ? '' : hint()
    if (show) panel.scrollTop = 0
    output.hidden = true
  }

  function setMode(next) {
    finish()
    mode = next
    root.dataset.reviewMode = mode
    for (const { el, tabIndex } of items) {
      if (tabIndex != null) continue
      if (mode === 'read') el.removeAttribute('tabindex')
      else el.tabIndex = 0
    }
    for (const button of bar.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
    togglePanel(false)
  }

  // Place the annotation beside the block, never inside a table or a component's own rendering.
  function beside(item, node) {
    const el = item.el
    const host = el.closest('pre,table,figure,astro-island') || (el.matches('img,svg,video,canvas') && el.closest('p,a')) || el
    if (host.matches('li')) host.append(node)
    else host.after(node)
  }

  function noteText(note) {
    return [
      note.replacement != null && (note.replacement ? 'Edit · ' + note.replacement : 'Delete passage'),
      note.comment && 'Comment · ' + note.comment,
    ].filter(Boolean).join('\n')
  }

  function mark(item) {
    item.badge?.remove()
    const note = notes.get(item.location)
    item.el.removeAttribute('data-reviewed')
    if (!note || note.original !== item.original) return
    const badge = document.createElement('button')
    badge.dataset.reviewUi = ''
    badge.className = 'br-badge'
    badge.textContent = noteText(note)
    badge.onclick = () => open(item)
    item.el.dataset.reviewed = ''
    item.badge = badge
    beside(item, badge)
  }

  // Keep the draft in the same map used by Notes. Cancel restores the pre-edit snapshot.
  function capture() {
    if (!active) return
    const { item, edit, comment } = active
    const { location, original } = item
    const replacement = edit.hidden || edit.value.trim() === original ? null : edit.value.trim()
    const message = comment.value.trim()
    const previous = notes.get(location)
    if (replacement == null && !message) {
      if (!previous) return
      notes.delete(location)
    } else {
      if (previous?.replacement === replacement && previous.comment === message) return
      notes.set(location, { location, original, replacement, comment: message })
    }
    persist()
  }

  function finish(action = 'save') {
    if (!active) return
    const { item, form, saved } = active
    if (action === 'cancel' || action === 'remove') {
      if (action === 'cancel' && saved) notes.set(item.location, saved)
      else notes.delete(item.location)
      persist()
    } else capture()
    sync?.flush()
    active = null
    form.remove()
    item.el.removeAttribute('data-reviewing')
    mark(item)
    refresh()
  }

  function open(item) {
    if (active?.item === item) return
    finish()
    togglePanel(false)
    const saved = notes.get(item.location)
    if (saved && saved.original !== item.original) {
      guide.textContent = 'Open Notes and remove the outdated note before editing this block.'
      return
    }
    item.badge?.remove()
    item.el.dataset.reviewing = ''
    const form = document.createElement('div')
    form.dataset.reviewUi = ''
    form.className = 'br-editor'
    form.innerHTML = `
      <div class="br-actions"><strong></strong><button data-action="cancel">Cancel</button></div>
      <textarea aria-label="Proposed text" placeholder="Leave empty to delete this passage" rows="3"></textarea>
      <textarea aria-label="Comment for agent" placeholder="What should the agent change?" rows="2"></textarea>
      <div class="br-actions">
        <button data-action="remove">Remove</button>
        <button data-action="save">Done</button>
        <button data-action="backup" class="br-primary">Done &amp; copy all</button>
      </div>`
    const [edit, comment] = form.querySelectorAll('textarea')
    edit.hidden = !item.editable
    edit.value = saved?.replacement ?? item.original
    comment.value = saved?.comment ?? ''
    form.querySelector('strong').textContent = item.editable ? 'Suggested text' : item.kind + ' comment'
    if (item.editable) comment.placeholder = 'Add a comment or just edit the text above'
    form.querySelector('[data-action="remove"]').hidden = !saved
    form.onclick = event => {
      const action = event.target.dataset.action
      if (action) {
        finish(action)
        if (action === 'backup' && notes.size) copyReview()
      }
    }
    const size = () => {
      for (const field of [edit, comment]) {
        if (field.hidden) continue
        field.style.height = 'auto'
        field.style.height = Math.min(220, field.scrollHeight + 3) + 'px'
      }
    }
    form.oninput = () => { size(); capture() }
    form.addEventListener('focusout', event => {
      capture()
      if (!form.contains(event.relatedTarget)) sync?.flush()
    })
    const done = form.querySelector('[data-action="save"]')
    const backup = form.querySelector('[data-action="backup"]')
    active = { item, form, edit, comment, saved, done, backup }
    status()
    beside(item, form)
    size()
    const field = saved?.replacement != null ? edit : comment
    field.focus({ preventScroll: true })
    form.scrollIntoView({ block: 'center' })
  }

  function scan() {
    items = targets(root)
    for (const item of items) {
      item.el.dataset.reviewBlock = item.kind
      if (mode !== 'read' && item.tabIndex == null) item.el.tabIndex = 0
      mark(item)
    }
    refresh()
  }

  function select(event) {
    if (mode === 'read' || !root.contains(event.target) || event.target.closest('[data-review-ui]')) return
    const el = event.target.closest('[data-review-block]')
    const item = items.find(i => i.el === el)
    if (!item) return
    event.preventDefault()
    event.stopPropagation()
    open(item)
  }

  root.addEventListener('click', select, true)
  for (const button of bar.querySelectorAll('[data-mode]')) button.onclick = () => setMode(button.dataset.mode)
  notesButton.onclick = () => { finish(); togglePanel(panel.hidden) }

  function showArchive() {
    const intro = document.createElement('p')
    intro.className = 'br-storage'
    intro.textContent = 'Notes your agent addressed, newest first.'
    archivePanel.replaceChildren(intro)
    for (const note of [...archived].reverse()) {
      const row = document.createElement('div')
      row.className = 'br-link'
      const label = document.createElement('small')
      const date = note.archivedAt && new Date(note.archivedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
      label.textContent = [...note.location.split(' · ').slice(0, 2), date].filter(Boolean).join(' · ')
      const original = document.createElement('span')
      original.className = 'br-original'
      original.textContent = 'Original · ' + (note.original.length > 160 ? note.original.slice(0, 160) + '…' : note.original)
      row.append(label, original, noteText(note))
      archivePanel.append(row)
    }
  }
  archivedButton.onclick = () => {
    finish()
    const show = archivePanel.hidden
    togglePanel(false)
    if (!show) return
    showArchive()
    archivePanel.hidden = false
    archivedButton.setAttribute('aria-expanded', 'true')
    guide.textContent = ''
    archivePanel.scrollTop = 0
  }
  async function copyReview() {
    const review = [...notes.values()].map(note => ({ ...note, stale: !matching(note) }))
    output.value = agentText(page, review)
    if (onSubmit) {
      copy.disabled = true
      try {
        await onSubmit({ page, review, text: output.value })
        guide.textContent = 'Review sent.'
      } catch {
        output.hidden = false
        guide.textContent = 'Could not send. Copy the review below.'
      } finally { copy.disabled = false }
      return
    }
    const copied = () => { guide.textContent = 'Copied all notes. Paste into chat or keep this copy to restore.' }
    // Embedded pages may only permit a copy during the original tap.
    const selectReview = () => {
      togglePanel(true)
      output.hidden = false
      output.scrollIntoView({ block: 'nearest' })
      output.focus({ preventScroll: true })
      output.select()
      output.setSelectionRange(0, output.value.length)
    }
    const clipboard = document.featurePolicy?.allowsFeature('clipboard-write') !== false && navigator.clipboard
    const wasHidden = panel.hidden
    if (!persistent || !clipboard) {
      selectReview()
      try {
        if (document.execCommand('copy')) {
          if (wasHidden) togglePanel(false)
          output.hidden = true
          copied()
          return
        }
      } catch { /* Try the clipboard API while the tap is still active. */ }
    }
    if (clipboard) {
      try {
        await clipboard.writeText(output.value)
        if (wasHidden) togglePanel(false)
        output.hidden = true
        copied()
        return
      } catch { /* Leave the selection ready for manual copy. */ }
    }
    selectReview()
    guide.textContent = 'Press and hold the selected review, then tap Copy.'
  }
  copy.onclick = copyReview
  function keyboard(event) {
    if (event.isComposing) return
    if (event.key === 'Enter' && event.target.matches?.('[data-review-block]')) { select(event); return }
    if (event.key === 'Escape') {
      if (active) finish()
      else setMode('read')
    }
    if (active && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) finish()
  }
  document.addEventListener('keydown', keyboard)
  function saveBeforeLeaving() {
    capture()
    sync?.flush()
  }
  document.addEventListener('visibilitychange', saveBeforeLeaving)
  window.addEventListener('pagehide', saveBeforeLeaving)
  scan()
  setMode(sync ? 'edit' : 'read')

  // The dev server replaces changed blocks after live:render. Reattach only exact matches.
  let rescan
  function detach() {
    finish()
    for (const item of items) {
      item.badge?.remove()
      if (item.tabIndex == null) item.el.removeAttribute('tabindex')
      item.el.removeAttribute('data-reviewed')
      item.el.removeAttribute('data-review-block')
    }
    clearTimeout(rescan)
  }
  function liveRender() {
    detach()
    rescan = setTimeout(scan)
  }
  document.addEventListener('live:render', liveRender)
  return () => {
    detach()
    root.removeEventListener('click', select, true)
    document.removeEventListener('keydown', keyboard)
    document.removeEventListener('visibilitychange', saveBeforeLeaving)
    window.removeEventListener('pagehide', saveBeforeLeaving)
    sync?.dispose()
    document.removeEventListener('live:render', liveRender)
    root.removeAttribute('data-review-mode')
    bar.remove()
  }
}
