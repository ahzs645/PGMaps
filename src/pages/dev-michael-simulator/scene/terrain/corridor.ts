import * as T from 'three'
import { seededRandom } from '@/lib/seededRandom'
import { playaEdge, woodland } from '../../core/habitat'
import { boulevard, center, forecourts, ground, isPaved, roadWidth, roughness } from '../../core/trail'
import { clamp, mix } from '../../core/route'
import type { Landscape } from '../../core/trip'
import type { Contacts, Stage } from '../land'
import { Shapes } from '../shapes'
import { field } from './field'
import { groundShadows } from './shadows'
import { groundMaterial } from './surface'

function colours(land: Landscape) {
  if (land === 'salt') return [0xb0987c, 0xd5bda0, 0x988774]
  if (land === 'mud') return [0x85664e, 0x9b7960, 0x684c3f]
  if (land === 'summit') return [0x897760, 0x9b8271, 0x605348]
  if (land === 'pass' || land === 'creek') return [0x977a5c, 0xbb9f88, 0x816353]
  if (land === 'dune') return [0xc79c72, 0xd7af86, 0xb38968]
  if (land === 'scrub' || land === 'storm' || land === 'crystal') return [0xa58b75, 0xbda68f, 0x886c58]
  return [0xab855f, 0xcdb18f, 0x9c795d]
}

export { forecourts } from '../../core/trail'

// Beyond the edge of the playa Ed hits loose sand. The surface changes
// under both machines between the two stops, before the tow into Beatty.
const saltEnd = (s: number) => clamp((s - playaEdge + 18) / 30)

// Reuse the row index for an exact height on the triangle under a plant or tyre.
// Farther out the mesh covers several metres between samples. Calling the
// analytic wheel model there would leave shrubs suspended over the bank.
function sampler(geometry: T.BufferGeometry, rows: number[], step: number, land: Landscape) {
  const p = geometry.attributes.position.array
  const indices = geometry.index!.array
  return (x: number, s: number) => {
    let lo = 0,
      hi = rows.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (rows[mid] <= s) lo = mid
      else hi = mid
    }
    for (let i = lo * step; i < hi * step; i += 3) {
      const a = 3 * indices[i],
        b = 3 * indices[i + 1],
        c = 3 * indices[i + 2]
      const ax = p[a],
        az = p[a + 2]
      const bx = p[b] - ax,
        bz = p[b + 2] - az,
        cx = p[c] - ax,
        cz = p[c + 2] - az
      const divisor = bx * cz - bz * cx
      const u = ((x - ax) * cz + (s + az) * cx) / divisor
      if (u < -1e-6 || u > 1.000001) continue
      const v = (-bx * (s + az) - bz * (x - ax)) / divisor
      if (v >= -1e-6 && u + v <= 1.000001) return p[a + 1] * (1 - u - v) + p[b + 1] * u + p[c + 1] * v
    }
    return ground(land, x, s)
  }
}

