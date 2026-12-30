import test from 'node:test'
import assert from 'node:assert/strict'
import { syncTimeline } from './sync-editor-changelog.mjs'

const entry = {
  version: '1.0.64', date: '2026-12-31', title: 'Publish an update',
  highlights: ['Choose Publish to keep your store page.'], changes: [],
}
const feed = (...entries) => ({ schemaVersion: 1, channel: 'stable', entries })
const latest = { channel: 'stable', version: entry.version }
const archive = [
  '<Update label="MCP and CLI 4.8" description="December 30, 2026" tags={["MCP and CLI"]}>',
  'CLI release', '</Update>', '',
  '<Update label="Desktop 1.0.33" description="December 13, 2026" tags={["Desktop app"]}>',
  'Archive a game', '</Update>', '',
  '<Update label="Desktop 1.0.9" description="December 10, 2026" tags={["Desktop app"]}>',
  'Canceled build', '</Update>', '',
  '<Update label="Desktop 0.9.0-beta.4" description="December 7, 2026" tags={["Desktop app"]}>',
  'Beta only', '</Update>', '',
  '<Update label="Summer SDK" description="July 28, 2026" tags={["Summer SDK"]}>',
  'SDK release', '</Update>', '',
].join('\n')

test('insert stable entries by date, keep other products intact and rerun without duplicating', () => {
  const history = feed({ ...entry, version: '1.0.60', date: '2026-12-26' }, entry)
  const page = syncTimeline(archive, history, latest)
  assert.ok(page.startsWith('<Update label="Desktop 1.0.64" description="December 31, 2026"'))
  assert.ok(page.indexOf('CLI release') < page.indexOf('Desktop 1.0.60'))
  assert.ok(page.indexOf('Desktop 1.0.60') < page.indexOf('Desktop 1.0.33'))
  assert.ok(page.endsWith(archive.slice(archive.indexOf('<Update label="Desktop 1.0.33'))))
  assert.ok(page.includes('[Full 1.0.64 release notes](https://www.summerengine.com/changelog/1.0.64)'))
  assert.equal(syncTimeline(page, history, latest), page)
})

test('a historical correction preserves its date, neighbors and tag, and treats MDX as text', () => {
  const edited = { ...entry, version: '1.0.33', title: 'Try {anExpression}', highlights: ['Use [brackets] and *stars*'] }
  const page = syncTimeline(archive, feed(entry, edited), latest)
  assert.equal(page.match(/Desktop 1\.0\.33"/g).length, 1)
  assert.ok(page.includes('Desktop 1.0.33" description="December 13, 2026" tags={["Desktop app"]}'))
  assert.ok(!page.includes('Archive a game'))
  assert.ok(!page.includes('{anExpression}'))
  assert.ok(!page.includes('[brackets]'))
  assert.ok(page.includes('Canceled build'))
  assert.ok(page.includes('Beta only'))
  assert.ok(page.includes('SDK release'))
})

test('refuse an invalid, stale or incomplete publication before rewriting anything', () => {
  for (const invalid of [
    feed(), feed(entry, entry), { ...feed(entry), channel: 'beta' }, { ...feed(entry), schemaVersion: 2 },
    ...[{ date: '2026-02-31' }, { version: '1.0.64-beta.1' }, { title: '<Component />' },
        { title: 'SUM-' + '000000' }, { highlights: [] }, { highlights: ['a\nb'] }, { draft: true },
        { title: '[action](https://example.org)' }].map(fields => feed({ ...entry, ...fields })),
  ]) assert.throws(() => syncTimeline(archive, invalid, latest))
  assert.throws(() => syncTimeline(archive, feed(entry), { ...latest, version: '1.0.65' }))
  assert.throws(() => syncTimeline(archive, feed(entry), { ...latest, channel: 'beta' }))
  assert.throws(() => syncTimeline(archive + archive, feed(entry), latest))
  assert.throws(() => syncTimeline(archive.replace('Desktop 1.0.33', 'Desktop 1.0.65'), feed(entry), latest))
})
