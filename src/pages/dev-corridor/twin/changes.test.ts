import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { crossingTime, valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { changesBetween, isJump } from './changes'
import { against, branchWords, gainWords, outcomeOf, showsAt, verdict, widestAt, type Run } from './compare'
import { atHour, failsAt, failureWords, hourOn } from './failure'
import { eventKinds, workKinds, type InterventionKind, type TwinCondition } from './model'
import { buildTwin, type TwinData } from './sites'
import type { Mission } from './store'
import { movedBy, offered } from './whatIf'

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
  forecast: read('./data/forecast.json'),
  storms: read('./data/storms.json'),
  images: {},
} as TwinData)
const place = (id: string) => twin.sites.find((site) => site.id === id)!
const coldwater = place('coldwater')
const find = (id: string) => twin.sites.flatMap((site) => site.conditions).find((item) => item.id === id)!
const slope = find('slope')
const added = (kind: InterventionKind, at = 1) => [{ id: `${kind}${at}`, kind, at }]
const plain = (item: TwinCondition) => item.series

/** A site with one made-up condition: high from 100, medium from 50. */
const made = (series: WatchSample[], rest: Partial<TwinCondition> = {}) => {
  const condition = {
    ...find('river'),
    id: 'made',
    series,
    members: [],
    rule: { direction: 'above', high: 100, medium: 50 },
    ...rest,
  } as TwinCondition
  return { ...coldwater, conditions: [condition] }
}
const listed = (series: WatchSample[], from: number, to: number) => changesBetween(made(series), plain, [], from, to)

describe('what changed after a jump', () => {
  const rise: WatchSample[] = [
    [-24, 0],
    [0, 0],
    [10, 200],
    [20, 0],
    [40, 0],
  ]
  it('says which level it came to and the hour it crossed, forwards and back', () => {
    const [on] = listed(rise, 0, 8)
    expect(on).toMatchObject({ kind: 'level', level: 'high', values: ['0 m³/s', '160 m³/s'] })
    expect(on.detail).toBe(`High risk (limit 100 m³/s) from ${hourOn(coldwater, 5, 8)}`)
    const [back] = listed(rise, 8, 0)
    expect(back.level).toBe('low')
    expect(back.detail).toContain(`comes later, ${atHour(coldwater, 5, 0)}`)
  })
  it('does not lose a peak that came and went inside the jump', () => {
    const [peak] = listed(rise, 0, 30)
    expect(peak.values).toEqual(['0 m³/s', '0 m³/s'])
    expect(peak.detail).toContain('in between')
    expect(peak.detail).toContain(hourOn(coldwater, 5, 30))
  })
  it('counts the limit as passed at the very hour a marker goes to', () => {
    // Whichever condition the outlook takes past its limit first.
    const [first] = coldwater.conditions
      .map(({ id, series, rule }) => ({ id, at: crossingTime(series, rule.high, rule.direction, 0) }))
      .filter((item): item is { id: string; at: number } => item.at !== null && item.at > 0)
      .sort((a, b) => a.at - b.at)
    const { at } = first
    const row = changesBetween(coldwater, plain, [], 0, at).find(({ condition }) => condition === first.id)!
    expect(row.level).toBe('high')
    expect(row.detail).toContain(hourOn(coldwater, at, at))
  })
  it('leaves out what hardly moved, and a nudge of the clock', () => {
    const flat: WatchSample[] = [
      [-24, 10],
      [0, 10],
      [40, 34],
    ]
    expect(listed(flat, 0, 12)).toEqual([])
    expect(listed(flat, 0, 40)).toEqual([])
    expect(listed([...flat, [80, 48]], 0, 80)).toHaveLength(1)
    expect(isJump(0, 1, [])).toBe(false)
    expect(isJump(0, 3, [])).toBe(true)
    expect(isJump(3, 4, listed(rise, 4, 5.5))).toBe(true)
  })
  it('puts the gravest first and drills last', () => {
    for (const site of twin.sites)
      for (const to of [24, 72, -20]) {
        const list = changesBetween(site, plain, [], 0, to)
        const real = list.filter(({ drill }) => !drill)
        expect(list.slice(0, real.length)).toEqual(real)
        expect(real.map(({ weight }) => weight)).toEqual(real.map(({ weight }) => weight).sort((a, b) => b - a))
        for (const row of list) expect(row.detail).not.toMatch(/NaN|undefined|Invalid/)
      }
  })
  it('tells of missions and detections inside the jump only', () => {
    const mission = {
      id: 'M-1',
      kind: 'crew',
      site: 'coldwater',
      title: 'Walk',
      start: 3,
      phases: [{ id: 'work', label: '', minutes: 120 }],
    } as unknown as Mission
    const rows = (from: number, to: number) =>
      changesBetween(coldwater, plain, [mission], from, to).filter(({ kind }) => kind === 'mission')
    expect(rows(0, 4)[0].detail).toBe(`Set off ${hourOn(coldwater, 3, 4)}`)
    expect(rows(0, 6)[0].detail).toContain('back')
    expect(rows(4, 0)[0].detail).toContain('Sets off')
    expect(rows(6, 12)).toEqual([])
    expect(changesBetween(coldwater, plain, [{ ...mission, stopped: true }], 0, 6).some((r) => r.mission)).toBe(false)

    const fire = place('shuswap')
    const passes = fire.fire!.passes.filter(({ time }) => time > -20 && time <= 0)
    const seen = changesBetween(fire, plain, [], -20, 0).find(({ kind }) => kind === 'hotspots')!
    expect(seen.title).toContain(String(passes.reduce((sum, { count }) => sum + count, 0)))
    expect(changesBetween(fire, plain, [], 0, -20).some(({ kind }) => kind === 'hotspots')).toBe(false)
  })
})

