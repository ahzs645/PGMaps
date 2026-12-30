import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { hillItems, type SkiHill } from '../skiHill'
import { skiDestinations } from '../skiDestinations'
import { chosenLines, copyFor, pressLines, wholePicture, withinPicture, type TrailPicture } from '../trailMap'
import { frameOf, Land, Raster, readLand } from './ground'
import { layOut, FRAME } from './layout'
import { POSTER_H, POSTER_W, posterSize, SIGN_SIDE } from './messages'
import { grazing, Page } from './page'
import { chooseView } from './view'

const data = 'src/pages/dev-ski-hills/data/'
const ROOM = { left: 110, right: POSTER_W - 110, top: 440, bottom: POSTER_H - 190 }
const hills = Object.values(skiDestinations).map(({ id, name }) => ({ id, name }))

/** The hill's ground from the build's own file alone: coarser than the poster's, which adds Mapterhorn's tiles. */
function coarse(id: string) {
  const hill = JSON.parse(readFileSync(`${data}${id}.json`, 'utf8')) as SkiHill
  const file = readFileSync(`${data}${id}-land.bin`)
  const frame = frameOf(hill)
  const head = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const land = readLand(frame, head, new Uint8Array(inflateSync(file.subarray(24))))
  const cover = new Raster(new Float32Array(4), 2, 2, -frame.extent, frame.extent, frame.extent)
  return { hill, land: new Land(frame, { near: land, land, cover }) }
}

it('keeps a line whole along a crest, and hides what is well behind it', () => {
  const seen = [true, false, false, true, false, false, false]
  expect(grazing(seen, [0, 9, 31, 0, 30, 52, 20], 46)).toEqual([true, true, true, true, false, false, false])
  // Past the edge of the page nothing is known to be in view.
  expect(grazing([true, false], [0, Infinity], 46)).toEqual([true, false])
})

it('keeps the sign at three feet square on either screen and preserves both portrait sizes', () => {
  for (const dots of [1, 1.5]) {
    const sign = posterSize('sign', dots)
    expect([sign.w, sign.h]).toEqual([2700, 2700])
    expect(sign.w * sign.points).toBe(36 * 72)
    const poster = posterSize('poster', dots)
    expect([poster.w * poster.points, poster.h * poster.points]).toEqual([16 * 72 * dots, 18 * 72 * dots])
  }
})

describe.each(hills)('the sign of $name', ({ id }) => {
  it(
    'fits the full outline and all runs inside the frame, with room for the title and key',
    { timeout: 20_000 },
    () => {
      const { hill, land } = coarse(id)
      const { page, lines, title, box } = layOut(hill, land, 'sign', null, 218)
      expect(Object.keys(lines.runs)).toEqual(hill.runs.map((run) => run.id))
      expect(Object.keys(lines.lifts)).toEqual(hill.lifts.map((lift) => lift.id))
      for (const { xy } of [
        page.line(hill.boundary),
        ...Object.values(lines.runs).flatMap(({ parts }) => parts),
        ...Object.values(lines.lifts),
      ]) {
        expect(xy.every((n) => Number.isInteger(n) && n > FRAME * 10 && n < (SIGN_SIDE - FRAME) * 10)).toBe(true)
        for (const { x, y, w, h } of [title, box]) {
          expect(
            xy.some(
              (v, i) => i % 2 === 0 && v / 10 >= x && v / 10 <= x + w && xy[i + 1] / 10 >= y && xy[i + 1] / 10 <= y + h,
            ),
          ).toBe(false)
        }
      }
      // A model footprint may be drawn with its own key but never becomes an interactive ski area boundary.
      if (hill.approximateExtent) expect(lines.boundary).toBeUndefined()
    },
  )
})

describe.each(hills)('the poster of $name', ({ id, name }) => {
  const { hill, land } = coarse(id)
  const page = new Page(hill, chooseView(land, hill, ROOM), POSTER_W, POSTER_H, ROOM)
  const picture = {
    id: 'poster',
    w: POSTER_W,
    h: POSTER_H,
    bearing: page.view.bearing,
    ...page.lines(),
  } as TrailPicture

  it('stands on ground at the height of its lifts', () => {
    for (const lift of hill.lifts) {
      const [e, n, z] = land.frame.local(lift.line[0])
      expect(Math.abs(land.height(e, n) - z), lift.id).toBeLessThan(120)
    }
  })

  it('has a line for every run and lift, on the page', () => {
    expect(Object.keys(picture.runs)).toEqual(hill.runs.map((run) => run.id))
    for (const run of hill.runs) expect(picture.runs[run.id].parts).toHaveLength(run.parts.length)
    for (const { xy, off } of [
      ...Object.values(picture.runs).flatMap(({ parts }) => parts),
      ...Object.values(picture.lifts),
    ]) {
      expect(xy.every(Number.isInteger)).toBe(true)
      // What is seen is on the page; a stretch behind the hill may be past its edge.
      if (!off) for (let i = 0; i < xy.length; i += 2) expect(xy[i] >= 0 && xy[i] <= POSTER_W * 10).toBe(true)
    }
  })

  it('draws lifts going up the page', () => {
    for (const { xy } of Object.values(picture.lifts)) expect(xy[xy.length - 1]).toBeLessThan(xy[1])
  })

  it('looks the way it is asked to', () => {
    for (const bearing of [0, 90, 225]) expect(chooseView(land, hill, ROOM, bearing).bearing).toBe(bearing)
  })

  it('lights what is chosen and presses every line that is seen', () => {
    const items = hillItems(hill, name)
    const pressed = new Set(pressLines(picture, items).features.map((f) => f.properties?.id))
    expect(pressed.size).toBeGreaterThan(hill.runs.length / 2)
    for (const id of pressed) {
      const item = items.find((each) => each.id === id)!
      expect(chosenLines(picture, item).features.length, item.title).toBeGreaterThan(0)
    }
    expect(chosenLines(picture, null).features).toEqual([])
  })
})

describe('a poster on the map', () => {
  const picture = { w: 2400, h: 2700 } as TrailPicture

  it('can be seen whole, where a picture always fills the width', () => {
    const view = { width: 1600, height: 800, slack: 0.2, maxZoom: 16 }
    const least = (whole: boolean) => withinPicture(picture, { lng: 0, lat: 0 }, 3, { ...view, whole }).zoom
    expect(least(true)).toBeLessThan(least(false))
    expect(wholePicture(picture)).toHaveLength(4)
  })

  it('is drawn from the smallest copy that is still sharp', () => {
    const copies = [11, 13, 14, 15, 17].map((zoom) => copyFor(picture, zoom, 1.5, 1, 3))
    expect(copies[0]).toBe(2)
    expect(copies[4]).toBe(0)
    expect(copies).toEqual([...copies].sort((a, b) => b - a))
  })
})
