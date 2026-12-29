import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BIKE_PARKING_MEASURES, LONGEST_RIDE } from '@/lib/bikeParking/areaMeasureSet'
import type { CityAccess, LonLat } from '@/lib/cityAccess/types'
import { sidewalkMeasures } from '@/lib/sidewalks/areaMeasures'
import { TRAVELLERS } from '@/lib/sidewalks/travellers'
import type { SidewalkCity } from '@/lib/sidewalks/types'
import { treeMeasures } from '@/lib/treeChange/areaMeasures'
import type { TreeCity } from '@/lib/treeChange/types'
import { readAreaMeasures, type AreaMeasureFile } from './areaMeasures'
import { homePoints, nearHome } from './nearHome'
import { AREA_MEASURE_SETS } from './sets'

const read = (path: string) => JSON.parse(readFileSync(`public/data/${path}`, 'utf8')) as unknown
const city = read('city-access/prince-george.json') as CityAccess
const homes = homePoints(city, read('city-access/prince-george-rides.json') as Parameters<typeof homePoints>[1])
const fileOf = (id: string) =>
  JSON.parse(
    readFileSync(`public${AREA_MEASURE_SETS.find((set) => set.id === id)!.files[0]}`, 'utf8'),
  ) as AreaMeasureFile

describe('every page’s area measures', () => {
  it.each(AREA_MEASURE_SETS.map((set) => [set.id, set] as const))(
    '%s publishes what its set lists, on the city’s areas: run areas:build',
    (id, set) => {
      const file = fileOf(id)
      for (const level of ['da', 'db'] as const) {
        expect(Object.keys(file.levels[level]!.values).sort()).toEqual(set.measures.map(({ key }) => key).sort())
        expect(readAreaMeasures(set, level, file).size).toBe(level === 'da' ? 135 : 813)
        for (const { key, format } of set.measures) {
          const values = file.levels[level]!.values[key].filter((value) => value !== null)
          expect(values.length).toBeGreaterThan(level === 'da' ? 110 : 600)
          if (format === 'percent') for (const value of values) expect(Math.abs(value)).toBeLessThanOrEqual(1)
        }
      }
    },
  )
})

describe('near home', () => {
  it('averages a block over its starting points, and has nothing where none has a figure', () => {
    const at = (metres: number): [number, number] => [0, metres / 111_195]
    const near = nearHome(
      [
        { block: 0, share: 0.75, point: at(0) },
        { block: 0, share: 0.25, point: at(1000) },
        { block: 1, share: 1, point: at(5000) },
      ],
      2,
      [at(100), at(300), at(1100)],
      (found) => ({ count: found.length || null }),
    )
    expect(near.count).toEqual([1.75, null])
  })

  it('starts from every block of the city', () => {
    expect(new Set(homes.map(({ block }) => block)).size).toBe(city.blocks.id.length)
  })
})

describe('Sidewalks for the labs', () => {
  it('is in step with the page’s own files, but for main streets, which only the builder reads', () => {
    const lines = read('sidewalks/prince-george-pieces.geojson') as GeoJSON.FeatureCollection<GeoJSON.LineString>
    const made = sidewalkMeasures(
      read('sidewalks/prince-george.json') as SidewalkCity,
      lines.features.map(({ geometry }) => geometry.coordinates as LonLat[]),
      [],
      homes,
      city.blocks,
    )
    const file = fileOf('sidewalks')
    for (const level of ['da', 'db'] as const)
      made.levels[level]!.values.noSidewalk = file.levels[level]!.values.noSidewalk
    expect(file).toEqual(made)
  })
  const { values } = fileOf('sidewalks').levels.db!
  it('counts a barrier as hard too, and finds more of them for a wheelchair than a scooter', () => {
    for (const { id } of TRAVELLERS)
      values[`${id}.hard`].forEach((hard, i) => {
        if (hard !== null) expect(hard).toBeGreaterThanOrEqual(values[`${id}.barrier`][i]!)
      })
    values['wheelchair.hard'].forEach((hard, i) => {
      if (hard !== null) expect(hard).toBeGreaterThanOrEqual(values['powered.hard'][i]!)
    })
  })
  it('has no share where there is next to no path', () => {
    values['wheelchair.hard'].forEach((hard, i) => {
      if (values.pathKm[i] === 0) expect(hard).toBeNull()
    })
  })
})

describe('Tree change for the labs', () => {
  it('is in step with the page’s own file, and its change is what was gained less what was lost', () => {
    const file = fileOf('treeChange')
    expect(file).toEqual(treeMeasures(read('trees/prince-george.json') as TreeCity, homes, city.blocks))
    const { change, gained, lost } = file.levels.db!.values
    change.forEach((points, i) => expect(points).toBeCloseTo(gained[i]! - lost[i]!, 2))
  })
})

describe('Bike parking for the labs', () => {
  it('names every centre of the city, and stops counting where City access does', () => {
    const { centres } = read('bike-parking/prince-george.json') as { centres: { id: string }[] }
    expect(BIKE_PARKING_MEASURES.measures[0].parts).toEqual(centres.map(({ id }) => id))
    expect(city.built.limitMinutes).toBe(LONGEST_RIDE)
    const { nearest, ...rides } = fileOf('bikeParking').levels.db!.values
    nearest.forEach((minutes, i) => expect(minutes).toBe(Math.min(...Object.values(rides).map((column) => column[i]!))))
  })
})
