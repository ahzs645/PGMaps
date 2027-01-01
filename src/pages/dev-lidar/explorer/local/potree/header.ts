import { CRS_OPTION_GROUPS, epsgCode, isMetricCrs, projectedCrsDefinition } from '@/lib/geo/projectedCrs'
import { RECORD_BYTES, NODE_POINTS, NODE_BYTES, pointLevels } from './levels'

export interface PotreeFiles {
  metadata: File
  hierarchy: File
  octree: File
}
/** A picked overview return, in the source's absolute metric XY frame. */
export interface PotreeFocus {
  x: number
  y: number
  width: 5 | 10
  id: number
  originZ: number
  rgbBits?: 8 | 16
  rgbDivisor?: 1 | 256 | 257
}
export interface PotreeOptions {
  /** True only when source Z is already height above ground in metres. */
  normalized: boolean
  /** Complete overview depth. For a focus request this is the starting depth. */
  depth?: number
  /** Refine complete intersecting levels around one overview return. */
  focus?: PotreeFocus
  /** Match the converter's ground ID. Negative IDs always denote background. */
  groundId?: 0 | -1
  epsg?: number
  /** Explicitly accept an unreferenced, metre-based local coordinate system. */
  localMetres?: boolean
}

const FILE_ERROR = 'Select metadata.json, hierarchy.bin and octree.bin from one Potree 2 folder.'

export function potreeFiles(files: readonly File[] | FileList): PotreeFiles {
  if (files.length !== 3) throw Error(FILE_ERROR)
  const byName = new Map(Array.from(files, (file) => [file.name.toLowerCase(), file]))
  const metadata = byName.get('metadata.json')
  const hierarchy = byName.get('hierarchy.bin')
  const octree = byName.get('octree.bin')
  if (!metadata || !hierarchy || !octree) throw Error(FILE_ERROR)
  return { metadata, hierarchy, octree }
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid Potree 2 metadata.')
  return value as Record<string, unknown>
}

function vector(value: unknown): [number, number, number] {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite))
    throw Error('Invalid Potree coordinate transform or bounds.')
  return [value[0], value[1], value[2]]
}

/** Recognise only explicitly supported horizontal CRSs, never infer a zone from the point coordinates. */
function projection(value: unknown): number | null {
  if (value == null || (typeof value === 'string' && !value.trim())) return null
  const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
  const code = /^(?:(?:urn:ogc:def:crs:)?EPSG\s*:{1,2}\s*)?(\d{4,5})$/i.exec(text)
  if (code && isMetricCrs(+code[1])) return +code[1]
  if (/^PROJ(?:CS|CRS)\s*\[/i.test(text)) {
    const authority = /(?:AUTHORITY|ID)\s*\[\s*"EPSG"\s*,\s*"?(\d{4,5})"?\s*\]\s*\]$/i.exec(text)
    if (authority && isMetricCrs(+authority[1])) return +authority[1]
  }
  if (text.startsWith('+proj=') && text.length < 1024) {
    const tokens = (s: string) =>
      s
        .split(/\s+/)
        .filter((t) => t !== '+type=crs' && t !== '+no_defs')
        .sort()
        .join(' ')
    // Match the entire definition, including the datum. The BC CSRS zones
    // supported by the CRS picker do not have consecutive EPSG numbers.
    const candidate = tokens(text)
    for (const group of CRS_OPTION_GROUPS)
      for (const option of group.options) {
        const epsg = epsgCode(option.value)
        const definition = epsg && projectedCrsDefinition(epsg)
        if (definition && tokens(definition) === candidate) return epsg
      }
  }
  throw Error('Unsupported Potree projection. Use a metre-based BC Albers or UTM dataset.')
}

const widths = new Map([
  ['uint8', 1],
  ['int8', 1],
  ['uint16', 2],
  ['int16', 2],
  ['uint32', 4],
  ['int32', 4],
  ['uint64', 8],
  ['int64', 8],
  ['float', 4],
  ['double', 8],
  ['float32', 4],
  ['float64', 8],
])
export interface Field {
  name: string
  type: string
  elements: number
  width: number
  /** Byte offset in one row, or offset per point before this packed column. */
  at: number
  stride: number
  scale: number
  offset: number
}

