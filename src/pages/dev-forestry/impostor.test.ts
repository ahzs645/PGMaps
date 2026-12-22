import { describe, expect, it } from 'vitest'

import {
  TREE_DRAWING_IDS,
  TREE_SPECIES_IDS,
  VARIANTS_PER_SPECIES,
  type TreeDrawingId,
  type TreeSpeciesId,
} from './forest'
import {
  BILLBOARD_ASPECT,
  CLUMP_TREES,
  ATLAS_MAX_SIDE,
  TREE_SPECIES_DRAWING,
  atlasCell,
  atlasLayout,
  impostorClumpShapes,
  impostorShapes,
} from './impostor'

/** Every point of every shape, flattened. */
function allPoints(species: TreeSpeciesId, variant = 0) {
  return impostorShapes(species, variant).flatMap((shape) => shape.points)
}

describe('impostorShapes', () => {
  it('draws every species inside the card', () => {
    for (const species of TREE_SPECIES_IDS) {
      for (let variant = 0; variant < VARIANTS_PER_SPECIES; variant += 1) {
        const points = allPoints(species, variant)
        expect(points.length).toBeGreaterThan(10)
        for (const [x, y] of points) {
          expect(x).toBeGreaterThanOrEqual(0)
          expect(x).toBeLessThanOrEqual(1)
          expect(y).toBeGreaterThanOrEqual(0)
          expect(y).toBeLessThanOrEqual(1)
        }
      }
    }
  })

  it('stands on the ground and reaches the top of the card', () => {
    for (const species of TREE_SPECIES_IDS) {
      const ys = allPoints(species).map(([, y]) => y)
      expect(Math.min(...ys)).toBeCloseTo(0, 6)
      expect(Math.max(...ys)).toBeCloseTo(1, 6)
    }
  })

  it('gives each species a crown no wider than its own', () => {
    for (const species of TREE_SPECIES_IDS) {
      const halfWidth = Math.max(...allPoints(species).map(([x]) => Math.abs(x - 0.5)))
      // The card is BILLBOARD_ASPECT of the tree's height, so a crown of
      // `crownRatio` fills `crownRatio / BILLBOARD_ASPECT` of the card's width.
      const expected = TREE_SPECIES_DRAWING[species].crownRatio / BILLBOARD_ASPECT / 2
      // Branch tips carry a fixed 0.015 of the card, a larger share of a narrow fir.
      expect(halfWidth).toBeLessThanOrEqual(expected * 1.3)
      expect(halfWidth).toBeGreaterThan(expected * 0.55)
    }
  })

  it('narrows from the butt to the leader on a conifer', () => {
    // Widest point of the live crown against the width near the top.
    const widthBetween = (species: TreeSpeciesId, from: number, to: number) =>
      Math.max(
        0,
        ...allPoints(species)
          .filter(([, y]) => y >= from && y <= to)
          .map(([x]) => Math.abs(x - 0.5)),
      )

    for (const species of ['spruce', 'fir'] as const) {
      const low = widthBetween(species, 0.2, 0.4)
      const high = widthBetween(species, 0.8, 0.95)
      expect(low).toBeGreaterThan(high * 1.8)
    }
  })

  it('keeps a lodgepole bare below its crown and a spruce branched to the ground', () => {
    const foliageFloor = (species: TreeSpeciesId) => {
      const shapes = impostorShapes(species, 0)
      // The bole is the first shape; everything after it is crown.
      const crown = shapes.slice(1).flatMap((shape) => shape.points)
      return Math.min(...crown.map(([, y]) => y))
    }

    expect(foliageFloor('pine')).toBeGreaterThan(0.35)
    expect(foliageFloor('spruce')).toBeLessThan(0.2)
  })

  it('draws an aspen as a rounded crown rather than tiers', () => {
    const aspen = impostorShapes('aspen', 0)
    const spruce = impostorShapes('spruce', 0)
    // Blobs are many-sided; branch tiers are six-point wings.
    expect(aspen.slice(1).every((shape) => shape.points.length > 8)).toBe(true)
    expect(spruce.slice(1, -1).every((shape) => shape.points.length === 6)).toBe(true)
  })

  it('is the same drawing every time, and different between variants', () => {
    expect(impostorShapes('spruce', 1)).toEqual(impostorShapes('spruce', 1))
    expect(impostorShapes('spruce', 1)).not.toEqual(impostorShapes('spruce', 2))
    expect(impostorShapes('spruce', 1)).not.toEqual(impostorShapes('fir', 1))
  })

  it('keeps every colour in range', () => {
    for (const species of TREE_SPECIES_IDS) {
      for (const shape of impostorShapes(species, 0)) {
        expect(shape.color).toHaveLength(3)
        expect(shape.color.every((channel) => Number.isInteger(channel) && channel >= 0 && channel <= 255)).toBe(true)
      }
    }
  })
})

