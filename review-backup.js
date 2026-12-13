// The same text can go to an agent or restore the review in a new preview.
// Indent continuation lines so pasted paragraphs and field names stay inside their field.
const staleLabel = ' (source changed, verify first)'
const field = text => text.replace(/\r\n?/g, '\n').replaceAll('\n', '\n  ')

const intro = page => 'Review ' + page + '. Apply the proposed edits and address each comment. Match the original text before editing. Preserve formatting, equations, citations and interactive components. Flag ambiguous or stale targets.'

export function agentText(page, notes) {
  const blocks = notes.map(({ location, original, replacement, comment, stale }, i) => [
    (i + 1) + '. ' + field(location) + (stale ? staleLabel : ''),
    'Original: ' + field(original),
    replacement === '' ? 'Delete this passage.' : replacement != null && 'Replacement: ' + field(replacement),
    comment && 'Comment: ' + field(comment),
  ].filter(Boolean).join('\n'))
  return [intro(page), ...blocks, 'End of review (' + notes.length + ').'].join('\n\n')
}

export function parseReview(page, text) {
  const blocks = text.trim().replace(/\r\n?/g, '\n').split('\n\n')
  if (blocks.shift() !== intro(page)) throw new Error('Paste a review for this page.')
  const invalid = new Error('Paste the complete review, including the last line.')
  const end = blocks.pop()
  if (!blocks.length || end !== 'End of review (' + blocks.length + ').') throw invalid
  const seen = new Set()
  return blocks.map((block, i) => {
    const lines = block.split(/\n(?!  )/).map(line => line.replaceAll('\n  ', '\n'))
    const take = prefix => lines[0]?.startsWith(prefix) ? lines.shift().slice(prefix.length) : null
    const label = take((i + 1) + '. ')
    const location = label?.endsWith(staleLabel) ? label.slice(0, -staleLabel.length) : label
    const original = take('Original: ')
    let replacement = take('Replacement: ')
    if (replacement == null && lines[0] === 'Delete this passage.') {
      lines.shift()
      replacement = ''
    }
    const comment = take('Comment: ') || ''
    if (!location || seen.has(location) || original == null || (replacement == null && !comment) || lines.length) throw invalid
    seen.add(location)
    return { location, original, replacement, comment }
  })
}
