/**
 * Checks that every current release's sources still print what it was read from, and records the
 * check in packages/legal-rules/catalogue/current-checks.json. A release the check confirms covers
 * the check's day (`releaseWindow`); one it does not stays at its last confirmed day, with the reason
 * printed here, and needs a successor read from the new text. Run it by hand, from the repository:
 *
 *   npx tsx scripts/legal-rules/check-current-law.ts --cache /outside/the/repo/current-law
 *
 * Reads BC Laws' current XML and point-in-time records and each order's signed PDF through
 * current_law_source.py, into a dated folder under --cache, so every run reads afresh. --date sets
 * a different day for --dry-run only. --orders-only restricts this to releases that rest
 * entirely on provincial government PDFs and require no BC Laws reads.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, mkdirSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { ancientForest, scanPacket, scanProof } from './scan-review'
import { parsePack } from '../../packages/legal-rules/src/contract'
import { assumedCurrentSchema, parseCurrentChecks } from '../../packages/legal-rules/src/currentChecks'
import { currentReleases, decideCheck, releaseSources, type SourceReading } from '../../src/lib/legal/currentLaw'
import { RANGE_RELEASE } from '../../src/pages/block-planning/review/rangeReview'
import { PROFILE_RELEASES } from '../../src/lib/legal/review/releaseHistory'

const root = fileURLToPath(new URL('../../', import.meta.url))
const legal = join(root, 'packages/legal-rules/')
const read = (path: string) => JSON.parse(readFileSync(join(legal, path), 'utf8'))
const { values: args } = parseArgs({
  options: {
    cache: { type: 'string' },
    date: { type: 'string' },
    'dry-run': { type: 'boolean' },
    'orders-only': { type: 'boolean' },
    'scan-packet': { type: 'string' },
    'scan-review': { type: 'string' },
  },
})
const orderText = () => read('catalogue/orders/' + ancientForest + '.json')
function lastScan() {
  const checks = parseCurrentChecks(read('catalogue/current-checks.json')).checks
  for (const check of checks.reverse()) {
    const s = check.sources[ancientForest]
    if (s && 'pdfSha256' in s) return s.pdfSha256
  }
  throw Error('No recorded scan for comparison.')
}
function external(file: string) {
  const path = relative(root, realpathSync(file))
  if (!isAbsolute(path) && !/^\.\.([\\/]|$)/.test(path)) throw Error('Keep scan evidence outside Git.')
}
if (args['scan-packet']) {
  const path = args['scan-packet']
  if (Object.keys(args).length !== 1) throw Error('Prepare the packet in a separate command.')
  external(dirname(path))
  writeFileSync(path, JSON.stringify(scanPacket(orderText(), lastScan()), null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  console.log('Prepared a blank page review. No source check or confirmation recorded.')
  process.exit(0)
}
const cacheRoot = args.cache
if (!cacheRoot) throw Error('Give --cache, a download folder outside the repository.')
mkdirSync(resolve(cacheRoot), { recursive: true })
const inside = relative(root, realpathSync(cacheRoot))
if (!isAbsolute(inside) && !/^\.\.([\\/]|$)/.test(inside))
  throw Error('Keep the download cache outside the repository.')
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date())
const on = z.iso.date().parse(args.date ?? today)
if (on !== today && !args['dry-run']) throw Error('Only today’s fresh reads can be recorded.')
const ordersOnly = args['orders-only']
const scanPath = args['scan-review']
if (scanPath) {
  external(scanPath)
  if (ordersOnly) throw Error('Scan review requires a full check.')
}
const proof = scanPath ? scanProof(JSON.parse(readFileSync(scanPath, 'utf8')), orderText(), lastScan(), on) : undefined

const packs = readdirSync(join(legal, 'packs'))
  .filter((n) => n.endsWith('.json'))
  .map((n) => parsePack(read('packs/' + n)))
const catalogue = read('catalogue/sources.json').sources
const quotes = read('catalogue/rule-quotes.json')
const recordPath = join(legal, 'catalogue/current-checks.json')
const original = JSON.parse(readFileSync(recordPath, 'utf8'))
const record = parseCurrentChecks(original)
// A rerun on the same day replaces that day's check, judged against the checks before it.
const previous = { ...record, checks: record.checks.filter((c) => c.on < on) }
if (previous.checks.length !== record.checks.filter((c) => c.on !== on).length)
  throw Error(`A check after ${on} is already recorded.`)

// Every release a review starts with: the profile's current releases and the grazing review's.
const releases = currentReleases(packs, [...PROFILE_RELEASES, RANGE_RELEASE]).filter((p) => {
  if (!ordersOnly) return true
  const rests = releaseSources(p, catalogue, quotes)
  return (
    !rests.uncatalogued.length &&
    !rests.statutes.size &&
    rests.orders.size > 0 &&
    [...rests.orders].every((id) =>
      catalogue.some((s: { id: string; url: string }) => s.id === id && s.url.startsWith('https://www2.gov.bc.ca/')),
    )
  )
})
if (!releases.length) throw Error('No eligible releases.')
const existing = record.checks.find((c) => c.on === on)
if (
  ordersOnly &&
  existing &&
  !args['dry-run'] &&
  Object.keys(existing.releases).some((key) => !releases.some((p) => p.id + '@' + p.version === key))
)
  throw Error('A partial run cannot replace a broader check. Run a full check instead.')
const ids = new Set<string>()
for (const p of releases) {
  const rests = releaseSources(p, catalogue, quotes)
  for (const id of [...rests.statutes.keys(), ...rests.orders]) ids.add(id)
}
const readings = JSON.parse(
  execFileSync(
    'python3',
    [
      join(root, 'scripts/legal-rules/current_law_source.py'),
      '--cache',
      mkdtempSync(join(resolve(cacheRoot), on + '-')),
      ...[...ids].flatMap((id) => ['--source', id]),
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  ).toString(),
) as Record<string, SourceReading>

const acceptedOrders = assumedCurrentSchema
  .parse(read('catalogue/assumed-current.json'))
  .acceptedOrders.map((o) => o.source)
const check = decideCheck({ on, releases, catalogue, quotes, readings, previous, acceptedOrders, scanProof: proof })
for (const [key, result] of Object.entries(check.releases))
  console.log(result.confirmed ? `confirmed  ${key}` : `NOT confirmed  ${key}\n    ${result.why.join('\n    ')}`)
for (const [id, s] of Object.entries(check.sources))
  if ('printedCurrentTo' in s)
    console.log(`  ${id}: BC Laws prints it current to ${s.printedCurrentTo ?? '(no date printed)'}`)
  else if ('pdfSha256' in s && s.textLayer && s.quotesFound < s.quotes)
    console.log(`  ${id}: its PDF's text prints ${s.quotesFound} of ${s.quotes} transcribed quotes`)
if (!Object.keys(check.releases).length) console.log(`Every selected release already covers ${on}.`)
else if (!args['dry-run']) {
  const next = { ...original, checks: [...original.checks.slice(0, previous.checks.length), check] }
  parseCurrentChecks(next)
  writeFileSync(recordPath, JSON.stringify(next, null, 2) + '\n')
  console.log(`Recorded the check of ${on}.`)
}
