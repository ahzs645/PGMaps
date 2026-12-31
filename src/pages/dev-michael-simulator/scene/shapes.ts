/**
 * Bake many little solids into a single indexed draw per rigid part. Plain
 * vertex colours, positions and normals also go directly to the ski renderer.
 */
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export type Point = [number, number, number]
export type Paint = string | number | T.Color
export const tau = Math.PI * 2
export const halfPi = Math.PI / 2

const box = new T.BoxGeometry()
const ball = new T.SphereGeometry(1, 12, 8)
const facets = new T.IcosahedronGeometry(1, 0)
const cylinder = new T.CylinderGeometry(1, 1, 1, 9)
const taper = new T.CylinderGeometry(0.56, 1, 1, 7)
const simple = new T.CylinderGeometry(0.32, 1, 1, 5)
const coin = new T.CylinderGeometry(1, 1, 1, 20)
const work = new T.Vector3()
const direction = new T.Vector3()
const rot = new T.Quaternion()
const unitY = new T.Vector3(0, 1, 0)
const mat = new T.Matrix4()
const normalMat = new T.Matrix3()
const color = new T.Color()
const orient = new T.Euler()
const straight: Point = [0, 0, 0]

export class Shapes {
  p: number[] = []
  n: number[] = []
  c: number[] = []
  i: number[] = []
  point(x: number, y: number, z: number, tint: Paint) {
    this.p.push(x, y, z)
    color.set(tint)
    this.c.push(color.r, color.g, color.b)
    return this.p.length / 3 - 1
  }
  face(a: number, b: number, c: number) {
    this.i.push(a, b, c)
  }
  quad(a: number, b: number, c: number, d: number) {
    this.i.push(a, b, d, b, c, d)
  }

  solid(geometry: T.BufferGeometry, tint: Paint, at: Point, scale: Point, angle: Point | T.Quaternion = straight) {
    const q = angle instanceof T.Quaternion ? angle : rot.setFromEuler(orient.set(...angle))
    mat.compose(work.set(...at), q, direction.set(...scale))
    normalMat.getNormalMatrix(mat)
    const { position, normal, color: paints } = geometry.attributes
    const first = this.p.length / 3
    color.set(tint)
    for (let i = 0; i < position.count; i++) {
      work.fromBufferAttribute(position, i).applyMatrix4(mat)
      this.p.push(work.x, work.y, work.z)
      work.fromBufferAttribute(normal, i).applyMatrix3(normalMat).normalize()
      this.n.push(work.x, work.y, work.z)
      const shade = 0.88 + 0.12 * (work.y * 0.5 + 0.5)
      if (paints) this.c.push(paints.getX(i) * color.r, paints.getY(i) * color.g, paints.getZ(i) * color.b)
      else this.c.push(color.r * shade, color.g * shade, color.b * shade)
    }
    const indices = geometry.index
    if (indices) for (let j = 0; j < indices.count; j++) this.i.push(first + indices.getX(j))
    else for (let j = 0; j < position.count; j++) this.i.push(first + j)
  }
  block(tint: Paint, at: Point, scale: Point, angle: Point = straight) {
    this.solid(box, tint, at, scale, angle)
  }
  soft(tint: Paint, at: Point, size: Point, radius: number, angle: Point = straight) {
    const body = new RoundedBoxGeometry(...size, radius > 0.086 ? 2 : 1, radius)
    this.solid(body, tint, at, [1, 1, 1], angle)
    body.dispose()
  }
  oval(tint: Paint, at: Point, radii: Point, angle: Point = straight) {
    this.solid(ball, tint, at, radii, angle)
  }
  stone(tint: Paint, at: Point, radii: Point, angle: Point = straight) {
    this.solid(facets, tint, at, radii, angle)
  }
  disc(tint: Paint, at: Point, r: number, h: number, angle: Point = straight) {
    this.solid(coin, tint, at, [r, h, r], angle)
  }
  rod(tint: Paint, a: Point, b: Point, width: number, style: 'tube' | 'taper' | 'twig' = 'tube') {
    direction.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    const len = direction.length()
    if (len < 0.00001) return
    rot.setFromUnitVectors(unitY, direction.normalize())
    this.solid(
      style === 'taper' ? taper : style === 'twig' ? simple : cylinder,
      tint,
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      [width, len, width],
      rot,
    )
  }
  ring(tint: Paint, at: Point, r: number, tube: number, angle: Point = straight, scale: Point = [1, 1, 1]) {
    const geometry = new T.TorusGeometry(r, tube, tube >= 0.02 ? 7 : 5, r >= 0.09 ? 24 : 12)
    this.solid(geometry, tint, at, scale, angle)
    geometry.dispose()
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setIndex(this.i)
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3))
    if (this.n.length === this.p.length) g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3))
    else g.computeVertexNormals()
    g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3))
    return g
  }
  mesh(name: string, parent: T.Object3D, material: T.Material) {
    const obj = new T.Mesh(this.geometry(), material)
    obj.name = name
    obj.castShadow = true
    obj.receiveShadow = true
    parent.add(obj)
    return obj
  }
}

export function group(parent: T.Object3D, name: string, at?: Point) {
  const g = new T.Group()
  g.name = name
  if (at) g.position.set(...at)
  parent.add(g)
  return g
}

export function disposeScene(parent: T.Object3D) {
  const geometries = new Set<T.BufferGeometry>()
  const materials = new Set<T.Material>()
  const textures = new Set<T.Texture>()
  parent.traverse((obj) => {
    if (obj instanceof T.Mesh || obj instanceof T.Points || obj instanceof T.Line) {
      geometries.add(obj.geometry)
      for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        materials.add(material)
        if (material.map) textures.add(material.map)
      }
      if (obj instanceof T.InstancedMesh) obj.dispose()
    }
    if (obj instanceof T.DirectionalLight || obj instanceof T.SpotLight) obj.shadow.dispose()
  })
  for (const g of geometries) g.dispose()
  for (const m of materials) m.dispose()
  for (const t of textures) t.dispose()
  parent.clear()
}
