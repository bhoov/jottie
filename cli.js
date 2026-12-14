#!/usr/bin/env node
// Review one trusted HTML document or one route of an existing local development server.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { archiveNotes } from './feedback.js'
import { serveReview } from './server.js'

const { name, version, description } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const help = `Jottie ${version}
${description}

Usage
  jottie <file.html | http://localhost:port/page> [options]
  jottie archive <feedback.json> [note numbers]

Examples
  jottie http://localhost:5173/
  jottie ./article.html --selector "#content"
  jottie archive feedback.json        Archive every note after addressing them
  jottie archive feedback.json 1 3    Archive notes 1 and 3 of the review text

Options
  --selector <css>  Review one container (default: first article, main, or body)
  --port <number>   Set the review server port (default: choose an available port)
  -h, --help        Show help
  -v, --version     Print the installed version

For pages with separate assets, start the website first and use its local URL.
In T3 Code, long-press the printed link on your phone and choose Open on this device.
Press Ctrl+C to stop the server.`

try {
  const { values, positionals } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      port: { type: 'string' },
      selector: { type: 'string' },
    },
    allowPositionals: true,
  })
  if (values.version) {
    console.log(version)
  } else if (values.help) {
    console.log(help)
  } else if (positionals[0] === 'archive') {
    const [, file, ...numbers] = positionals
    if (!file) throw Error('Usage: jottie archive <feedback.json> [note numbers]')
    const { archived, left } = archiveNotes(file, numbers.map(Number))
    console.log('Archived ' + archived + ' note' + (archived === 1 ? '' : 's') + '. ' + left + ' left. Reload the review page.')
  } else {
    if (positionals.length !== 1) throw Error(help)
    const input = positionals[0]
    const port = Number(values.port ?? 0)
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Expected a local port number.')
    const upstream = /^https?:/i.test(input) ? new URL(input) : null
    if (upstream && (upstream.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(upstream.hostname)
        || upstream.username || upstream.password || !upstream.port)) {
      throw Error('Use an HTTP localhost URL with an explicit port and no credentials.')
    }
    const file = upstream ? null : realpathSync(input)
    if (file && (!/\.html?$/i.test(file) || !statSync(file).isFile())) throw Error('Choose a self-contained HTML file.')
    const page = upstream ? upstream.origin + upstream.pathname + upstream.search : file
    const id = createHash('sha256').update(realpathSync('.')).update('\0').update(page).digest('hex').slice(0, 20)
    const state = process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state')
    const legacy = join(state, 'bloggie-review', id)
    // Keep using a prototype review if the author already has notes there.
    const folder = existsSync(join(legacy, 'feedback.json')) ? legacy : join(state, name, id)
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    const feedback = join(folder, 'feedback.json')
    const server = serveReview(file, { port, feedback, upstream, page, selector: values.selector })
    server.on('error', error => {
      console.error('jottie: ' + error.message)
      process.exitCode = 1
    })
  }
} catch (error) {
  console.error('jottie: ' + error.message)
  process.exitCode = 1
}
