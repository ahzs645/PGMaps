import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hillItems, type SkiHill } from './skiHill'
import { skiMaps } from './skiDestinations'
import { summerHill, type SummerFile } from './summer'
import {
  hiddenLines,
  hillOnPicture,
  itemsOnPicture,
  looking,
  paintingFor,
  PICTURE_LIGHTS,
  PICTURE_STYLES,
  pictureCorners,
  pictureFor,
  pictureMiddle,
  pictureShows,
  placesOnPicture,
  routeOnPicture,
  TRAIL_MAP_VERSION,
  withinPicture,
  type TrailMap,
  type TrailPicture,
} from './trailMap'

const data = 'src/pages/dev-ski-hills/data/'
const read = <T>(file: string) => JSON.parse(readFileSync(data + file, 'utf8')) as T
const hills = Object.values(skiMaps).flatMap(({ id, name, summer }) => {
  const hill = read<SkiHill>(id + '.json')
  return [
    { id, name, hill, map: read<TrailMap>(id + '-trail-map.json') },
    {
      id,
      name: `${name} in summer`,
      hill: summerHill(hill, read<SummerFile>(id + '-summer.json'), summer),
      map: read<TrailMap>(id + '-trail-map-summer.json'),
    },
  ]
})

describe.each(hills)('the trail map of $name', ({ id, name, hill, map }) => {
  const [whole] = map.pictures
  // Fails when build_hills.py has run and build_trail_map.py has not.
  it('was built from the runs, lifts and areas the page has', () => {
    expect([map.version, map.hill, map.osmDate]).toEqual([TRAIL_MAP_VERSION, id, hill.osmDate])
    expect(whole.id).toBe('hill')
    expect(Object.keys(whole.runs)).toEqual(hill.runs.map((run) => run.id))
    for (const run of hill.runs) expect(whole.runs[run.id].parts).toHaveLength(run.parts.length)
    expect(Object.keys(whole.lifts)).toEqual(hill.lifts.map((lift) => lift.id))
    expect(!whole.boundary).toBe(!!hill.approximateExtent)
    const paintings = PICTURE_STYLES.flatMap(({ value }) =>
      PICTURE_LIGHTS.map((light) => paintingFor(value, light)),
    ).sort()
    expect(Object.keys(map.colors).sort()).toEqual(paintings)
    for (const picture of map.pictures) {
      expect(Object.keys(picture.images).sort()).toEqual(paintings)
      for (const run of Object.keys(picture.runs)) expect(hill.runs.some((each) => each.id === run)).toBe(true)
      for (const file of Object.values(picture.images)) expect(existsSync(data + file), file).toBe(true)
    }
  })

  it('shows every run and lift, in the picture that opens for it', () => {
    for (const item of hillItems(hill, name)) {
      if (item.type !== 'run' && item.type !== 'lift') continue
      const picture = map.pictures.find((each) => each.id === pictureFor(map, item.id, 'hill'))!
      expect(pictureShows(picture, item), item.title).toBe(true)
      const shown = hillOnPicture(hill, picture)
      expect(itemsOnPicture([item], shown, picture)[0].points.length, item.title).toBeGreaterThan(1)
    }
  })

  it('keeps every line on the page and its heights true', () => {
    for (const picture of map.pictures) {
      const [[west, north], , [east, south]] = pictureCorners(picture)
      const shown = hillOnPicture(hill, picture)
      for (const run of shown.runs) {
        const real = hill.runs.find((each) => each.id === run.id)!
        const heights = real.parts.flatMap(({ line }) => line.map((p) => p[2]))
        for (const [x, y, z] of run.parts.flatMap((part) => part.line)) {
          // A line's last point can be the first past the edge, so it reaches it.
          expect(x > west - 0.001 && x < east + 0.001 && y > south - 0.001 && y < north + 0.001, run.id).toBe(true)
          expect(z).toBeGreaterThanOrEqual(Math.min(...heights) - 0.01)
          expect(z).toBeLessThanOrEqual(Math.max(...heights) + 0.01)
        }
      }
    }
  })

  it('stands every lamp post in sight on the page, in the order of the hill’s file', () => {
    for (const picture of map.pictures) {
      const posts = hill.floodlights?.posts ?? []
      expect(picture.floodlights?.length ?? 0).toBe(posts.length)
      const [[west, north], , [east, south]] = pictureCorners(picture)
      const shown = hillOnPicture(hill, picture).floodlights?.posts ?? []
      expect(shown.length).toBeGreaterThanOrEqual(posts.length * 0.9)
      for (const { at } of shown) expect(at[0] > west && at[0] < east && at[1] > south && at[1] < north).toBe(true)
    }
  })

  // Two hills have no summer trail to put one on.
  it.runIf(hill.runs.length)(
    'puts a place on a run or lift on its line in the picture, and a planned route with it',
    () => {
      const place = placesOnPicture(hill, whole)
      const run = hill.runs.find((each) => each.parts[0].line.length > 6)!
      const line = run.parts[0].line
      const [[west]] = pictureCorners(whole)
      const px = (at: readonly number[]) => [((at[0] - west) / 0.05) * whole.w * 10]
      const xy = whole.runs[run.id].parts[0].xy
      expect(px(place(line[0], run.id)!)[0]).toBeCloseTo(xy[0], 0)
      expect(px(place(line[line.length - 1], run.id)!)[0]).toBeCloseTo(xy[xy.length - 2], 0)
      expect(place([line[0][0] + 0.2, line[0][1]])).toBeNull()
      const route = routeOnPicture({ line, start: [line[0][0], line[0][1]], finish: null }, place)!
      expect(route.line).toHaveLength(line.length)
      expect(route.line.map((p) => p[2])).toEqual(line.map((p) => p[2]))
      expect(route.finish).toBeNull()
    },
  )
})

