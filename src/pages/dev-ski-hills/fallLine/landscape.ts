import type { Hill } from '@hart-ski-hill'
import {
  CanvasTexture,
  Color,
  ConeGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
} from 'three'
import { WINTER } from '../winterStyle'
import type { Point } from './analysis'

export interface Extent {
  x: number
  z: number
  size: number
}

export function extentOf({ terrain, land }: Hill): Extent {
  const size = Math.max(terrain.localWidth, terrain.localHeight) * (land.around ? 1.6 : 1)
  return { x: (terrain.localWidth - size) / 2, z: (terrain.localHeight - size) / 2, size }
}

/**
 * Snow and canopy for the whole model or a close view, also used without WebGL.
 * Reuse the measured cover and crown positions. No satellite image, basemap or tile requests.
 */
export function relief(hill: Hill, extent: Extent, close = false) {
  const { x, z, size } = extent
  const n = close || size < 1600 ? 1024 : 576
  const cell = size / n
  const heights = new Float32Array(n * n)
  const cover = new Float32Array(n * n)
  const shade = new Float32Array(n * n)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(n, n)
  const { land, terrain } = hill
  const inner = x >= 0 && z >= 0 && x + size <= terrain.localWidth && z + size <= terrain.localHeight
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const index = i + j * n
      const east = x + (i + 0.5) * cell,
        south = z + (j + 0.5) * cell
      heights[index] = inner ? terrain.elevationAt(east, south) : land.elevationAt(east, south)
      cover[index] = (land.around?.coverAt(east, south) ?? 0) * (cell < 4 ? 0.44 : 0.74)
    }
  }

  // Dappled shade on the snow, with the same north-west light as the geometry.
  for (const tree of hill.trees) {
    const col = (tree.x - x) / cell,
      row = (tree.z - z) / cell
    if (col < 0 || row < 0 || col >= n || row >= n) continue
    const r = Math.min(13, Math.max(0.75, (tree.crownM * 1.28) / cell))
    const length = Math.min(38, (tree.heightM / cell) * 0.54)
    for (let j = Math.max(0, Math.floor(row - r)); j <= Math.min(n - 1, row + r); j++) {
      for (let i = Math.max(0, Math.floor(col - r)); i <= Math.min(n - 1, col + r); i++) {
        const k = j * n + i
        const d = ((i + 0.5 - col) ** 2 + (j + 0.5 - row) ** 2) / (r * r)
        cover[k] = Math.max(cover[k], 1.12 - d * 0.65 + ((i - col + (j - row)) * 0.17) / r)
      }
    }
    for (let k = 0; k < length; k++) {
      const i = Math.floor(col + k),
        j = Math.floor(row + k * 0.7)
      const taper = (1 - k / length) * r * 0.85
      for (let u = Math.max(0, Math.ceil(j - taper)); u <= Math.min(n - 1, j + taper) && i < n; u++)
        shade[i + n * u] = Math.max(shade[i + n * u], 1 - (k * 0.6) / length)
    }
  }

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i
      const dx = (heights[k + Number(i < n - 1)] - heights[k - Number(i > 0)]) / (2 * cell)
      const dz = (heights[k + (j < n - 1 ? n : 0)] - heights[k - (j > 0 ? n : 0)]) / (2 * cell)
      const light = (0.71 * dx + 0.48 * dz + 0.8) / Math.sqrt(1 + dx * dx + dz * dz)
      const noise = ((Math.imul(k ^ (k >>> 11), 1597334677) >>> 24) - 128) / 128
      const grain = noise * (5 + 18 * cover[k])
      const trees = Math.min(1, cover[k])
      const contour = Math.abs(heights[k] - 20 * Math.round(heights[k] / 20)) / cell
      const dark = (0.7 - light) * 89 + shade[k] * 44 + Math.max(0, 1 - contour * 6) * 23 + grain
      const fade = Math.min(1, Math.min(i, j, n - 1 - i, n - 1 - j) / (n * 0.1))
      const edge = close ? 1 : fade
      const ink = dark * (1 - trees * 0.18)
      image.data[k * 4] = 222 + edge * (21 - ink - trees * 153)
      image.data[k * 4 + 1] = 232 + edge * (16 - ink * 0.83 - trees * 119)
      image.data[k * 4 + 2] = 241 + edge * (11 - ink * 0.55 - trees * 127)
      image.data[k * 4 + 3] = close ? 255 * fade : 255
    }
  }
  ctx.putImageData(image, 0, 0)
  ctx.setTransform(1 / cell, 0, 0, 1 / cell, -x / cell, -z / cell)
  const path = (line: Point[]) => {
    ctx.beginPath()
    for (const p of line) ctx.lineTo(p.x, p.z)
  }
  ctx.strokeStyle = WINTER.road
  ctx.lineWidth = 4
  for (const road of hill.roads) {
    path(road.local)
    ctx.stroke()
  }
  ctx.fillStyle = WINTER.building
  ctx.strokeStyle = WINTER.buildingEdge
  ctx.lineWidth = 1.5
  for (const b of hill.buildings) {
    path(b.local)
    ctx.fill()
    ctx.stroke()
  }
  return { canvas, extent }
}

