// Exercise the packed release in a clean project with the npm registry offline.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

test('pack, install offline, and save feedback with the installed command', { timeout: 60000 }, async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'jottie-install-'))
  const env = {
    ...process.env,
    XDG_STATE_HOME: cwd,
    npm_config_cache: join(cwd, 'cache'),
    npm_config_offline: 'true',
    npm_config_audit: 'false',
    npm_config_fund: 'false',
  }
  const run = (args, dir = cwd) => {
    const cli = process.env.npm_execpath
    return execFileSync(cli ? process.execPath : 'npm', cli ? [cli, ...args] : args, { cwd: dir, env, encoding: 'utf8' }).trim()
  }
  t.after(() => rmSync(cwd, { recursive: true, force: true }))

  const packed = JSON.parse(run(['pack', '--ignore-scripts', '--json', '--pack-destination', cwd], root))
  const [archive] = Object.values(packed)
  assert.equal(archive.name, '@bhoov/jottie')
  assert.deepEqual(archive.files.map(f => f.path).sort(), [...pkg.files, 'LICENSE', 'README.md', 'package.json'].sort())

  writeFileSync(join(cwd, 'package.json'), '{"name":"example-site","private":true}')
  run(['install', '--ignore-scripts', '--save-dev', './' + archive.filename])
  assert.equal(run(['exec', '--', 'jottie', '--version']), pkg.version)
  assert.match(run(['exec', '--', 'jottie', '--help']), /Usage\s+jottie /)
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict'
    import { mountReview } from '@bhoov/jottie'
    import { serveReview } from '@bhoov/jottie/server'
    assert.equal(typeof mountReview, 'function')
    assert.equal(typeof serveReview, 'function')
    assert.match(import.meta.resolve('@bhoov/jottie/style.css'), /review[.]css$/)
  `], { cwd, env })

  const file = join(cwd, 'example.html')
  const original = '<!doctype html><html><head></head><body><p>First draft.</p></body></html>'
  writeFileSync(file, original)
  const cli = join(cwd, 'node_modules', '@bhoov', 'jottie', 'cli.js')
  const child = spawn(process.execPath, [cli, file], { cwd, env, stdio: ['ignore', 'pipe', 'inherit'], signal: t.signal })
  try {
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    const url = (await lines.next()).value
    const feedback = (await lines.next()).value.replace('Review file: ', '')
    const html = await (await fetch(url)).text()
    assert.match(html, /mount[.]js/)
    const state = JSON.parse(html.match(/<script type="application\/json" id="bloggie-review-data">(.*?)<\/script>/)[1])
    const review = [{ location: 'Paragraph 1', original: 'First draft.', replacement: 'Revised.', comment: 'Shorten this.' }]
    const response = await fetch(new URL(state.endpoint, url), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: state.page, revision: state.revision, review }),
    })
    assert.equal(response.status, 200)
    assert.deepEqual(JSON.parse(readFileSync(feedback)).review, review)
    assert.equal(readFileSync(file, 'utf8'), original)

    // Archiving moves addressed notes out of the review, and the page still shows them under Archived.
    assert.match(run(['exec', '--', 'jottie', 'archive', feedback]), /^Archived 1 note[.] 0 left[.]/)
    const archivedFile = JSON.parse(readFileSync(feedback))
    assert.deepEqual(archivedFile.review, [])
    assert.deepEqual(archivedFile.archived.map(({ archivedAt, ...note }) => note), review)
    assert.match(archivedFile.text, /End of review \(0\)[.]$/)
    const reloaded = JSON.parse((await (await fetch(url)).text()).match(/<script type="application\/json" id="bloggie-review-data">(.*?)<\/script>/)[1])
    assert.equal(reloaded.archived.length, 1)
    const save = (revision, notes) => fetch(new URL(state.endpoint, url), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page: state.page, revision, review: notes }),
    })
    // A page opened before the archive must reload instead of saving the archived notes again.
    assert.equal((await save(state.revision + 1, [...review, { ...review[0], location: 'Paragraph 2' }])).status, 409)
    const next = [{ location: 'Paragraph 2', original: 'Second.', replacement: null, comment: 'Cite this.' }]
    assert.equal((await save(reloaded.revision, next)).status, 200)
    assert.deepEqual(JSON.parse(readFileSync(feedback)).archived, archivedFile.archived)
  } finally {
    if (child.exitCode == null && child.signalCode == null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
  }
})
