import * as T from 'three'
import { dataUrlBytes, toBase64 } from '@/lib/bytes'
import { MAX_ASSET_BYTES, type Item, type Project } from '../model'
import { degrees } from '../sun'
import { surfaceFor, type Part } from '../materials'
import { canvas2d } from './plan'
import { cleanup } from './siteMesh'

export type MediaEntry = {
  url: string
  image?: HTMLImageElement
  model?: T.Group
  triangles?: number
  parts?: Part[]
  size: [number, number, number]
}
export type Media = Map<string, MediaEntry>
const maxTriangles = 500_000
const limit = 2048
const dataModel = 'data:model/gltf-binary;base64,'
const dataImage = 'data:image/'
export const isModel = (url: string) => url.startsWith(dataModel)

async function decodeImage(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  if (!image.width || !image.height || image.width * image.height > 48_000_000)
    throw Error('Please use an image up to 48 megapixels.')
  return image
}
export async function mediaUrl(name: string, bytes: ArrayBuffer) {
  if (bytes.byteLength > MAX_ASSET_BYTES) throw Error('Choose an image or a self-contained 3D file up to 10 MB.')
  const ext = name.split('.').at(-1)?.toLowerCase()
  if (ext === 'glb' || ext === 'gltf') return dataModel + toBase64(bytes)
  if (ext === 'svg' && bytes.byteLength > 1024 * 1024) throw Error('Choose an SVG up to 1 MB.')
  const type =
    ext === 'png'
      ? 'png'
      : ext === 'jpg' || ext === 'jpeg'
        ? 'jpeg'
        : ext === 'svg'
          ? 'svg+xml'
          : ext === 'webp'
            ? 'webp'
            : undefined
  if (!type) throw Error('Choose PNG, JPEG, SVG, WebP, GLB or a self-contained glTF file.')
  // Render an SVG in image mode, never as document markup. Projects keep only pixels.
  const img = await decodeImage(dataImage + type + ';base64,' + toBase64(bytes))
  const k = Math.min(ext === 'svg' ? 4 : 1, limit / Math.max(img.width, img.height))
  const c = canvas2d(img.width * k, img.height * k)
  c.drawImage(img, 0, 0, c.canvas.width, c.canvas.height)
  const url = c.canvas.toDataURL(type === 'jpeg' ? 'image/jpeg' : 'image/png', 0.94)
  if (url.length > 14_000_000) throw Error('The image is too large after conversion. Choose a smaller image.')
  return url
}

