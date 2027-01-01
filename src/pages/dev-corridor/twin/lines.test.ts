import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { valueAt } from '@pgmaps/geo-toolkit/calculations/watch'
import { metresBetween, nearestOnLine, stationAlong } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { readPoint } from '../shell/handoff'
import { diagramForReplay } from './diagramLink'
import { inside } from './exposure'
import {
  fitStretch,
  isWhole,
  nextStretch,
  reachTo,
  readStretch,
  routeLength,
  stretchAround,
  stretchCode,
  towerNear,
} from './lines'
import { eventKinds, workKinds } from './model'
import { buildTwin, type TwinData } from './sites'
import { slopeGround } from './slope'
import { movedBy, whenWords, windWhatIf } from './whatIf'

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

describe('choosing part of a line', () => {
  it('opens the chosen point in Site diagram and omits the replay scenario', () => {
    const empty = { tower: null, pipe: null, stretch: null, condition: null, asset: null }
    const at = (pick: Partial<Parameters<typeof diagramForReplay>[0]>) =>
      new URLSearchParams(diagramForReplay({ ...empty, ...pick }).split('?')[1])
    expect(at({}).toString()).toBe('view=diagram')
    const asset = twin.assets.find((a) => a.id === 'trans-mountain')!
    const coldwater = site('coldwater')
    const condition = coldwater.conditions.find((c) => c.id === 'slope')!
    expect(metresBetween(readPoint(at({ asset }))!, asset.point)).toBeLessThan(0.1)
    expect(metresBetween(readPoint(at({ asset, condition }))!, condition.point)).toBeLessThan(0.1)
    const stretch = readStretch(coldwater, 'trans-mountain:5-9')!
    const line = stretch.line
    expect(metresBetween(readPoint(at({ stretch }))!, stationAlong(line.path, 7000).point)).toBeLessThan(0.1)
    const pipe = { line, along: 8000 }
    expect(metresBetween(readPoint(at({ pipe, condition }))!, stationAlong(line.path, 8000).point)).toBeLessThan(0.1)
    const supports = site('beaverley').lines[0].supports!
    const tower = at({ tower: { supports, index: 1 }, condition })
    expect(metresBetween(readPoint(tower)!, supports.route[1].point)).toBeLessThan(0.1)
    expect(tower.get('name')).toBe(supports.name(1))
    expect([...tower.keys()]).toEqual(['view', 'point', 'name', 'radius', 'terrain'])
  })

  it('takes the five kilometres that hold a place, and never runs off the end', () => {
    expect(stretchAround(41_700, 12_300)).toEqual([10_000, 15_000])
    expect(stretchAround(41_700, 41_600)).toEqual([36_700, 41_700])
    expect(stretchAround(400, 200)).toEqual([0, 400])
  })

  it('lets a stretch out to a place outside it, and takes it in from the nearer end', () => {
    expect(reachTo([10, 20], 4)).toEqual([4, 20])
    expect(reachTo([10, 20], 30)).toEqual([10, 30])
    expect(reachTo([10, 20], 12)).toEqual([12, 20])
    expect(reachTo([10, 20], 18)).toEqual([10, 18])
    expect(reachTo([10, 10], 14)).toEqual([10, 14])
  })

  it('steps on from where a stretch set by hand ends, and stops at the end of the line', () => {
    expect(nextStretch(9500, 4300, 7200, 1)).toEqual([6600, 9500])
    expect(nextStretch(41_700, 4300, 7200, 1)).toEqual([7200, 10_100])
    expect(nextStretch(41_700, 7200, 10_100, -1)).toEqual([4300, 7200])
  })

  it('goes one tower on for a small move, and to the nearest for a long one', () => {
    const route = [0, 400, 800, 1200].map((metres) => ({ metres }))
    expect(towerNear(route, 450, 400)).toBe(2)
    expect(towerNear(route, 350, 400)).toBe(0)
    expect(towerNear(route, 1150, 400)).toBe(3)
    expect(towerNear(route, 450)).toBe(1)
    expect(towerNear(route, 1250, 1200)).toBe(3)
  })

  it('reads back what it writes in the address and turns down what is not on a line', () => {
    const coldwater = site('coldwater')
    const found = readStretch(coldwater, stretchCode('trans-mountain', 5000, 9000))!
    expect([found.line.id, found.from, found.to]).toEqual(['trans-mountain', 5000, 9000])
    const all = readStretch(coldwater, 'trans-mountain:0-999')!
    expect(isWhole(routeLength(all.line), all.from, all.to)).toBe(true)
    for (const bad of ['', 'trans-mountain', 'trans-mountain:4', 'trans-mountain:a-b', 'nothing:1-2'])
      expect(readStretch(coldwater, bad)).toBeNull()
    expect(fitStretch(5000, 5000, 5000)).toEqual([4800, 5000])
  })
})

describe('what-if', () => {
  it('names exactly the conditions each event and work changes', () => {
    for (const place of twin.sites)
      for (const kind of [...eventKinds, ...workKinds]) {
        const changed = place.conditions.filter((item) => {
          // Twice: rain on ground that is already full changes nothing until it has drained.
          const twice = [1, 60].map((at) => ({ id: `a${at}`, kind, at }))
          const [before, after] = [item.simulate([]), item.simulate(twice)]
          return (
            after.series !== before.series &&
            after.series.some(([time, value]) => Math.abs(value - valueAt(before.series, time)) > 1e-6)
          )
        })
        expect(movedBy(place, kind), `${kind} at ${place.id}`).toEqual(changed)
      }
  }, 60_000)

  it('leaves wind out where only buried pipes are watched', () => {
    expect(movedBy(site('coldwater'), 'wind')).toEqual([])
    expect(movedBy(site('shuswap'), 'wind').map(({ kind }) => kind)).toContain('fire')
  })

  it('says the wind as a speed, with when it blows', () => {
    expect(windWhatIf(site('shuswap'), 1)).toMatch(
      /^Up to \d+ km\/h where the forecast has \d+\. It blows the fire at the line$/,
    )
    expect(windWhatIf(site('beaverley'), 1)).toMatch(/^A storm blows .* branches at the wire, 1\.8 times/)
    expect(whenWords(site('shuswap'), { kind: 'wind', at: 1 })).toMatch(/ to \d\d:\d\d$/)
    expect(whenWords(site('coldwater'), { kind: 'armour', at: 1 })).toMatch(/^From /)
  })
})

describe('the slope in question', () => {
  const coldwater = site('coldwater')
  const slope = coldwater.conditions.find(({ kind }) => kind === 'slope')!
  const ground = slopeGround(coldwater, slope)!

  it('runs from above the pipe to below it, downhill, round the place itself', () => {
    expect(ground.km).toBe(21)
    expect([ground.crest, ground.toe]).toEqual([-160, 40])
    expect(ground.fall).toBe(83)
    expect(inside(slope.point, ground.ring)).toBe(true)
    for (const [from, to] of ground.arrows) expect(metresBetween(from, to)).toBeCloseTo(160, -1)
    const pipe = coldwater.lines.find(({ id }) => id === 'trans-mountain')!.path
    expect(nearestOnLine(ground.top, pipe).distance).toBeGreaterThan(60)
  })

  it('is not drawn where no heights were read', () => {
    const drill = site('beaverley').conditions.find(({ kind }) => kind === 'slope')!
    expect(slopeGround(site('beaverley'), drill)).toBeNull()
  })
})
