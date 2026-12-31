import * as T from 'three'
import { towerSolid } from '@pgmaps/geo-toolkit/calculations/solid-models'
import { solidGeometry } from '@/lib/three/solidGeometry'
import { droneModel, excavatorModel, haulTruckModel, pickupModel } from '../../vehicles'
import { dimensions, turbineMesh } from '../../resources/generation/turbine'
import type { XY } from '../../city/sceneData'
import type { Item, Project } from '../model'
import { isSymbol } from '../items'
import { degrees } from '../sun'
import { material, polygon, type Sample } from './siteMesh'
import { resolved } from '../materials'
import { itemTexture, instance, mapUV, type Media } from './media'

function turbine(item: Item) {
  const mesh = turbineMesh(
    dimensions({ hub: item.h - item.w / 2, rotor: item.w }) ?? dimensions({ hub: 90, rotor: 108 })!,
  )
  const vertices: number[] = []
  const add = (a: XY | number[], b: number[], c: number[], d: number[]) =>
    vertices.push(...a, ...b, ...c, ...a, ...c, ...d)
  for (const [a, b, c, d] of mesh.body) add(a, b, c, d)
  for (let i = 0; i < 3; i++) {
    const angle = (i * 2 * Math.PI) / 3,
      s = Math.sin(angle),
      c = Math.cos(angle)
    const rotate = ([x, y, z]: number[]) => [x * c - y * s, x * s + y * c + mesh.hub, z + 5]
    for (const [a, b, c, d] of mesh.blade) add(rotate(a), rotate(b), rotate(c), rotate(d))
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  geo.computeVertexNormals()
  return geo
}
const arrow: XY[] = [
  [-0.13, 0.5],
  [0.13, 0.5],
  [0.13, -0.15],
  [0.5, -0.15],
  [0, -0.5],
  [-0.5, -0.15],
  [-0.13, -0.15],
]
const bolt: XY[] = [
  [0, -0.5],
  [0.5, -0.5],
  [0.15, -0.1],
  [0.5, -0.1],
  [-0.28, 0.5],
  [-0.06, 0.05],
  [-0.5, 0.05],
]
const compass: XY[] = [
  [0, -0.5],
  [0.45, 0.5],
  [0, 0.23],
  [-0.45, 0.5],
]
const extrude = (points: XY[]) =>
  new T.ExtrudeGeometry(polygon([points]), { depth: 1, bevelEnabled: false }).rotateX(-Math.PI / 2)

function forms(item: Item): T.BufferGeometry[] {
  switch (item.kind) {
    case 'box':
      return [new T.BoxGeometry()]
    case 'cylinder':
      return [new T.CylinderGeometry(0.5, 0.5, 1, 32)]
    case 'cone':
      return [new T.ConeGeometry(0.5, 1, 32)]
    case 'pyramid':
      return [new T.ConeGeometry(0.5, 1, 4).rotateY(Math.PI / 4)]
    case 'sphere':
    case 'sun':
      return [new T.SphereGeometry(0.5, 28, 16)]
    case 'circle':
      return [new T.TorusGeometry(0.48, 0.02, 8, 80).rotateX(Math.PI / 2)]
    case 'pin':
      return [
        new T.SphereGeometry(0.4, 24, 12).translate(0, 1.13, 0),
        new T.ConeGeometry(0.35, 1, 24).rotateX(Math.PI).translate(0, 0.5, 0),
      ]
    case 'tree':
      return [
        new T.IcosahedronGeometry(0.42, 1).translate(0, 0.76, 0),
        new T.CylinderGeometry(0.04, 0.06, 0.6, 8).translate(0, 0.3, 0),
      ]
    case 'arrow':
      return [extrude(arrow)]
    case 'wind':
      return [-1, 0, 1].map((i) =>
        extrude(arrow)
          .scale(0.34, 1, i ? 0.78 : 1)
          .translate(0.4 * i, 0, 0),
      )
    case 'storm':
      return [extrude(bolt)]
    case 'compass':
      return [extrude(compass)]
    case 'image':
      return [new T.PlaneGeometry().rotateX(-Math.PI / 2)]
    case 'tower':
      return [
        solidGeometry(
          towerSolid({
            design: 'delta',
            height: 32,
            attachments: [
              [-12, 26],
              [0, 26],
              [12, 26],
            ],
          }),
        ),
      ]
    case 'turbine':
      return [turbine(item)]
    case 'pickup':
      return [solidGeometry(pickupModel())]
    case 'drone':
      return [solidGeometry(droneModel())]
    case 'excavator':
      return [solidGeometry(excavatorModel())]
    case 'truck':
      return Object.values(haulTruckModel()).map(solidGeometry)
    default:
      return []
  }
}

function illustration(item: Item, group: T.Group, colour: string, media: Media, p: Project) {
  const { points, kind, opacity } = item
  if (points) {
    const path = kind === 'area' ? [...points, points[0]] : points
    const geometry = new T.BufferGeometry().setFromPoints(path.map(([x, z]) => new T.Vector3(x, 0, z)))
    const style = { color: colour, opacity: Math.min(1, opacity * 1.4), transparent: opacity < 1 }
    const stroke = item.dash
      ? new T.LineDashedMaterial({ ...style, dashSize: item.dash, gapSize: item.gap })
      : new T.LineBasicMaterial(style)
    const line = new T.Line(geometry, stroke)
    line.computeLineDistances()
    group.add(line)
    if (kind === 'area' && item.fill) group.add(new T.Mesh(extrude(points), material(colour, opacity)))
  } else if (kind === 'model' && item.asset) {
    const model = media.get(item.asset)?.model
    if (model) group.add(instance(model, item, p, media))
  } else
    for (const geometry of forms(item)) {
      const mat = material(colour, opacity)
      mat.vertexColors = !!geometry.getAttribute('color')
      group.add(new T.Mesh(geometry, mat))
    }
  const map = kind === 'model' ? undefined : itemTexture(media, item)
  group.traverse((obj) => {
    if (!(obj instanceof T.Mesh)) return
    if (map) mapUV(obj.geometry, item.uv)
    obj.castShadow = item.cast
    obj.receiveShadow = item.receive && p.style.faceShadows
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (map) {
        mat.map = map
        mat.transparent = true
        mat.alphaTest = 0.03
      }
      mat.side = item.front ? T.FrontSide : T.DoubleSide
      mat.polygonOffset = true
      mat.polygonOffsetFactor = 1
      mat.polygonOffsetUnits = 1
    }
  })
}

