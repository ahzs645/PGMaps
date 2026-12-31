import { describe, expect, it } from 'vitest'
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, PerspectiveCamera } from 'three'
import { drawInTiles, hidePastHorizon } from './tiles'

/** A flat sheet of `cells` squares of `step` metres each way, centred on the origin. */
function sheet(cells: number, step: number) {
  const points: number[] = [],
    index: number[] = []
  for (let j = 0; j <= cells; j++)
    for (let i = 0; i <= cells; i++) {
      points.push((i - cells / 2) * step, 0, (j - cells / 2) * step)
      const a = j * (cells + 1) + i
      if (i < cells && j < cells) index.push(a, a + cells + 1, a + 1, a + 1, a + cells + 1, a + cells + 2)
    }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  geometry.setIndex(index)
  return new Mesh(geometry, new MeshBasicMaterial())
}
const triangles = (mesh: Mesh) => {
  const index = [...mesh.geometry.getIndex()!.array]
  return Array.from({ length: index.length / 3 }, (_, i) => index.slice(i * 3, i * 3 + 3).join())
}

describe('a city mesh in tiles', () => {
  it('draws every triangle once, from the same vertices, and leaves the whole mesh undrawn', () => {
    const whole = sheet(20, 200)
    const chosen: string[] = []
    drawInTiles(whole, 3, (east, south) => {
      chosen.push(east + ',' + south)
      return whole.material as MeshBasicMaterial
    })
    const tiles = whole.children as Mesh[]
    expect(tiles).toHaveLength(16)
    expect(chosen).toContain('-1500,500')
    expect(tiles.flatMap(triangles).sort()).toEqual(triangles(whole).sort())
    for (const tile of tiles) {
      expect(tile.geometry.getAttribute('position')).toBe(whole.geometry.getAttribute('position'))
      // Cells of 200 m fit in a tile of a kilometre, so none reaches past its corners.
      expect(tile.geometry.boundingSphere!.radius).toBeCloseTo(Math.hypot(500, 500))
    }
    expect(whole.layers.mask).toBe(0)
  })

  it('leaves out only the tiles that lie wholly past the fade', () => {
    const whole = sheet(20, 200)
    drawInTiles(whole, 3)
    const camera = new PerspectiveCamera()
    camera.position.set(0, 100, 2000)
    camera.updateMatrixWorld()
    const rows = () =>
      (whole.children as Mesh[]).filter((t) => t.visible).map((t) => t.geometry.boundingSphere!.center.z)
    hidePastHorizon([whole], camera, 1500)
    expect([...new Set(rows())].sort((a, b) => a - b)).toEqual([500, 1500])
    hidePastHorizon([whole], camera, Infinity)
    expect(rows()).toHaveLength(16)
  })
})
