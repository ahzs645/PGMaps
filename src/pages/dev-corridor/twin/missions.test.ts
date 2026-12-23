import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { missionMinutes } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { metresBetween, nearestOnLine, pointOnBearing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { ruptureActions } from './actions'
import {
  clearedNow,
  CORDON,
  FIRE_AIRSPACE,
  HEAVY_RAIN,
  hazardsOf,
  heldBy,
  outingOf,
  suggestKind,
  workPoint,
  type Outing,
} from './hazardGate'
import { changeWords, clearedWords } from './missionForm'
import { eventKinds, isDrill, workKinds, type Point } from './model'
import { dayRain } from './models'
import { handWords, showOf } from './risk'
import { buildTwin, type TwinData } from './sites'
import { crewPhases, missionOver, type Mission } from './store'
import { draftSurvey } from './survey'
import { movedBy, plannedAt, whenWords, workHours } from './whatIf'
import { jobOf, shutBy } from './windows'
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
const site = (id: string) => twin.sites.find((item) => item.id === id)!
const all = twin.sites.flatMap((item) => item.conditions)
const find = (id: string) => all.find((item) => item.id === id)!
const crew = (id: string, start = 0, points: Point[] = [find(id).point]): Outing => ({
  kind: 'crew',
  start,
  minutes: 160,
  points,
  condition: id,
})
const drone = (id: string, start = 0): Outing => {
  const { site: at, asset, point } = find(id)
  const draft = draftSurvey(site(at), asset, point, 'photos')
  return {
    kind: 'drone',
    start,
    minutes: 60,
    points: [...draft.area, draft.launch],
    height: draft.height,
    condition: id,
  }
}
const ids = (outing: Outing) => hazardsOf(site(find(outing.condition!).site), outing).map(({ id }) => id)
const stops = (outing: Outing) =>
  hazardsOf(site(find(outing.condition!).site), outing)
    .filter((item) => item.stop)
    .map(({ id }) => id)

describe('hazards in the way of a mission', () => {
  it('keeps every drone within 9.3 km of a real wildfire and under 3,000 feet on the ground', () => {
    for (const id of ['fire-5l072', 'fire-1l209', 'fire-teare-creek'])
      expect(stops(drone(id)), id).toEqual(['fire-airspace'])
    const high = { ...drone('fire-5l072'), height: FIRE_AIRSPACE.ceiling + 1 }
    expect(stops(high)).toEqual([])
    const adams = site('shuswap')
    const ring = adams.fire!.outlineAt(0)
    const east = ring.reduce((a, b) => (b[0] > a[0] ? b : a))
    const at = (metres: number): Outing => ({
      ...drone('fire-5l072'),
      minutes: 1,
      points: [pointOnBearing(east, 90, metres)],
    })
    expect(nearestOnLine(at(8000).points[0], ring).distance).toBeLessThan(FIRE_AIRSPACE.metres)
    expect(stops(at(8000))).toEqual(['fire-airspace'])
    expect(stops(at(12_000))).toEqual([])
  })
  it('goes by where the fire is when the mission is out, not only where it is now', () => {
    const adams = site('shuswap')
    const [now, later] = [0, 24].map((time) => adams.fire!.outlineAt(time))
    // A point of the outlook's edge that the fire has not come near yet.
    const spot = later.reduce((a, b) => (nearestOnLine(b, now).distance > nearestOnLine(a, now).distance ? b : a))
    expect(stops(crew('fire-5l072', 0, [spot]))).toEqual([])
    expect(stops(crew('fire-5l072', 23, [spot]))).toEqual(['fire-front'])
  })
  it('lets nobody into the gas cordon, by air or on foot, and says who may go', () => {
    expect(stops(drone('rupture'))).toEqual(['gas-cordon'])
    expect(stops(crew('rupture', 30))).toEqual(['gas-cordon'])
    const [hazard] = hazardsOf(site('shelley'), crew('rupture'))
    expect(hazard.text).toMatch(/gas company.s emergency crew/)
    expect(hazard.by).toMatch(/incident commander/)
    expect(stops(crew('rupture', 0, [pointOnBearing(find('rupture').point, 90, CORDON.metres + 50)]))).toEqual([])
    // The page's own drafted cordon says the same.
    const lines = ruptureActions({ asset: '', place: '', reading: '', when: '', checks: [] })[0].draft.lines.join()
    expect(lines).toContain(`Road blocks at ${CORDON.metres / 1000} km`)
    expect(lines).toContain(`no aircraft below ${CORDON.ceiling.toLocaleString('en-CA')} m`)
  })
  it('stops people at ground that is past its limit then, warns before that, and lets a drone look', () => {
    const slope = find('slope')
    const level = (time: number) => valueAt(slope.series, time) <= slope.rule.high
    for (const start of [0, 24, 60]) if (level(start)) expect(stops(crew('slope', start))).toEqual(['ground-slope'])
    expect(ids(drone('slope'))).toEqual([])
    const bank = find('erosion-26')
    expect(stops(crew('erosion-26'))).toEqual([])
    expect(ids(crew('erosion-26'))).toContain('ground-erosion-26')
    // The same bank in an outlook where the ground over the pipe has gone by a day from now.
    const place = site('coldwater')
    const eaten = {
      ...place,
      conditions: place.conditions.map((item) =>
        item === bank
          ? { ...bank, series: bank.series.map(([time, left]) => [time, time < 24 ? left : 0] as const) }
          : item,
      ),
    }
    const held = (start: number) =>
      hazardsOf(eaten, crew('erosion-26', start))
        .filter((item) => item.stop)
        .map(({ id }) => id)
    expect(held(0)).toEqual([])
    expect(held(24)).toEqual(['ground-erosion-26'])
  })
  it('warns by the river on the forecast rain itself where the flow model is little trusted', () => {
    const place = site('coldwater')
    const rains = dayRain(place.stations[0])
    for (const id of ['river', 'erosion-26', 'erosion-32'])
      for (const start of [0, 12, 100]) {
        const said = hazardsOf(place, crew(id, start)).filter(({ text }) => text.includes('of rain is forecast'))
        const wet = [0, 1, 2, 160 / 60].some((hour) => valueAt(rains, start + hour) >= HEAVY_RAIN)
        expect(said.length > 0, `${id} at ${start}`).toBe(wet)
        for (const { text } of said) expect(text).toContain(find(id).doubt)
      }
    // A trusted model is left to speak for itself.
    const trusted = { ...place, conditions: place.conditions.map((item) => ({ ...item, confidence: 3 as const })) }
    expect(hazardsOf(trusted, crew('river', 12)).some(({ id }) => id === 'rain-river')).toBe(false)
  })
  it('tells a crew sent to the fire itself that it is the fire service\u2019s work', () => {
    const [hazard] = hazardsOf(site('shuswap'), crew('fire-5l072'))
    expect(hazard.text).toMatch(/fire service/)
    expect(hazard.by).toBe('the BC Wildfire Service')
  })
  it('lets a made-up fire stop only the practice it belongs to', () => {
    expect(isDrill(find('fire-beaverley'))).toBe(true)
    expect(stops(drone('fire-beaverley'))).toEqual(['fire-airspace'])
    expect(stops(drone('clearance'))).toEqual([])
    expect(hazardsOf(site('beaverley'), drone('clearance')).every((item) => item.drill)).toBe(true)
  })
  it('never holds a satellite, and never suggests what it would hold', () => {
    for (const item of all) {
      expect(ids({ ...drone(item.id), kind: 'satellite' })).toEqual([])
      const kind = suggestKind(item, false, (one) => stops(one === 'drone' ? drone(item.id) : crew(item.id)).length > 0)
      if (kind !== 'satellite') expect(stops(kind === 'drone' ? drone(item.id) : crew(item.id)), item.id).toEqual([])
    }
    const none = () => false
    expect(suggestKind(find('erosion-26'), false, none)).toBe('drone')
    expect(suggestKind(find('digging-dpr2021-243'), false, none)).toBe('crew')
    expect(suggestKind(find('rupture'), false, () => true)).toBe('satellite')
  })
  it('passes only what was cleared, by name and reason, near the hour it was cleared for', () => {
    const hazards = hazardsOf(site('shuswap'), drone('fire-5l072'))
    expect(clearedNow(hazards, { who: 'A. Smith, fire service', why: ' ' }, 0)).toBeUndefined()
    const clearance = clearedNow(hazards, { who: ' A. Smith, fire service ', why: 'asked for by the fire' }, 0)!
    expect(clearance).toMatchObject({ who: 'A. Smith, fire service', hazards: ['fire-airspace'] })
    expect(heldBy(hazards, undefined, 0)).toHaveLength(1)
    expect(heldBy(hazards, clearance, 0.5)).toEqual([])
    expect(heldBy(hazards, clearance, 12)).toHaveLength(1)
    expect(clearedWords(clearance)).toBe(' Cleared by A. Smith, fire service: asked for by the fire.')
  })
})

const mission = (rest: Partial<Mission> = {}): Mission => ({
  id: 'M-1',
  kind: 'crew',
  title: 'Slope walk',
  objective: 'Look for cracks.',
  condition: 'slope',
  asset: 'trans-mountain',
  site: 'coldwater',
  lead: 'Duty lead',
  crew: 'Ground crew, 3 people',
  notes: '',
  start: 3,
  phases: crewPhases(find('slope').point),
  elapsed: null,
  ...rest,
})
describe('changing a planned mission', () => {
  it('takes a cancelled mission off what is in hand', () => {
    const off = mission({ stopped: true, cancelled: 'Slope closed' })
    expect(missionOver(off)).toBe(true)
    expect(showOf({ decision: 'open', hand: handWords('open', [off]) })).toBe('decide')
    expect(handWords('open', [off, mission()])).toBe('Crew in 3 h')
  })
  it('logs what changed and nothing else', () => {
    const before = mission()
    const words = changeWords(site('coldwater'), before, { ...before, start: 20, crew: 'Other crew' })
    expect(words).toMatch(
      /^Changed M-1, Slope walk: moved from .* to .*; given to Other crew instead of Ground crew, 3 people\.$/,
    )
    expect(changeWords(site('coldwater'), before, { ...before })).toBe('')
  })
  it('checks a moved mission again at its new hour', () => {
    expect(outingOf(mission(), 20)).toMatchObject({ start: 20, points: [find('slope').point] })
  })
})

describe('an approved plan as a mission', () => {
  const planned = all.filter((item) => item.actions.some(({ kind }) => kind === 'plan'))
  it('carries the plan\u2019s own work, crew, hours, limits and place', () => {
    expect(planned.length).toBeGreaterThan(5)
    for (const item of planned) {
      const plan = approvedPlan(item, site(item.site))
      const action = item.actions.find(({ kind }) => kind === 'plan')!
      expect(plan.objective, item.id).toContain(action.title)
      expect(plan.objective).not.toMatch(/Look for new cracks/)
      expect(plan.onSite).toBe(workFor(item.kind).hours * 60)
      const phases = crewPhases(plan.point, plan.onSite)
      expect(missionMinutes(phases)).toBe(plan.onSite + 70)
      expect(workPoint(phases)).toEqual(plan.point)
      const line = site(item.site).lines.find(({ asset }) => asset === item.asset)!
      if (item.kind === 'fire') expect(nearestOnLine(plan.point, line.path).distance).toBeLessThan(400)
      if (item.kind === 'slope' && !isDrill(item)) expect(metresBetween(plan.point, item.point)).toBeLessThan(100)
    }
    const drain = approvedPlan(find('slope'), site('coldwater'))
    expect(jobOf('crew', drain.crew, 'slope', drain.job)).toBe('dig')
    expect(jobOf('crew', approvedPlan(find('clearance'), site('beaverley')).crew, 'clearance')).toBe('bucket')
  })
  it('does not hold a visit to stop a dig to the limits for digging', () => {
    const job = jobOf('crew', 'Ground crew, 3 people', 'digging')
    expect(job).toBe('visit')
    // It pours in the first hours there.
    expect(shutBy(site('coldwater'), 'dig', 0, 160)).toContain('rain')
    expect(shutBy(site('coldwater'), job, 0, 160)).toEqual([])
  })
})

describe('simulated work and events', () => {
  it('counts planned work from when it is finished, and shows its hours', () => {
    const { start, onSite } = approvedPlan(find('slope'), site('coldwater'))
    const at = plannedAt('drainage', start, onSite / 60)
    expect(at).toBe(start + onSite / 60)
    expect(whenWords(site('coldwater'), { kind: 'drainage', at, hours: onSite / 60 })).toMatch(
      /07:00, 6 h of work, done 13:00$/,
    )
    // The trimming models take their own hours from the start.
    expect(plannedAt('trim', start, 7)).toBe(start)
    expect(workHours({ kind: 'drainage', at, hours: onSite / 60 })).toEqual({ start, end: at })
    expect(workHours({ kind: 'trim', at: start, hours: 7 })).toEqual({ start, end: start + 7 })
  })
  it('leaves every reading as it was until the event starts or the work is done', () => {
    for (const place of twin.sites)
      for (const kind of [...eventKinds, ...workKinds])
        for (const item of movedBy(place, kind))
          for (const at of [1, 7.5, 25.3]) {
            const { series, members } = item.simulate([{ id: 'a', kind, at }])
            for (const time of [0, at - 0.7, at - 0.01]) {
              expect(valueAt(series, time), `${kind} at ${at} on ${item.id}, ${time}`).toBeCloseTo(
                valueAt(item.series, time),
                6,
              )
              members.forEach((member, i) =>
                expect(valueAt(member, time)).toBeCloseTo(valueAt(item.members[i], time), 6),
              )
            }
          }
  }, 60_000)
  it('keeps the first event\u2019s effect when a second is added later', () => {
    const slope = find('slope')
    const first = { id: 'a', kind: 'ground' as const, at: 2 }
    const both = slope.simulate([{ id: 'b', kind: 'drainage', at: 10.5 }, first]).series
    const one = slope.simulate([first]).series
    for (const time of [1, 5, 10, 10.4]) expect(valueAt(both, time)).toBeCloseTo(valueAt(one, time), 6)
    expect(valueAt(both, 20)).toBeGreaterThan(valueAt(one, 20))
  })
  it('never grows a bank back when rock is placed part way through an hour', () => {
    const { series } = find('erosion-26').simulate([{ id: 'a', kind: 'armour', at: 6.4 }])
    series.forEach(([, metres], i) => i && expect(metres).toBeLessThanOrEqual(series[i - 1][1] + 1e-9))
  })
})
