import { describe, expect, it } from 'vitest'
import { finishSketch, splitSurface, subtract, explode, checkCoverage } from '@pgmaps/geo-toolkit/editing'
import {
  addBlocks,
  assignPieces,
  bringPlan,
  unitsSummary,
  buildUnits,
  clearShape,
  emptyProject,
  ha,
  mergeBlocks,
  newBlock,
  replace,
  reshape,
  validate,
  type Line,
} from './model'
import { draft, restore, exportGpx, exportLayer, importFeatures, reviewTable } from './files'
import { readFileSync } from 'node:fs'
import { collectImportedGeometry } from '../dev-forestry/shapeImport'
import { importContextGeoJson } from '../dev-forestry-roads/project'
import { guessCandidateFields } from '../dev-avast/inputs'
import { guessFields } from '../dev-thlb/inputs'

const samples = JSON.parse(readFileSync(new URL('./examples.json', import.meta.url), 'utf8')) as Record<
  string,
  GeoJSON.FeatureCollection
>

const rect = (x: number, y: number, w: number, h: number) =>
  finishSketch(
    [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ],
    'Polygon',
  )
const outer = rect(0, 0, 500, 200)
const block = newBlock('A', outer)
const road: Line = {
  id: 'Road',
  geometry: finishSketch(
    [
      [-20, 100],
      [520, 100],
    ],
    'LineString',
  ),
  temporary: false,
}
const start = addBlocks(emptyProject(), [block])
function example(pair: keyof typeof samples) {
  const input = samples[pair]
  const { project } = importFeatures(emptyProject(), input, 'blocks', 'FTEN')
  return importFeatures(project, input, 'lines', 'FTEN').project
}
describe('a GPS file', () => {
  it('holds each boundary and permanent road, and not a temporary line', () => {
    const project = example('road' in samples ? 'road' : (Object.keys(samples)[0] as keyof typeof samples))
    const file = exportGpx({
      ...project,
      lines: [...project.lines, { ...project.lines[0], id: 'Draft', temporary: true }],
    })
    for (const { id } of [...project.blocks, ...project.lines]) expect(file).toContain(`<name>${id}</name>`)
    expect(file).not.toContain('Draft')
    expect(file).toContain('ha gross')
  })
})
describe('block transactions', () => {
  it('splits into a waiting ID and merges without losing the second record', () => {
    const p = addBlocks(start, [newBlock('B')])
    const parts = splitSurface(outer, [road.geometry])
    const next = assignPieces(p, block, parts, [1], 'B')
    expect(next.blocks.map((b) => b.recordedHa)).toEqual([5, 5])
    expect(validate(next)).toEqual([])
    const merged = mergeBlocks(next, next.blocks[0], next.blocks[1])
    expect(merged.blocks[0].recordedHa).toBe(10)
    expect(merged.blocks[1]).toMatchObject({ id: 'B', shapeRecord: true, geometry: null, recordedHa: 0 })
    expect(clearShape(block, true)).toMatchObject({ shapeRecord: false, recordedHa: 10, geometry: null })
    expect(() => assignPieces(p, block, parts, [0], 'A')).toThrow()
    expect(() => assignPieces(p, block, [...parts, parts[0]], [0], 'B')).toThrow()
    expect(() => addBlocks(start, [block])).toThrow(/Duplicate/)
  })
  it('excludes holes, dissolves road intersections once, clips a small exclusion and keeps both sides under PROD', () => {
    const parent = newBlock('B', subtract(outer, rect(10, 10, 10, 10)))
    const cross = {
      ...road,
      id: 'cross',
      geometry: finishSketch(
        [
          [250, -50],
          [250, 250],
        ],
        'LineString',
      ),
    }
    const output = buildUnits(parent, [road, cross], 25, [{ id: 'WTRA', geometry: rect(-5, 155, 55, 40) }])
    expect(output.units.map((u) => ha(u.geometry))).toEqual([3.25, 0.2, 6.54])
    expect(explode(output.units[2].geometry)).toHaveLength(4)
    expect(checkCoverage(output.units, parent.geometry!)).toEqual([])
    expect(() => buildUnits(parent, [road], 120)).toThrow(/productive/)
    expect(() => buildUnits(newBlock('C', rect(0, 0, 20, 20)), [road], 1)).toThrow(/misses/)
  })
  it('rechecks child coverage on edit, keeps drafts and prevents exporting equal-area mistakes', () => {
    const b = buildUnits(block, [road], 25)
    const changed = reshape(b, rect(0, 0, 600, 200))
    expect(validate(replace(start, changed))).toMatchObject([{ kind: 'gap', area: 20000, parent: 'A' }])
    b.units[0].geometry = rect(0, 85, 500, 50)
    const p = replace(start, b)
    expect(validate(p)).toMatchObject([
      { kind: 'overlap', area: 5000 },
      { kind: 'gap', area: 5000 },
    ])
    expect(() => exportLayer(p, 'units')).toThrow(/Resolve/)
    expect(reviewTable(p, validate(p), [])).toContain('0.5000 ha')
  })
  it('checks only selected references and permits touching', () => {
    const p = {
      ...start,
      references: [
        { id: 'B', geometry: rect(500, 0, 20, 20) },
        { id: 'C', geometry: rect(499, 0, 20, 20) },
      ],
    }
    expect(validate(p, ['B'])).toEqual([])
    expect(validate(p, ['C'])).toMatchObject([{ kind: 'overlap', area: 20 }])
  })
})
describe('BC FTEN examples and file exchange', () => {
  it.each([
    ['1006009', 4.04117565, 10.99909887],
    ['1464556', 4.73790377, 32.95556583],
  ] as const)('partitions %s and round-trips the separate layers', (id, access, prod) => {
    const project = example(id)
    const b = buildUnits(project.blocks[0], project.lines, 25)
    expect(ha(b.units[0].geometry)).toBeCloseTo(access, 7)
    expect(ha(b.units[1].geometry)).toBeCloseTo(prod, 7)
    const p = replace(project, b)
    expect(restore(draft(p))).toEqual(p)
    const blocks = exportLayer(p, 'blocks'),
      units = exportLayer(p, 'units')
    expect(units.features).toHaveLength(2)
    expect(collectImportedGeometry(blocks).polygons[0].name).toBe(b.id)
    const context = importContextGeoJson(blocks)
    expect(context.length).toBeGreaterThan(0)
    for (const feature of context) {
      expect(feature).toMatchObject({ kind: 'harvest', harvestEvidence: { source: 'user', status: 'proposed' } })
    }
    const fields = Object.keys(blocks.features[0].properties!)
    expect(guessFields('areas', fields).id).toBe('BLOCK_ID')
    expect(guessCandidateFields(fields).idField).toBe('BLOCK_ID')
    expect(() => importFeatures(emptyProject(), units, 'blocks', 'units')).toThrow()
    const imported = importFeatures(emptyProject(), blocks, 'blocks', 'blocks')
    expect(validate(importFeatures(imported.project, units, 'units', 'units').project)).toEqual([])
  })
  it('locates a real invalid ring and blocks export without repairing the source', () => {
    const p = example('1065292')
    expect(validate(p)[0]).toMatchObject({ kind: 'invalid', geometry: { type: 'Point' } })
    expect(() => exportLayer(p, 'blocks')).toThrow()
    expect(() => buildUnits(p.blocks[0], p.lines, 25)).toThrow(/Fix/)
  })
  it('rejects saved settings that reference missing road sections or exclusions', () => {
    const p = example('1006009')
    const b = buildUnits(p.blocks[0], p.lines, 10)
    const updated = replace(p, b)
    expect(() => restore(draft({ ...updated, lines: [] }))).toThrow(/buffer settings/)
    expect(() => restore(draft({ ...updated, compare: ['Missing'] }))).toThrow(/comparison/)
    expect(() => restore(draft(replace(p, { ...b, recipe: { ...b.recipe!, exclusions: ['Missing'] } })))).toThrow(
      /buffer settings/,
    )
  })
  it('filters culverts and profiles from Road Design exports and rejects malformed draft geometry', () => {
    const base = samples['1006009'].features[1]
    const input = ['culvert', 'alignment', 'terrain-profile', 'alignment'].map((kind, i) => ({
      ...base,
      properties: { name: 'Centre', kind, alignment_id: 'a' + i },
    }))
    const result = importFeatures(emptyProject(), input, 'lines', 'roads')
    expect(result.project.lines.map((l) => l.id)).toEqual(['Centre · a1', 'Centre · a3'])
    expect(result.skipped).toBe(2)
    expect(() => restore(draft(start))).toThrow()
    expect(() => restore('{}')).toThrow()
    expect(() => importFeatures(emptyProject(), outer, 'blocks', 'bad')).toThrow()
  })
})

