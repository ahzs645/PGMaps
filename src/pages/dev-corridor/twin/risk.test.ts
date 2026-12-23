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
import { approvedPlan, workFor } from './WorkPlan'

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
  storms: read('./data/storms.json'),
  forecast: read('./data/forecast.json'),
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
    const hours = groups[1].rows.map(({ crossing }) => crossing!)
    expect(groups[1].rows.map(({ id }) => id)).toContain('fire-5l072')
    expect(hours).toEqual([...hours].sort((a, b) => a - b))
    expect(Math.max(...hours)).toBeLessThanOrEqual(24)
    for (const group of groups.slice(0, 3)) expect(group.rows.some(({ drill }) => drill)).toBe(false)
  })
  it('never calls a count of runs a certainty, nor a report a forecast', () => {
    const runs = row('fire-5l072').site.stations[0].forecast.spread.count
    expect(runsWords(row('fire-5l072'))).toBe(`${runs} of ${runs} runs`)
    expect(runsWords(row('fire-1l209'))).toBe(`0 of ${runs} runs`)
    // A made-up hazard reads no weather, so it has no ensemble behind it.
    expect(runsWords(row('fire-beaverley'))).toMatch(/ of 24 runs$/)
    expect(runsWords(row('rupture'))).toBe('Reported')
    expect(runsWords(row('slope'))).toBe('Already high')
    expect(runsWords(row('clearance'))).toBe('No runs')
    expect(whenWords(row('clearance'))).toBe('Not ahead')
  })
  it('says when planned work comes too late, and when its start has to move', () => {
    // The same bank, had it been due at another hour.
    const due = (crossing: number | null): RiskRow => ({ ...row('erosion-26'), crossing })
    const { hours } = workFor('erosion')
    expect(workBy(due(null))).toBeNull()
    expect(workBy(due(hours - 5))).toBe(-5)
    expect(workNote(due(hours - 5), due(null).site)).toMatch(/longer than is left/)
    // Drafted for the morning, and due an hour before that work would end.
    const { start } = approvedPlan(due(null).condition, due(null).site)
    expect(workNote(due(start + hours - 1), due(null).site)).toMatch(/ends 1 h too late: it has to start within/)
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