/** Accept a self-contained asset. No network fetches, external directories, plugins or remote decoders. */
export function inspectModel(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const glb = bytes.length >= 20 && view.getUint32(0, true) === 0x46546c67
  if (
    glb &&
    (view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) !== bytes.byteLength ||
      view.getUint32(16, true) !== 0x4e4f534a ||
      view.getUint32(12, true) > bytes.byteLength - 20)
  )
    throw Error('The binary glTF container is incomplete.')
  const json = new TextDecoder().decode(glb ? bytes.subarray(20, 20 + view.getUint32(12, true)) : bytes)
  const data = JSON.parse(json)
  if (data?.asset?.version !== '2.0' || !Array.isArray(data.meshes) || !data.meshes.length)
    throw Error('Choose a glTF 2.0 file containing geometry.')
  for (const entry of [...(data.buffers ?? []), ...(data.images ?? [])]) {
    if (
      entry.uri != null &&
      !/^data:(?:application\/(?:octet-stream|gltf-buffer)|image\/(?:png|jpeg|webp));base64,/i.test(entry.uri)
    )
      throw Error('The model refers to another file. Embed all buffers and images first.')
  }
  if (
    data.meshes.length > 2048 ||
    data.nodes?.length > 4096 ||
    data.images?.length > 128 ||
    data.accessors?.some(
      (a: { count: number }) => !Number.isSafeInteger(a.count) || a.count < 0 || a.count > maxTriangles * 3,
    ) ||
    data.buffers?.some(
      (b: { byteLength: number }) =>
        !Number.isSafeInteger(b.byteLength) || b.byteLength < 0 || b.byteLength > MAX_ASSET_BYTES,
    )
  )
    throw Error('This model is too detailed for the interactive diagram.')
  // Each glTF node has at most one parent, and child relationships must form a forest.
  // Check the hierarchy before asking Three.js to build and clone it recursively.
  const nodes: { children?: number[] }[] = data.nodes ?? []
  const parent = new Int32Array(nodes.length).fill(-1)
  const invalid = () => Error('The model hierarchy is incomplete, cyclic or too deep.')
  for (const [index, node] of nodes.entries()) {
    if (node.children == null) continue
    if (!Array.isArray(node.children)) throw invalid()
    for (const child of node.children) {
      if (!Number.isInteger(child) || parent[child] !== -1) throw invalid()
      parent[child] = index
    }
  }
  for (let i = 0; i < parent.length; i++) {
    let depth = 0
    for (let at = i; at !== -1; at = parent[at]) if (++depth > Math.min(256, nodes.length)) throw invalid()
  }
}
async function decodeModel(url: string): Promise<MediaEntry> {
  const bytes = dataUrlBytes(url)
  if (bytes.byteLength > MAX_ASSET_BYTES) throw Error('Model exceeds 10 MB.')
  inspectModel(bytes)
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  const manager = new T.LoadingManager()
  manager.setURLModifier((uri) => {
    if (!/^(data:|blob:)/i.test(uri)) throw Error('External files cannot be opened from this model.')
    return uri
  })
  const { scene } = await new GLTFLoader(manager).parseAsync(bytes.buffer, '')
  let triangles = 0
  scene.traverse((obj) => {
    if (!(obj instanceof T.Mesh)) return
    const { index, attributes } = obj.geometry
    triangles += ((index?.count ?? attributes.position.count) / 3) * (obj instanceof T.InstancedMesh ? obj.count : 1)
  })
  const size = new T.Box3().setFromObject(scene).getSize(new T.Vector3())
  if (triangles < 1 || triangles > maxTriangles || !Number.isFinite(size.length()) || size.length() === 0) {
    cleanup(scene)
    throw Error('Use a model with 1 to 500,000 triangles and a measurable size.')
  }
  // The importer is a geometry library. Attached lights and custom metadata do not control this scene.
  const extras: T.Object3D[] = []
  scene.traverse((node) => {
    node.userData = {}
    if (node instanceof T.Light || node instanceof T.Camera) extras.push(node)
  })
  for (const node of extras) node.removeFromParent()
  return { url, model: scene, triangles, size: size.toArray(), parts: [...materialTable(scene).values()] }
}
export async function loadMedia(url: string): Promise<MediaEntry> {
  if (isModel(url)) return decodeModel(url)
  const image = await decodeImage(url)
  return { url, image, size: [image.width, 1, image.height] }
}
export function releaseMedia(media: Media, keep?: Media) {
  for (const [id, asset] of media) if (asset.model && keep?.get(id) !== asset) cleanup(asset.model)
}
export async function resolveMedia(assets: Project['assets'], media: Media) {
  const result: Media = new Map()
  try {
    for (const [id, url] of Object.entries(assets)) {
      const cached = media.get(id)
      result.set(id, cached?.url === url ? cached : await loadMedia(url))
    }
  } catch (error) {
    releaseMedia(result, media)
    throw error
  }
  return result
}

function materialTable(source: T.Group) {
  const table = new Map<T.Material, Part>()
  source.traverse((obj) => {
    if (!(obj instanceof T.Mesh || obj instanceof T.Line)) return
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (table.has(mat)) continue
      const n = table.size + 1
      const colour = 'color' in mat && mat.color instanceof T.Color ? '#' + mat.color.getHexString() : '#ffffff'
      table.set(mat, {
        id: 'part-' + n,
        name: (mat.name || obj.name || 'Surface ' + n).slice(0, 100),
        colour,
        opacity: Math.max(0, Math.min(1, mat.opacity)),
      })
    }
  })
  return table
}

/** Preserve original UVs by default. Normalise their extent for a new texture or
 * project onto the broadest face when the mesh has no UV coordinates. */
