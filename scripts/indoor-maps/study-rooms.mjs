/* global fetch, AbortSignal */
// The Library's study rooms, from its public booking site (docs/indoor-maps.md, "Library study rooms").
//
//   node scripts/indoor-maps/study-rooms.mjs           what changed since the file was written
//   node scripts/indoor-maps/study-rooms.mjs --write   write src/pages/dev-indoor-maps/study-rooms.json
//
// The site asks for ten seconds between requests, so a run takes about three minutes. `--from DIR` reads
// saved pages instead: listing.html and one <number>.html for each room. The free times are not kept
// here; the page asks for those.
import console from 'node:console'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { bookingPage, readListing, readRoomPage } from '../../src/pages/dev-indoor-maps/libraryFeed.ts'

const file = resolve(dirname(fileURLToPath(import.meta.url)), '../../src/pages/dev-indoor-maps/study-rooms.json')
const { values } = parseArgs({ options: { write: { type: 'boolean' }, from: { type: 'string' } } })
let asked = false

async function page(name, url) {
  if (values.from) return readFileSync(join(values.from, name + '.html'), 'utf8')
  if (asked) await wait(10_000)
  asked = true
  const answer = await fetch(url, { signal: AbortSignal.timeout(40_000), headers: { 'User-Agent': 'campus-map/1.0' } })
  if (!answer.ok) throw Error(`${url} answered ${answer.status}.`)
  return answer.text()
}

const listing = readListing(await page('listing', bookingPage()))
const rooms = []
for (const { id, title, seats, photo } of listing) {
  const details = readRoomPage(await page(String(id), bookingPage(id)))
  const number = Number(title.match(/(\d+)$/)?.[1])
  const name = /^Room \d+$/.test(title) ? 'Study Room ' + number : title.replace(/ 0?(\d+)$/, ' $1')
  rooms.push({ id, name, room: details.room, seats, ...(photo && { photo }), ...details })
  console.log(`${name}: ${details.room}, ${seats} seats`)
}
const twice = rooms.find(({ room }, i) => rooms.findIndex((other) => other.room === room) !== i)
if (twice) throw Error('Two study rooms have the number ' + twice.room + '.')

const before = JSON.parse(readFileSync(file, 'utf8'))
const changed = rooms.filter((room) => {
  const old = before.rooms.find(({ id }) => id === room.id)
  return JSON.stringify(old) !== JSON.stringify(room)
})
const gone = before.rooms.filter(({ id }) => !rooms.some((room) => room.id === id))
for (const { name } of changed) console.log('Changed: ' + name)
for (const { name } of gone) console.log('No longer listed: ' + name)
if (values.write) {
  const read = new Date().toISOString().slice(0, 10)
  writeFileSync(file, JSON.stringify({ source: bookingPage(), read, rooms }, null, 2) + '\n')
  console.log(`Wrote ${rooms.length} rooms.`)
} else if (changed.length || gone.length) process.exitCode = 1
else console.log('Nothing has changed.')
