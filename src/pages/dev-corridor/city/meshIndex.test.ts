import { describe, expect, it } from 'vitest'
import { BufferGeometry, Float32BufferAttribute, Mesh, PlaneGeometry, Ray, Raycaster, Vector3 } from 'three'
import { meshIndex } from './meshIndex'

describe('City pointer index', () => {
  it('intersects the same terrain triangles as Three.js on oblique, missed and overhead rays', () => {
    const sheet = new PlaneGeometry(1200, 1200, 60, 60)
    sheet.rotateX(-Math.PI / 2)
    const pos = sheet.getAttribute('position')
    for (let i = 0; i < pos.count; i++)
      pos.setY(i, Math.sin(pos.getX(i) * 0.02) * 20 + Math.cos(pos.getZ(i) * 0.01) * 7)
    const surface = new Mesh(sheet)
    const find = meshIndex(sheet, true)
    const ray = new Raycaster()
    for (let i = -7; i <= 7; i++) {
      ray.set(new Vector3(i * 101, 200, i * 30), new Vector3(0, -1, i * 0.34).normalize())
      const actual = find(ray.ray)
      const expected = ray.intersectObject(surface, false)[0]
      if (expected) expect(actual?.point.distanceTo(expected.point)).toBeLessThan(0.00001)
      else expect(actual).toBeNull()
    }
    expect(find(new Ray(new Vector3(0, -40, 0), new Vector3(0, 1, 0)))).toBeNull()
  })
  it('honours a year mask, crossing triangles, face winding and overlapping roofs', () => {
    const geometry = new BufferGeometry()
    geometry.setAttribute(
      'position',
      new Float32BufferAttribute(
        [1, 17].flatMap((y) => [-400, y, 0, 400, y, 0, 400, y, 100]),
        3,
      ),
    )
    geometry.setIndex([0, 1, 2, 3, 4, 5])
    const ray = new Ray(new Vector3(363, 23, 7), new Vector3(0, -1, 0))
    const find = meshIndex(geometry, false)
    expect(find(ray)?.vertex).toBe(3)
    expect(find(ray, (i) => i < 3)?.point.y).toBe(1)
    expect(find(ray, () => false)).toBeNull()
  })
})
