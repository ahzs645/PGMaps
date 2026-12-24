import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { surveyCrowns } from '@/lib/forestry/crowns'
import { bearing } from '@/lib/forestry/crownGeometry'
import { localFrame } from '@/lib/geo/sceneCamera'
import { CONE_BASE_DIAMETER, type TreeSpeciesId } from '@/pages/dev-forestry/forest'
import { bakedTreeMesh } from '@/pages/dev-forestry/impostorBake'
import { decodeLandscape } from '../change/landscape'
import { decodeTile, sites, type Site } from '../change/surveys'
import {
  crownReturns,
  DRAWN_OUTLINES,
  drawCrowns,
  TREEGEN_LIKE,
  type Drawn,
  movedOutline,
  OUTLINE_BINS,
  outlineOverlap,
  returnsOutline,
} from './crownFit'
import { decodeHectare, groundSampler } from './hectare'
import { viewProjection } from './returnsView'
import { chooseWalk, EYE_HEIGHT, WALK_LENGTH, WALK_SECONDS, walkCamera, wipeAt } from './walkPath'
import { groundCover, measuredShrubs, walkScene } from './walkScene'

const read = (path: string) =>
  JSON.parse(
    gunzipSync(readFileSync(new URL(`../../../../public/data/lidar/${path}.json.gz`, import.meta.url))).toString(),
  )
const wide = decodeLandscape(read('plumas/landscape'))

function site(id: Site) {
  const tile = decodeTile(id, read('plumas/' + id))
  const hectare = decodeHectare(id, read('walk/' + id))
  const [east, north] = localFrame(tile.site).offset(wide.center)
  const ground = groundSampler(tile.scans[1].ground, tile.z, hectare.skyline, {
    decimetres: wide.epochs[1].ground,
    east,
    north,
  })
  const crowns = surveyCrowns(tile.scans[1]).asymmetric.trees
  return { tile, hectare, ground, crowns, shrubs: measuredShrubs(hectare) }
}

/** Returns as centimetres: east, north, up, height above ground, metres in. */
const returns = (rows: number[][]) => ({ points: Int16Array.from(rows.flat().map((v) => Math.round(v * 100))) })

describe('the published hectares', () => {
  it.each(Object.keys(sites) as Site[])('%s walks clear of its trees on joined ground', (id) => {
    const { tile, hectare, ground, crowns, shrubs } = site(id)
    expect(hectare.shown).toBe(300_000)
    expect(hectare.total).toBeGreaterThan(hectare.shown)
    expect(hectare.days).toEqual(tile.scans[1].days)

    // The returns lie on the tile's own ground: their height above it is their height above ground.
    const off: number[] = []
    for (let i = 0; i < hectare.points.length; i += 4000) {
      const [east, north, up, height] = Array.from(hectare.points.subarray(i, i + 4), (v) => v / 100)
      off.push(Math.abs(up - height - ground(east, north)))
    }
    off.sort((a, b) => a - b)
    expect(off[Math.floor(off.length / 2)]).toBeLessThan(0.15)

    // No step where the tile's ground meets the landscape's, nor where that meets the skyline's.
    for (const edge of [100, 960]) {
      for (const north of [-60, 0, 60]) {
        expect(Math.abs(ground(edge + 0.5, north) - ground(edge - 0.5, north))).toBeLessThan(2)
      }
    }
    expect(ground(9000, -9000)).toBeTypeOf('number')
    expect(ground(9000, -9000)).not.toBeNaN()

    const walk = chooseWalk(crowns, shrubs, ground)
    expect(chooseWalk(crowns, shrubs, ground)).toEqual(walk)
    for (let t = 0; t <= WALK_SECONDS; t += 0.5) {
      const { position } = walkCamera(walk, ground, tile.z, t)
      expect(Math.max(Math.abs(position[0]), Math.abs(position[1]))).toBeLessThanOrEqual(50)
      const above = position[2] - tile.z - ground(position[0], position[1])
      expect(Math.abs(above - EYE_HEIGHT)).toBeLessThan(0.5)
      for (const [x, y, , , width] of crowns)
        expect(Math.hypot(x - position[0], y - position[1])).toBeGreaterThan(width / 2 + 1.5)
      for (const { east, north, width } of shrubs)
        expect(Math.hypot(east - position[0], north - position[1])).toBeGreaterThan(width / 2 + 1)
    }
  })

  it('makes a scene an engine reads, saying what was measured and what was not', () => {
    const { tile, hectare, ground, crowns, shrubs } = site('open')
    const camera = walkCamera(chooseWalk(crowns, shrubs, ground), ground, tile.z, 0)
    const [lng, lat] = tile.site
    const scene = walkScene({
      origin: { lng, lat },
      zero: tile.z,
      hectare,
      crowns,
      drawings: drawCrowns(crowns, hectare.points),
      shrubs,
      far: [[300, 300, 20]],
      ground,
      camera,
    })
    expect(shrubs.length).toBeGreaterThan(0)
    // SmartImposter refuses a scene with a factor above 6.
    const { profiles, crownTips, drawings, drawingIds } = scene.trees
    expect(profiles!.every((v) => v >= 0 && v <= 6)).toBe(true)
    expect(crownTips!.every((v) => v >= 0 && v <= 6)).toBe(true)
    expect(Math.max(...drawings!)).toBe(drawingIds!.length)
    expect(scene.terrain.cover).toHaveLength(193 * 193)
    expect(new Set(scene.terrain.cover)).toEqual(new Set([1, 3, 4]))
    expect(scene.notes.join(' ')).toContain('Species and ground cover are drawing choices')
  })
})

