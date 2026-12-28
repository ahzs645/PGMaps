import { describe, expect, it } from 'vitest'

import {
  forestBands,
  forestPatches,
  growForestPatch,
  harvestChangeBoxes,
  keepOnlyPatchPlacement,
  patchCacheFor,
  patchUnchangedBy,
  releasePatchPlacements,
  type HarvestPlacement,
} from './forestPatches'
import { polygonBounds } from './visibility'
import type { ElevationSource } from '@/lib/forestry/terrain/terrain'

describe('the placed patches kept for a stand placement', () => {
  it('hands back the same map when a placement comes back, and a new one for a new placement', () => {
    const kept: Array<{ placement: readonly unknown[]; patches: Map<string, number[]> }> = []
    const after = { openings: [1] }
    const before = { openings: [] }
    const first = patchCacheFor(kept, [53.9, after])
    first.set('p1', [1, 2])
    const other = patchCacheFor(kept, [53.9, before])
    expect(other).not.toBe(first)
    // Back to the after phase: its patches are found again, not grown a third time.
    expect(patchCacheFor(kept, [53.9, after])).toBe(first)
    expect(first.get('p1')).toEqual([1, 2])
    // Equal contents in another array are another placement: identity decides.
    expect(patchCacheFor(kept, [53.9, { openings: [1] }])).not.toBe(first)
  })

  it('keeps only the last two placements', () => {
    const kept: Array<{ placement: readonly unknown[]; patches: Map<string, number[]> }> = []
    const a = patchCacheFor(kept, ['a'])
    patchCacheFor(kept, ['b'])
    patchCacheFor(kept, ['c'])
    expect(kept).toHaveLength(2)
    expect(patchCacheFor(kept, ['a'])).not.toBe(a)
  })

  it('lets go of every placement but the one drawn now, then keeps two again', () => {
    const kept: Array<{ placement: readonly unknown[]; patches: Map<string, number[]> }> = []
    const after = ['after']
    const before = ['before']
    const drawn = patchCacheFor(kept, after)
    drawn.set('p1', [1])
    const beforePatches = patchCacheFor(kept, before)
    // The before-harvest render is taken and the road view is back on the after phase.
    expect(patchCacheFor(kept, after)).toBe(drawn)
    expect(keepOnlyPatchPlacement(kept, drawn)).toBe(1)
    expect(kept.map((entry) => entry.placement)).toEqual([after])
    // The after stand is still the one found; the before phase is grown again only if asked for.
    expect(patchCacheFor(kept, after)).toBe(drawn)
    expect(patchCacheFor(kept, before)).not.toBe(beforePatches)
    expect(patchCacheFor(kept, after)).toBe(drawn)
    expect(kept).toHaveLength(2)
    // Nothing kept is the one drawn: all go.
    expect(keepOnlyPatchPlacement(kept, new Map())).toBe(2)
    expect(kept).toHaveLength(0)
  })

  it('empties every placement for an engine render, keeping the drawn map to grow again', () => {
    const kept: Array<{ placement: readonly unknown[]; patches: Map<string, number[]> }> = []
    const after = ['after']
    const before = ['before']
    const drawn = patchCacheFor(kept, after)
    drawn.set('p1', [1]).set('p2', [2])
    patchCacheFor(kept, before).set('p1', [3])
    expect(patchCacheFor(kept, after)).toBe(drawn)
    const stems = drawn.get('p1')
    expect(releasePatchPlacements(kept, drawn)).toBe(3)
    expect(drawn.size).toBe(0)
    expect(kept.map((entry) => entry.placement)).toEqual([after])
    // The same placement hands back the same (now empty) map, which the stand fills again.
    expect(patchCacheFor(kept, after)).toBe(drawn)
    drawn.set('p1', [1])
    // The arrays let go were not touched: a stem regrown is placed as it was.
    expect(stems).toEqual([1])
    expect(releasePatchPlacements(kept, null)).toBe(1)
    expect(kept).toHaveLength(0)
  })
})

describe('a harvest phase switch takes over the patches the blocks do not reach', () => {
  const centre = { lng: -122.6, lat: 53.9 }
  const eastMetres = 111_320 * Math.cos((centre.lat * Math.PI) / 180)
  const square = (east: number, north: number, side: number): GeoJSON.Polygon => {
    const [w, s] = [centre.lng + east / eastMetres, centre.lat + north / 111_320]
    const [e, n] = [w + side / eastMetres, s + side / 111_320]
    return {
      type: 'Polygon',
      coordinates: [
        [
          [w, s],
          [e, s],
          [e, n],
          [w, n],
          [w, s],
        ],
      ],
    }
  }
  const water = square(-900, -900, 200)
  const block = square(400, 300, 250)
  const oldCut = square(-500, 600, 150)
  const before: HarvestPlacement = { clearings: [water, oldCut], openings: [oldCut], thinnings: [] }
  // After harvest the block is cut: the same water and old cut, the openings rebuilt as new arrays and objects.
  const after: HarvestPlacement = {
    clearings: [JSON.parse(JSON.stringify(oldCut)), block, water],
    openings: [JSON.parse(JSON.stringify(oldCut)), block],
    thinnings: [],
  }
  const level: ElevationSource = { elevationAt: () => 700, elevationAtMercator: () => 700 }

  it('names only the ground the two phases place differently', () => {
    const boxes = harvestChangeBoxes(before, after)
    expect(boxes).toEqual([polygonBounds(block), polygonBounds(block)])
    expect(harvestChangeBoxes(before, before)).toEqual([])
    const thinned = { geometry: block, keepFraction: 0.4 }
    expect(harvestChangeBoxes({ ...before, thinnings: [thinned] }, { ...before, thinnings: [{ ...thinned }] })).toEqual(
      [],
    )
    expect(
      harvestChangeBoxes(
        { ...before, thinnings: [thinned] },
        { ...before, thinnings: [{ ...thinned, keepFraction: 0.5 }] },
      ),
    ).toEqual([polygonBounds(block), polygonBounds(block)])
  })

  it('grows exactly the same stems in both phases wherever it takes a patch over', () => {
    const bands = forestBands(3500)
    const changed = harvestChangeBoxes(before, after)
    let taken = 0
    let grown = 0
    for (const [index, band] of bands.entries()) {
      for (const patch of forestPatches(centre, bands, centre.lat)
        .filter((p) => p.band === index)
        .slice(0, 60)) {
        const grow = (inputs: HarvestPlacement) =>
          growForestPatch(
            patch,
            band,
            {
              stands: [],
              inventory: [],
              heightMeters: 25,
              clearings: [...inputs.clearings],
              openings: [...inputs.openings],
              thinnings: [...inputs.thinnings],
            },
            level,
            centre.lat,
          )
        if (patchUnchangedBy(patch, band, changed)) {
          taken += 1
          expect(grow(after)).toEqual(grow(before))
        } else if (JSON.stringify(grow(after)) !== JSON.stringify(grow(before))) grown += 1
      }
    }
    // Most of the stand is taken over; the patches round the block are grown again, and do differ.
    expect(taken).toBeGreaterThan(grown)
    expect(grown).toBeGreaterThan(0)
  })
})
