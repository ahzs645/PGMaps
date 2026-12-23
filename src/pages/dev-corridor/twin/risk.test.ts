import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { crossingTime, riskLevel, valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { clock, isDrill } from './model'
import {
  arrange,
  handWords,
  realFirst,
  reallyAt,
  runsWords,
  showOf,
  whenWords,
  workBy,
  workNote,
  type RiskRow,
} from './risk'
import { buildTwin, likelihoodAt, type TwinData } from './sites'
import type { Mission } from './store'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const twin = buildTwin({
  shuswap: read('./data/shuswap.json'),
  coldwater: read('./data/coldwater.json'),
  shelley: read('./data/shelley.json'),
  study: read('../prince-george.json'),
  sample: read('../lidar-sample.json'),
  history: read('../fire-history.json'),
  structures: read('./data/structures.json'),
  robson: read('./data/robson.json'),
  land: read('./data/land.json'),
  images: {},
} as TwinData)
const rows = twin.sites
  .flatMap((site) =>
    site.conditions.map((condition): RiskRow => {
      const { series, rule } = condition
      const value = valueAt(series, 0)
      return {
        id: condition.id,
        condition,
        series,
        value,
        level: riskLevel(value, rule),
        likelihood: likelihoodAt(condition, 0),
        crossing: crossingTime(series, rule.high, rule.direction, 0),
        site,
        asset: twin.assets.find(({ id }) => id === condition.asset)!,
        drill: isDrill(condition),
        hand: '',
        decision: 'open',
      }
    }),
  )
  .sort(realFirst)
const row = (id: string) => rows.find((item) => item.id === id)!

describe('risk page', () => {
  it('lists every condition once however it is arranged', () => {
    for (const by of ['when', 'place', 'line'] as const) {
      const ids = arrange(rows, by, (site) => clock(site, 0, 'date')).flatMap((group) => group.rows.map(({ id }) => id))
      expect(ids.sort(), by).toEqual(rows.map(({ id }) => id).sort())
    }
  })
  it('puts what is high first, then what gets there soonest, and drills apart', () => {
    const groups = arrange(rows, 'when', () => '')
    expect(groups.map(({ id }) => id)).toEqual(['now', 'day', 'later', 'drills', 'under'])
    expect(groups[0].rows[0].id).toBe('rupture')
    expect(groups[1].rows.map(({ id }) => id)).toEqual([
      'rain',
      'river',
      'fire-5l072',
      'erosion-32',
      'fire-teare-creek',
    ])
    for (const group of groups.slice(0, 3)) expect(group.rows.some(({ drill }) => drill)).toBe(false)
  })
  it('never calls a count of runs a certainty, nor a report a forecast', () => {
    expect(runsWords(row('fire-5l072'))).toBe('24 of 24 runs')
    expect(runsWords(row('fire-1l209'))).toBe('0 of 24 runs')
    expect(runsWords(row('rupture'))).toBe('Reported')
    expect(runsWords(row('slope'))).toBe('Already high')
    expect(runsWords(row('clearance'))).toBe('No runs')
    expect(whenWords(row('clearance'))).toBe('Not ahead')
  })
  it('says when planned work comes too late, and when its start has to move', () => {
    expect(workBy(row('river'))).toBeLessThan(0)
    expect(workNote(row('river'), row('river').site)).toMatch(/longer than is left/)
    // Due in 28 h and 14 h long, but drafted for 07:00 tomorrow.
    expect(workBy(row('erosion-26'))).toBeCloseTo(13.8, 0)
    expect(workNote(row('erosion-26'), row('erosion-26').site)).toMatch(/too late: it has to start within 14 h/)
    expect(workNote(row('fire-1l209'), row('fire-1l209').site)).toMatch(/before it reaches high risk/)
    expect(workBy(row('rupture'))).toBeNull()
  })
  it('reads what really happened off the record, where there is one', () => {
    expect(reallyAt(row('fire-5l072').condition)).toBeCloseTo(11.9, 1)
    expect(reallyAt(row('erosion-26').condition)).toBeNull()
  })
  it('counts a condition as in hand once someone is on the way', () => {
    const mission = {
      kind: 'crew',
      start: 3,
      elapsed: null,
      phases: [{ id: 'work', label: '', minutes: 60 }],
    } as unknown
    const out = [mission as Mission]
    expect(handWords('open', out)).toBe('Crew in 3 h')
    expect(handWords('open', [{ ...out[0], elapsed: 5 }])).toBe('Crew out')
    expect(handWords('open', [{ ...out[0], stopped: true }])).toBe('')
    expect(showOf({ decision: 'open', hand: 'Crew in 3 h' })).toBe('hand')
    expect(showOf({ decision: 'open', hand: '' })).toBe('decide')
    expect(showOf({ decision: 'dismissed', hand: 'Crew in 3 h' })).toBe('closed')
  })
})