describe('what a surveyed tree is drawn as', () => {
  /** Nine tenths of a drawing's foliage lies this far from its stem, in crown widths, by height. */
  type Foliage = { position: ArrayLike<number>; bark: ArrayLike<number> }
  function outline({ position, bark }: Foliage, width = 1) {
    const bins: number[][] = Array.from({ length: OUTLINE_BINS * 8 }, () => [])
    let top = 0
    for (let i = 2; i < position.length; i += 3) top = Math.max(top, position[i])
    for (let i = 0; i < position.length; i += 3) {
      if (bark[i / 3] > 0.5) continue
      const [x, y] = [position[i] / width, position[i + 1] / width]
      const bin = Math.max(0, Math.min(OUTLINE_BINS - 1, Math.floor((position[i + 2] / top) * OUTLINE_BINS)))
      bins[bin * 8 + (Math.round(bearing(x, y)) & 7)].push(Math.hypot(x, y))
    }
    const reach = bins.map((found) => found.sort((a, b) => a - b)[Math.floor(0.9 * found.length)] ?? 0)
    return Array.from({ length: OUTLINE_BINS }, (_, b) =>
      Math.sqrt(reach.slice(b * 8, b * 8 + 8).reduce((sum, r) => sum + r * r, 0) / 8),
    )
  }
  const attributesOf = (species: TreeSpeciesId, variant: number) => {
    const { attributes } = bakedTreeMesh(species, variant, { branchlets: true })
    return { position: attributes.positions.value, bark: attributes.bark!.value }
  }

  it('knows the drawings the engine is built with', () => {
    const { trees } = JSON.parse(
      gunzipSync(readFileSync(new URL('../../../../scripts/trees/survey-trees.json.gz', import.meta.url))).toString(),
    ) as { trees: { id: string; like: string; positions: number[]; bark: number[] }[] }
    expect(Object.fromEntries(trees.map(({ id, like }) => [id, like]))).toEqual(TREEGEN_LIKE)
    for (const [species, drawn] of Object.entries(DRAWN_OUTLINES)) {
      const tree = trees.find(({ id }) => id === species)
      if (tree) {
        const reach = outline({ position: tree.positions, bark: tree.bark })
        expect(drawn, species).toEqual(reach.map((r) => Math.round(1000 * r)))
        continue
      }
      const three = [0, 1, 2].map((variant) =>
        outline(attributesOf(species as TreeSpeciesId, variant), CONE_BASE_DIAMETER),
      )
      const mean = three[0].map((_, b) => Math.round((1000 * (three[0][b] + three[1][b] + three[2][b])) / 3))
      expect(drawn, species).toEqual(mean)
    }
  })

  it('meets returns it was not fitted to better than an unshaped drawing does', () => {
    const { hectare, crowns } = site('forest')
    const half = (odd: number) => hectare.points.filter((_, i) => (i >> 2) % 2 === odd)
    const [fitted, held] = [half(0), half(1)]
    const own = crownReturns(crowns, held)
    const plain: number[] = []
    const moved: number[] = []
    drawCrowns(crowns, fitted).forEach((drawing, t) => {
      if (!drawing || own[t].length < 100 || Math.max(Math.abs(crowns[t][0]), Math.abs(crowns[t][1])) > 46) return
      const seen = returnsOutline(crowns[t], held, own[t])
      const metres = (species: Drawn) => DRAWN_OUTLINES[species].map((r) => (r / 1000) * crowns[t][4])
      const { reach, branches, tip } = drawing.shape
      const factors = Float32Array.from([...branches, ...tip!], (f, i) => f * reach[i & 7])
      expect(Math.min(...factors)).toBeGreaterThan(0.29)
      expect(Math.max(...factors.subarray(0, 16))).toBeLessThan(2.21)
      expect(Math.max(...factors)).toBeLessThan(4.01)
      plain.push(outlineOverlap(movedOutline(metres('ponderosaPine'), new Float32Array(32).fill(1)), seen))
      moved.push(outlineOverlap(movedOutline(metres((drawing.drawing ?? drawing.species) as Drawn), factors), seen))
    })
    const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1]
    expect(moved.length).toBeGreaterThan(40)
    expect(middle(moved)).toBeGreaterThan(0.52)
    expect(middle(moved)).toBeGreaterThan(middle(plain) + 0.12)
  })

  it('leaves a tree with few returns as the survey fitted it', () => {
    const { crowns } = site('open')
    expect(drawCrowns(crowns, returns([[0, 0, 5, 5]]).points).every((drawing) => drawing === null)).toBe(true)
  })
})