function fieldsFor(raw: unknown, packed: boolean, count: number) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 128) throw Error('Invalid Potree attribute count.')
  let fields = new Map<string, Field>()
  let stride = 0
  let rgbMask = 0
  for (const item of raw) {
    const { name, type, size, numElements, elementSize, scale, offset, max } = record(item)
    const width = typeof type === 'string' && widths.get(type)
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 128 ||
      typeof type !== 'string' ||
      !width ||
      width !== elementSize ||
      typeof numElements !== 'number' ||
      !Number.isInteger(numElements) ||
      numElements < 1 ||
      numElements > 32 ||
      size !== width * numElements
    )
      throw Error('Invalid Potree attribute type or byte width.')
    const key = name
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '')
      // 3Dtrees' converter accepts PredInstance_FoMa as well as PredInstance_FM.
      // Canonicalise recognized model fields only. Ambiguous duplicate aliases fail below.
      .replace(/^(predinstance|predsemantic|predscore|speciesid|speciesprob|coloringid)foma$/, '$1fm')
    if (!key || fields.has(key)) throw Error('Duplicate or missing Potree attribute name.')
    if (key === 'position' && (numElements !== 3 || type !== 'int32'))
      throw Error('Potree positions must be three signed 32-bit integers.')
    if (key === 'rgb' && (numElements !== 3 || (type !== 'uint16' && type !== 'uint8')))
      throw Error('Potree RGB must be three unsigned 8-bit or 16-bit channels.')
    // A dark root may have no high bits set. The converter's channel maxima
    // describe the entire octree, including brighter returns in finer nodes.
    if (
      key === 'rgb' &&
      type === 'uint16' &&
      Array.isArray(max) &&
      max.length === 3 &&
      max.every((v) => Number.isInteger(v) && v >= 0 && v <= 65535)
    )
      rgbMask = max[0] | max[1] | max[2]
    for (const v of [scale, offset])
      if (v !== undefined && (!Array.isArray(v) || v.length !== numElements || !v.every(Number.isFinite)))
        throw Error('Invalid Potree attribute scale or offset.')
    const bytes = packed && key === 'position' ? 16 : packed && key === 'rgb' ? 8 : size
    fields.set(key, {
      name,
      type,
      elements: numElements,
      width,
      at: stride,
      stride: bytes,
      scale: Array.isArray(scale) ? scale[0] : 1,
      offset: Array.isArray(offset) ? offset[0] : 0,
    })
    stride += bytes
  }
  if (!fields.has('position')) throw Error('Missing Potree position attribute.')
  // The converter also pairs a bare PredInstance with coloring_id_sat.
  // Without the matching group, its model is unknown. An explicit SAT field wins.
  if (fields.has('predinstance') && fields.has('coloringidsat') && !fields.has('predinstancesat'))
    fields = new Map(Array.from(fields, ([key, field]) => [key === 'predinstance' ? 'predinstancesat' : key, field]))
  if (stride > 1024 || stride * count > NODE_BYTES)
    throw Error('Decoded Potree root exceeds the display budget of 32 MiB or 1 KiB per point.')
  if (!packed) for (const field of fields.values()) field.stride = stride
  return { fields, decodedBytes: stride * count, rgbMask }
}

