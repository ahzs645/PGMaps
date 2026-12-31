import * as T from 'three'
import { disposeParts } from '@/lib/three/stage'
import type { XY, Outline } from '../../city/sceneData'
import type { Project } from '../model'
import { boundary, floorAt, type Context, type Building } from '../site'
import type { Selection } from '../state/project'
import type { Photo } from '../world'
import { paintPlan } from './plan'

export type Sample = (at: XY) => number
export type Pick = (hit: T.Intersection) => Selection
export const material = (colour: string, opacity = 1) =>
  new T.MeshLambertMaterial({
    color: colour,
    side: T.DoubleSide,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity > 0.75,
  })
export function cleanup(group: T.Object3D) {
  const parts: (T.Mesh | T.Line)[] = []
  const textures = new Set<T.Texture>()
  group.traverse((part) => {
    if (part instanceof T.Mesh || part instanceof T.Line) {
      parts.push(part)
      if (part instanceof T.InstancedMesh) part.dispose()
      for (const mat of Array.isArray(part.material) ? part.material : [part.material]) {
        for (const v of Object.values(mat)) if (v instanceof T.Texture) textures.add(v)
      }
    }
  })
  group.removeFromParent()
  disposeParts(parts)
  textures.forEach((t) => t.dispose())
}

export function polygon(rings: Outline) {
  const vectors = (ring: XY[]) => ring.map(([x, z]) => new T.Vector2(x, -z))
  const shape = new T.Shape(vectors(rings[0]))
  for (const hole of rings.slice(1)) shape.holes.push(new T.Path(vectors(hole)))
  return shape
}

function triangles(xyz: number[], indices?: number[], uv?: number[]) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  if (indices) g.setIndex(indices)
  if (uv) g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.computeVertexNormals()
  return g
}

/** The boundary is one polygon shared by the terrain, the side wall and the footprint cutter. */
function surface(group: T.Group, p: Project, data: Context, sample: Sample, photo?: Photo) {
  const { radius: r, style: s } = p
  const rim = boundary(r, s.footprint)
  rim.pop()
  const count = s.terrain ? Math.max(8, Math.min(120, Math.ceil(r / 8))) : 1
  if (s.footprint === 'square' && count > 1) {
    const corners = rim.splice(0)
    for (let i = 0; i < 4; i++) {
      const a = corners[i],
        b = corners[(i + 1) % 4]
      for (let j = 0; j < count * 2; j++) {
        const t = j / (count * 2)
        rim.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
      }
    }
  }
  const n = rim.length
  const xyz: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  let low = Infinity
  function add(x: number, z: number) {
    const y = sample([x, z])
    low = Math.min(low, y)
    xyz.push(x, y, z)
    uv.push(x / r / 2 + 0.5, 0.5 - z / r / 2)
  }
  add(0, 0)
  for (let j = 1; j <= count; j++) {
    rim.forEach(([x, z], i) => {
      add((x * j) / count, (z * j) / count)
      const here = 1 + (j - 1) * n + i,
        next = 1 + (j - 1) * n + ((i + 1) % n)
      if (j === 1) indices.push(0, next, here)
      else indices.push(here - n, next, here, here - n, next - n, next)
    })
  }
  const texture = new T.CanvasTexture(paintPlan(data, p, photo))
  texture.anisotropy = 4
  texture.colorSpace = T.SRGBColorSpace
  const ground = new T.Mesh(
    triangles(xyz, indices, uv),
    new T.MeshLambertMaterial({ map: texture, side: T.DoubleSide }),
  )
  ground.name = 'Ground'
  ground.userData.layer = 'ground'
  ground.receiveShadow = s.groundShadows
  group.add(ground)
  if (s.solid) {
    const bottom = low - s.thickness
    const sides: number[] = [],
      faces: number[] = []
    rim.forEach(([x, z], i) => {
      const a = i * 2,
        b = ((i + 1) % n) * 2
      sides.push(x, sample([x, z]), z, x, bottom, z)
      faces.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, 2 * n)
    })
    sides.push(0, bottom, 0)
    const wall = new T.Mesh(triangles(sides, faces), material(s.ink.base))
    wall.name = 'Cut face'
    wall.userData.layer = 'ground'
    group.add(wall)
  }
  return ground
}

export function buildingInk(p: Project, b: Building) {
  const change = p.changes[b.id]
  const use = change?.use ?? b.use
  const highlight = use !== 'regular' && p.style.show.landUse && p.style.show[use]
  return change?.colour ?? (highlight ? p.style.ink[use] : p.style.ink.building)
}