const picture: TrailPicture = {
  id: 'hill',
  w: 1000,
  h: 500,
  bearing: 175,
  images: {
    painted: '',
    simple: '',
    'painted-sunset': '',
    'simple-sunset': '',
    'painted-night': '',
    'simple-night': '',
  },
  runs: { a: { parts: [{ xy: [1000, 1000, 2000, 2000, 3000, 3000, 4000, 4000, 5000, 4000], off: [2, 4] }] } },
  lifts: {},
  areas: {},
}
const hill = {
  id: 'x',
  osmDate: '',
  licence: '',
  boundary: [[0, 50, 0]],
  lifts: [],
  areas: [],
  runs: [
    {
      id: 'a',
      parts: [
        {
          rating: 'easy',
          line: [
            [0, 50, 100],
            [0, 50.01, 0],
          ],
        },
      ],
      profile: null,
    },
  ],
} as unknown as SkiHill

describe('one picture', () => {
  it('cuts a run where a ridge hides it, and dots what is behind', () => {
    const [run] = hillOnPicture(hill, picture).runs
    // Points 0 and 1 are seen, 2 and 3 are not, 4 is again; a cut reaches the next point, so no gap opens.
    expect(run.parts.map(({ line }) => line.length)).toEqual([3])
    expect(run.parts[0].line.map((p) => p[2])).toEqual([100, 75, 50])
    const { features } = hiddenLines(hill, picture)
    expect(features.map((f) => [f.properties?.rating, f.geometry.coordinates.length])).toEqual([['easy', 3]])
  })

  it('never lets the picture leave the map', () => {
    const view = { width: 500, height: 800, slack: 0, maxZoom: 16 }
    const out = withinPicture(picture, { lng: 5, lat: 5 }, 3, view)
    // As wide as the map at the least, and in the middle where it is lower than the map.
    expect(0.05 * (512 / 360) * 2 ** out.zoom).toBeCloseTo(500)
    expect(out.center.lng).toBeCloseTo(0)
    expect(out.center.lat).toBeCloseTo(0)
    const near = withinPicture(picture, { lng: 5, lat: 0 }, 15, view)
    expect(near.center.lng + 250 / ((512 / 360) * 2 ** 15)).toBeCloseTo(0.025)
    expect(withinPicture(picture, { lng: 0, lat: 0 }, 20, view).zoom).toBe(16)
  })

  it('opens on the runs, or on their middle where the screen is narrow', () => {
    const wide = pictureMiddle(picture)
    const narrow = pictureMiddle(picture, 0.5)
    expect(narrow[1][0] - narrow[0][0]).toBeCloseTo((wide[1][0] - wide[0][0]) / 2)
    expect(narrow[0][1]).toBe(wide[0][1])
  })

  it('says which way it looks', () => {
    expect([0, 95, 175, 230, 350].map(looking)).toEqual(
      ['north', 'east', 'south', 'south-west', 'north'].map((way) => 'looking ' + way),
    )
  })
})

it('opens the closer picture for the runs it was made for, and stays where a choice can be seen', () => {
  const closer = { ...picture, id: 'closer' as const, clearer: ['b'], runs: { ...picture.runs, b: { parts: [] } } }
  const map = {
    pictures: [{ ...picture, runs: { ...picture.runs, b: { parts: [] }, c: { parts: [] } } }, closer],
  } as unknown as TrailMap
  expect(pictureFor(map, 'b', 'hill')).toBe('closer')
  expect(pictureFor(map, 'a', 'closer')).toBe('closer')
  expect(pictureFor(map, 'c', 'closer')).toBe('hill')
  expect(pictureFor(map, null, 'closer')).toBe('closer')
})
