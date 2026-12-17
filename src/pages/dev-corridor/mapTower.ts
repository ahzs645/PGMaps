import { SimpleMeshLayer } from '@deck.gl/mesh-layers'
import { powerAssembly } from '@pgmaps/geo-toolkit/calculations/power-assembly'
import type { PowerRoute } from '@pgmaps/geo-toolkit/calculations/power-lines'
import { Mesh } from 'three'
import { makeSolidModel, disposeModel } from './powerMesh'

// One draw call for a close-up. Keep the vertex positions local so the
// crossarm fittings retain their precision on a map of the whole corridor.
export function towerMesh(route: PowerRoute, index: number) {
  const plan = powerAssembly(route, index, { start: 0 })
  const group = makeSolidModel(plan, 1.7)
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  for (const member of group.children) {
    if (!(member instanceof Mesh)) continue
    const geo = member.geometry
    // Convert local right/up/back to map east/north/up, then orient to the bearing.
    geo.rotateX(Math.PI / 2)
    geo.rotateZ((-plan.bearing * Math.PI) / 180)
    const offset = positions.length / 3
    const rgb = member.material.color.clone().convertLinearToSRGB()
    const pos = geo.getAttribute('position'),
      normal = geo.getAttribute('normal')
    for (let v = 0; v < pos.count; v++) {
      positions.push(pos.getX(v), pos.getY(v), pos.getZ(v))
      normals.push(normal.getX(v), normal.getY(v), normal.getZ(v))
      colors.push(rgb.r, rgb.g, rgb.b)
    }
    for (const vertex of geo.index.array) indices.push(vertex + offset)
  }
  disposeModel(group)
  return {
    attributes: {
      positions: { value: new Float32Array(positions), size: 3 },
      normals: { value: new Float32Array(normals), size: 3 },
      colors: { value: new Float32Array(colors), size: 3 },
    },
    indices: { value: new Uint32Array(indices), size: 1 },
  }
}

export function prepareTower(route: PowerRoute, index: number) {
  const mesh = towerMesh(route, index)
  const [lon, lat] = route[index].point
  return {
    index,
    layer: (elevation: number) =>
      new SimpleMeshLayer({
        id: 'inspection-tower',
        data: [index],
        mesh,
        getPosition: [lon, lat, elevation],
        getColor: [255, 255, 255, 255],
        material: { ambient: 0.82, diffuse: 0.6, shininess: 15, specularColor: [45, 42, 36] },
      }),
  }
}