function blocks(group: T.Group, p: Project, data: Context, sample: Sample) {
  const { style: s } = p
  if (!s.show.buildings || !s.opacity) return
  const pos: number[] = [],
    rgb: number[] = [],
    ids: string[] = [],
    edges: number[] = []
  const colour = new T.Color()
  for (const b of data.buildings) {
    const change = p.changes[b.id]
    if (change?.hidden) continue
    const base = sample(b.at)
    // Unknown roof levels are drawn as a low footprint. They must never read as a measured height.
    const h = (change?.height ?? b.height ?? 0.25) * s.height
    const depth = s.terrain ? s.foundation : 0
    const block = new T.ExtrudeGeometry(polygon(b.rings), { depth: h + depth, bevelEnabled: false })
    block.rotateX(-Math.PI / 2).translate(0, base - depth, 0)
    colour.set(buildingInk(p, b))
    const attribute = block.getAttribute('position')
    for (let i = 0; i < attribute.count; i++) {
      pos.push(attribute.getX(i), attribute.getY(i), attribute.getZ(i))
      rgb.push(colour.r, colour.g, colour.b)
      if (i % 3 === 0) ids.push(b.id)
    }
    if (s.edges)
      for (const ring of b.rings) {
        ring.forEach(([x, z], i) => {
          const [nx, nz] = ring[(i + 1) % ring.length]
          edges.push(x, base + h, z, nx, base + h, nz, x, base + h, z, x, base - depth, z)
        })
      }
    block.dispose()
  }
  if (!pos.length) return
  const g = triangles(pos)
  g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  const mat = material('#ffffff', s.opacity)
  mat.vertexColors = true
  mat.polygonOffset = true
  mat.polygonOffsetFactor = 1
  mat.polygonOffsetUnits = 1
  const blocks = new T.Mesh(g, mat)
  blocks.castShadow = true
  blocks.receiveShadow = s.faceShadows
  blocks.name = 'Buildings'
  blocks.userData.layer = 'buildings'
  blocks.userData.pick = ({ faceIndex }: T.Intersection) => ({ kind: 'building', id: ids[faceIndex ?? 0] })
  group.add(blocks)
  if (edges.length) {
    const lines = new T.BufferGeometry()
    lines.setAttribute('position', new T.Float32BufferAttribute(edges, 3))
    const outline = new T.LineSegments(
      lines,
      new T.LineBasicMaterial({ color: s.ink.edge, transparent: true, opacity: 0.68 * s.opacity, depthWrite: false }),
    )
    outline.name = 'Building edges'
    outline.userData.layer = 'buildings'
    outline.renderOrder = 1
    group.add(outline)
  }
}

export function treePopulation(data: Context, p: Project) {
  const hidden = new Set(p.hideTrees)
  return data.trees.filter(
    (t) => !hidden.has(t.id) && (Number(t.id.split('-').at(-1)) * 0.61803398875) % 1 < p.style.density,
  )
}
function vegetation(group: T.Group, p: Project, data: Context, sample: Sample) {
  const { style: s } = p
  if (!s.show.trees || !s.treeOpacity) return
  const trees = treePopulation(data, p)
  if (!trees.length) return
  const crowns = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), material('#ffffff', s.treeOpacity), trees.length)
  const trunks = new T.InstancedMesh(
    new T.CylinderGeometry(0.15, 0.24, 1, 6),
    material(s.ink.contour, s.treeOpacity),
    trees.length,
  )
  const m = new T.Matrix4(),
    colour = new T.Color()
  trees.forEach((tree, i) => {
    const [x, z] = tree.at
    const h = Math.max(1, tree.height ?? 7) * s.treeHeight
    const y = sample(tree.at)
    const w = Math.min(6 * s.treeHeight, h * 0.36)
    m.makeScale(w, h * 0.4, w).setPosition(x, y + h * 0.6, z)
    crowns.setMatrixAt(i, m)
    colour.set(s.ink.tree).multiplyScalar(0.85 + (i % 7) * 0.05)
    crowns.setColorAt(i, colour)
    m.makeScale(s.treeHeight, h * 0.55, s.treeHeight).setPosition(x, y + h * 0.275, z)
    trunks.setMatrixAt(i, m)
  })
  crowns.name = 'Tree crowns'
  trunks.name = 'Trunks'
  for (const mesh of [crowns, trunks]) {
    mesh.castShadow = true
    mesh.receiveShadow = s.faceShadows
    mesh.userData.layer = 'trees'
    mesh.userData.pick = ({ instanceId }: T.Intersection) => ({ kind: 'tree', id: trees[instanceId ?? 0].id })
    group.add(mesh)
  }
}

export function siteMesh(p: Project, data: Context, photo?: Photo) {
  const group = new T.Group()
  const { sample, origin } = floorAt(data, p.style)
  const ground = surface(group, p, data, sample, photo)
  blocks(group, p, data, sample)
  vegetation(group, p, data, sample)
  group.name = 'Site'
  return { group, ground, sample, origin }
}
