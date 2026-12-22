import { describe, expect, it } from 'vitest'
import type { Map as MapGL } from 'maplibre-gl'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { parseScenePackage, SCENE_TREATED_FIELDS } from '@/lib/engines/scenePackage'
import { SCENE_TREE_FIELDS } from '@/lib/engines/sceneComponents'
import { decodeTile } from '@/pages/dev-lidar/change/surveys'
import { crownStand, measuredPositions, surveyPackage, surveySource, treeReturns, type Survey } from './forestScene'
import { simulateStand } from './forestSimulation'
import { forestCamera } from './smartForest'

const camera = {
  position: [0, 0, 0] as [number, number, number],
  bearingDegrees: 0,
  pitchDegrees: 0,
  verticalFovDegrees: 58,
}
const near = 0.0051
const tileOf = (site: 'forest' | 'hillside' | 'open') =>
  decodeTile(
    site,
    JSON.parse(
      gunzipSync(
        readFileSync(new URL('../../../public/data/lidar/plumas/' + site + '.json.gz', import.meta.url)),
      ).toString(),
    ),
  )

describe('a survey as an engine’s scene', () => {
  it('keeps the dates, bases and original measured points of all six survey tiles', () => {
    const ids = new Set<string>()
    let stems = 0,
      returns = 0
    for (const site of ['forest', 'hillside', 'open'] as const) {
      const tile = tileOf(site)
      for (const scan of tile.scans) {
        const source = surveySource(tile.site, tile.z, scan)
        const scene = surveyPackage(source, camera, false)
        ids.add(scene.survey.id)
        expect(scene.survey.days).toEqual(scan.days)
        expect(scene.survey).not.toHaveProperty('points')
        expect(scene.generatedGroundCover).toBe(false)
        expect(surveyPackage(source, camera, true).trees).toEqual(scene.trees)
        expect(() => parseScenePackage(JSON.parse(JSON.stringify(scene)))).not.toThrow()
        expect(scene.trees.count).toBe(scan.trees.length)
        expect(scene.treated).toBeUndefined()
        const nativeTrees = crownStand(tile.site, scan.trees)
        scan.trees.forEach(([x, y, z, h, w], i) => {
          const row = scene.trees.data.slice(i * SCENE_TREE_FIELDS.length, (i + 1) * SCENE_TREE_FIELDS.length)
          // The package keeps centimetres.
          for (const [k, value] of [x, y, z + tile.z, null, h, w].entries())
            if (value !== null) expect(Math.abs(row[k] - value)).toBeLessThan(near)
          expect(scene.trees.species[row[3]]).toBe(nativeTrees[i].drawing)
          expect(row[SCENE_TREE_FIELDS.indexOf('source')]).toBe(2)
        })
        // The survey's own 1 m ground, south to north, and nothing where it has none.
        expect(scene.terrain).toMatchObject({ west: -100, south: -100, spacing: 1, columns: 201, rows: 201 })
        scan.ground.forEach((cm, i) => {
          const post = scene.terrain.heights[i]
          if (cm === -32768 ? post !== null : !(Math.abs(post! - tile.z - cm / 100) < near))
            throw new Error('ground post ' + i)
        })
        if (site === 'forest') {
          const scenario = { preset: 'engelmannSpruce', mortalityPercent: 2, years: 10 }
          const model = surveyPackage(surveySource(tile.site, tile.z, scan, scenario), camera, false)
          const trees = crownStand(tile.site, scan.trees, scenario)
          const dead = trees.filter((tree) => tree.drawing === 'snag')
          expect(dead).toHaveLength(scan.days[0].startsWith('2018') ? 49 : 43)
          expect(model.treated!.count).toBe(dead.length)
          expect(model.trees.count).toBe(trees.length - dead.length)
          expect(model.survey.id).toBe(scene.survey.id)
          // An engine has one interior spruce.
          expect(model.trees.species).toEqual(['spruce'])
        }
        const xyz = measuredPositions(scan.points, tile.z)
        const native = treeReturns(scan.points, 1)
        expect(xyz.length * 2).toBe(native.length)
        for (let i = 0; i < xyz.length; i += 3000) {
          expect(native[2 * i]).toBe(xyz[i])
          expect(native[2 * i + 1]).toBe(-xyz[i + 1])
          expect(native[2 * i + 2] + tile.z).toBeCloseTo(xyz[i + 2], 3)
        }
        returns += xyz.length / 3
        stems += scene.trees.count
      }
    }
    expect(ids.size).toBe(6)
    expect(stems).toBe(816)
    expect(returns).toBe(321736)
  })

  it('stands the eye behind the middle of the survey map', () => {
    const centre: [number, number] = [-122.5, 54]
    const map = {
      getPitch: () => 60,
      getBearing: () => 90,
      getVerticalFieldOfView: () => 60,
      getZoom: () => 18,
      getCenterElevation: () => 5,
      getCenter: () => ({ toArray: () => centre }),
      getCanvas: () => ({ clientHeight: 700 }),
    } as unknown as MapGL
    const { position, ...look } = forestCamera(map, { centre, datum: 300 })
    expect(look).toEqual({ bearingDegrees: 90, pitchDegrees: -30, verticalFovDegrees: 60, rollDegrees: 0 })
    // Looking east from the west, and down at the ground 5 m over the datum.
    expect(position[0]).toBeLessThan(-50)
    expect(position[1]).toBeCloseTo(0)
    expect((position[2] - 305) / -position[0]).toBeCloseTo(Math.tan(Math.PI / 6))
  })
})

it('keeps one live crown profile per tree across renderers and removes it on standing death', () => {
  const profile = {
    reach: Float32Array.of(1, 1.25, 1, 1, 0.75, 1, 1, 1),
    branches: new Float32Array(24).fill(1),
    samples: 45,
  }
  const centre: [number, number] = [-121, 40]
  const survey: Survey = {
    project: 'test',
    days: ['2021-11-22'],
    points: new Int16Array(0),
    ground: new Int16Array(201 * 201),
    trees: [
      [0, 0, 1, 24, 8, profile],
      [1, 2, 3, 5, 2],
    ],
  }
  const stand = crownStand(centre, survey.trees)
  expect(stand[0].profile).toBe(profile)
  const source = surveySource(centre, 1200, survey)
  expect(source.measuredCrowns).toBe(true)
  const scene = surveyPackage(source, camera, false)
  expect(scene.trees.fields).toBe(SCENE_TREE_FIELDS)
  expect(scene.trees.profiles).toEqual(Float32Array.from([...profile.reach, ...profile.branches, ...Array(32).fill(0)]))
  const death = { mortalityPercent: 100, years: 1 }
  expect(simulateStand(stand, death).every((t) => t.drawing === 'snag' && !t.profile)).toBe(true)
  const dead = surveySource(centre, 1200, survey, death)
  expect(dead.measuredCrowns).toBe(false)
  const standing = surveyPackage(dead, camera, false)
  expect(standing.trees).toMatchObject({ count: 0, data: [] })
  expect(standing.trees.profiles).toBeUndefined()
  const { count, kinds, data } = standing.treated!
  expect(count).toBe(2)
  expect(data.slice(0, 5)).toEqual([0, 0, 1201, kinds.indexOf('snag'), 24])
  expect(data.length).toBe(2 * SCENE_TREATED_FIELDS.length)
  expect(stand[0].profile).toBe(profile)
})
