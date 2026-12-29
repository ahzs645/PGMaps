import { Box3, Vector3, type BufferGeometry, type Ray } from 'three'

interface Bin {
  bounds: Box3
  triangles: number[]
}

/**
 * Downtown's two static meshes render in one batch each. Bin triangles by one vertex,
 * then expand each box to enclose the whole face, including walls crossing several blocks.
 * A pointer move then tests only nearby faces. Both meshes use world coordinates.
 */
export function meshIndex(geometry: BufferGeometry, cullBackFaces: boolean) {
  const position = geometry.getAttribute('position')
  const indices = geometry.getIndex()
  if (!indices) throw new Error('Expected an indexed city mesh')
  const index = indices.array
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  const bins = new Map<string, Bin>()
  const block = 120
  function load(i: number) {
    a.fromBufferAttribute(position, index[i])
    b.fromBufferAttribute(position, index[i + 1])
    c.fromBufferAttribute(position, index[i + 2])
  }
  for (let i = 0; i < index.length; i += 3) {
    load(i)
    const key = Math.floor(a.x / block) + ',' + Math.floor(a.z / block)
    let bin = bins.get(key)
    if (!bin) {
      bin = { bounds: new Box3(), triangles: [] }
      bins.set(key, bin)
    }
    bin.bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c)
    bin.triangles.push(i)
  }
  const hit = new Vector3()
  return (ray: Ray, include?: (vertex: number) => boolean) => {
    let best = Infinity,
      vertex = -1
    for (const { bounds, triangles } of bins.values()) {
      if (!ray.intersectsBox(bounds)) continue
      for (const i of triangles) {
        load(i)
        if (!ray.intersectTriangle(a, b, c, cullBackFaces, hit)) continue
        const d = hit.distanceToSquared(ray.origin)
        if (d < best && (!include || include(index[i]))) {
          best = d
          vertex = index[i]
        }
      }
    }
    return vertex === -1 ? null : { vertex, point: ray.at(Math.sqrt(best), new Vector3()) }
  }
}
