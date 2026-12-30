import * as T from 'three'
import { groundAt } from './grid'
import { citySway } from './quake'
import type { CityFrame } from './scenario'
import { footprintCentre } from './surface'
import type { CitySite } from './types'

// Eight bays, twelve floors. The cladding and lighting are visual cues.
function windows(night: boolean) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 384
  const ctx = c.getContext('2d')!
  ctx.fillStyle = night ? '#323d55' : '#d9e1e6'
  ctx.fillRect(0, 0, c.width, c.height)
  for (let r = 0; r < 12; r++) {
    for (let k = 0; k < 8; k++) {
      const n = Math.sin(r * 381 + k * 628 + 70) * 13579
      const f = n - Math.floor(n)
      ctx.fillStyle = night
        ? f < 0.21
          ? '#ffdf91'
          : f < 0.39
            ? '#d2f1ff'
            : '#233044'
        : f < 0.25
          ? '#72899c'
          : f < 0.6
            ? '#8ca6bd'
            : '#a2bdca'
      ctx.fillRect(2 + 32 * k, 4 + 32 * r, 28, 21)
      ctx.fillStyle = night ? '#202c47' : '#889ca8'
      ctx.fillRect(k * 32, 32 * r + 29, 32, 2)
    }
  }
  const texture = new T.CanvasTexture(c)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

interface Block {
  part: number
  start: number
  end: number
  east: number
  north: number
  height: number
}

/** East is +X, north is -Z and elevation is Y. One batched mesh. */
export function cityBlocks(site: CitySite, datum: number) {
  const positions: number[] = [],
    coords: number[] = [],
    colors: number[] = [],
    sway: number[] = []
  const blocks: Block[] = []
  const color = new T.Color()
  const albedo = [0xfff9e9, 0xe2f2fc, 0xf5faff, 0xe9eee8, 0xdddfef, 0xe9ded6, 0xfcfcfc]
  function vertex(v: T.Vector2, h: number, u: number, w: number, weight: number) {
    positions.push(v.x, h, -v.y)
    coords.push(u, w)
    colors.push(color.r, color.g, color.b)
    sway.push(weight)
  }
  for (const [i, b] of site.features.buildings.entries()) {
    const [east, north] = footprintCentre(b.rings[0])
    const rings = b.rings.map((r) => r.map(([x, y]) => new T.Vector2(x, y)))
    // Triangulation removes closing points before it indexes the vertices.
    const triangles = T.ShapeUtils.triangulateShape(rings[0], rings.slice(1))
    if (triangles.length === 0) continue
    const start = positions.length / 3
    const points = rings.flat()
    const ground = groundAt(site.terrain, east, north) - datum
    let bottom = ground + (b.baseHeight ?? 0)
    if (!b.baseHeight) {
      for (const p of rings[0]) bottom = Math.min(bottom, groundAt(site.terrain, p.x, p.y) - datum)
      bottom -= 1.2
    }
    const top = ground + b.height
    const floors = Math.max(1, Math.round((top - bottom) / 3.6))
    const u0 = (i % 8) / 8
    const v0 = (i % 12) / 12
    const tone = albedo[i % albedo.length]
    for (const ring of rings) {
      for (let j = 0; j < ring.length; j++) {
        const a = ring[j],
          b = ring[(j + 1) % ring.length]
        const u = u0 + Math.max(1, Math.round(a.distanceTo(b) / 3.3)) / 8
        const v = v0 + floors / 12
        color.set(tone).multiplyScalar(0.66)
        vertex(a, bottom, u0, v0, 0)
        vertex(b, bottom, u, v0, 0)
        color.set(tone)
        vertex(b, top, u, v, 1)
        color.set(tone).multiplyScalar(0.66)
        vertex(a, bottom, u0, v0, 0)
        color.set(tone)
        vertex(b, top, u, v, 1)
        vertex(a, top, u0, v, 1)
      }
    }
    color.set(tone).multiplyScalar(0.83 + (i % 5) * 0.055)
    for (const triangle of triangles) for (const n of triangle) vertex(points[n], top, 0.5, 0.999, 1)
    blocks.push({ part: i, start, end: positions.length / 3, east, north, height: b.height })
  }
  return {
    positions: new Float32Array(positions),
    coords: new Float32Array(coords),
    colors: new Float32Array(colors),
    sway: new Uint8Array(sway),
    blocks,
  }
}

export function cityBuildings(site: CitySite, datum: number) {
  const data = cityBlocks(site, datum)
  const geometry = new T.BufferGeometry()
  const xyz = new T.BufferAttribute(data.positions.slice(), 3)
  xyz.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', xyz)
  geometry.setAttribute('uv', new T.BufferAttribute(data.coords, 2))
  geometry.setAttribute('color', new T.BufferAttribute(data.colors, 3))
  geometry.computeVertexNormals()
  const day = new T.MeshLambertMaterial({ map: windows(false), vertexColors: true, side: T.DoubleSide })
  const night = new T.MeshBasicMaterial({ map: windows(true), vertexColors: true, side: T.DoubleSide })
  const mesh = new T.Mesh<T.BufferGeometry, T.Material>(geometry, day)
  mesh.castShadow = true
  mesh.receiveShadow = true
  let moved = false
  function update({ scenario: s, time, night: dark }: CityFrame) {
    mesh.material = dark ? night : day
    if (s.mode !== 'quake') {
      if (moved) {
        xyz.array.set(data.positions)
        xyz.needsUpdate = true
        moved = false
      }
      return
    }
    moved = true
    const a = (s.bearing * Math.PI) / 180,
      cos = Math.cos(a),
      sin = Math.sin(a)
    for (const b of data.blocks) {
      const d = citySway(b.east, b.north, b.height, s.bearing, s.strength, time)
      for (let i = b.start; i < b.end; i++)
        if (data.sway[i]) {
          xyz.array[i * 3] = data.positions[i * 3] + d * cos
          xyz.array[i * 3 + 2] = data.positions[i * 3 + 2] + d * sin
        }
    }
    xyz.needsUpdate = true
  }
  // Transform a hit back to its original footprint as the roof moves.
  function footprint(hit: T.Intersection) {
    const p = hit.point.clone()
    if (moved && hit.face && hit.barycoord) {
      const { a, b, c } = hit.face
      for (const [i, w] of [
        [a, hit.barycoord.x],
        [b, hit.barycoord.y],
        [c, hit.barycoord.z],
      ]) {
        p.x += w * (data.positions[3 * i] - xyz.getX(i))
        p.z += w * (data.positions[3 * i + 2] - xyz.getZ(i))
      }
    }
    return p
  }
  // Float32 vertex rounding can put an exact wall hit just outside its Float64
  // footprint. Use the triangle range to retain the specific part that was hit.
  function partAt(hit: T.Intersection) {
    const index = hit.face?.a
    if (index == null) return -1
    return data.blocks.find((block) => index >= block.start && index < block.end)?.part ?? -1
  }
  function onRoof(x: number, y: number, part: number) {
    const block = data.blocks.find((b) => b.part === part)
    if (!block) return null
    const i = block.end - 1
    return new T.Vector3(
      x + xyz.getX(i) - data.positions[i * 3],
      xyz.getY(i),
      -y + xyz.getZ(i) - data.positions[i * 3 + 2],
    )
  }
  return {
    mesh,
    update,
    footprint,
    partAt,
    onRoof,
    dispose() {
      geometry.dispose()
      day.map?.dispose()
      night.map?.dispose()
      day.dispose()
      night.dispose()
    },
  }
}