const unitScale = (value: number, source: number) => (source > 0.000001 ? value / source : 1)
const transformKeys = new Set<keyof Item>(['x', 'z', 'y', 'angle', 'name', 'note', 'locked', 'speed'])
/** Moving an imported model never rebuilds its geometry, textures or masks. */
export function reposition(root: T.Group, source: Item, p: Project, sample: Sample) {
  const old: Item = root.userData.source
  if ((Object.keys({ ...old, ...source }) as (keyof Item)[]).some((k) => !transformKeys.has(k) && old[k] !== source[k]))
    return false
  const item = resolved(p, source)
  root.name = item.name
  root.userData.source = source
  root.userData.item = item
  root.position.set(item.x, sample([item.x, item.z]) + item.y, item.z)
  root.rotation.y = -item.angle * degrees
  return true
}
export function objectMesh(source: Item, p: Project, sample: Sample, media: Media) {
  const item = resolved(p, source)
  const root = new T.Group(),
    group = new T.Group()
  const k = isSymbol(item.kind) && !item.points ? p.style.scale : 1
  root.name = item.name
  root.userData.layer = isSymbol(item.kind) ? 'symbols' : 'objects'
  root.userData.pick = () => ({ kind: 'items', ids: [item.id] })
  root.userData.source = source
  root.userData.item = item
  root.position.set(item.x, sample([item.x, item.z]) + item.y, item.z)
  root.rotation.y = -item.angle * degrees
  root.scale.setScalar(k)
  root.add(group)
  if (item.kind === 'text') return root
  illustration(item, group, item.colour, media, p)
  const box = new T.Box3().setFromObject(group)
  const size = box.getSize(new T.Vector3()),
    centre = box.getCenter(new T.Vector3())
  if (box.isEmpty()) return root
  // A three-blade silhouette is narrower than its swept circle. Preserve the rotor diameter.
  if (item.kind === 'turbine') size.x = item.h > item.w ? item.w : 108
  group.scale.set(unitScale(item.w, size.x), unitScale(item.h, size.y), unitScale(item.d, size.z))
  group.position.set(-centre.x, -box.min.y, -centre.z).multiply(group.scale)
  if (item.edge) {
    const outlines: [T.Mesh, T.LineSegments][] = []
    group.traverse((obj) => {
      if (!(obj instanceof T.Mesh) || !obj.visible || obj.geometry.getAttribute('position').count > 100000) return
      const stroke = new T.LineBasicMaterial({
        color: p.style.ink.edge,
        transparent: true,
        opacity: item.opacity * 0.8,
      })
      outlines.push([obj, new T.LineSegments(new T.EdgesGeometry(obj.geometry, 24), stroke)])
    })
    for (const [part, edges] of outlines) part.add(edges)
  }
  return root
}

/** Restore each property when motion is paused so stills and physical models have a stable end frame. */
export function animateObject(root: T.Group, p: Project, elapsed: number, animate: boolean) {
  const item: Item = root.userData.item
  if (item.motion === 'still') return
  const t = animate ? ((elapsed * item.speed) / 4200) % 1 : 1
  const k = isSymbol(item.kind) && !item.points ? p.style.scale : 1
  const f = Math.max(0.0001, Math.min(t * 1.22, 1))
  if (item.motion === 'spin') root.rotation.y = -item.angle * degrees - 2 * Math.PI * t
  if (item.motion === 'expand') root.scale.setScalar(k * f)
  if (item.motion === 'wipe') {
    const previous: T.Plane | undefined = root.userData.wipe
    if (!animate && !previous) return
    const plane = previous ?? new T.Plane()
    if (animate) {
      root.updateWorldMatrix(true, false)
      plane.setComponents(0, 0, -1, item.d * (f - 0.5)).applyMatrix4(root.matrixWorld)
    }
    if (!previous || !animate)
      root.traverse((obj) => {
        if (!(obj instanceof T.Mesh || obj instanceof T.Line)) return
        for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
          mat.clippingPlanes = animate ? [plane] : null
          mat.clipShadows = animate
        }
      })
    root.userData.wipe = animate ? plane : undefined
  }
  if (item.motion === 'draw')
    root.traverse((obj) => {
      if (obj instanceof T.Mesh || obj instanceof T.Line) {
        const g = obj.geometry
        const stride = obj instanceof T.Mesh ? 3 : 1
        const n = g.index?.count ?? g.getAttribute('position').count
        g.setDrawRange(0, Math.floor((n * f) / stride) * stride)
      }
    })
}
