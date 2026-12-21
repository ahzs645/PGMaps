import { horseflyMatch, horseflyUnits } from '../../src/lib/legal/horsefly'
/** Read watershed_overlays.py NDJSON on stdin. Only aggregate counts leave this process.
 * Harvest dates are observation dates, never inferred permit dates or evidence of compliance. */
import { readFileSync } from 'node:fs'
import { groundLayer } from '../../src/lib/legal/groundInstruments'
import { describeFeature } from '../../src/lib/legal/ground/groundRead'
import { SLIVER_HA, type GroundRead } from '../../src/lib/legal/ground/groundRecord'
import { rowsAsOf, plansUnmappedAsOf, layerDating } from '../../src/lib/legal/groundAsOf'
import { watershedRows } from '../../src/lib/legal/ground/watershedReview'
import { watershedEntries } from '../../src/lib/legal/ground/watershedKit'
import { encodeFindingsReport, decodeFindingsReport, FINDINGS_REPORT_FORMAT } from '@ahzs645/legalkit/rules'

type Hit = { properties: Record<string, unknown>; ha: number }
type Sample = { area: string; date: string; ha: number; watershed: Hit[]; plans: Hit[]; fish: Hit[]; community: Hit[] }
const readOn = process.argv[2]
if (!/^\d{4}-\d{2}-\d{2}$/.test(readOn)) throw Error('Specify a map read date (YYYY-MM-DD).')
const input = readFileSync(0, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
const metadata = input.pop()
const terms: Record<string, unknown>[] = metadata.terms
const matches = new Set(
  metadata.horsefly.map(
    (p: { UNIT_NUMBER: string; LOCAL_NAME: string }) => horseflyMatch(p.UNIT_NUMBER, p.LOCAL_NAME)?.ref,
  ),
)
if (
  matches.has(undefined) ||
  matches.size !== Object.keys(horseflyUnits).length ||
  matches.size !== metadata.horsefly.length
)
  throw Error('Reconcile Horsefly map and Table 2.0 before replaying')
const counts = () => ({
  records: 0,
  noDay: 0,
  dated: 0,
  fsw: 0,
  horsefly: 0,
  bivouac: 0,
  bivouacToday: 0,
  unitOneToday: 0,
  fish: 0,
  community: 0,
  annual: 0,
  keyUnit: 0,
  communityCheck: 0,
  fsp24: 0,
  fsp828: 0,
  checked24: 0,
  checked828: 0,
  withheld: 0,
  reports: 0,
})
function screen(s: Sample, date: string) {
  const read: GroundRead = {
    block: 'anonymous',
    schedule: 'replay',
    shape: 'observed',
    footprint: 'anonymous',
    footprintHa: s.ha,
    readOn,
    catalogue: 'historical-overlay',
    instruments: [],
    asOf: { date, layers: [] },
  }
  for (const [key, layerId, instrument] of [
    ['watershed', 'fisheries-sensitive-watersheds', 'fisheries-sensitive-watershed'],
    ['community', 'community-watersheds', 'community-watershed'],
    ['fish', 'legal-objectives', 'legal-objective'],
    ['plans', 'fsp-fdu', 'fsp-forest-development-unit'],
  ] as const) {
    const layer = groundLayer(layerId)!
    const { rows, tally } = rowsAsOf(layer, s[key], date, (x) => describeFeature(layer, x.properties).id)
    const unmapped = plansUnmappedAsOf(layer, rows, terms, date)
    read.asOf!.layers.push({ layer: layerId, dating: layerDating(layer), ...tally, unmapped })
    const features = rows
      .filter((h) => h.ha >= SLIVER_HA)
      .map((h) => ({ ...describeFeature(layer, h.properties), overlapHa: h.ha, sharePercent: (100 * h.ha) / s.ha }))
    read.instruments.push({
      instrument,
      status: 'read',
      features,
      coveredHa: Math.max(0, ...features.map((f) => f.overlapHa)),
    })
  }
  const rows = watershedRows(read, date)

  return { read, rows }
}

const controls = (metadata.probes as Sample[]).map((s) => {
  const { rows } = screen(s, s.date)
  const ok =
    s.area === 'Anzac'
      ? rows.some((x) => x.gate?.checks.includes('annual'))
      : s.area === 'Seebach'
        ? rows.some((x) => x.gate?.unit === 2 && x.reminders.some((t) => t.includes('adopted FDU 2')))
        : s.area === 'Troll' && rows.some((x) => x.gate?.checks.includes('community'))
  if (!ok) throw Error('Review mapped control ' + s.area)
  if (s.area === 'Anzac' || s.area === 'Seebach') {
    const transition = ['2025-04-27', '2025-04-28'].map((date) => {
      const { read, rows } = screen(s, date)
      const pg = rows.filter((row) => row.gate?.plan === '24')
      const before = date === '2025-04-27'
      const amendment = before ? '26' : '27'
      const state = before ? 'reading' : 'check-source'
      if (!pg.length || pg.some((row) => row.gate?.amendment !== amendment || row.gate?.state !== state))
        throw Error('Check the amendment transition at ' + s.area + ' on ' + date)
      if (
        !before &&
        (pg.some((row) => row.gate?.checks.length) ||
          JSON.stringify(watershedEntries(pg, read, date, s.area)).includes('amd26'))
      )
        throw Error('Superseded FSP text leaked into the current reading for ' + s.area)
      return { date, amendment, state }
    })
    return { area: s.area, asOf: s.date, matched: ok, transition }
  }
  return { area: s.area, asOf: s.date, matched: ok }
})
if (new Set(controls.map((x) => x.area)).size !== 3) throw Error('Missing spatial control')
const totals = counts()
const areas = new Map<string, ReturnType<typeof counts>>()
for (const s of input as Sample[]) {
  const current = areas.get(s.area) ?? counts()
  areas.set(s.area, current)
  function count(k: keyof typeof totals) {
    current[k]++
    totals[k]++
  }
  count('records')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date)) {
    count('noDay')
    continue
  }
  count('dated')
  const { read, rows } = screen(s, s.date)
  const bivouac = (row: (typeof rows)[number]) =>
    row.title.startsWith('F-7-010') && row.limits.includes('Units 1, 2 combined ≤ 30%')
  if (rows.some(bivouac)) {
    if (s.date < '2018-03-22') throw Error('Retroactive Bivouac reference')
    count('bivouac')
  }
  if (s.area === 'BivouacAll') {
    const today = screen(s, readOn).rows.filter(bivouac)
    if (today.length) count('bivouacToday')
    if (today.some((x) => x.reminders.some((t) => t.includes('prohibits')))) count('unitOneToday')
  }
  if (rows.some((x) => x.title.startsWith('F-'))) count('fsw')
  if (rows.some((x) => x.title.startsWith('Community water supply'))) count('community')
  if (rows.some((x) => x.gate?.checks.includes('annual'))) count('annual')
  if (rows.some((x) => x.gate?.checks.includes('key-unit'))) count('keyUnit')
  if (rows.some((x) => x.gate?.checks.includes('community'))) count('communityCheck')
  if (rows.some((x) => x.citation?.sourceId === 'bc.fsw.horsefly.2018' && x.limits.length)) count('horsefly')
  if (rows.some((x) => x.citation?.sourceId === 'bc.cclup.fish.2010')) count('fish')
  for (const id of ['24', '828'] as const) {
    const matches = rows.filter((x) => x.gate?.plan === id)
    if (matches.length) count(`fsp${id}`)
    if (matches.some((x) => x.gate?.state === 'reading')) count(`checked${id}`)
  }
  if (rows.some((x) => x.gate?.state === 'check-source')) count('withheld')
  if (!rows.length) continue
  const entries = watershedEntries(rows, read, s.date, 'Historical screen')
  const result = decodeFindingsReport(
    encodeFindingsReport({
      format: FINDINGS_REPORT_FORMAT,
      title: 'Historical watershed screen',
      producer: 'pgmaps',
      entries,
    }),
  )
  if (result.entries.length !== rows.length || result.entries.some((e) => e.finding.status !== 'reference'))
    throw Error('Unexpected LegalKit status or count')
  count('reports')
}
console.log(
  JSON.stringify({ readOn, horseflyUnits: matches.size, controls, totals, areas: Object.fromEntries(areas) }, null, 2),
)
