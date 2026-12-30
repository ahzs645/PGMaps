/**
 * Rendering the same seeded plant in a Three.js view and an opaque
 * scene-meshes-v1 package. Never mutate the bank or the survey stem.
 */
import * as T from 'three'
import { sheetSize, type DrylandShape, type DrylandVariant } from './dryland'

export function foliageSheet(source: Uint8Array) {
  // Bark samples the white half so each seeded plant needs one draw.
  const pixels = new Uint8Array(2 * source.length)
  pixels.set(source)
  pixels.fill(255, source.length)
  const image = new T.DataTexture(pixels, sheetSize, sheetSize * 2)
  image.colorSpace = T.SRGBColorSpace
  image.magFilter = T.LinearFilter
  image.minFilter = T.LinearMipmapLinearFilter
  image.generateMipmaps = true
  image.needsUpdate = true
  return image
}

export function drylandMaterial(asset: DrylandVariant) {
  const map = asset.cutout ? foliageSheet(asset.cutout) : null
  return new T.MeshStandardMaterial({
    map,
    alphaTest: map ? 0.34 : 0,
    vertexColors: true,
    roughness: 0.92,
    side: T.DoubleSide,
  })
}

export type CoverLight = { snow?: number; dry?: boolean; ev?: number }
export function shadedModel(source: DrylandShape, { snow = 0, dry = false, ev = 0 }: CoverLight = {}) {
  if (!snow && !dry && !ev) return source
  const { normals, leaf } = source
  const colors = source.colors.slice()
  const gain = 2 ** ev
  for (let j = 0; j < leaf.length; j++) {
    const i = j * 3
    if (leaf[j]) {
      if (dry) {
        colors[i] *= 1.45
        colors[i + 1] *= 0.83
        colors[i + 2] *= 0.73
      } else if (snow) {
        const t = snow * Math.max(0, Math.min(1, (normals[i + 1] - 0.31) * 1.45))
        for (let c = 0; c < 3; c++) colors[i + c] = colors[i + c] * (1 - t) + (0.78 + c * 0.069) * t
      }
    }
    if (ev) for (let c = 0; c < 3; c++) colors[i + c] *= gain
  }
  return { ...source, colors }
}

export function drylandGeometry(source: DrylandShape, light?: CoverLight) {
  const { positions, normals, colors, indices, uv } = shadedModel(source, light)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(positions, 3))
  g.setAttribute('normal', new T.BufferAttribute(normals, 3))
  g.setAttribute('color', new T.BufferAttribute(colors, 3))
  if (uv) g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  g.setIndex(new T.BufferAttribute(indices, 1))
  return g
}