export type Relief = ReturnType<typeof relief>

function groundMesh(hill: Hill, patch: Relief, close: boolean) {
  const { size, x, z } = patch.extent
  const texture = new CanvasTexture(patch.canvas)
  texture.colorSpace = SRGBColorSpace
  const material = new MeshBasicMaterial({ map: texture, transparent: close, depthTest: !close })
  const surface = (limit: number) => {
    const n = Math.min(limit, Math.ceil(size / hill.terrain.pixelSize))
    const plane = new PlaneGeometry(size, size, n, n)
    plane.rotateX(-Math.PI / 2)
    plane.translate(x + size / 2, 0, z + size / 2)
    const pos = plane.attributes.position
    for (let i = 0; i < pos.count; i++) pos.setY(i, hill.land.elevationAt(pos.getX(i), pos.getZ(i)))
    return plane
  }
  const full = surface(close ? 200 : 144)
  const draft = surface(close ? 56 : 36)
  const mesh = new Mesh(full, material)
  return {
    mesh,
    simplify(needed: boolean) {
      mesh.geometry = needed ? draft : full
    },
    dispose() {
      texture.dispose()
      material.dispose()
      full.dispose()
      draft.dispose()
    },
  }
}

/** One coarse surface plus at most one finer patch. Neither follows individual animation frames. */
export function landscape(hill: Hill, base: Relief) {
  const scene = new Scene()
  scene.background = new Color('#dee8f1')
  const ground = groundMesh(hill, base, false)
  const sun = new DirectionalLight(0xfff9ee, 2.3)
  sun.position.set(-0.71, 0.8, -0.48)
  scene.add(ground.mesh, sun, new HemisphereLight(0xf8fbff, 0xa0b7ca, 1.7))
  let patch: ReturnType<typeof groundMesh> | undefined
  let extent = base.extent
  const geometry = new ConeGeometry(1, 1, 6, 1, true)
  const foliage = new MeshLambertMaterial({ flatShading: true, transparent: true })
  const trees = new Group()
  trees.renderOrder = 2
  trees.visible = false
  scene.add(trees)
  const stands: InstancedMesh[] = []
  function clearTrees() {
    for (const stand of stands) stand.dispose()
    stands.length = 0
    trees.clear()
  }

  function plant() {
    if (!trees.visible || stands.length) return
    const { x, z, size } = extent
    const local = hill.trees.filter((t) => t.x >= x && t.z >= z && t.x < x + size && t.z < z + size)
    const stride = Math.max(1, Math.ceil(local.length / 12000))
    const n = 6
    const bins = Array.from({ length: n * n }, (): typeof local => [])
    for (let i = 0; i < local.length; i += stride) {
      const t = local[i]
      const col = Math.floor(((t.x - x) * n) / size)
      const row = Math.floor(((t.z - z) * n) / size)
      bins[row * n + col].push(t)
    }
    const matrix = new Matrix4()
    const colour = new Color()
    for (const bin of bins) {
      if (!bin.length) continue
      const stand = new InstancedMesh(geometry, foliage, bin.length)
      // Scatter a representative subset through the front of each instance buffer.
      let front = 0,
        back = bin.length - 1
      for (const [i, t] of bin.entries()) {
        const index = i % 8 === 0 ? front++ : back--
        const h = t.heightM
        matrix.makeScale(t.crownM * 1.25, h, t.crownM * 1.25)
        matrix.setPosition(t.x, hill.land.elevationAt(t.x, t.z) + h * 0.43, t.z)
        stand.setMatrixAt(index, matrix)
        stand.setColorAt(index, colour.set('#517367').multiplyScalar(0.7 + 6 / (6 + h)))
      }
      stands.push(stand)
      trees.add(stand)
    }
  }

  function showTrees(show: boolean) {
    trees.visible = show
    plant()
  }
  return {
    scene,
    showTrees,
    simplify(needed: boolean) {
      ground.simplify(needed)
      patch?.simplify(needed)
      for (const stand of stands) {
        const count = stand.instanceMatrix.count
        stand.count = needed ? Math.ceil(count / 8) : count
      }
    },
    focus(next: Relief | null) {
      if (patch) {
        scene.remove(patch.mesh)
        patch.dispose()
      }
      patch = next ? groundMesh(hill, next, true) : undefined
      if (patch) scene.add(patch.mesh)
      extent = next?.extent ?? base.extent
      clearTrees()
      plant()
    },
    dispose() {
      clearTrees()
      geometry.dispose()
      foliage.dispose()
      patch?.dispose()
      ground.dispose()
    },
  }
}
