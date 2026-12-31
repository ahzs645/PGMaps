import * as T from 'three'
import { zipSync } from 'fflate'
import { solidModel, type SolidPoint } from '@pgmaps/geo-toolkit/calculations/solid-models'
import { dataUrlBytes } from '@/lib/bytes'
import type { MeshPart, Model3d, ModelFormat, Rgb } from '@/lib/model3d/model'
import { writeModel } from '@/lib/model3d/writeModel'
import { isVehicle } from '../items'
import type { Item } from '../model'
import type { DiagramScene } from '../render/scene'
import { canvas2d, paintPlan } from '../render/plan'
import { polygon } from '../render/siteMesh'
import type { Point3 } from '../render/sky'
import { type ModelLayer, type Options } from './options'
import { dxf, linework, type Line } from './lines'

const rgb = (colour: string | number): Rgb => {
  const { r, g, b } = new T.Color(colour).convertLinearToSRGB()
  return [r, g, b]
}
const convert = ([x, y, z]: Point3): SolidPoint => [x, -z, y]
const indexList = (n: number) => Uint32Array.from({ length: n }, (_, i) => i)
export const zip = (files: Record<string, Uint8Array>) =>
  new Blob([Uint8Array.from(zipSync(files, { level: 1 }))], { type: 'application/zip' })
const limit = 2_500_000

/** Flatten the instances, retaining the geographic orientation instead of baking a viewer rotation into the file. */
function partOf(mesh: T.Mesh, transform: T.Matrix4, name: string, layer: ModelLayer, colour: Rgb, remaining: number) {
  const instances = mesh instanceof T.InstancedMesh ? mesh.count : 1
  const { index, attributes } = mesh.geometry
  const position = attributes.position
  const n = position.count,
    length = index?.count ?? n
  if ((length * instances) / 3 > remaining)
    throw Error('This model exceeds 2.5 million triangles. Reduce the radius or turn off trees.')
  const positions = new Float32Array(n * 3 * instances)
  const indices = new Uint32Array(length * instances)
  const point = new T.Vector3(),
    matrix = new T.Matrix4(),
    base = new T.Matrix4().multiplyMatrices(transform, mesh.matrixWorld)
  for (let i = 0; i < instances; i++) {
    if (mesh instanceof T.InstancedMesh) {
      mesh.getMatrixAt(i, matrix)
      matrix.premultiply(base)
    } else matrix.copy(base)
    for (let v = 0; v < n; v++) {
      point.fromBufferAttribute(position, v).applyMatrix4(matrix)
      const k = (i * n + v) * 3
      positions[k] = point.x
      positions[k + 1] = -point.z
      positions[k + 2] = point.y
    }
    const mirror = matrix.determinant() < 0
    for (let k = 0; k < length; k++) {
      const v = mirror && k % 3 !== 0 ? k + (k % 3 === 1 ? 1 : -1) : k
      indices[i * length + k] = i * n + (index ? index.getX(v) : v)
    }
  }
  const part: MeshPart = { name, positions, indices, color: colour, doubleSided: true, attributes: { layer } }
  return part
}
/** A merged building mesh has one flat colour per triangle. Split that mesh by swatch for the shared file writers. */
function swatches(mesh: T.Mesh, source: MeshPart) {
  const palette = new Map<number, number[]>()
  const c = new T.Color()
  const colours = mesh.geometry.attributes.color
  for (let i = 0; i < source.indices.length; i += 3) {
    const k = source.indices[i]
    const hex = c.setRGB(colours.getX(k), colours.getY(k), colours.getZ(k)).getHex()
    let list = palette.get(hex)
    if (!list) {
      list = []
      palette.set(hex, list)
    }
    for (let j = 0; j < 3; j++) {
      const pos = source.indices[i + j] * 3
      list.push(source.positions[pos], source.positions[pos + 1], source.positions[pos + 2])
    }
  }
  return Array.from(palette, ([hex, data], i) => ({
    ...source,
    name: source.name + ' ' + (i + 1),
    color: rgb(hex),
    positions: new Float32Array(data),
    indices: indexList(data.length / 3),
  }))
}

function lineParts(lines: Line[], radius: number) {
  const groups = new Map<string, ReturnType<typeof solidModel>>()
  for (const { name, path, colour, layer } of lines) {
    const key = colour + '-' + name
    let model = groups.get(key)
    if (!model) {
      model = solidModel()
      groups.set(key, model)
    }
    const half =
      layer === 'plan'
        ? name === 'Roads-primary'
          ? 3
          : name.startsWith('Roads')
            ? 1.7
            : 0.5
        : radius * (layer === 'symbols' ? 0.003 : 0.00085)
    for (let j = 1; j < path.length; j++) {
      const a = convert(path[j - 1]),
        b = convert(path[j])
      if (a.every((v, i) => Math.abs(v - b[i]) < 1e-5)) continue
      model.tube(a, b, half, half, [1, 1, 1], 4, false)
    }
  }
  return Array.from(groups, ([key, model]) => {
    const positions = model.mesh().attributes.positions.value
    return { name: key.slice(8), color: rgb(key.slice(0, 7)), positions, indices: indexList(positions.length / 3) }
  })
}

/** Three's canvas textures are bottom-up. Imported glTFs usually use top-down coordinates.
 * The geometry writer flattens instances, so repeat their texture coordinates as well. */
export function pictureUV(geometry: T.BufferGeometry, count: number, texture?: T.Texture) {
  const uv = geometry.getAttribute(texture?.channel ? 'uv' + texture.channel : 'uv')
  if (!uv?.count) return
  if (texture?.matrixAutoUpdate) texture.updateMatrix()
  const result = new Float32Array(count * 2)
  const point = new T.Vector2()
  for (let i = 0; i < count; i++) {
    point.set(uv.getX(i % uv.count), uv.getY(i % uv.count))
    if (texture) texture.transformUv(point)
    else point.y = 1 - point.y
    result[i * 2] = point.x
    result[i * 2 + 1] = point.y
  }
  return result
}

