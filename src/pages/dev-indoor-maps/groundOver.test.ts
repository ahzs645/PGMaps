import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { groundDistance } from '../dev-georeference/transforms'
import { fitCampus, original } from './alignment'
import grid from './campus-ground.json'
import { groundReader } from './campusGround'
import { surveyed } from './groundGradeBuild'
import { gradedHeight, gradeGrid, readGrade } from './groundLimits'
import { groundOver, groundPlaces } from './groundOver'
import { venueFrame } from './mapFloors'
import { lngLat } from './mercator'
import { dugIn, standingPlaces, standingVertices } from './outdoorPieces'

const read = (name: string) => new Uint8Array(readFileSync(new URL('./' + name, import.meta.url)))
const frame = venueFrame('main', fitCampus(original))
const grade = readGrade(read('campus-grade.bin'))
const { heights } = surveyed(groundReader(grid, read('campus-ground.bin')))

/** The ground of the closed campus, as the map draws it. */
function groundAt([lng, lat]: readonly number[]) {
  const column = Math.round((lng - gradeGrid.west) / gradeGrid.step[0] - 0.5)
  const row = Math.round((gradeGrid.north - lat) / gradeGrid.step[1] - 0.5)
  if (column < 0 || row < 0 || column >= gradeGrid.columns || row >= gradeGrid.rows) return NaN
  return gradedHeight(grade, lng, lat, heights[row * gradeGrid.columns + column])
}

it('knows the ground round every outdoor piece that goes down into it', () => {
  // An open floor draws these over the map. One that is missing here shows through its hill: add it to `dugIn`.
  const vertices = standingVertices(
    frame,
    false,
    standingPlaces.map((at) => groundAt(at) || 0),
    0,
  )
  const missing = new Set<string>()
  let inside = 0
  for (let i = 0; i < vertices.length; i += 6) {
    const at = lngLat([vertices[i] + frame.origin[0], vertices[i + 1] + frame.origin[1]]) as [number, number]
    const under = groundAt(at) - vertices[i + 2] / frame.metre
    if (!(under > 0.6)) continue
    if (dugIn.some((dug) => groundDistance(dug.at, at) < dug.reach)) inside++
    else missing.add(at.map((v) => v.toFixed(5)).join())
  }
  expect([...missing]).toEqual([])
  expect(inside).toBeGreaterThan(100)
})

it('lays the ground a little under itself, and leaves out what is not here yet', () => {
  const dug = [{ at: dugIn[0].at, reach: 1 }]
  const places = groundPlaces(dug)
  expect(places).toHaveLength(25)
  expect(groundDistance(places[0], places[4])).toBeCloseTo(2, 1)
  const flat = places.map(() => 760)
  const whole = groundOver(frame, dug, places, flat)
  expect(whole).toHaveLength(16 * 6 * 6)
  expect(whole[2]).toBeCloseTo(frame.locate(places[0], 759.9)[2], 9)
  flat[0] = 0
  expect(groundOver(frame, dug, places, flat)).toHaveLength(15 * 6 * 6)
})
