import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_VIEW, home } from '../cityModel'
import { itemFrom, sharedView, startFrom } from '../position'
import type { CityData } from '../sceneData'
import { makeGround, sceneUniforms } from '../terrain'
import {
  cellSize,
  fixtureGrid,
  fixtureKinds,
  fixtureMarkers,
  optionalFixtures,
  readFixtures,
  type FixtureSheet,
} from './index'
import { fixturePoints } from './points'

const frame: CityData = JSON.parse(readFileSync(new URL('../downtown.json', import.meta.url), 'utf8'))
const raw: unknown = JSON.parse(readFileSync(new URL('./surface.json', import.meta.url), 'utf8'))
const sheet = readFixtures(frame, raw)

describe('Street fixture display grid', () => {
  it('includes exact edges and rejects points outside, including non-finite coordinates', () => {
    const grid = fixtureGrid([-50, -25, 50, 25])
    expect(grid.count).toBe(8)
    expect(grid.cell([-50, -25])).toBe(0)
    expect(grid.cell([-25, -1])).toBe(1)
    expect(grid.cell([0, 0])).toBe(6)
    expect(grid.cell([50, 25])).toBe(7)
    expect(grid.centre(7)).toEqual([37.5, 12.5])
    expect(grid.cell([50.01, 25])).toBeNull()
    expect(grid.cell([-50, -25.01])).toBeNull()
    expect(grid.cell([NaN, 0])).toBeNull()
    expect(grid.cell([0, Infinity])).toBeNull()
    expect(() => grid.centre(8)).toThrow()
    expect(() => fixtureGrid([-50, -25, 60, 25])).toThrow()
  })
  it('retains only sheet totals and occupied cells, with shared cells drawn once', () => {
    const { hydrants, catchBasins, covers } = sheet.layers
    expect([hydrants.records, catchBasins.records, covers.records]).toEqual([482, 1785, 2036])
    expect([hydrants.cells.length, catchBasins.cells.length, covers.cells.length]).toEqual([482, 1324, 1625])
    expect(sheet.step).toBe(cellSize)
    const cells = fixtureMarkers(sheet)
    expect(cells).toHaveLength(2627)
    expect(cells.every(({ at }) => at.every((v) => Math.abs(v) <= 2000 - cellSize / 2))).toBe(true)
    expect(cells.filter((c) => c.mask & 1)).toHaveLength(hydrants.cells.length)
    expect(cells.filter((c) => c.mask & 2)).toHaveLength(catchBasins.cells.length)
    expect(cells.filter((c) => c.mask & 4)).toHaveLength(covers.cells.length)
  })
  it('rejects unknown fields, extra classes, malformed cell lists, and incompatible editions', () => {
    const read = (patch: object) => () => readFixtures(frame, { ...sheet, ...patch })
    expect(read({ asOf: '2024-01-01' })).toThrow(/match/)
    expect(read({ step: 5 })).toThrow(/match/)
    expect(read({ origin: [0, 0] })).toThrow(/match/)
    expect(read({ bounds: [0, 0, 25, 25] })).toThrow(/match/)
    expect(read({ layers: { ...sheet.layers, extra: [] } })).toThrow(/unknown/)
    const layer = (patch: object) =>
      read({ layers: { ...sheet.layers, hydrants: { records: 2, cells: [0, 1], ...patch } } })
    expect(layer({ features: [] })).toThrow(/unknown/)
    expect(layer({ records: 1 })).toThrow()
    expect(layer({ cells: [1, 1] })).toThrow(/unique/)
    expect(layer({ cells: [1, 0] })).toThrow(/sorted/)
    expect(layer({ cells: [0, 25600] })).toThrow()
    expect(layer({ cells: [0, 0.5] })).toThrow()
  })
  it('leaves the optional group unavailable on a missing or stale download', () => {
    expect(optionalFixtures(frame, undefined)).toBeUndefined()
    expect(optionalFixtures(frame, { ...sheet, asOf: '2001-01-01' })).toBeUndefined()
    expect(optionalFixtures(frame, raw)?.checked).toBe(sheet.checked)
  })
  it('starts hidden and shares categories independently without fixture picks', () => {
    const city = { ...frame, fixtures: sheet }
    expect(fixtureKinds.every((k) => !DEFAULT_VIEW.shown[k])).toBe(true)
    for (let mask = 0; mask < 8; mask++) {
      const shown = { ...DEFAULT_VIEW.shown }
      fixtureKinds.forEach((key, i) => {
        shown[key] = !!(mask & (1 << i))
      })
      const query = sharedView(city, home, { ...DEFAULT_VIEW, shown }, null)
      expect(startFrom(city, query).view.shown).toEqual(shown)
      expect(query.has('pick')).toBe(false)
    }
    expect(itemFrom(city, 'fixtures-0-' + city.asOf)).toBeNull()
  })
  it('uses one terrain-relative point batch with independent class uniforms and shared lens state', () => {
    const grid = makeGround({ origin: [0, 0], side: 2, spacing: 50, elevations: [0, 0, 0, 0] })
    const u = sceneUniforms()
    const sample: FixtureSheet = {
      ...sheet,
      bounds: [-25, -25, 25, 25],
      layers: {
        hydrants: { records: 2, cells: [0, 1] },
        catchBasins: { records: 1, cells: [1] },
        covers: { records: 2, cells: [1, 2] },
      },
    }
    const marks = fixturePoints(sample, grid, u)
    const { geometry, material } = marks.mesh
    expect(marks.mesh.visible).toBe(false)
    expect(geometry.getAttribute('position').count).toBe(3)
    expect(Array.from(geometry.getAttribute('occupied').array)).toEqual([1, 0, 0, 1, 1, 1, 0, 0, 1])
    expect(material.uniforms.cut).toBe(u.cut)
    expect(material.uniforms.radius).toBe(u.radius)
    expect(material.depthTest).toBe(true)
    expect(material.depthWrite).toBe(false)
    marks.show({ hydrants: true, catchBasins: false, covers: true })
    expect(marks.mesh.visible).toBe(true)
    expect(material.uniforms.enabledKinds.value.toArray()).toEqual([1, 0, 1])
    marks.resize(2)
    expect(material.uniforms.scale.value).toBe(2)
    marks.show({ hydrants: false, catchBasins: false, covers: false })
    expect(marks.mesh.visible).toBe(false)
    geometry.dispose()
    material.dispose()
  })
})
