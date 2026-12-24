import { describe, expect, it } from 'vitest'
import { ORGANIC_HATCH_PRESETS, organicHatchRecipe } from '@pgmaps/geo-toolkit/patterns'
import { organicHatchOps } from '@/lib/mapSheet/symbols'
import { standaloneSheetSvg } from '@/lib/mapSheet/renderSvg'
import { geographyWithPaths as geography } from './geographyTesting'
import { pathPointLists, polygonPathRings, regionSheetOps, type RegionGeography } from './regionSheet'

/** A square island with a lake, beside an islet, in a 300 × 200 frame. */
const island: RegionGeography = {
  artboard: { width: 300, height: 200 },
  projection: { name: 'Test' },
  land: {
    d: 'M20,20 L180,20 L180,180 L20,180 Z M80,80 L120,80 L120,120 L80,120 Z M220,60 L260,60 L260,100 L220,100 Z',
  },
  bcLand: {
    d: 'M20,20 L180,20 L180,180 L20,180 Z M80,80 L120,80 L120,120 L80,120 Z M220,60 L260,60 L260,100 L220,100 Z',
  },
  coastalCoverage: { d: 'M0,0 L300,0 L300,140 L0,140 Z' },
  roads: [{ d: 'M30,170 L170,170' }],
  places: [{ id: 'harbour', name: 'Hárbour', point: [40, 160] }],
}

describe('region sheet', () => {
  it('draws a patch recipe as patches, as the drawing does, not as continuous bands', () => {
    const recipe = ORGANIC_HATCH_PRESETS['page-8-reference'].recipe
    expect(recipe.style).toBe('patch')
    const hatch = (r: typeof recipe) => regionSheetOps(island, { recipe: r }).ops.filter((op) => op.op === 'curves')
    const patch = hatch(recipe)
    // The same settings as continuous bands: what the sheet drew before it passed the style on.
    const bands = hatch(organicHatchRecipe({ ...recipe, style: undefined, patch: undefined }))
    expect(patch.length).toBeGreaterThan(0)
    expect(JSON.stringify(patch)).not.toBe(JSON.stringify(bands))
    // The same strokes as the shared renderer draws for the patch fill.
    const direct = organicHatchOps(
      { x: 0, y: 0, w: 300, h: 200 },
      { ...recipe, style: 'patch', patch: recipe.patch },
      recipe.scale,
    )
    expect(JSON.stringify(patch)).toBe(JSON.stringify(direct))
  })

  it('draws a ridge recipe as ridges', () => {
    const { recipe } = ORGANIC_HATCH_PRESETS['page-8-ridges']
    const curves = regionSheetOps(island, { recipe }).ops.filter((op) => op.op === 'curves')
    const direct = organicHatchOps(
      { x: 0, y: 0, w: 300, h: 200 },
      { ...recipe, style: 'ridge', patch: undefined },
      recipe.scale,
    )
    expect(curves.length).toBeGreaterThan(0)
    expect(JSON.stringify(curves)).toBe(JSON.stringify(direct))
  })

  it('reads polygon and line paths', () => {
    expect(polygonPathRings(island.land.d)).toHaveLength(3)
    expect(pathPointLists('M1,2 L3,4 M5 6 L7 8')).toEqual([
      [
        [1, 2],
        [3, 4],
      ],
      [
        [5, 6],
        [7, 8],
      ],
    ])
  })

  it('clips the hatch to the region land with its lake holes, then to the coverage', () => {
    const { ops } = regionSheetOps(island, { recipe: organicHatchRecipe({ scale: 0.5 }) })
    const clips = ops.flatMap((op, i) => (op.op === 'clip' ? [i] : []))
    expect(clips).toHaveLength(2)
    const [landClip, coverageClip] = clips.map((i) => ops[i] as { parts: unknown[] })
    expect(landClip.parts).toHaveLength(3)
    expect(coverageClip.parts).toHaveLength(1)
    const firstCurve = ops.findIndex((op) => op.op === 'curves')
    expect(firstCurve).toBeGreaterThan(clips[1])
    expect(ops.filter((op) => op.op === 'restore')).toHaveLength(2)
    const all = regionSheetOps(island, { coverage: 'region' }).ops
    expect(all.filter((op) => op.op === 'clip')).toHaveLength(1)
    const svg = standaloneSheetSvg(ops, 300, 200)
    expect(svg).toContain('clip-rule="evenodd"')
    expect(svg).toContain('Hárbour')
  })

  it('draws the BC geography with the reference recipe', () => {
    const { ops, width } = regionSheetOps(geography as unknown as RegionGeography, { places: ['vancouver'] })
    expect(width).toBe(1536)
    const strokes = ops.reduce((sum, op) => sum + (op.op === 'curves' ? op.parts.length : 0), 0)
    expect(strokes).toBeGreaterThan(20_000)
    expect(ops.some((op) => op.op === 'text' && op.text === 'Vancouver')).toBe(true)
  })
})

describe('region sheet lettering', () => {
  it('sets names and route numbers in Great Forest when asked', () => {
    const { ops } = regionSheetOps(island, { lettering: 'great-forest' })
    const name = ops.find((op) => op.op === 'text')
    expect(name).toMatchObject({ text: 'HÁRBOUR', family: 'great-forest', size: 12 })
    const plain = regionSheetOps(island).ops.find((op) => op.op === 'text')
    expect(plain).toMatchObject({ text: 'Hárbour', style: 'bold' })
    expect(plain).not.toHaveProperty('family')
  })
})