function pictureBytes(image: unknown, pictures: Map<object, Uint8Array>) {
  if (
    !(
      image instanceof HTMLCanvasElement ||
      image instanceof HTMLImageElement ||
      (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap)
    )
  )
    return
  const hit = pictures.get(image)
  if (hit) return hit
  let canvas: HTMLCanvasElement
  if (image instanceof HTMLCanvasElement) canvas = image
  else {
    const scale = Math.min(1, 2048 / Math.max(image.width, image.height))
    const c = canvas2d(image.width * scale, image.height * scale)
    c.drawImage(image, 0, 0, c.canvas.width, c.canvas.height)
    canvas = c.canvas
  }
  const bytes = dataUrlBytes(canvas.toDataURL('image/png'))
  pictures.set(image, bytes)
  return bytes
}

export function buildModel(scene: DiagramScene, o: Options): Model3d {
  const { p, data } = scene.frame!,
    { style: s } = p
  const parts: MeshPart[] = []
  const pictures = new Map<object, Uint8Array>()
  let remaining = limit
  scene.animate(0, false)
  scene.axis.updateMatrixWorld(true)
  const inverse = scene.axis.matrixWorld.clone().invert()
  scene.axis.traverseVisible((mesh) => {
    if (!(mesh instanceof T.Mesh)) return
    let root: T.Object3D | null = mesh
    while (root && !root.userData.layer) root = root.parent
    if (!root || !o.layers[root.userData.layer as ModelLayer]) return
    const item: Item | undefined = root.userData.item
    if (item && isVehicle(item.kind)) return
    const layer: ModelLayer = root.userData.layer
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    const colour =
      layer === 'trees' && mesh.name === 'Tree crowns'
        ? rgb(s.ink.tree)
        : mesh === scene.surface!.ground
          ? rgb(s.ink.ground)
          : rgb(mat?.color?.getHex() ?? 0xffffff)
    const part = partOf(mesh, inverse, root.name || mesh.name, layer, colour, remaining)
    if (mat && mat.opacity < 1) part.opacity = mat.opacity
    if (item) part.doubleSided = mat?.side === T.DoubleSide
    remaining -= part.indices.length / 3
    if (layer === 'buildings' && mesh.geometry.attributes.color) {
      parts.push(...swatches(mesh, part))
      return
    }
    if (o.format === 'glb') {
      // Export the authored vector plan only. Never embed a provider's imagery tile.
      const map = item && mat?.map instanceof T.Texture ? mat.map : undefined
      const plan = mesh === scene.surface!.ground && o.layers.plan
      if (plan || map) {
        const uvs = pictureUV(mesh.geometry, part.positions.length / 3, map)
        const image = pictureBytes(
          plan ? paintPlan(data, { ...p, style: { ...s, basemap: 'diagram' } }) : map?.image,
          pictures,
        )
        if (image && uvs)
          part.texture = {
            uvs,
            image,
            mime: 'image/png',
            tint: !!map,
            useAlpha: !!map && (mat.transparent || mat.alphaTest > 0),
          }
      }
    }
    parts.push(part)
  })
  const textured = o.layers.ground && o.format === 'glb'
  const { lines, areas } = linework(scene, { ...o.layers, plan: !textured && o.layers.plan }, false)
  for (const area of areas) {
    const geo = new T.ShapeGeometry(polygon(area.rings))
    const pos = geo.attributes.position
    const positions = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        north = pos.getY(i)
      positions.set([x, north, scene.surface!.sample([x, -north]) + 0.05], i * 3)
    }
    parts.push({
      name: area.name,
      color: rgb(area.colour),
      positions,
      indices: geo.index?.array ?? indexList(pos.count),
      doubleSided: true,
    })
    geo.dispose()
  }
  parts.push(...lineParts(lines, p.radius))
  if (!parts.some((part) => part.indices.length)) throw Error('No visible geometry in the selected layers.')
  return {
    name: p.name,
    parts,
    origin: { kind: 'lonlat', longitude: p.site.lng, latitude: p.site.lat, elevation: scene.surface!.origin },
    notes: [
      data.source,
      'PGMaps site diagram. Local metres. Diagram scale, height overrides and relief exaggeration are included.',
      'Schematic geometry. Unknown roofs are low footprints. Verify all dimensions before construction.',
      'Drawn vehicles, background imagery, text, animation and live selections are omitted. The camera north offset is removed.',
    ],
    extras: { studyDate: p.clock.date, radius: p.radius, boundary: s.footprint },
  }
}

export function geometryFile(scene: DiagramScene, o: Options, stem: string) {
  if (o.format === 'dxf') {
    const { lines } = linework(scene, o.layers, true)
    return {
      blob: new Blob([dxf(lines)], { type: 'application/dxf' }),
      info: lines.length.toLocaleString() + ' polylines',
    }
  }
  const model = buildModel(scene, o)
  const written = writeModel(model, o.format as ModelFormat, stem, {
    printScale: o.printScale || undefined,
    upAxis: o.upAxis,
  })
  const file = written.files[0]
  const blob =
    written.files.length > 1
      ? zip(Object.fromEntries(written.files.map((f) => [f.name, f.bytes])))
      : new Blob([Uint8Array.from(file.bytes)], { type: file.mime })
  const count = model.parts.reduce((n, p) => n + p.indices.length / 3, 0)
  return { blob, info: count.toLocaleString() + ' triangles · ' + model.parts.length + ' parts' }
}