describe('atlasCell', () => {
  const speciesRow = Object.fromEntries(TREE_DRAWING_IDS.map((drawing, row) => [drawing, row])) as Record<
    TreeDrawingId,
    number
  >
  const rows = TREE_DRAWING_IDS.length
  const atlas = { columns: VARIANTS_PER_SPECIES, rows, speciesRow }

  it('puts each drawing on its own row and each variant in its own column', () => {
    // The first six species keep the rows they always had; the later drawings follow them.
    expect(atlasCell(atlas, 'pine', 0)).toEqual([0, 0])
    expect(atlasCell(atlas, 'aspen', 0)).toEqual([0, 4 / rows])
    expect(atlasCell(atlas, 'spruce', 2)).toEqual([0.5, 1 / rows])
    expect(atlasCell(atlas, 'hemlock', 0)).toEqual([0, 6 / rows])
    expect(atlasCell(atlas, 'shrub', 0)).toEqual([0, (rows - 1) / rows])
  })

  it('wraps a variant outside the atlas rather than reading past it', () => {
    expect(atlasCell(atlas, 'fir', VARIANTS_PER_SPECIES)).toEqual(atlasCell(atlas, 'fir', 0))
    expect(atlasCell(atlas, 'fir', -1)).toEqual(atlasCell(atlas, 'fir', VARIANTS_PER_SPECIES - 1))
  })

  it("gives a baked tree's first view, each tree taking its views' columns", () => {
    // Two trees of eight views each: sixteen columns, the second tree starting at the ninth.
    const baked = { columns: 16, rows, speciesRow, azimuths: 8 }
    expect(atlasCell(baked, 'pine', 0)).toEqual([0, 0])
    expect(atlasCell(baked, 'pine', 1)).toEqual([0.5, 0])
    // A stem's variant runs past the baked trees: it wraps onto them.
    expect(atlasCell(baked, 'pine', 2)).toEqual([0, 0])
    expect(atlasCell(baked, 'pine', 3)).toEqual([0.5, 0])
  })

  it('starts a block to the right once a column of cells would pass the largest texture', () => {
    // At 256 px a block holds sixteen rows; every drawing gets its own cell at full height.
    const layout = atlasLayout(256)
    expect(layout.rows * 256).toBeLessThanOrEqual(ATLAS_MAX_SIDE)
    expect(layout.blocks).toBe(Math.ceil(TREE_DRAWING_IDS.length / 16))
    const blocked = { columns: VARIANTS_PER_SPECIES * layout.blocks, ...layout }
    const cells = new Set(TREE_DRAWING_IDS.map((drawing) => atlasCell(blocked, drawing, 0).join()))
    expect(cells.size).toBe(TREE_DRAWING_IDS.length)
    // The first drawings stay in the first block's first rows.
    expect(atlasCell(blocked, 'pine', 0)).toEqual([0, 0])
    expect(atlasCell(blocked, 'spruce', 2)).toEqual([2 / blocked.columns, 1 / layout.rows])
    // A drawing in the second block starts its variants there, and wraps within them.
    const last = TREE_DRAWING_IDS[TREE_DRAWING_IDS.length - 1]
    expect(atlasCell(blocked, last, 0)[0]).toBeCloseTo(0.5)
    expect(atlasCell(blocked, last, VARIANTS_PER_SPECIES)).toEqual(atlasCell(blocked, last, 0))
    // One block holds all the drawings where they fit.
    expect(atlasLayout(128).blocks).toBe(1)
  })
})

describe('impostorClumpShapes', () => {
  it('draws a clump of whole trees inside the card, one of them full height', () => {
    for (const species of TREE_SPECIES_IDS) {
      const points = impostorClumpShapes(species, 1).flatMap((shape) => shape.points)
      expect(points.every(([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1)).toBe(true)
      expect(Math.max(...points.map(([, y]) => y))).toBeCloseTo(1, 6)
      // Spread across the card, not one tree in the middle.
      expect(Math.min(...points.map(([x]) => x))).toBeLessThan(0.1)
      expect(Math.max(...points.map(([x]) => x))).toBeGreaterThan(0.9)
      // Every tree's bole is there: one per tree.
      expect(
        impostorClumpShapes(species, 1).filter((shape) => shape.color === TREE_SPECIES_DRAWING[species].bark),
      ).toHaveLength(CLUMP_TREES)
    }
  })
})

describe('an atlas made for some drawings only', () => {
  it('gives each its row, the bare snag among them, and one cell size', () => {
    const { blocks, rows, speciesRow } = atlasLayout(384, ['pine', 'spruce', 'snag'])
    expect({ blocks, rows }).toEqual({ blocks: 1, rows: 3 })
    expect(speciesRow).toEqual({ pine: 0, spruce: 1, snag: 2 })
    expect(atlasCell({ columns: 4, rows, speciesRow }, 'snag', 1)).toEqual([1 / 4, 2 / 3])
  })
})
