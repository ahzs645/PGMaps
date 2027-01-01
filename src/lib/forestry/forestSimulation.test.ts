import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { baseline, catalog, inventoryDrawing, mortalityFraction, readScenario, simulateStand } from './forestSimulation'
import { SCENE_TREE_FIELDS } from '@/lib/engines/sceneComponents'
import { crownStand, surveyPackage, surveySource, type Survey } from './forestScene'
import { TREE_SPECIES_IDS, type TreeStem } from '@/lib/trees/treeModel'

const scenario = { preset: 'engelmannSpruce', years: 10, mortalityPercent: 2 }
const stand: TreeStem[] = Array.from({ length: 5000 }, (_, i) => ({
  lng: -122.7 + (i % 100) * 0.0001,
  lat: 53.6 + Math.floor(i / 100) * 0.0001,
  elevationMeters: 500,
  heightMeters: 22,
  slenderness: 0.14,
  tone: 0.3,
  species: 'aspen',
  variant: 2,
}))

describe('shared forest scenarios', () => {
  it('matches the shipped regional meshes to the catalogue and the existing silhouettes', () => {
    const index = JSON.parse(gunzipSync(readFileSync(new URL('./treegen.catalog.json.gz', import.meta.url))).toString())
    expect(index.revision).toBe(catalog.revision)
    expect(index.catalog.length).toBe(catalog.total)
    expect(index.catalog.filter((p: { isTree: boolean }) => p.isTree)).toHaveLength(catalog.trees)
    expect(catalog.entries).toHaveLength(17)
    for (const { id, name, silhouette } of catalog.entries) {
      expect(index.catalog.find((p: { id: number }) => p.id === id)).toMatchObject({ name, isTree: true })
      expect(TREE_SPECIES_IDS).toContain(silhouette)
    }
    expect(inventoryDrawing(' fdi ')).toBe('douglasFir')
    expect(inventoryDrawing('SE')).toBe('engelmannSpruce')
    expect(inventoryDrawing('ACT')).toBeUndefined()
    expect(inventoryDrawing('SX')).toBeUndefined()
  })
  it('keeps scenarios opt-in and rejects invalid saved settings', () => {
    expect(readScenario({ preset: 'constructor', mortalityPercent: 101, years: 1.5 })).toEqual(baseline)
    expect(readScenario({ preset: 'snag', mortalityPercent: -2, years: -20 })).toEqual(baseline)
    expect(simulateStand(stand, baseline)).toBe(stand)
    expect(simulateStand(stand, { years: 0, mortalityPercent: 100 })).toBe(stand)
    const dead = simulateStand(stand, { years: 1, mortalityPercent: 100 })
    expect(dead.every((t) => t.drawing === 'snag')).toBe(true)
    expect(simulateStand(dead, scenario)).toEqual(dead)
    expect(stand.every((t) => !t.drawing)).toBe(true)
  })
  it('preserves stem identity across reordering, species changes and longer horizons', () => {
    const first = simulateStand(stand, scenario)
    const later = simulateStand([...stand].reverse(), { ...scenario, years: 20, preset: 'westernLarch' }).reverse()
    const fraction = mortalityFraction(scenario)
    expect(fraction).toBeCloseTo(0.182927, 5)
    expect(Math.abs(first.filter((t) => t.drawing === 'snag').length / stand.length - fraction)).toBeLessThan(0.02)
    expect(first.every((t, i) => t.drawing !== 'snag' || later[i].drawing === 'snag')).toBe(true)
    expect(first.every((t) => t.species === 'aspen' && t.heightMeters === 22)).toBe(true)
    expect(first.map((t) => t.drawing)).toEqual(
      simulateStand([...stand].reverse(), scenario)
        .reverse()
        .map((t) => t.drawing),
    )
  })
  it('uses one set of snags and species in both survey renderers and preserves evidence', () => {
    const survey: Survey = {
      project: 'test',
      days: ['2021-11-22'],
      points: Int16Array.of(50, 60, 30, 100),
      ground: new Int16Array(201 * 201),
      trees: Array.from({ length: 100 }, (_, i) => [i, 5, 2, 20, 4]),
    }
    const original = structuredClone(survey)
    const centre: [number, number] = [-122, 54]
    const native = crownStand(centre, survey.trees, scenario)
    const source = surveySource(centre, 600, survey, scenario)
    const camera = {
      position: [0, 0, 602] as [number, number, number],
      bearingDegrees: 0,
      pitchDegrees: 0,
      verticalFovDegrees: 58,
    }
    const { trees, treated } = surveyPackage(source, camera, false)
    expect(new Set(native.map((t) => t.drawing))).toEqual(new Set(['snag', scenario.preset]))
    // Both list their trees in the survey's order: the living, and the snags apart.
    const live = native.map((t, i) => ({ t, x: survey.trees[i][0] })).filter(({ t }) => t.drawing !== 'snag')
    expect(trees.count).toBe(live.length)
    live.forEach(({ t, x }, i) => {
      const row = trees.data.slice(i * SCENE_TREE_FIELDS.length)
      expect(row[0]).toBe(x)
      // An engine has one interior spruce for the scenario's Engelmann spruce.
      expect([t.drawing, trees.species[row[3]]]).toEqual(['engelmannSpruce', 'spruce'])
      expect(row[5]).toBeCloseTo(t.slenderness * t.heightMeters)
    })
    expect(treated!.count).toBe(native.length - live.length)
    expect(source.survey.points).toBe(survey.points)
    expect(survey).toEqual(original)
  })
})
