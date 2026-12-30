import { describe, expect, it } from 'vitest'
import { nestRings } from '@/lib/geo/nestRings'
import { geographyWithPaths as data } from './geographyTesting'
import { landPath, PLACE_LABELS, VANCOUVER_ISLAND_HIGHWAY_1 } from './geographic'
import {
  artboardToLngLat,
  illustrationScale,
  LIVE_ILLUSTRATION_KINDS,
  LIVE_ILLUSTRATION_SCALE,
  liveDrawingZoom,
  liveHatchAreas,
  liveIllustrations,
  liveLandGeoJson,
  liveRoadsGeoJson,
  svgPathLines,
  svgPathRings,
} from './liveGeography'

describe('live geography', () => {
  it('puts the artboard back on the ground', () => {
    // Each land/water checkpoint was projected from a longitude and latitude; undoing the fit and
    // BC Albers lands within about a hundred metres of it (the artboard is rounded to 0.001 px).
    for (const checkpoint of data.checkpoints) {
      const [lng, lat] = artboardToLngLat(checkpoint.point as [number, number])
      expect(Math.abs(lng - checkpoint.coordinate[0])).toBeLessThan(0.002)
      expect(Math.abs(lat - checkpoint.coordinate[1])).toBeLessThan(0.002)
    }
  })

  it('reads absolute paths with curves', () => {
    const [ring] = svgPathRings('M0 0 H10 V5 C10 8 8 10 5 10 L0 10 Z')
    expect(ring[0]).toEqual([0, 0])
    expect(ring[1]).toEqual([10, 0])
    expect(ring[2]).toEqual([10, 5])
    expect(ring.at(-2)).toEqual([5, 10])
    expect(ring.at(-1)).toEqual([0, 10])
  })

  it('keeps the coverage choices apart and the same object for the same choice', () => {
    expect(liveHatchAreas('province').coverage).toBeUndefined()
    expect(liveHatchAreas('coastal').coverage).toHaveLength(1)
    expect(liveHatchAreas('northern').coverage).toHaveLength(2)
    expect(liveHatchAreas('coastal')).toBe(liveHatchAreas('coastal'))
    expect(liveHatchAreas('province').land.length).toBe(data.bcLand.polygons + data.bcLand.holes)
  })

  it('fills the lakes on the live map when lakes are off', () => {
    expect(liveHatchAreas('province', false).land.length).toBeLessThan(data.bcLand.polygons)
    expect(liveHatchAreas('coastal', false)).toBe(liveHatchAreas('coastal', false))
    expect(liveHatchAreas('coastal', false)).not.toBe(liveHatchAreas('coastal'))
    const holes = (collection: GeoJSON.FeatureCollection) =>
      collection.features.reduce(
        (sum, feature) => sum + (feature.geometry as GeoJSON.Polygon).coordinates.length - 1,
        0,
      )
    expect(holes(liveLandGeoJson('bcLand'))).toBe(data.bcLand.holes)
    expect(holes(liveLandGeoJson('bcLand', false))).toBe(0)
  })

  it('leaves out small islands and lakes on the live map as the drawing does', () => {
    const filter = { minIslandKm2: 1, minLakeKm2: 2 }
    expect(liveHatchAreas('province', filter).land.length).toBeLessThan(liveHatchAreas('province').land.length / 3)
    expect(liveHatchAreas('province', filter)).toBe(liveHatchAreas('province', { ...filter }))
    expect(liveLandGeoJson('land', filter).features.length).toBeLessThan(liveLandGeoJson('land').features.length)
  })
})

describe('nested rings', () => {
  it('turns even-odd rings into polygons with holes', () => {
    const square = (x: number, y: number, s: number) =>
      [
        [x, y],
        [x + s, y],
        [x + s, y + s],
        [x, y + s],
      ] as [number, number][]
    // An island in a lake in an island; holes wound the other way, as the build writes them.
    const polygons = nestRings([square(0, 0, 10), square(2, 2, 6).reverse(), square(4, 4, 2), square(20, 0, 3)])
    expect(polygons.map((polygon) => polygon.length).sort()).toEqual([1, 1, 2])
    const bc = liveLandGeoJson('bcLand')
    expect(bc.features.length).toBe(data.bcLand.polygons)
  })
})

