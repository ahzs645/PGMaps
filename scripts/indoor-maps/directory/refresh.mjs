#!/usr/bin/env node
// Refreshes src/pages/dev-indoor-maps/campus-directory.json from UNBC's public pages.
//   npm run indoor:directory              fetch what changed since the last refresh
//   npm run indoor:directory -- --all     read every profile again
//   npm run indoor:directory -- --pages d keep pages in d and reuse those already there
//   npm run indoor:directory -- --offline apply an edit of organizations.json, reading no pages
// Read the report it prints, then commit the file. See docs/indoor-maps.md, "Offices and people".
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildDirectory,
  changes,
  contactPage,
  keptPerson,
  problems as problemsIn,
  rebuildDirectory,
  serialize,
} from './build.mjs'
import { mentions, profilesIn, readLocations, readProfile, roomNumbers } from './pages.mjs'
import { knownRooms } from './rooms.mjs'

const here = (path) => fileURLToPath(new URL(path, import.meta.url))
const target = here('../../../src/pages/dev-indoor-maps/campus-directory.json')
const site = 'https://www.unbc.ca/'
const all = process.argv.includes('--all')
const saved = process.argv.includes('--pages') ? process.argv[process.argv.indexOf('--pages') + 1] : undefined
if (saved) mkdirSync(saved, { recursive: true })

const wait = (ms) => new Promise((done) => setTimeout(done, ms))
/** Two requests at a time with a pause after each. robots.txt allows these pages and names no delay. */
async function read(url) {
  const file = saved && join(saved, url.replace(/^https:\/\//, '').replace(/[^\w.-]/g, '_'))
  if (file && existsSync(file)) return readFileSync(file, 'utf8')
  for (let attempt = 0; ; attempt++) {
    try {
      const reply = await fetch(url, {
        headers: { 'user-agent': 'PGMaps-campus-directory/1.0 (campus map index)' },
        signal: AbortSignal.timeout(30_000),
      })
      if (reply.status === 404) return undefined
      if (!reply.ok)
        throw Object.assign(Error(String(reply.status)), { final: reply.status < 500 && reply.status !== 429 })
      const text = await reply.text()
      if (file) writeFileSync(file, text)
      await wait(400)
      return text
    } catch (error) {
      if (error.final || attempt === 2) throw Error(url + ' · ' + error.message)
      await wait(10_000 * (attempt + 1))
    }
  }
}
async function each(items, work) {
  const queue = [...items]
  const failed = []
  const next = async () => {
    for (let item; (item = queue.shift()) !== undefined; ) await work(item).catch((e) => failed.push(e.message))
  }
  await Promise.all([next(), next()])
  return failed
}

const reviewed = JSON.parse(readFileSync(here('organizations.json'), 'utf8'))
const before = existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) : { people: [], groups: [] }

// The committed organizations.json is what the current directory was built from. An edit saved from the page
// has rebuilt it already, and comes out the same.
if (process.argv.includes('--offline')) {
  if (!before.people.length) throw Error('There is no directory to rebuild. Run this once without --offline.')
  const base = JSON.parse(
    execFileSync('git', ['show', 'HEAD:scripts/indoor-maps/directory/organizations.json'], {
      cwd: here('../../..'),
      encoding: 'utf8',
      maxBuffer: 2 ** 26,
    }),
  )
  const check = (packet) => {
    const wrong = problemsIn(reviewed, { packet }).map((p) => (p.id ? p.id + ' · ' : '') + p.message)
    if (wrong.length) throw Error('organizations.json needs a correction. Nothing was written.\n' + wrong.join('\n'))
  }
  check()
  const directory = rebuildDirectory({ packet: before, base, reviewed })
  check(directory)
  writeFileSync(target, serialize(directory))
  console.log(directory.people.length + ' people, ' + directory.groups.length + ' groups, no pages read')
  process.exit()
}

const profiles = profilesIn((await read(site + 'sitemap.xml')) ?? '')
// A redesign or an error page must not empty the directory.
if (profiles.size < Math.max(300, before.people.length * 0.8))
  throw Error('Only ' + profiles.size + ' profiles are in the sitemap. Nothing was written.')

const kept = new Map(before.people.map((p) => [p.slug, p]))
const groupNames = new Map(before.groups.map((g) => [g.id, g.name]))
const people = []
let fetched = 0
const problems = await each(profiles, async ([slug, modified]) => {
  const last = kept.get(slug)
  if (last && !all && modified && last.modified === modified) {
    people.push(keptPerson(last, groupNames))
    return
  }
  const page = await read(site + 'people/' + slug)
  if (!page) return
  const profile = readProfile(page)
  people.push({ slug, modified, ...profile, rooms: roomNumbers(profile.office) })
  if (++fetched % 100 === 0) console.log('Read ' + fetched + ' profiles')
})
if (problems.length > profiles.size * 0.02)
  throw Error(problems.length + ' profiles could not be read. Nothing was written.\n' + problems.slice(0, 5).join('\n'))
// A page that failed this time keeps last time's entry.
for (const slug of profiles.keys())
  if (kept.has(slug) && !people.some((p) => p.slug === slug) && problems.some((p) => p.includes('/' + slug + ' ')))
    people.push(keptPerson(kept.get(slug), groupNames))

const sections = Object.keys(reviewed.sections).filter((id) => reviewed.sections[id])
const locations = {}
problems.push(
  ...(await each([...new Set([...sections, ...reviewed.groups.map((g) => g.id)])], async (id) => {
    const source = contactPage(id)
    const page = await read(source)
    const [found] = page ? readLocations(page).filter((l) => l.rooms.length || l.place) : []
    if (found) locations[id] = { source, rooms: found.rooms, place: found.place }
  })),
)

// Every reviewed room names its page and the words on it. When the words go, someone should look.
const stale = []
const checks = new Map()
for (const group of reviewed.groups)
  for (const { room, source, says } of group.rooms ?? [])
    if (says && !source.endsWith('.pdf')) checks.set(source, [...(checks.get(source) ?? []), { group, room, says }])
problems.push(
  ...(await each(checks, async ([source, rows]) => {
    const page = await read(source)
    for (const { group, room, says } of rows)
      if (!page || !mentions(page, says))
        stale.push(group.name + ' · ' + room + ' · "' + says + '" is not on ' + source)
  })),
)

const { directory, unsorted } = buildDirectory({
  people,
  locations,
  reviewed,
  retrieved: new Date().toISOString().slice(0, 10),
})
const known = await knownRooms()
const missing = [
  ...directory.people.flatMap((p) => p.rooms.filter((r) => !known.has(r)).map((r) => p.name + ' · ' + r)),
  ...directory.groups.flatMap((g) =>
    (g.rooms ?? []).filter((r) => !known.has(r.room)).map((r) => g.name + ' · ' + r.room),
  ),
]
writeFileSync(target, serialize(directory))

const { added, removed, moved } = changes(before, directory)
const report = (title, rows) =>
  rows.length && console.log('\n' + title + ' (' + rows.length + ')\n  ' + rows.join('\n  '))
console.log(directory.people.length + ' people, ' + directory.groups.length + ' groups, ' + fetched + ' profiles read')
if (before.people.length) {
  report('New profiles', added)
  report('Profiles gone', removed)
  report('Moved', moved)
}
report('Reviewed rooms to check again', stale)
report('Rooms the map does not have', missing)
report('New sections to sort in organizations.json', unsorted)
report('Could not be read', problems)
