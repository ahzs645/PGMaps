import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { skiMaps } from './skiDestinations'
import { boundarySigns, hillItems, movingLifts, runFeatures, skiLegend, type SkiHill, type SkiItem } from './skiHill'
import { summerHill, type SummerFile } from './summer'
import { hillTours } from './tours'

const read = <T>(file: string) => JSON.parse(readFileSync(new URL(`./data/${file}`, import.meta.url), 'utf8')) as T
const load = (id: keyof typeof skiMaps) => {
  const winter = read<SkiHill>(`${id}.json`)
  const file = read<SummerFile>(`${id}-summer.json`)
  const hill = summerHill(winter, file, skiMaps[id].summer)
  return { winter, file, hill, items: hillItems(hill, skiMaps[id].name) }
}
const ids = Object.keys(skiMaps) as (keyof typeof skiMaps)[]

describe.each(ids)('%s in summer', (id) => {
  const { winter, file, hill, items } = load(id)

  it('is the same ground with the trails for its runs, and nothing that is only there in winter', () => {
    expect(hill.boundary).toBe(winter.boundary)
    expect(hill.places).toBe(winter.places)
    expect(hill.lifts.map(({ line }) => line)).toEqual(winter.lifts.map(({ line }) => line))
    expect(hill.runs).toBe(file.trails)
    expect([hill.areas, hill.nordic, hill.floodlights]).toEqual([[], undefined, undefined])
    expect(boundarySigns(hill).features).toEqual([])
    // No trail has a ski run's id, or a choice would mean two things.
    const runs = new Set(winter.runs.map((run) => run.id))
    expect(hill.runs.filter((run) => runs.has(run.id))).toEqual([])
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length)
  })

  it('calls nothing a ski run or groomed', () => {
    // A trail's own name may say it, as Otway's Home Run does.
    const own = new Set(hill.runs.map((run) => run.name))
    for (const { title, subtitle } of items)
      expect(own.has(title) ? subtitle : `${title} ${subtitle}`).not.toMatch(/\bruns?\b/i)
    expect(runFeatures(hill).features.filter(({ properties }) => properties!.width !== 0)).toEqual([])
    const legend = skiLegend(hill, false, true).flatMap(({ entries }) => entries.map(({ label }) => label))
    expect(legend).not.toContain('Slow zone')
    expect(legend).not.toContain('Lamp post')
  })

  it('points the way only along a trail mapped as one way', () => {
    const oneWay = new Set(hill.runs.filter((run) => run.oneWay).map((run) => run.id))
    for (const { properties } of runFeatures(hill).features)
      expect(properties!.arrows).toBe(oneWay.has(properties!.id as string))
  })

  it('has tours that say only what is there', () => {
    for (const { stops } of hillTours(hill, items, id))
      for (const { title, caption } of stops)
        expect(`${title} ${caption}`).not.toMatch(/undefined|NaN|null|Infinity|\bruns?\b/)
  })

  it('moves only the lifts the resort says run then', () => {
    expect(movingLifts(winter)).toBe(winter.lifts)
    expect(
      movingLifts(hill)
        .map((lift) => lift.id)
        .sort(),
    ).toEqual([...(skiMaps[id].summer?.lifts ?? [])].sort())
  })
})

describe('Revelstoke in summer', () => {
  const { hill, items } = load('revelstoke')
  const item = (id: string) => items.find((each) => each.id === id) as SkiItem

  it('says who a trail is for and which lifts open, and lists the trails first', () => {
    expect(items[0].type).toBe('run')
    expect(item('trail-fifty-six-twenty').subtitle).toBe('Bike trail, More difficult')
    expect(item('lift-revelation-gondola-upper').subtitle).toMatch(/^Gondola · open in summer 20\d\d$/)
    expect(item('lift-the-stoke').subtitle).toBe('4-seat chairlift')
  })

  it('joins a trail mapped in parts into its whole length, from its top where it is one way', () => {
    const trail = hill.runs.find((run) => run.id === 'trail-fifty-six-twenty')!
    expect(trail.oneWay).toBe(true)
    expect(trail.lengthM).toBeGreaterThan(13_000)
    const line = trail.profile ?? trail.parts[0].line
    expect(line[0][2] - line[line.length - 1][2]).toBeGreaterThan(1600)
  })
})
