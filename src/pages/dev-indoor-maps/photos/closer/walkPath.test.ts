import { describe, expect, it } from 'vitest'
import { BY_PHONE, type LibraryPhoto } from '../library'
import { nextOn } from './usePlayWalk'
import { between, clashOf, walkPath } from './walkPath'
import { legsOf } from './WalkOnMap'

const start = Date.parse('2026-07-01T16:00:00Z')
/** A photo `seconds` after the start, `metres` north of it and `up` above it, looking north. */
const photo = (
  id: string,
  seconds: number,
  metres: number,
  up = 0,
  more: Partial<LibraryPhoto> = {},
): LibraryPhoto => ({
  id,
  name: id + '.HEIC',
  time: new Date(start + seconds * 1000).toISOString(),
  level: 'outdoors',
  check: 'rough',
  camera: {
    ...{ lng: -122.814, lat: 53.89 + metres / 110574, altitudeMeters: 760 + up },
    ...{ bearing: 0, pitch: 0, roll: 0, hfov: 60 },
  },
  ...more,
})
const along = (...photos: LibraryPhoto[]) => walkPath({ id: photos[0].id, photos })
const wrong = (...photos: LibraryPhoto[]) =>
  along(...photos).steps.flatMap(({ misfit, photo: { id } }) => (misfit ? [id] : []))
const walked = [0, 1, 2, 3, 4, 5].map((i) => photo(`${i}`, 5 * i, 6 * i))

describe('the way of a walk', () => {
  it('fits, however long someone stands, and is as long as it was', () => {
    expect(wrong(...walked, photo('later', 400, 31))).toEqual([])
    expect(along(...walked).metres).toBeCloseTo(30, 0)
  })
  it('has no place for one that nobody could walk to, on the ground or up', () => {
    const with1 = (one: LibraryPhoto) => wrong(...walked.slice(0, 3), one, ...walked.slice(3))
    expect(with1(photo('far', 11, 48))).toEqual(['far'])
    expect(with1(photo('high', 11, 13, 12))).toEqual(['high'])
    // It says which of the two it is that it does not go with.
    const early = along(...walked.slice(0, 3), photo('early', 14, 2), ...walked.slice(3)).steps
    expect(early[3].misfit).toBe(true)
    expect(clashOf(early, 3)).toMatchObject({ before: false, seconds: 1 })
    // Several one after another, too, and the walk goes on after them.
    expect(wrong(...walked.slice(0, 3), photo('a', 11, 60), photo('b', 12, 61), ...walked.slice(3))).toEqual(['a', 'b'])
    // At the start and the end as well.
    expect(wrong(photo('first', -1, 60), ...walked, photo('last', 26, 90))).toEqual(['first', 'last'])
  })
  it('believes a place that was found over what the phone wrote', () => {
    const phone = (id: string, seconds: number, metres: number, error: number) =>
      photo(id, seconds, metres, 0, { how: BY_PHONE, check: undefined, phone: { error } })
    const path = along(walked[0], phone('p', 5, 20, 12), walked[2], phone('q', 11, 70, 12), walked[3])
    expect(path.steps.map(({ loose }) => loose)).toEqual([undefined, 12, undefined, 12, undefined])
    expect(path.steps.map(({ misfit }) => misfit)).toEqual([false, false, false, true, false])
    // Whole between the sure ones, dashed to the other, and past the one that does not fit.
    const { sure, unsure } = legsOf(path.steps)
    expect([sure.length, unsure.length]).toEqual([1, 2])
    expect(sure[0]).toEqual([path.steps[2].at, path.steps[4].at])
  })
})

it('sets a photo between those before and after it, by the time, looking its own way', () => {
  const far = photo('far', 12.5, 48, 0, { level: undefined })
  far.camera = { ...far.camera!, bearing: 200, hfov: 70 }
  const { steps } = along(...walked.slice(0, 3), far, ...walked.slice(3))
  const { camera, level } = between(steps, 'far')!
  expect((camera.lat - 53.89) * 110574).toBeCloseTo(15, 1)
  expect(camera).toMatchObject({ bearing: 200, hfov: 70, altitudeMeters: 760 })
  expect(level).toBe('outdoors')
  // Nobody knows what comes after the last one.
  expect(between(along(...walked, photo('last', 26, 90)).steps, 'last')).toBeUndefined()
})

it('passes photos over only at the highest speeds, and stops at the last', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f']
  expect(([1, 2, 4, 8] as const).map((speed) => nextOn(ids, 0, speed))).toEqual(['b', 'b', 'c', 'e'])
  expect(nextOn(ids, 4, 8)).toBe('f')
})
