import { expect, it } from 'vitest'

import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { lineList } from '@/lib/photoMatching/surfaceLines'
import { lineLayers } from '../walk/lines'
import { campusPhotoPaths, layerGroups, layersOn, linePose, photoLayerIds, photoLayers, symbolOf } from './photoLines'

const pose: PhotoPose = {
  ...{ lng: 0, lat: 0, altitudeMeters: 0, bearing: 0, pitch: 0, roll: 0 },
  ...{ hfov: 90, width: 200, height: 100, focalPx: 100, k1: 0, k2: 0 },
}
const across = (z: number) =>
  lineList([
    [
      [-5, 0, z],
      [5, 0, z],
    ],
  ])

it('lists every line that the model has, each in a group and with its look', () => {
  expect(photoLayerIds.filter((id) => id !== 'hiddenLines' && id !== 'fit').sort()).toEqual([...lineLayers].sort())
  for (const id of photoLayerIds) {
    expect(layerGroups.map((group) => group.id)).toContain(photoLayers[id].group)
    expect(symbolOf(id)).toBe(photoLayers[id].symbol)
  }
  expect(symbolOf('something')).toBeNull()
})

it('lays what was kept over the usual layers, and takes nothing else from it', () => {
  expect(layersOn()).toMatchObject({ buildings: true, roads: true, curbs: true, paths: true, stairs: true, openings: false }) // prettier-ignore
  expect(layersOn({ roads: false, openings: true, curbs: 'yes', gone: true })).toEqual({
    ...layersOn(),
    roads: false,
    openings: true,
  })
  expect(layersOn('nonsense')).toEqual(layersOn())
})

it('works the lines out on a picture of one size, with the same lens', () => {
  const small = linePose({ ...pose, width: 3024, height: 4032, focalPx: 3000 })
  expect([small.width, small.height]).toEqual([540, 720])
  expect(small.focalPx / small.height).toBeCloseTo(3000 / 4032, 6)
})

it('draws the layers that are on, within their reach, and parts what is hidden', () => {
  const lines = { roads: across(-10), curbs: across(-10), walls: across(-60) }
  const on = { roads: true, curbs: false, walls: true }
  const eye: [number, number, number] = [0, 0, 0]
  const all = campusPhotoPaths([{ lines, lift: 0 }], { eye, pose }, on)
  expect(all.map(({ paths }) => [paths.layer, paths.visible.length])).toEqual([
    ['roads', 1],
    // Past 40 m the inside of a building is clutter.
    ['walls', 0],
  ])
  const distance = new Float32Array(pose.width * pose.height).fill(3)
  const [roads] = campusPhotoPaths([{ lines, lift: 0 }], { eye, pose, distance }, on)
  expect([roads.paths.visible.length, roads.paths.hidden.length]).toEqual([0, 1])
})
