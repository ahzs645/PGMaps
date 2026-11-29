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
 * the check's day (default: today in British Columbia); --dry-run prints without writing.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parsePack } from '../../packages/legal-rules/src/contract'
import { parseCurrentChecks } from '../../packages/legal-rules/src/currentChecks'
import { currentReleases, decideCheck, releaseSources, type SourceReading } from '../../src/lib/legal/currentLaw'
import { RANGE_RELEASE } from '../../src/pages/block-planning/review/rangeReview'
import { PROFILE_RELEASES } from '../../src/pages/block-planning/review/releaseHistory'

const root = fileURLToPath(new URL('../../', import.meta.url))
const legal = join(root, 'packages/legal-rules/')
const read = (path: string) => JSON.parse(readFileSync(join(legal, path), 'utf8'))
const args = process.argv.slice(2)
const option = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const cacheRoot = option('--cache')
if (!cacheRoot) throw Error('Give --cache, a download folder outside the repository.')
const inside = relative(root, resolve(cacheRoot))
if (!isAbsolute(inside) && !inside.startsWith('..')) throw Error('Keep the download cache outside the repository.')
const on = option('--date') ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date())
if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) throw Error('--date must be YYYY-MM-DD.')

const packs = readdirSync(join(legal, 'packs'))
  .filter((n) => n.endsWith('.json'))
  .map((n) => parsePack(read('packs/' + n)))
const catalogue = read('catalogue/sources.json').sources
const quotes = read('catalogue/rule-quotes.json')
const recordPath = join(legal, 'catalogue/current-checks.json')
const record = parseCurrentChecks(JSON.parse(readFileSync(recordPath, 'utf8')))
// A rerun on the same day replaces that day's check, judged against the checks before it.
const previous = { ...record, checks: record.checks.filter((c) => c.on < on) }
if (previous.checks.length !== record.checks.filter((c) => c.on !== on).length)
  throw Error(`A check after ${on} is already recorded.`)

// Every release a review starts with: the profile's current releases and the grazing review's.
const releases = currentReleases(packs, [...PROFILE_RELEASES, RANGE_RELEASE])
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
      join(resolve(cacheRoot), on),
      ...[...ids].flatMap((id) => ['--source', id]),
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  ).toString(),
) as Record<string, SourceReading>

const check = decideCheck({ on, releases, catalogue, quotes, readings, previous })
for (const [key, result] of Object.entries(check.releases))
  console.log(result.confirmed ? `confirmed  ${key}` : `NOT confirmed  ${key}\n    ${result.why.join('\n    ')}`)
for (const [id, s] of Object.entries(check.sources))
  if ('printedCurrentTo' in s)
    console.log(`  ${id}: BC Laws prints it current to ${s.printedCurrentTo ?? '(no date printed)'}`)
  else if ('pdfSha256' in s && s.textLayer && s.quotesFound < s.quotes)
    console.log(`  ${id}: its PDF's text prints ${s.quotesFound} of ${s.quotes} transcribed quotes`)
if (!Object.keys(check.releases).length) console.log(`Every current release already covers ${on}.`)
else if (!args.includes('--dry-run')) {
  const next = { ...record, checks: [...previous.checks, check] }
  parseCurrentChecks(next)
  writeFileSync(recordPath, JSON.stringify(next, null, 2) + '\n')
  console.log(`Recorded the check of ${on}.`)
}