describe('a slope that would slide', () => {
  const shaken = slope.simulate(added('quake', 1)).series
  it('is an event at the hour of the quake, though the reading recovers', () => {
    const plainly = failsAt(slope, slope.series)
    expect(failsAt(slope, shaken)).toBe(1)
    expect(valueAt(shaken, 1)).toBeLessThan(1)
    if (plainly === null) expect(valueAt(shaken, 3)).toBeGreaterThan(1)
    expect(failureWords(coldwater, 1, 0)).toMatch(/^Would slide at \d/)
    expect(failureWords(coldwater, 1, 12)).toMatch(/^Would have slid (at|on) /)
  })
  it('heads the change list of any jump over it, and only a factor of safety can say so', () => {
    const [top] = changesBetween(coldwater, (item) => (item === slope ? shaken : item.series), [], 0, 12)
    expect(top).toMatchObject({ kind: 'slide', condition: 'slope' })
    expect(Number(top.values![1])).toBeLessThan(1)
    expect(failsAt(find('river'), [[0, 0.5]])).toBeNull()
  })
})

describe('branches A and B', () => {
  const run = (item: TwinCondition, kind?: InterventionKind) =>
    outcomeOf(item, kind ? item.simulate(added(kind)) : item)
  it('says a branch changes nothing where nothing in it acts on the condition', () => {
    expect(branchWords(coldwater, slope, 'Branch A', added('flood'), run(slope, 'flood'), run(slope))).toBe(
      'Branch A changes nothing here: flood does not act on slope stability.',
    )
    expect(branchWords(coldwater, slope, 'Branch B', [], run(slope), run(slope))).toContain('plain outlook')
    expect(verdict(coldwater, slope, run(slope, 'flood'), run(slope))).toBe('Branches A and B come out the same here.')
  })
  it('names the better branch whichever side it is on', () => {
    for (const [id, good, bad] of [
      ['slope', 'drainage', 'ground'],
      ['erosion-26', 'armour', 'flood'],
      ['fire-5l072', 'firebreak', 'wind'],
    ] as const) {
      const item = find(id)
      const site = place(item.site)
      expect(verdict(site, item, run(item, good), run(item, bad)), id).toMatch(/^Branch A is better\. It /)
      expect(verdict(site, item, run(item, bad), run(item, good)), id).toMatch(/^Branch B is better\. It /)
    }
  })
  it('counts the hours gained as the table and the sentence both have them', () => {
    const outcome = (at: number | null, hours = 0) => ({ at, hours, worst: 1, fails: null, runs: null })
    expect(gainWords(outcome(14), outcome(5))).toBe('9 h later')
    expect(against(coldwater, slope, outcome(14), outcome(5), 'the outlook')).toEqual({
      better: true,
      words: 'holds off high risk for 9 h longer than the outlook',
    })
    expect(gainWords(outcome(0, 30), outcome(0, 40))).toBe('for 30 h, 10 h less')
    expect(gainWords(outcome(null), outcome(5))).toBe('held off')
  })
  it('puts a slide before any gain in hours', () => {
    expect(verdict(coldwater, slope, run(slope, 'drainage'), run(slope, 'quake'))).toMatch(/never has the slope slide/)
  })
  it('says when a flood added at the clock starts to show', () => {
    const river = find('river')
    const flooded: Run = river.simulate(added('flood', 6))
    const at = showsAt(river, flooded, river)!
    expect(at).toBeGreaterThan(6)
    expect(at).toBeLessThan(8)
    expect(valueAt(flooded.series, 6)).toBeCloseTo(valueAt(river.series, 6), 5)
    expect(widestAt(flooded, river)).toBe(10)
    expect(showsAt(slope, slope.simulate(added('flood', 6)), slope)).toBeNull()
  })
})

describe('what is offered', () => {
  it('splits it by whether it acts on the chosen condition, and loses nothing', () => {
    for (const site of twin.sites)
      for (const chosen of site.conditions) {
        const { own, rest, left } = offered(site, chosen)
        expect([...own, ...rest, ...left].sort()).toEqual([...eventKinds, ...workKinds].sort())
        for (const kind of own) expect(movedBy(site, kind)).toContain(chosen)
        for (const kind of rest) expect(movedBy(site, kind)).not.toContain(chosen)
      }
    expect(offered(coldwater, slope).own).not.toContain('flood')
    expect(offered(coldwater, slope).rest).toEqual(expect.arrayContaining(['flood', 'armour']))
  })
})
