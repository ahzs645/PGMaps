import * as T from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { disposeScene } from './shapes'
import { truck } from './truck'

const scene = new T.Group()
afterEach(() => disposeScene(scene))

describe.each(['rental', 'pickup'] as const)('%s truck', (kind) => {
  it('bakes one texture-free mesh with unit normals and nonzero triangles', () => {
    const root = truck(scene, kind)
    expect(root.parent).toBe(scene)
    expect(root.children).toHaveLength(1)
    const mesh = root.children[0]
    if (!(mesh instanceof T.Mesh)) throw Error('Expected a truck mesh')
    expect(mesh.material.vertexColors).toBe(true)
    expect(mesh.material.map).toBeNull()
    const geo: T.BufferGeometry = mesh.geometry
    const { position, normal, color } = geo.attributes
    expect(position.count).toBe(color.count)
    expect(position.count).toBe(normal.count)
    expect(color.array.every(Number.isFinite)).toBe(true)
    const a = new T.Vector3(),
      b = new T.Vector3(),
      c = new T.Vector3()
    let worstNormal = 0
    for (let i = 0; i < normal.count; i++) {
      worstNormal = Math.max(worstNormal, Math.abs(1 - a.fromBufferAttribute(normal, i).length()))
    }
    expect(worstNormal).toBeLessThan(1e-5)
    const indices = geo.index
    if (!indices) throw Error('Expected indexed triangles')
    expect(indices.count % 3).toBe(0)
    let minArea = Infinity
    for (let i = 0; i < indices.count; i += 3) {
      a.fromBufferAttribute(position, indices.getX(i))
      b.fromBufferAttribute(position, indices.getX(i + 1)).sub(a)
      c.fromBufferAttribute(position, indices.getX(i + 2)).sub(a)
      minArea = Math.min(minArea, b.cross(c).length() * 0.5)
    }
    expect(minArea).toBeGreaterThan(0)
  })

  it('centres the footprint with all four tyres on the ground', () => {
    const root = truck(scene, kind)
    const box = new T.Box3().setFromObject(root, true)
    expect(box.min.x).toBeCloseTo(-box.max.x, 5)
    expect(box.min.z).toBeCloseTo(-box.max.z, 5)
    expect(box.min.y).toBeCloseTo(0, 5)
    for (const x of [-0.85, 0.85]) {
      for (const z of kind === 'rental' ? [-2.14, 1.827] : [-1.76, 1.597]) {
        const ray = new T.Raycaster(new T.Vector3(x, -1, z), new T.Vector3(0, 1, 0))
        expect(ray.intersectObject(root)[0]?.point.y).toBeCloseTo(0, 5)
      }
    }
  })

  it('puts the hood at negative Z and a closed box or open bed at positive Z', () => {
    const root = truck(scene, kind)
    const height = (z: number) =>
      new T.Raycaster(new T.Vector3(0.07, 4, z), new T.Vector3(0, -1, 0)).intersectObject(root)[0]?.point.y
    expect(height(-2.33)).toBeCloseTo(1.1, 0)
    expect(height(1.47)).toBeCloseTo(kind === 'rental' ? 2.71 : 0.74, 2)
    const rear = new T.Raycaster(new T.Vector3(0.16, 1.46, 4), new T.Vector3(0, 0, -1))
    expect(rear.intersectObject(root)[0]?.point.z).toBeCloseTo(kind === 'rental' ? 2.94 : 0.29, 2)
  })
})