describe('what the returns are read as', () => {
  it('finds a low plant, and not one under a tree', () => {
    const clump = Array.from({ length: 10 }, (_, i) => [10 + i / 20, 10.2, 1, 0.6 + i / 10])
    const under = Array.from({ length: 10 }, (_, i) => [-20 + i / 20, 10.2, 1, 1])
    const found = measuredShrubs(returns([...clump, ...under, [-19.9, 10.2, 9, 9]]))
    expect(found).toHaveLength(1)
    expect(found[0].east).toBeCloseTo(10.225, 1)
    expect(found[0].height).toBeCloseTo(1.4, 1)
  })

  it('tells thick, open and bare ground apart, and claims nothing where there are no returns', () => {
    const cell = (east: number, grassy: number) =>
      Array.from({ length: 1000 }, (_, i) => [east + 1, 1, 0, i < grassy ? 0.2 : 0.02])
    const cover = groundCover(returns([...cell(0, 100), ...cell(10, 20), ...cell(20, 0)]))
    expect([cover(1, 1), cover(11, 1), cover(21, 1)]).toEqual([3, 1, 4])
    expect(cover(-30, -30)).toBe(1)
    expect(cover(80, 0)).toBe(1)
  })
})

describe('the picture', () => {
  it('puts what the camera looks at in the middle, right to the right and up upwards', () => {
    const m = viewProjection({ position: [5, 5, 2], bearingDegrees: 90, pitchDegrees: 0, verticalFovDegrees: 90 }, 1)
    const at = (x: number, y: number, z: number) => {
      const clip = [0, 1, 2, 3].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i])
      return [clip[0] / clip[3], clip[1] / clip[3]]
    }
    // Looking east, south is to the right; at 90° a point as far aside as ahead is on the edge.
    const near = (got: number[], want: number[]) => got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 5))
    near(at(15, 5, 2), [0, 0])
    near(at(15, -5, 2), [1, 0])
    near(at(15, 5, 12), [0, 1])
  })

  it('wipes out to all returns and back to none within the walk', () => {
    expect(wipeAt(2)).toBe(1)
    expect(wipeAt(0)).toBeLessThan(0.2)
    expect(wipeAt(5.5)).toBe(0)
    expect(wipeAt(WALK_SECONDS)).toBe(0)
  })

  it('refuses a hectare with no clear way', () => {
    const wood = Array.from({ length: 21 * 21 }, (_, i) => [
      ((i % 21) - 10) * 5,
      (Math.floor(i / 21) - 10) * 5,
      0,
      20,
      6,
    ])
    expect(() => chooseWalk(wood as unknown as Parameters<typeof chooseWalk>[0], [], () => 0)).toThrow('No clear way')
    expect(WALK_LENGTH).toBeLessThan(10)
  })
})
