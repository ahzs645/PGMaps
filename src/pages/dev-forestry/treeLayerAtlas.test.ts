import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ImpostorAtlas } from './impostor'
import { createTreeLayer } from './treeLayer'

// A WebGL 2 context that records textures and accepts every other call: enough to add and remove
// tree layers outside a browser and count what each one uploads.
class FakeWebGL2 {}

function fakeContext() {
  const created: object[] = []
  const deleted: object[] = []
  let uploads = 0
  const handlers: Record<string, (...args: unknown[]) => unknown> = {
    createTexture: () => {
      const texture = { texture: created.length }
      created.push(texture)
      return texture
    },
    deleteTexture: (texture) => {
      deleted.push(texture as object)
    },
    texImage2D: () => {
      uploads += 1
    },
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getAttribLocation: () => 0,
    getUniformLocation: () => ({}),
  }
  const gl = new Proxy(Object.create(FakeWebGL2.prototype) as object, {
    get: (_target, name) =>
      typeof name === 'string' && /^[A-Z_0-9]+$/.test(name) ? 0 : (handlers[name as string] ?? (() => ({}))),
  })
  return {
    gl: gl as WebGL2RenderingContext,
    created,
    deleted,
    get uploads() {
      return uploads
    },
  }
}

const atlas = (): ImpostorAtlas =>
  ({
    image: { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(255) },
    surface: { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4) },
    columns: 2,
    rows: 2,
    cellWidth: 4,
    cellHeight: 4,
  }) as unknown as ImpostorAtlas

describe('tree layers share their atlas on a map', () => {
  const original = (globalThis as { WebGL2RenderingContext?: unknown }).WebGL2RenderingContext
  beforeEach(() => {
    ;(globalThis as { WebGL2RenderingContext?: unknown }).WebGL2RenderingContext = FakeWebGL2
  })
  afterEach(() => {
    ;(globalThis as { WebGL2RenderingContext?: unknown }).WebGL2RenderingContext = original
  })

  it('uploads an atlas once for every band drawing from it, and deletes it with the last band', () => {
    const context = fakeContext()
    const shared = atlas()
    const bands = [0, 1, 2].map((i) => createTreeLayer(`trees-${i}`, { style: 'billboard', atlas: shared }))
    bands[0].onAdd(null, context.gl)
    const afterFirst = { created: context.created.length, uploads: context.uploads }
    expect(afterFirst.created).toBe(2) // the atlas and its surface sheet
    bands[1].onAdd(null, context.gl)
    bands[2].onAdd(null, context.gl)
    expect(context.created.length).toBe(afterFirst.created)
    expect(context.uploads).toBe(afterFirst.uploads)

    bands[0].onRemove()
    bands[1].onRemove()
    expect(context.deleted).toEqual([])
    bands[2].onRemove()
    expect(context.deleted).toEqual(context.created)
  })

  it('keeps a separate upload for another atlas and another map', () => {
    const context = fakeContext()
    const other = fakeContext()
    const first = atlas()
    const second = atlas()
    createTreeLayer('a', { style: 'billboard', atlas: first }).onAdd(null, context.gl)
    createTreeLayer('b', { style: 'billboard', atlas: second }).onAdd(null, context.gl)
    createTreeLayer('c', { style: 'billboard', atlas: first }).onAdd(null, other.gl)
    expect(context.created.length).toBe(4)
    expect(other.created.length).toBe(2)
  })
})
