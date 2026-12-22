import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ImpostorAtlas } from './impostor'
import { createTreeLayer, type TreeLayerOptions } from './treeLayer'
import { DEAD_WOOD, coniferMesh, crownColor, type TreeStem } from './treeModel'

class FakeWebGL2 {}

/** A WebGL 2 context that keeps the shaders compiled and the last data each buffer was given. */
function fakeContext() {
  const sources: string[] = []
  const buffers: Array<{ data?: ArrayBufferView }> = []
  let bound: { data?: ArrayBufferView } | null = null
  const handlers: Record<string, (...args: unknown[]) => unknown> = {
    shaderSource: (_shader, source) => sources.push(source as string),
    createBuffer: () => {
      const buffer = {}
      buffers.push(buffer)
      return buffer
    },
    bindBuffer: (_target, buffer) => {
      bound = buffer as typeof bound
    },
    bufferData: (_target, data) => {
      if (bound) bound.data = data as ArrayBufferView
    },
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getAttribLocation: () => 0,
  }
  const gl = new Proxy(Object.create(FakeWebGL2.prototype) as object, {
    get: (_target, name) =>
      typeof name === 'string' && /^[A-Z_0-9]+$/.test(name) ? 0 : (handlers[name as string] ?? (() => ({}))),
  })
  return {
    gl: gl as WebGL2RenderingContext,
    sources,
    /** Whether some buffer holds exactly these numbers. */
    holds: (values: ArrayLike<number>) =>
      buffers.some(
        ({ data }) =>
          data instanceof Float32Array &&
          data.length === values.length &&
          data.every((value, i) => value === Math.fround(values[i])),
      ),
    lengths: () => buffers.map(({ data }) => (data as Float32Array | undefined)?.length),
  }
}

const atlas = {
  image: { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(255) },
  columns: 2,
  rows: 4,
  cellWidth: 4,
  cellHeight: 2,
  speciesRow: { pine: 0, spruce: 1, snag: 3 },
} as unknown as ImpostorAtlas

const reach = Float32Array.of(1.5, 1, 0.5, 1, 1, 1, 1, 0.75)
const stem: TreeStem = {
  lng: -122,
  lat: 54,
  elevationMeters: 700,
  heightMeters: 20,
  slenderness: 0.2,
  tone: 0.5,
  species: 'pine',
  variant: 0,
}
const crowned: TreeStem = { ...stem, profile: { reach, branches: new Float32Array(24).fill(1), samples: 1 } }
const snag: TreeStem = { ...crowned, drawing: 'snag' }

describe('what a tree layer adds only where it is asked for', () => {
  const original = (globalThis as { WebGL2RenderingContext?: unknown }).WebGL2RenderingContext
  beforeEach(() => {
    ;(globalThis as { WebGL2RenderingContext?: unknown }).WebGL2RenderingContext = FakeWebGL2
  })
  afterEach(() => {
    ;(globalThis as { WebGL2RenderingContext?: unknown }).WebGL2RenderingContext = original
  })
  const add = (context: ReturnType<typeof fakeContext>, options: Partial<TreeLayerOptions>, trees: TreeStem[]) => {
    const layer = createTreeLayer('trees', { style: 'billboard', atlas, ...options })
    layer.setTrees(trees)
    layer.onAdd(null, context.gl)
    expect(layer.error).toBeNull()
    return layer
  }

  it('compiles measured crowns into a program of their own beside the plain one', () => {
    const context = fakeContext()
    add(context, {}, [stem])
    expect(context.sources.join()).not.toMatch(/#define/)
    add(context, {}, [stem])
    expect(context.sources).toHaveLength(2)
    add(context, { profiles: true }, [stem])
    expect(context.sources).toHaveLength(4)
    expect(context.sources[2]).toMatch(/^#version 300 es\n#define CROWN_PROFILE\n/)
  })

  it('gives each living crown its measured reach and a dead one an even one', () => {
    const context = fakeContext()
    const layer = add(context, { profiles: true }, [crowned, snag])
    expect(context.holds([...reach, ...new Array<number>(8).fill(1)])).toBe(true)
    expect(layer.snagCount).toBe(1)
    // Two halves either side of a seam at the stem.
    expect(layer.trianglesPerTree).toBe(4)
    const plain = fakeContext()
    expect(add(plain, {}, [crowned]).trianglesPerTree).toBe(2)
    expect(plain.lengths()).not.toContain(8)
  })

  it('stands a measured cone square to the compass', () => {
    const context = fakeContext()
    add(context, { style: 'solid', mesh: coniferMesh(), profiles: true }, [crowned])
    expect(context.holds([0])).toBe(true)
  })

  it('cuts a dead stem’s card from the snag row and paints its cone dead wood', () => {
    const cards = fakeContext()
    add(cards, {}, [snag, { ...stem, drawing: 'engelmannSpruce' }])
    expect(cards.holds([0, 3 / 4, 0, 1 / 4])).toBe(true)
    const cones = fakeContext()
    add(cones, { style: 'solid', mesh: coniferMesh() }, [snag, stem])
    expect(cones.holds([...DEAD_WOOD, ...crownColor(0.5).map((value) => value / 255)])).toBe(true)
  })
})