export async function readRoot(files: PotreeFiles) {
  const { metadata, hierarchy, octree } = files
  if (
    !metadata ||
    !hierarchy ||
    !octree ||
    metadata.name.toLowerCase() !== 'metadata.json' ||
    hierarchy.name.toLowerCase() !== 'hierarchy.bin' ||
    octree.name.toLowerCase() !== 'octree.bin'
  )
    throw Error(FILE_ERROR)
  if (!metadata.size || metadata.size > 1024 * 1024) throw Error('Potree metadata must fit within 1 MiB.')
  if (hierarchy.size < RECORD_BYTES) throw Error('Truncated Potree hierarchy.')
  const metaBytes = await metadata.arrayBuffer()
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(metaBytes))
  } catch {
    throw Error('Invalid UTF-8 JSON in metadata.json.')
  }
  const meta = record(parsed)
  if (meta.version !== '2.0') throw Error('Only Potree 2.0 is supported.')
  const { points, encoding } = meta
  if (typeof points !== 'number' || !Number.isSafeInteger(points) || points < 1)
    throw Error('Invalid Potree point count.')
  if (encoding !== 'DEFAULT' && encoding !== 'UNCOMPRESSED' && encoding !== 'BROTLI')
    throw Error('Unsupported Potree encoding. Use DEFAULT, UNCOMPRESSED or BROTLI.')
  const epsgs = [meta.projection, meta.crs, meta.epsg].map(projection).filter((v): v is number => v !== null)
  if (new Set(epsgs).size > 1) throw Error('Conflicting Potree coordinate systems.')
  const scale = vector(meta.scale)
  const offset = vector(meta.offset)
  const bounds = record(meta.boundingBox)
  const min = vector(bounds.min)
  const max = vector(bounds.max)
  for (let axis = 0; axis < 3; axis++)
    if (
      scale[axis] <= 0 ||
      scale[axis] > 1000 ||
      Math.abs(offset[axis]) > 1e9 ||
      Math.abs(min[axis]) > 1e9 ||
      Math.abs(max[axis]) > 1e9 ||
      min[axis] > max[axis] ||
      max[axis] - min[axis] > 100000
    )
      throw Error('Check the Potree coordinate transform or use a metre-based crop up to 100 km.')
  const chunk = record(meta.hierarchy).firstChunkSize
  if (
    typeof chunk !== 'number' ||
    !Number.isSafeInteger(chunk) ||
    chunk < RECORD_BYTES ||
    chunk % RECORD_BYTES ||
    chunk > hierarchy.size
  )
    throw Error('Invalid or truncated first Potree hierarchy chunk.')
  // A root record may refer to a slice near the end of a multi-gigabyte octree.
  // Inspect only the root header here. The optional level chooser is also bounded.
  const header = await hierarchy.slice(0, RECORD_BYTES).arrayBuffer()
  const view = new DataView(header)
  const rootCount = view.getUint32(2, true)
  const start = Number(view.getBigUint64(6, true))
  const bytes = Number(view.getBigUint64(14, true))
  if (view.getUint8(0) > 1 || rootCount < 1 || rootCount > points || rootCount > NODE_POINTS)
    throw Error('Choose a complete Potree root with 1 to 250,000 points.')
  if (!Number.isSafeInteger(start + bytes) || bytes < 1 || bytes > NODE_BYTES || start + bytes > octree.size)
    throw Error('Invalid, truncated or oversized Potree root. Maximum root size is 32 MiB.')
  const packed = encoding === 'BROTLI'
  const { fields, decodedBytes, rgbMask } = fieldsFor(meta.attributes, packed, rootCount)
  if (!packed && bytes !== decodedBytes) throw Error('Potree root size disagrees with the declared attributes.')
  const name = typeof meta.name === 'string' && /^[\p{L}\p{N} ._()-]{1,100}$/u.test(meta.name) ? meta.name.trim() : ''
  const description = {
    points,
    rootCount,
    hasInstances: fields.has('predinstancesat') || fields.has('predinstancefm'),
    encoding,
    epsg: epsgs.length ? epsgs[0] : null,
    attributes: Array.from(fields.values(), (f) => f.name),
    name: name || 'Local Potree',
  }
  return {
    description,
    fields,
    rgbMask,
    scale,
    offset,
    min,
    max,
    packed,
    decodedBytes,
    start,
    bytes,
    metaBytes,
    header,
    firstChunkSize: chunk,
  }
}

export async function describePotree(files: PotreeFiles) {
  const root = await readRoot(files)
  const { levels } = await pointLevels(files, root)
  return { ...root.description, levels }
}

export type Root = Awaited<ReturnType<typeof readRoot>>
