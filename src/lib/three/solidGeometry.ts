import { BufferAttribute, BufferGeometry } from 'three'
import type { SolidMesh } from '@pgmaps/geo-toolkit/calculations/solid-models'

/** A toolkit solid (x right, y forward, z up) as three.js draws it: y up, its nose towards -z. */
export function solidGeometry({ attributes }: SolidMesh) {
  const geometry = new BufferGeometry()
  const turned = (from: Float32Array) => {
    const to = new Float32Array(from.length)
    for (let i = 0; i < from.length; i += 3) {
      to[i] = from[i]
      to[i + 1] = from[i + 2]
      to[i + 2] = -from[i + 1]
    }
    return new BufferAttribute(to, 3)
  }
  geometry.setAttribute('position', turned(attributes.positions.value))
  geometry.setAttribute('normal', turned(attributes.normals.value))
  geometry.setAttribute('color', new BufferAttribute(attributes.colors.value, 3))
  return geometry
}
