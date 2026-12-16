import { describe, expect, it } from 'vitest'
import type { Map as MapGL } from 'maplibre-gl'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { localFrame } from '@/lib/geo/sceneCamera'
import { decodeTile } from '@/pages/dev-lidar/change/surveys'
import { crownStand, surveyScene, simulatedScene, measuredPositions, treeReturns, workerScene } from './forestScene'
import { simulateStand } from './forestSimulation'
import { forestCamera } from './smartForest'
import type { TreeInstance } from './treeModel'

describe('shared forest scene', () => {
  it('keeps the dates, bases and original measured points of all six survey tiles', () => {
    const ids = new Set<string>()
    let stems = 0,
      returns = 0
    for (const site of ['forest', 'hillside', 'open'] as const) {
      const tile = decodeTile(
        site,
        JSON.parse(
          gunzipSync(
            readFileSync(new URL('../../../public/data/lidar/plumas/' + site + '.json.gz', import.meta.url)),
          ).toString(),
        ),
      )
      for (const scan of tile.scans) {
        const source = surveyScene(tile.site, tile.z, scan)
        const scene = workerScene(source, false)
        ids.add(scene.survey!.id)
        expect(scene.survey!.days).toEqual(scan.days)
        expect(scene.survey).not.toHaveProperty('points')
        expect(scene.generatedGroundCover).toBe(false)
        expect(workerScene(source, true).trees).toBe(scene.trees)
        expect(scene.trees.count).toBe(scan.trees.length)
        const nativeTrees = crownStand(tile.site, scan.trees)
        scan.trees.forEach(([x, y, z, h, w], i) => {
          expect(scene.trees.data.slice(i * 7, i * 7 + 6)).toEqual(
            Float32Array.of(x, y, z + tile.z, scene.trees.species.indexOf(nativeTrees[i].drawing!), h, w),
          )
        })
        if (site === 'forest') {
          const scenario = { preset: 'engelmannSpruce', mortalityPercent: 2, years: 10 }
          const model = surveyScene(tile.site, tile.z, scan, 1, scenario)
          const trees = crownStand(tile.site, scan.trees, scenario)
          expect(trees.filter((tree) => tree.drawing === 'snag')).toHaveLength(
            scan.days[0].startsWith('2018') ? 49 : 43,
          )
          expect(model.survey?.points).toBe(scan.points)
          expect(model.survey?.id).toBe(scene.survey?.id)
          trees.forEach((stem, i) => {
            expect(model.trees.species[model.trees.data[i * 7 + 3]]).toBe(stem.drawing)
          })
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
  it('reuses the simulated species and crown dimensions and takes only one band per stem', () => {
    const centre: [number, number] = [-122.5, 54]
    const frame = localFrame(centre)
    const tree = (x: number): TreeInstance => ({
      ...frame.point(x, 0),
      elevationMeters: 301,
      heightMeters: 25,
      slenderness: 0.2,
      tone: 0.6,
      species: 'spruce',
      variant: 1,
    })
    const band = [tree(100), tree(315), tree(800)]
    const scene = simulatedScene(centre, [{ far: 300 }, { far: 600 }], [band, band], { elevationAt: () => 301 })
    expect(scene.survey).toBeUndefined()
    expect(scene.trees.count).toBe(2)
    expect(scene.trees.data.slice(0, 6)).toEqual(Float32Array.of(100, 0, 301, 1, 25, 5))
    expect(scene.trees.data[7]).toBeCloseTo(315)
    const projected = simulatedScene(
      centre,
      [{ far: 600 }],
      [
        [
          ...simulateStand([tree(100)], { years: 1, mortalityPercent: 100 }),
          ...simulateStand([tree(315)], { years: 10, mortalityPercent: 0, preset: 'douglasFir' }),
        ],
      ],
      { elevationAt: () => 301 },
    ).trees
    expect(projected.species[projected.data[3]]).toBe('snag')
    expect(projected.data[5]).toBeCloseTo(2.2)
    expect(projected.species[projected.data[10]]).toBe('douglasFir')
    expect(projected.data[12]).toBe(5)
    const eye = { lng: centre[0], lat: centre[1], eyeElevationMeters: 302.7 }
    const map = { getPitch: () => 90, getBearing: () => 30, getVerticalFieldOfView: () => 63 } as MapGL
    expect(forestCamera(map, scene, eye)).toMatchObject({
      bearingDegrees: 30,
      pitchDegrees: 0,
      position: [0, 0, 302.7],
    })
  })
})

it('keeps one live crown profile per tree across renderers and removes it on standing death', () => {
  const profile = {
    reach: Float32Array.of(1, 1.25, 1, 1, 0.75, 1, 1, 1),
    branches: new Float32Array(24).fill(1),
    samples: 45,
  }
  const centre: [number, number] = [-121, 40]
  const survey: Parameters<typeof surveyScene>[2] = {
    project: 'test',
    days: ['2021-11-22'],
    points: new Int16Array(0),
    ground: new Int16Array(4),
    trees: [
      [0, 0, 1, 24, 8, profile],
      [1, 2, 3, 5, 2],
    ],
  }
  const stand = crownStand(centre, survey.trees)
  expect(stand[0].profile).toBe(profile)
  const scene = workerScene(surveyScene(centre, 1200, survey), false)
  expect(scene.trees.fields).toHaveLength(7)
  expect(scene.trees.profiles).toEqual(Float32Array.from([...profile.reach, ...profile.branches, ...Array(32).fill(0)]))
  const death = { mortalityPercent: 100, years: 1 }
  expect(simulateStand(stand, death).every((t) => t.drawing === 'snag' && !t.profile)).toBe(true)
  expect(surveyScene(centre, 1200, survey, 1, death).trees.profiles).toBeUndefined()
  expect(stand[0].profile).toBe(profile)
})
