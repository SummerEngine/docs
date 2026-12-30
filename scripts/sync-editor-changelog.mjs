import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const channel = 'https://releases.summer.games/editor/stable/'
const timeline = new URL('../changelog/overview.mdx', import.meta.url)
const numeric = new Intl.Collator('en', { numeric: true })
const displayDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

function validate(condition) {
  if (!condition) throw new Error('Invalid or inconsistent stable Editor history. Check the live release and timeline.')
}

function fields(object, keys) {
  validate(object && Object.keys(object).sort().join(',') === keys)
}

function line(value, limit) {
  validate(typeof value === 'string' && value && value.trim() === value && [...value].length <= limit &&
    !/[\p{C}\p{Z}]/u.test(value.replaceAll(' ', '')) && !/[<>]|https?:\/\/|!\[|\]\(|\bSUM-\d+/i.test(value))
}

function validateEntry(entry) {
  fields(entry, 'changes,date,highlights,title,version')
  validate(/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(entry.version))
  validate(/^\d{4}-\d\d-\d\d$/.test(entry.date) && !entry.date.startsWith('0000-') &&
    new Date(entry.date).toISOString().slice(0, 10) === entry.date)
  line(entry.title, 120)
  validate(Array.isArray(entry.highlights) && entry.highlights.length > 0 && entry.highlights.length <= 3)
  entry.highlights.forEach(item => line(item, 80))
  validate(Array.isArray(entry.changes))
  const available = new Set(['added', 'improved', 'fixed', 'removed'])
  for (const group of entry.changes) {
    fields(group, 'category,items')
    validate(available.delete(group.category) && Array.isArray(group.items) &&
      group.items.length > 0 && group.items.length <= 20)
    group.items.forEach(item => line(item, 500))
  }
}

function plain(text) {
  return text.replace(/^[#=+\-]|[\\{}\[\]\x60_*~|&]/gu, c => '&#' + c.codePointAt(0) + ';')
}

function render(entry, day) {
  const version = entry.version
  return [
    '<Update label="Desktop ' + version + '" description="' + day + '" tags={["Desktop app"]}>',
    '## ' + plain(entry.title),
    ...entry.highlights.map(plain),
    '[Full ' + version + ' release notes](https://www.summerengine.com/changelog/' + version + ')',
    '</Update>',
  ].join('\n\n')
}

export function syncTimeline(source, feed, latest) {
  fields(feed, 'channel,entries,schemaVersion')
  validate(feed.schemaVersion === 1 && feed.channel === 'stable' && latest.channel === 'stable')
  validate(Array.isArray(feed.entries) && feed.entries.length > 0)
  const versions = new Set()
  for (const entry of feed.entries) {
    validateEntry(entry)
    validate(!versions.has(entry.version))
    versions.add(entry.version)
  }
  const entries = [...feed.entries].sort((a, b) => numeric.compare(b.version, a.version))
  validate(entries[0].version === latest.version)

  const updates = [...source.matchAll(/^<Update label="([^"]+)" description="([^"]+)"[^>]*>[\s\S]*?^<\/Update>$/gm)]
  validate(updates.length && updates.length === source.match(/^<Update /gm)?.length)
  const slots = new Map(updates.map(row => [row[1], row]))
  validate(slots.size === updates.length)
  const newest = updates.find(row => /^Desktop \d+\.\d+\.\d+$/.test(row[1]))
  if (newest) validate(numeric.compare(newest[1].slice(8), latest.version) <= 0)
  const edits = new Map()
  const additions = new Map()
  for (const entry of entries) {
    const current = slots.get('Desktop ' + entry.version)
    if (current) {
      edits.set(current.index, render(entry, current[2]))
      continue
    }
    const timestamp = Date.parse(entry.date)
    const before = updates.find(row => Date.parse(row[2] + ' UTC') < timestamp ||
      (Date.parse(row[2] + ' UTC') === timestamp && row[1].startsWith('Desktop ') &&
        numeric.compare(row[1].slice(8), entry.version) < 0))
    validate(before)
    const index = before.index
    additions.set(index, (additions.get(index) ?? '') + render(entry, displayDate.format(timestamp)) + '\n\n')
  }
  let result = source
  for (const block of updates.reverse()) {
    const offset = block.index
    result = result.slice(0, offset) + (additions.get(offset) ?? '') + (edits.get(offset) ?? block[0]) +
      result.slice(offset + block[0].length)
  }
  return result
}

async function readStable(file) {
  const response = await fetch(channel + file, { redirect: 'error', signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error(file + ' unavailable (HTTP ' + response.status + ')')
  const bytes = await response.arrayBuffer()
  validate(bytes.byteLength < 2 * 1024 * 1024)
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
}

async function main() {
  const mode = process.argv[2] ?? '--check'
  if (!['--check', '--write'].includes(mode) || process.argv.length > 3) throw new Error('Choose --check or --write')
  const [source, feed, latest] = await Promise.all([readFile(timeline, 'utf8'), readStable('changelog.json'), readStable('latest.json')])
  const next = syncTimeline(source, feed, latest)
  if (next === source) console.log('The Docs timeline matches the stable Editor notes for ' + latest.version)
  else if (mode === '--check') {
    console.error('Docs needs an Editor timeline update. Run npm run sync:editor-notes -- --write and review the diff.')
    process.exitCode = 1
  } else {
    validate(await readFile(timeline, 'utf8') === source)
    await writeFile(timeline, next)
    console.log('Updated the local timeline through Editor ' + latest.version + '. Review the diff before publication.')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('Editor notes sync stopped. ' + error.message)
    process.exitCode = 2
  })
}
