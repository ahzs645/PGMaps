import { describe, expect, it } from 'vitest'
import { treeSet, treesWith, type TreeRecord } from '@/lib/trees/treeRecord'
import { drawnTrees } from './drawnTrees'
import { buildLiveScene, CROWN_PROFILE_FIELDS, type LiveSceneInput } from './liveScene'
import { parseScenePackage } from './scenePackage'
import { finalStandForEngine, ACCEPTS_STAND_COMPONENTS, ACCEPTS_STAND_FIELDS, sceneForEngine } from './sceneComponents'

const FACTS: Partial<TreeRecord>[] = [
  { east: 10, height: 20, crownWidth: 5, species: 'fir', found: 'detected' },
  { east: 20, height: 25, found: 'detected' },
  { east: 30, height: 3, crownWidth: 2, growth: 'shrub', found: 'inventory' },
  { east: 40, height: 24, dbhCm: 42, found: 'listed' },
]
const trees = treeSet(FACTS.length, { lng: -122, lat: 54 }, (i, tree) => void Object.assign(tree, FACTS[i]))
const live = (list: LiveSceneInput['trees']) =>
  buildLiveScene({
    origin: { lng: -122, lat: 54 },
    shape: { near: { spacing: 4, half: 100 } },
    groundAt: () => 500,
    trees: list,
    treeSource: 'measured',
    camera: { position: [0, 0, 502], bearingDegrees: 0, pitchDegrees: 0, verticalFovDegrees: 58 },
    createdAt: new Date(0),
  })
const spruce = (tree: TreeRecord) => ({ species: tree.species ?? ('spruce' as const) })
const rows = (table: { fields: readonly string[]; data: ArrayLike<number> }) =>
  Array.from({ length: table.data.length / table.fields.length }, (_, i) =>
    Object.fromEntries(table.fields.map((field, k) => [field, table.data[i * table.fields.length + k]])),
  )

describe('recorded trees in a live scene', () => {
  it('keeps fallback species in sparse landscapes valid for the live and capture tables', () => {
    const components = [ACCEPTS_STAND_COMPONENTS, ACCEPTS_STAND_FIELDS]
    const source = live([
      { east: 0, north: 0, height: 12, crownWidth: 4, species: 'ponderosaPine' },
      { east: 3, north: 0, height: 15, crownWidth: 7, species: 'cottonwood' },
    ])
    for (const [accepts, broadleaf] of [
      [components, 'cottonwood'],
      [[], 'aspen'],
    ] as const) {
      const copy = sceneForEngine(source, accepts)
      const final = finalStandForEngine(source.trees, accepts)
      for (const table of [copy.trees, final]) {
        expect(rows(table).map((tree) => table.species[tree.species])).toEqual(['pine', broadleaf])
      }
      expect(copy.species.pine).toBeDefined()
      expect(copy.species[broadleaf]).toBeDefined()
      expect(copy.species.ponderosaPine).toBeUndefined()
    }
    expect(source.trees.species).toEqual(['ponderosaPine', 'cottonwood'])
    expect(source.species.pine).toBeUndefined()
  })

  it('draws an unknown species as the page says and an unknown crown at that species’ own width', () => {
    const scene = live(drawnTrees(trees, spruce))
    expect(scene.trees.species).toEqual(['fir', 'spruce'])
    const drawn = rows(scene.trees)
    expect(drawn.map((tree) => tree.crownWidth)).toEqual([5, 4.25, 2, 4.08])
    expect(drawn.map((tree) => tree.form)).toEqual([0, 0, 2, 0])
    expect(drawn.map((tree) => tree.source)).toEqual([2, 2, 1, 2])
    expect(drawn.every((tree) => tree.z === 500 && tree.crownBase === -1)).toBe(true)
    expect(scene.treated).toBeUndefined()
    expect(trees.at(1).species).toBeNull()
  })

  it('keeps each living tree’s measured crown beside it, zeros for the rest and none for the dead', () => {
    const shape = (reach: number) => ({
      reach: new Float32Array(8).fill(reach),
      branches: new Float32Array(24).fill(0.5),
      samples: 40,
    })
    const measured = treesWith(trees, (tree, i) => {
      if (i !== 1) tree.crownShape = shape(1 + i / 4)
      if (i === 0) tree.state = 'dead'
    })
    const scene = live(drawnTrees(measured, spruce))
    expect(scene.trees.count).toBe(3)
    const { profiles } = scene.trees
    expect(profiles).toHaveLength(3 * CROWN_PROFILE_FIELDS)
    // The unmeasured tree, then the two measured: reaches first, then branches.
    expect([0, 32, 64].map((at) => [profiles![at], profiles![at + 8]])).toEqual([
      [0, 0],
      [1.5, 0.5],
      [1.75, 0.5],
    ])
    expect(live(drawnTrees(trees, spruce)).trees).not.toHaveProperty('profiles')
    expect(scene.trees).not.toHaveProperty('crownTips')
    const tipped = treesWith(trees, (tree, i) => {
      tree.crownShape = i === 1 ? { ...shape(1), tip: new Float32Array(8).fill(3) } : shape(1)
    })
    const { crownTips } = live(drawnTrees(tipped, spruce)).trees
    // A crown with no tip of its own carries its upper row on.
    expect(Array.from(crownTips!).filter((_, i) => i % 8 === 0)).toEqual([0.5, 3, 0.5, 0.5])
  })

  it('names the drawings asked for, beside the species an engine without them draws', () => {
    const scene = live(drawnTrees(trees, (_, i) => ({ species: 'fir', drawing: [undefined, 'b', 'a', 'b'][i] })))
    expect(scene.trees.drawingIds).toEqual(['b', 'a'])
    expect(Array.from(scene.trees.drawings!)).toEqual([0, 1, 2, 1])
    expect(scene.trees.species).toEqual(['fir'])
    expect(live(drawnTrees(trees, spruce)).trees).not.toHaveProperty('drawings')
  })

  it('stands the dead as snags among the treated stems and not among the trees', () => {
    const scene = live(
      drawnTrees(
        treesWith(trees, (tree) => {
          tree.state = tree.species ? 'live' : 'dead'
        }),
        spruce,
      ),
    )
    expect(rows(scene.trees).map((tree) => tree.x)).toEqual([10])
    // A diameter measured is kept; one nobody measured is drawn by the height.
    const snag = { y: 0, z: 500, kind: 3, heading: 0 }
    expect(scene.treated!.kinds[3]).toBe('snag')
    expect(rows(scene.treated!)).toEqual([
      { ...snag, x: 20, length: 25, diameter: 0.313 },
      { ...snag, x: 40, length: 24, diameter: 0.42 },
    ])
    expect(scene.notes.join(' ')).toMatch(/Dead shrubs are not drawn: 1 left out/)
    expect(() => parseScenePackage(scene)).not.toThrow()
    // An engine that knows none of the optional fields is still sent them, as the road view's snags are.
    expect(sceneForEngine(scene, []).treated).toEqual(scene.treated)
  })

  it('takes a plain list the same way', () => {
    const list = [{ east: 5, north: 6, height: 8, crownWidth: 1, species: 'pine' as const, state: 'dead' as const }]
    expect(rows(live(list).treated!)).toMatchObject([{ x: 5, y: 6, length: 8, diameter: 0.1 }])
    expect(live(list).trees.count).toBe(0)
  })
})
