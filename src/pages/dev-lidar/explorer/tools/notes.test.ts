import { expect, it } from 'vitest'
import type { Cloud } from '../cloud'
import { cameraFor, mixCameras, parseNotes, sceneTour, serializeNotes, type SavedCamera, type Stop } from './notes'

const cloud = { id: '3792', source: 'x' } as Cloud
const camera: SavedCamera = {
  azimuth: 350,
  elevation: 20,
  zoom: 1,
  panX: 0,
  panY: 40,
  projection: 'perspective',
  span: 400,
}
const stop: Stop = { id: 'note-0', title: 'Veteran fir', text: 'Dead top', at: [1, 2, 30], camera, holdMs: 4000 }

it('reads back what it saved, for the same plot only', () => {
  const stops = [stop, { ...stop, id: 'note-1', at: null }]
  const saved = serializeNotes(cloud, stops)
  expect(parseNotes(cloud, saved)).toEqual(stops)
  expect(() => parseNotes({ ...cloud, id: '3793' }, saved)).toThrow('another plot')
  // Every opened file is called "local". Its content tells it apart.
  const opened = { id: 'local', source: 'hash', local: {} } as Cloud
  expect(() => parseNotes({ ...opened, source: 'other' }, serializeNotes(opened, stops))).toThrow('another plot')
})
it('refuses other files and broken notes, and bounds what it takes', () => {
  const parse = (stops: unknown, more = {}) =>
    parseNotes(cloud, JSON.stringify({ type: 'pgmaps-scene-notes', version: 1, plot: '3792', stops, ...more }))
  expect(() => parseNotes(cloud, 'no')).toThrow('not a file of scene notes')
  expect(() => parseNotes(cloud, 'null')).toThrow('not a file of scene notes')
  expect(() => parse([], { version: 2 })).toThrow('newer')
  expect(() => parse([{ ...stop, at: [1, 2] }])).toThrow('no valid place')
  expect(() => parse([{ ...stop, camera: { ...camera, zoom: null } }])).toThrow('no complete view')
  expect(() => parse(Array(101).fill(stop))).toThrow('at most 100')
  const [read] = parse([{ ...stop, title: 'a'.repeat(500), holdMs: 'long', camera: { ...camera, zoom: 900 } }])
  expect(read.title).toHaveLength(120)
  expect(read.holdMs).toBe(5000)
  expect(read.camera.zoom).toBe(30)
})
it('turns the shorter way and ends exactly at the next view', () => {
  const to = { ...camera, azimuth: 10, zoom: 4, panX: 80, span: 800, projection: 'orthographic' as const }
  const half = mixCameras(camera, to, 0.5)
  expect(((half.azimuth % 360) + 360) % 360).toBeCloseTo(0)
  expect(half.zoom).toBeCloseTo(2)
  expect(mixCameras(camera, to, 1)).toMatchObject({ zoom: 4, panX: expect.closeTo(80), panY: expect.closeTo(40) })
  expect(cameraFor(camera, 800).panY).toBe(80)
})
it('times the tour and names the stop it is at', () => {
  const tour = sceneTour([stop, { ...stop, id: 'b', camera: { ...camera, zoom: 3 } }])
  expect(tour.durationMs).toBe(4000 + 2500 + 4000)
  expect(tour.starts).toEqual([0, 6500])
  expect([0, 4000, 5000, 5600, 10500].map(tour.stopAt)).toEqual([0, 0, 0, 1, 1])
  expect(tour.poseAt(10500).zoom).toBe(3)
  // Cuts for people who asked for less motion.
  expect(sceneTour([stop, stop], true).durationMs).toBe(8000)
})