export function corridor<Cover>(
  root: T.Group,
  stage: Stage,
  contacts: Contacts,
  mineral: T.DataTexture,
  place?: (height: (x: number, s: number) => number) => Cover,
) {
  const { size, land } = stage
  const rand = seededRandom(381 + stage.chapter)
  const g = new Shapes()
  const [soil, road, track] = colours(land).map((c) => new T.Color(c))
  const salt = new T.Color(0xe7e1d6)
  const seam = new T.Color(0x988b80)
  const vergeGrass = new T.Color(0x726c46)
  const duff = new T.Color(0x807969)
  const asphalt = new T.Color(land === 'vegas' ? 0x555458 : 0x888581)
  const paving = new T.Color(0xcac2b5)
  const green = new T.Color(0x60783e)
  const snow = new T.Color(0xe2e5ec)
  const tint = new T.Color()
  const half = roadWidth(land)
  const alpine = land === 'summit' || land === 'creek'
  const meadow = land === 'creek' || land === 'pass' || land === 'river'
  const wet = land === 'mud' || land === 'storm'
  const rock =
    land === 'dune'
      ? 0.23
      : land === 'mud'
        ? 0.42
        : land === 'pass' || land === 'storm' || land === 'scrub'
          ? 0.94
          : 0.68
  const pavement = forecourts(stage)
  const features: number[] = []

  function point(offset: number, cx: number, s: number) {
    const a = Math.abs(offset)
    const city = land === 'vegas' && isPaved(land, s)
    const jitter = a >= 14 || (land === 'vegas' && a < 6) ? 0 : (rand() - 0.5) * Math.min(a * 0.053, 0.71)
    const d = offset + jitter,
      x = cx + d
    const y = ground(land, x, s)
    const patch = field(x * 0.38, s * 0.27)
    const broad = field(x * 0.075, s * 0.095)
    const chip = rand() - 0.5
    const verge = clamp((a - half + 1 + patch * 0.39 + broad * 0.39) / 1.4)
    const groove = Math.exp(-(((Math.abs(d) - 0.68 + patch * 0.041) * 4.5) ** 2))
    const urban = city ? clamp((s - boulevard + 6) / 9) : 0
    const pave = pavement(s, d)
    const crust = land === 'salt' ? (1 - saltEnd(s + 5 * broad)) * (1 - pave) : 0
    const stone = land === 'salt' ? clamp((s - playaEdge - 65) / 45) : rock
    let cover = 0
    tint
      .copy(road)
      .lerp(track, groove * (0.7 + 0.13 * patch))
      .lerp(soil, verge)
    if (meadow) tint.lerp(vergeGrass, verge * clamp(0.16 + 0.34 * broad + 0.16 * patch))
    const woods = woodland(land, s)
    if (woods) tint.lerp(duff, woods * verge * clamp(0.72 + 0.31 * broad + 0.17 * patch))
    if (alpine) {
      const drift = land === 'summit' ? clamp((s - 143) / 113) * clamp((size + 53 - s) / 87) : clamp((164 - s) / 143)
      cover = clamp(drift * (1.16 - 0.53 * groove - 0.12 * verge + patch * 0.53 + broad * 0.29 + chip * 0.34))
      tint.lerp(snow, cover)
    }
    if (crust) tint.lerp(salt, crust).lerp(seam, crust * groove * (0.23 + 0.11 * patch))
    if (pave) tint.lerp(asphalt, pave)
    const lawn = urban * (1 - pave) * clamp((20 + 3 * broad - a) / 8)
    if (lawn) tint.lerp(a < half + 1.41 ? paving : green, lawn)
    const variation = 0.095 * patch + 0.14 * broad + chip * mix(0.115, 0.28, verge)
    tint.multiplyScalar(1 + variation * (1 - 0.73 * crust - 0.66 * pave - 0.52 * lawn - 0.42 * cover))
    g.point(x, y, -s, tint)
    const gravel = stone * (1 - cover * 0.81) * (1 - 0.74 * pave - 0.48 * lawn)
    features.push(d, pave - lawn, crust, wet ? -gravel : gravel)
  }

  // Keep the same cross-section as the wheel physics. On each bank join
  // four fine rows to one wide row, sharing the actual boundary vertices.
  // The index ranges stay contiguous for detailWindow's moving draw.
  const inner =
    land === 'vegas'
      ? [0, 0.36, 0.56, 0.69, 0.88, 1.18, 1.69, 2.19, 2.65, 3.11, 3.46, 3.56, 3.63, 3.84, 4.92, 5.04, 6.3, 8.3, 11, 14]
      : [0, 0.34, 0.52, 0.68, 0.85, 1.16, 1.68, 2.28, 2.78, 3.19, 3.79, 4.5, 5.36, 6.47, 7.92, 9.66, 11.6, 14]
  const across = [
    ...inner
      .slice(1)
      .reverse()
      .map((d) => -d),
    ...inner,
  ]
  const outside = [17, 20, 24, 29, 36, 45, 57, 72, 95, 128, 181, 265, 420, 760]
  const rows: number[] = []
  const near = roughness(land) > 0.68 ? 0.58 : 0.7
  const division = 4
  let step = 0
  let previous = -1
  const banks = [-1, -1]
  const edges: number[] = []
  for (let s = -780; ; ) {
    // Beyond the drive the spacing opens out. Continue straight so a
    // coarse bank never folds back across a bend between two stations.
    const cx = center(land, clamp(s, -40, size + 40))
    const start = g.p.length / 3
    for (const d of across) point(d, cx, s)
    if (previous >= 0)
      for (let k = 1; k < across.length; k++) g.quad(previous + k - 1, previous + k, start + k, start + k - 1)
    previous = start
    edges.push(start)
    if (rows.length === 0 || edges.length > division) {
      rows.push(s)
      for (const side of [-1, 1]) {
        const bank = side < 0 ? 0 : 1
        const end = side < 0 ? 0 : across.length - 1
        const current = g.p.length / 3
        for (const d of outside) point(side * d, cx, s)
        const before = banks[bank]
        if (before >= 0) {
          const triangle = (a: number, b: number, c: number) => (side < 0 ? g.face(b, a, c) : g.face(a, b, c))
          for (let j = 1; j < edges.length; j++) triangle(edges[j - 1] + end, before, edges[j] + end)
          triangle(before, current, start + end)
          for (let j = 1; j < outside.length; j++) {
            triangle(before + j - 1, before + j, current + j - 1)
            triangle(before + j, current + j, current + j - 1)
          }
        }
        banks[bank] = current
      }
      if (rows.length === 2) step = g.i.length
      edges.length = 1
      edges[0] = start
      if (s > size + 765) break
    }
    const distance = Math.max(-s, s - size, 0)
    s += distance <= 45 ? near : distance <= 120 ? 2 : distance <= 240 ? 5 : distance <= 420 ? 11 : 23
  }
  const geometry = g.geometry()
  geometry.setAttribute('terrain', new T.Float32BufferAttribute(features, 4))
  const height = sampler(geometry, rows, step, land)
  const cover = place?.(height)
  const shadows = groundShadows(root, size, geometry)
  const mesh = new T.Mesh(geometry, groundMaterial(contacts, mineral, shadows))
  mesh.name = 'Dirt and tyre tracks'
  mesh.userData = { rows, step, shadows, mineral, height }
  mesh.renderOrder = -5
  mesh.receiveShadow = true
  root.add(mesh)
  geometry.addEventListener('dispose', () => {
    shadows.map.dispose()
    mineral.dispose()
  })
  return cover
}