/** `nestRings` as it was before the banded index: every candidate, every vertex of each. */
function referenceNestRings(all: [number, number][][]): number[][][][] {
  const area = (ring: [number, number][]) =>
    ring.reduce((total, [x1, y1], i) => {
      const [x2, y2] = ring[(i + 1) % ring.length]
      return total + x1 * y2 - x2 * y1
    }, 0) / 2
  const inside = ([x, y]: [number, number], ring: [number, number][]) => {
    let hit = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
    }
    return hit
  }
  const areas = all.map(area)
  const largest = areas.reduce((best, a, i) => (Math.abs(a) > Math.abs(areas[best]) ? i : best), 0)
  const outerSign = Math.sign(areas[largest]) || 1
  const boxes = all.map((ring) => {
    const xs = ring.map((p) => p[0])
    const ys = ring.map((p) => p[1])
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  })
  const outers = all.flatMap((_, i) => (Math.sign(areas[i]) === outerSign ? [i] : []))
  const polygons = new Map<number, number[][][]>(outers.map((i) => [i, [all[i].map((p) => [...p])]]))
  all.forEach((ring, i) => {
    if (Math.sign(areas[i]) === outerSign) return
    const [c0, d0, c1, d1] = boxes[i]
    const step = Math.max(1, Math.floor(ring.length / 7))
    let parent = -1
    for (const j of outers) {
      const [a0, b0, a1, b1] = boxes[j]
      if (c0 < a0 || d0 < b0 || c1 > a1 || d1 > b1) continue
      if (parent >= 0 && Math.abs(areas[j]) >= Math.abs(areas[parent])) continue
      let votes = 0
      let cast = 0
      for (let k = 0; k < ring.length && cast < 7; k += step, cast++) if (inside(ring[k], all[j])) votes++
      if (votes * 2 > cast) parent = j
    }
    polygons.get(parent)?.push(ring.map((p) => [...p]))
  })
  return [...polygons.values()]
}

describe('nested rings through the banded index', () => {
  it('nests the frame exactly as testing every vertex did', () => {
    for (const kind of ['land', 'bcLand'] as const) {
      const rings = svgPathRings(landPath(kind)).map((ring) => ring.map(artboardToLngLat))
      expect(nestRings(rings)).toEqual(referenceNestRings(rings))
    }
  }, 60_000)
})