export function mapUV(geometry: T.BufferGeometry, mode: Item['uv']) {
  const { uv, position } = geometry.attributes
  if (uv && mode === 'default') return
  if (!position?.count) return
  const data = new Float32Array(position.count * 2)
  geometry.computeBoundingBox()
  const span = geometry.boundingBox!.getSize(new T.Vector3()).toArray()
  const [u, v] = [0, 1, 2].sort((a, b) => span[b] - span[a])
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (let j = 0; j < position.count; j++) {
    const x = uv ? uv.getX(j) : position.getComponent(j, u)
    const y = uv ? uv.getY(j) : position.getComponent(j, v)
    data[j * 2] = x
    data[j * 2 + 1] = y
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  for (let j = 0; j < position.count; j++) {
    data[j * 2] = (data[j * 2] - x0) / (x1 - x0 || 1)
    data[j * 2 + 1] = (data[j * 2 + 1] - y0) / (y1 - y0 || 1)
  }
  geometry.setAttribute('uv', new T.BufferAttribute(data, 2))
}
export function instance(source: T.Group, item: Item, p: Project, media: Media) {
  const root = source.clone(true)
  const table = materialTable(source)
  const copies = new Map<T.Material, T.Material>()
  const textures = new Map<string, T.Texture>()
  const make = (original: T.Material) => {
    const current = copies.get(original)
    if (current) return current
    const mat = original.clone()
    copies.set(original, mat)
    const part = table.get(original)!
    const settings = item.parts?.[part.id]
    const surface = surfaceFor(p, item, part)
    mat.visible = !settings?.hidden
    mat.opacity = surface.opacity
    mat.transparent ||= mat.opacity < 1
    if ('color' in mat && mat.color instanceof T.Color) mat.color.set(surface.colour)
    // Clones can be discarded on an edit without disposing the cached original.
    for (const [key, v] of Object.entries(mat)) if (v instanceof T.Texture) Reflect.set(mat, key, v.clone())
    if (mat.visible && (surface.texture || surface.mask !== 'none') && 'map' in mat) {
      const key = settings?.material ?? (settings?.surface ? part.id : 'all')
      const texture = textures.get(key) ?? itemTexture(media, { ...item, ...surface })
      if (texture) {
        textures.set(key, texture)
        texture.flipY = false
        if (mat.map instanceof T.Texture) mat.map.dispose()
        mat.map = texture
        mat.transparent = true
        mat.alphaTest = 0.03
      }
    }
    return mat
  }
  root.traverse((obj) => {
    if (obj instanceof T.Mesh || obj instanceof T.Line) {
      obj.geometry = obj.geometry.clone()
      const original = Array.isArray(obj.material) ? obj.material[0] : obj.material
      const surface = surfaceFor(p, item, table.get(original))
      if (surface.texture || surface.mask !== 'none') mapUV(obj.geometry, surface.uv)
      obj.material = Array.isArray(obj.material) ? obj.material.map(make) : make(obj.material)
      obj.visible = Array.isArray(obj.material) ? obj.material.some((mat) => mat.visible) : obj.material.visible
    }
  })
  return root
}

export function itemTexture(media: Media, item: Item) {
  const key = item.texture ?? (item.kind === 'image' ? item.asset : undefined)
  const img = key ? media.get(key)?.image : undefined
  if (!img && (item.mask === 'none' || (item.mask === 'image' && !item.maskImage))) return
  const n = 1024
  const c = canvas2d(n)
  if (img) {
    if (item.uv === 'repeat') {
      const pattern = c.createPattern(img, 'repeat')!
      pattern.setTransform(new DOMMatrix().scale(n / 3 / img.width, n / 3 / img.height))
      c.fillStyle = pattern
      c.fillRect(0, 0, n, n)
    } else {
      const fit = item.uv === 'fit'
      const ratio = img.width / img.height / (item.w / item.d)
      const w = fit ? Math.min(n, n * ratio) : n,
        h = fit ? Math.min(n, n / ratio) : n
      c.drawImage(img, (n - w) / 2, (n - h) / 2, w, h)
    }
  } else {
    c.fillStyle = 'white'
    c.fillRect(0, 0, n, n)
  }
  if (item.mask !== 'none' && (item.mask !== 'image' || item.maskImage)) {
    const a = canvas2d(n)
    const scale = Math.max(0.001, n * item.size * (1 + item.spread))
    a.translate((0.5 + item.dx) * n, (0.5 + item.dy) * n)
    a.rotate(item.rotation * degrees)
    a.scale(scale, scale)
    a.fillStyle = 'white'
    if (item.mask === 'image') {
      const image = item.maskImage ? media.get(item.maskImage)?.image : undefined
      if (image) {
        a.drawImage(image, -0.5, -0.5, 1, 1)
        const pixels = a.getImageData(0, 0, n, n)
        for (let j = 0; j < pixels.data.length; j += 4) {
          const v = pixels.data
          v[j + 3] *= (v[j] * 0.299 + v[j + 1] * 0.587 + v[j + 2] * 0.114) / 255
        }
        a.putImageData(pixels, 0, 0)
      }
    } else if (item.mask === 'strip') {
      for (let i = -3; i < 4; i++) a.fillRect(i / 7 - 0.05, -0.45, 0.1, 0.9)
    } else if (item.mask === 'split') a.fillRect(-0.5, -0.5, 0.5, 1)
    else if (item.mask === 'rectangle') a.fillRect(-0.4, -0.32, 0.8, 0.64)
    else {
      a.beginPath()
      if (item.mask === 'circle') a.arc(0, 0, 0.485, 0, 2 * Math.PI)
      else
        for (let i = 0; i < 10; i++) {
          const angle = (i * Math.PI) / 5,
            r = i % 2 === 0 ? 0.5 : 0.23
          a.lineTo(r * Math.sin(angle), -r * Math.cos(angle))
        }
      a.closePath()
      a.fill()
    }
    c.globalCompositeOperation = item.invert ? 'destination-out' : 'destination-in'
    if (item.blur) c.filter = 'blur(' + item.blur * 90 + 'px)'
    c.drawImage(a.canvas, 0, 0)
  }
  const texture = new T.CanvasTexture(c.canvas)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}
