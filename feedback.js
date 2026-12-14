// Read and replace the feedback file. Addressed notes move to `archived`, where the author can still read them.
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { agentText } from './review-backup.js'

export function readFeedback(file) {
  const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  return { revision: 0, review: [], archived: [], ...data }
}

// A temporary file and one rename keep a reader from seeing half a file.
export function writeFeedback(file, data) {
  const temp = file + '.' + randomUUID()
  writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  renameSync(temp, file)
}

// `numbers` counts from 1, as the review text does. No numbers archives every note.
export function archiveNotes(file, numbers = []) {
  if (!existsSync(file)) throw Error('No feedback file at ' + file)
  const current = readFeedback(file)
  const { review } = current
  if (numbers.some(n => !Number.isInteger(n) || n < 1 || n > review.length)) {
    throw Error('Expected note numbers from 1 to ' + review.length + '.')
  }
  const chosen = new Set(numbers.length ? numbers : review.map((_, i) => i + 1))
  const archivedAt = new Date().toISOString()
  const moved = review.filter((_, i) => chosen.has(i + 1)).map(note => ({ ...note, archivedAt }))
  const kept = review.filter((_, i) => !chosen.has(i + 1))
  if (moved.length) {
    writeFeedback(file, {
      ...current,
      revision: current.revision + 1,
      review: kept,
      text: agentText(current.page, kept),
      archived: [...current.archived, ...moved],
    })
  }
  return { archived: moved.length, left: kept.length }
}
