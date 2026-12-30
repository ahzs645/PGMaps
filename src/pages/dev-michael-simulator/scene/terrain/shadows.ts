import * as T from 'three'
import { clamp } from '../../core/route'

// Only the belt with instanced scenery needs contact shadows. In software
// WebGL the same map also carries a soft cast shadow. It changes only when
// the sun changes, never as instances enter or leave the camera's window.
export function groundShadows(root: T.Group, size: number, terrain: T.BufferGeometry) {
  // Fit the longest stage within the WebGL 2 minimum texture limit.
  const height = Math.min(2048, Math.ceil((size + 104) * 5))
  const scale = height / (size + 104)
  const width = Math.ceil(176 * scale)
  const data = new Uint8Array(width * height)
  const map = new T.DataTexture(data, width, height, T.RedFormat)
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  const frame = new T.Vector4(scale / width, scale / height, 0.5, ((size + 52) * scale) / height)
  const footprints: number[] = []
  const bounds = new T.Vector3()
  root.traverse((obj) => {
    // Lower resolution copies represent the same plants.
    if (!(obj instanceof T.InstancedMesh) || obj.userData.minimum || obj.name === 'Road gravel') return
    const shape = obj.geometry
    if (!shape.boundingBox) shape.computeBoundingBox()
    shape.boundingBox!.getSize(bounds)
    const m = obj.instanceMatrix.array
    for (let i = 0; i < m.length; i += 16) {
      const x = width / 2 + m[i + 12] * scale
      const z = (m[i + 14] + size + 52) * scale
      const r = (bounds.x + bounds.z) * m[i + 5] * scale * 0.25
      const h = bounds.y * m[i + 5] * scale
      if (r < 0.58 || x + r < 0 || x - r >= width) continue
      footprints.push(x, z, r, h)
    }
  })

  function stamp(cx: number, cz: number, r: number, length: number, dx: number, dz: number, opacity: number) {
    const rx = Math.abs(dx) * length + Math.abs(dz) * r
    const rz = Math.abs(dz) * length + Math.abs(dx) * r
    const x0 = Math.max(1, Math.floor(cx - rx))
    const x1 = Math.min(width - 2, cx + rx)
    const z1 = Math.min(height - 2, cz + rz)
    for (let z = Math.max(1, Math.floor(cz - rz)); z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const u = ((x - cx) * dx + (z - cz) * dz) / length
        const v = ((x - cx) * dz - (z - cz) * dx) / r
        const q = 1 - u * u - v * v
        if (q <= 0) continue
        const i = x + width * z
        data[i] = Math.min(data[i], 255 - opacity * q * (2 - q))
      }
    }
  }

  function paint(sun?: T.Vector3, strength = 0) {
    data.fill(255)
    const dx = -(sun?.x ?? 0),
      dz = -(sun?.z ?? 0)
    const flat = Math.max(0.001, Math.sqrt(dx * dx + dz * dz))
    const reach = flat / Math.max(0.41, sun?.y ?? 1)
    for (let i = 0; i < footprints.length; i += 4) {
      const x = footprints[i],
        z = footprints[i + 1],
        r = footprints[i + 2],
        h = footprints[i + 3]
      const base = Math.max(1.24, r * 1.21)
      stamp(x, z, base, base, 1, 0, 157 * clamp(r * 0.72, 0.5, 1))
      if (strength > 0) {
        const d = reach * h * 0.48
        const shade = h > r * 2 ? 116 : 136
        stamp(x + (dx * d) / flat, z + (dz * d) / flat, r * 0.93, r * 0.78 + d, dx / flat, dz / flat, shade * strength)
      }
    }
    map.needsUpdate = true
  }
  paint()

  // Keep some ambient darkening in the geometry sent to a live scene.
  const { position, color } = terrain.attributes
  for (let i = 0; i < position.count; i++) {
    const x = Math.round(width / 2 + position.getX(i) * scale)
    const z = Math.round((position.getZ(i) + size + 52) * scale)
    if (x < 0 || x >= width || z < 0 || z >= height) continue
    const light = 0.65 + (0.35 * data[x + z * width]) / 255
    if (light < 1) color.setXYZ(i, color.getX(i) * light, color.getY(i) * light, color.getZ(i) * light)
  }
  const previous = new T.Vector3()
  let power = 0
  return {
    map,
    frame,
    cast(sun: T.Vector3, strength: number) {
      if (previous.distanceToSquared(sun) < 1e-5 && power === strength) return
      previous.copy(sun)
      power = strength
      paint(sun, clamp(strength))
    },
  }
}