describe('the drawing on a live map', () => {
  it('puts every highway on the ground as lines, leaving out a hidden stretch', () => {
    expect(svgPathLines('M0 0 L1 1 M2 2 L3 3')).toEqual([
      [
        [0, 0],
        [1, 1],
      ],
      [
        [2, 2],
        [3, 3],
      ],
    ])
    const roads = liveRoadsGeoJson()
    expect(roads.features.map((feature) => feature.properties!.id)).toEqual(data.roads.map((road) => road.id))
    expect(liveRoadsGeoJson()).toBe(roads)
    const parts = (collection: GeoJSON.FeatureCollection, id: string) =>
      (collection.features.find((feature) => feature.properties!.id === id)!.geometry as GeoJSON.MultiLineString)
        .coordinates.length
    const hidden = liveRoadsGeoJson([VANCOUVER_ISLAND_HIGHWAY_1])
    expect(parts(hidden, 'bc-1')).toBeLessThan(parts(roads, 'bc-1'))
    for (const feature of roads.features)
      for (const line of (feature.geometry as GeoJSON.MultiLineString).coordinates)
        for (const [lng, lat] of line) {
          expect(lng).toBeGreaterThan(-135)
          expect(lng).toBeLessThan(-110)
          expect(lat).toBeGreaterThan(45)
          expect(lat).toBeLessThan(57)
        }
  })

  it('stands each tree, motif, shield, place and name at its own place', () => {
    const pieces = liveIllustrations()
    const kinds = (kind: string) => pieces.filter((piece) => piece.kind === kind).length
    expect(kinds('tree')).toBe(data.trees.length)
    expect(kinds('motif')).toBe(data.motifs.length)
    expect(kinds('shield')).toBe(data.shields.length)
    expect(kinds('place')).toBe(PLACE_LABELS.length + 1)
    expect(kinds('place-label')).toBe(PLACE_LABELS.length + 1)
    expect(new Set(pieces.map((piece) => piece.id)).size).toBe(pieces.length)
    // A place stands at its own coordinate: the anchor is the drawing's point put back on the ground.
    for (const place of data.places) {
      const piece = pieces.find((candidate) => candidate.id === `place-${place.id}`)
      if (!piece) continue
      expect(Math.abs(piece.lngLat[0] - place.coordinate[0])).toBeLessThan(0.002)
      expect(Math.abs(piece.lngLat[1] - place.coordinate[1])).toBeLessThan(0.002)
    }
    for (const piece of pieces) {
      expect(piece.markup.length).toBeGreaterThan(0)
      expect(piece.box[2]).toBeGreaterThan(0)
      expect(piece.box[3]).toBeGreaterThan(0)
    }
    // Page 8's names leave out the secondary towns.
    const page8 = liveIllustrations({ labelSet: 'page8' })
    expect(page8.some((piece) => piece.id === 'label-hope')).toBe(false)
    expect(pieces.some((piece) => piece.id === 'label-hope')).toBe(true)
  })

  it("stands Victoria's Mile 0 leaf as large as the mainland's Highway 1 signs, its name clear of it", () => {
    const pieces = liveIllustrations()
    const piece = (id: string) => pieces.find((candidate) => candidate.id === id)!
    const [leaf, mainland, name] = ['place-victoria', 'shield-1-east', 'label-victoria'].map(piece)
    expect(leaf.sizedAs).toBe('shield')
    const area = ({ box }: typeof leaf) => box[2] * box[3]
    expect(area(leaf) / area(mainland)).toBeGreaterThan(0.95)
    expect(area(leaf) / area(mainland)).toBeLessThan(1.05)
    // The live map leaves out its own Victoria by this title.
    expect(name.title).toBe('Victoria')
    for (let zoom = 3; zoom <= 12; zoom += 0.25) {
      const right = (leaf.box[0] + leaf.box[2]) * illustrationScale('shield', zoom)
      expect(name.box[0] * illustrationScale('place-label', zoom), `zoom ${zoom}`).toBeGreaterThan(right)
    }
  })

  it('shrinks illustrations with the map, and settles them among the live mountains and trees', () => {
    const zoom = liveDrawingZoom()
    // About one drawing unit a kilometre, on a 512-pixel-tile map at BC's latitude.
    expect(zoom).toBeGreaterThan(5)
    expect(zoom).toBeLessThan(6.5)
    for (const kind of LIVE_ILLUSTRATION_KINDS) {
      const { min, max } = LIVE_ILLUSTRATION_SCALE[kind]
      expect(illustrationScale(kind, zoom - 1, zoom)).toBe(0.5)
      expect(illustrationScale(kind, zoom - 10, zoom)).toBe(min)
      expect(illustrationScale(kind, zoom, zoom)).toBe(max)
      expect(illustrationScale(kind, zoom + 10, zoom)).toBe(max)
    }
    // Zoomed in, a drawn tree is a live tree's size and no single motif is far above a mountain (60 px).
    for (const { id, kind, box } of liveIllustrations()) {
      const height = box[3] * illustrationScale(kind, 12)
      if (kind === 'tree') expect(height, id).toBeLessThan(24)
      if (kind === 'motif') expect(height, id).toBeLessThan(75)
    }
  })
})