describe('blocks opened from a plan', () => {
  const [x, y] = [1_200_000, 900_000]
  const plan = {
    project: 'p1',
    active: 'b1',
    blocks: [{ id: 'b1', name: 'North', source: 'As proposed', geometry: rect(x, y, 200, 100) }],
    roads: [
      {
        name: 'Main',
        geometry: {
          type: 'LineString' as const,
          coordinates: [
            [x - 10, y + 50],
            [x + 210, y + 50],
          ],
        },
      },
    ],
  }
  it('keeps the plan block through edits and saved drafts, and opens it once', () => {
    const own = newBlock('North', rect(x + 500, y, 50, 50), 'Mine')
    const first = bringPlan({ ...emptyProject(), blocks: [own] }, plan)
    expect(first.blocks.map((b) => b.id)).toEqual(['North', 'North (2)'])
    expect(first.active).toBe('North (2)')
    const reshaped = replace(first, reshape(first.blocks[1], rect(x, y, 150, 100)))
    expect(reshaped.blocks[1].plan).toEqual({ project: 'p1', block: 'b1' })
    expect(restore(draft(reshaped)).blocks[1].plan).toEqual({ project: 'p1', block: 'b1' })
    const again = bringPlan(reshaped, plan)
    expect(again.blocks).toHaveLength(2)
    expect(again.lines).toHaveLength(1)
    expect(ha(again.blocks[1].geometry)).toBeCloseTo(2, 3)
  })
  it('takes the width of a designed road, and drops a split made at another width', () => {
    const wide = (width?: number) => ({ ...plan, roads: plan.roads.map((r) => ({ ...r, width })) })
    const first = bringPlan(emptyProject(), wide(9))
    expect(first.lines[0].width).toBe(9)
    expect(restore(draft(first)).lines[0].width).toBe(9)
    const split = replace(first, buildUnits(first.blocks[0], first.lines, 4.5))
    expect(bringPlan(split, wide(9)).blocks[0].units).toHaveLength(2)
    expect(bringPlan(split, wide()).blocks[0].units).toHaveLength(2)
    expect(bringPlan(split, wide(12)).blocks[0]).toMatchObject({ units: [], recipe: undefined })
  })
  it('states the split with its road and width', () => {
    const { blocks, lines } = bringPlan(emptyProject(), plan)
    const built = buildUnits(blocks[0], lines, 10)
    expect(unitsSummary(built)).toBe(
      'Productive 1.60 ha of 2.00 ha gross · permanent access 0.40 ha (20.0% of gross) · Main at 20 m wide · planning estimate',
    )
  })
})
