import { strFromU8, strToU8 } from 'fflate'
import { members, storedParts, maxMaps, bundleLimit, type ByteRange } from './projectArchive'
export { maxMaps, bundleLimit }
import {
  readPmtilesHeader,
  archivePrefix,
  MAX_BYTES,
  MAX_TILES,
  firstZoom,
  validDetail,
  PREFIX,
  validBounds,
  type Entry,
} from './streetTiles'
import { fontRanges } from './streetTransfer'
import { ONLINE_STYLE_CREDIT } from './streetStyle'
import { PDF_LIMITS } from '@/lib/geoPdf/types'
import { SHEET_LIMITS, onSheet, validPoint, type FieldSheet } from './fieldSheets'
import { TIFF_LIMITS, validGrid, type Elevation } from './elevationGrid'
import { readProject, writeProject, type FieldProject, type ProjectSession } from './project'
import { maxFile } from './notebook'
import type { MapBounds } from '@/lib/mapApps/places'

export type StreetMap = { kind: 'streets'; name: string; tiles: Uint8Array; fonts: Uint8Array[]; date?: string }
export type PaperMap = {
  kind: 'pdf' | 'geotiff'
  name: string
  registration: Pick<FieldSheet, 'corners' | 'errorM' | 'crs' | 'page'>
  image: Uint8Array
  quadrants?: Uint8Array[]
  elevation?: Elevation
  source?: Uint8Array
}
export type ProjectMap = StreetMap | PaperMap
export function mapSize(map: ProjectMap) {
  return map.kind !== 'streets'
    ? map.image.length +
        (map.elevation?.bytes.length ?? 0) +
        (map.source?.length ?? 0) +
        (map.quadrants?.reduce((total, b) => total + b.length, 0) ?? 0)
    : map.tiles.length + map.fonts.reduce((n, v) => n + v.length, 0)
}
export function mapBounds(m: ProjectMap): MapBounds {
  if (m.kind === 'streets') return readPmtilesHeader(m.tiles).bounds
  const xs = m.registration.corners.map((c) => c[0]),
    ys = m.registration.corners.map((c) => c[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
// A project can be exported while the camera is still moving to a newly added map.
export function projectCamera({ camera, maps, activeMap }: FieldProject) {
  const map = maps?.[activeMap ?? -1]
  if (!camera || !map) return camera
  const { lng, lat } = camera
  if (map.kind !== 'streets') return onSheet(map.registration, [lng, lat]) ? camera : undefined
  const [w, s, e, n] = mapBounds(map)
  return lng >= w && lng <= e && lat >= s && lat <= n ? camera : undefined
}
export function addProjectMap(p: ProjectSession, map: ProjectMap): ProjectSession {
  const maps = [...(p.maps ?? []), map]
  if (maps.length > maxMaps) throw Error('A project holds up to 16 maps.')
  if (maps.reduce((s, m) => s + mapSize(m), 0) >= bundleLimit) throw Error('Maps exceed the 256 MiB project limit.')
  return { ...p, maps, activeMap: maps.length - 1 }
}
export function withoutMap(p: ProjectSession, index: number): ProjectSession {
  const active = p.activeMap ?? -1
  return {
    ...p,
    maps: p.maps?.filter((_, i) => i !== index),
    activeMap: active === index ? -1 : active > index ? active - 1 : active,
  }
}
const bad = () => Error('Incomplete or unsupported project map. Re-export it from PGMaps.')
function assert(ok: unknown): asserts ok {
  if (!ok) throw bad()
}
/** Accept the root-only, uncompressed MVT layout the Field downloader produces.
 * Index data by local byte windows so a browser never needs a remote tile server. */
export function streetIndex(street: StreetMap) {
  const { tiles, fonts } = street
  assert(
    tiles?.length > PREFIX &&
      Array.isArray(fonts) &&
      fonts.length === fontRanges.length &&
      fonts.every((f) => f?.[0] === 10) &&
      mapSize(street) <= MAX_BYTES,
  )
  const { bounds, maxZoom } = readPmtilesHeader(tiles)
  assert(validBounds(bounds) && validDetail(maxZoom))
  const view = new DataView(tiles.buffer, tiles.byteOffset, tiles.byteLength)
  const meta = view.getUint32(32, true)
  assert(meta > 0 && meta <= 2_000_000 && meta + PREFIX < tiles.length)
  const parsed = JSON.parse(strFromU8(tiles.subarray(PREFIX, PREFIX + meta)))
  assert(
    Array.isArray(parsed?.vector_layers) &&
      parsed.attribution === ONLINE_STYLE_CREDIT &&
      Object.keys(parsed).every((k) => k === 'vector_layers' || k === 'attribution'),
  )
  let pos = 127
  function read() {
    let n = 0
    for (let i = 0; i < 5 && pos < PREFIX; i++) {
      const b = tiles[pos++]
      n += (b & 127) * 128 ** i
      if (b < 128) return n
    }
    throw bad()
  }
  const count = read()
  assert(count > 0 && count <= MAX_TILES)
  const entries: Entry[] = []
  let id = 0
  for (let i = 0; i < count; i++) {
    const delta = read()
    assert(delta > 0 && id + delta >= (4 ** firstZoom(maxZoom) - 1) / 3 && id + delta < (4 ** (maxZoom + 1) - 1) / 3)
    entries.push({ id: (id += delta), length: 0 })
  }
  for (let i = 0; i < count; i++) assert(read() === 1)
  for (const entry of entries) entry.length = read()
  const prefix = archivePrefix(entries, bounds, maxZoom, meta)
  // The writer rounds the original centre separately from the four bounds.
  const expected = new DataView(prefix.buffer)
  for (const at of [119, 123]) assert(Math.abs(view.getInt32(at, true) - expected.getInt32(at, true)) <= 1)
  assert(prefix.every((v, i) => (i >= 119 && i < 127) || tiles[i] === v))
  const index = new Map<number, Uint8Array>()
  let offset = PREFIX + meta
  for (const e of entries) {
    assert(e.length > 0 && offset + e.length <= tiles.length && tiles[offset] === 26)
    index.set(e.id, tiles.subarray(offset, offset + e.length))
    offset += e.length
  }
  assert(offset === tiles.length)
  return index
}
function checkJpeg(data: Uint8Array) {
  assert(
    data?.[0] === 255 &&
      data[1] === 216 &&
      data.length <= SHEET_LIMITS.bytes &&
      data[data.length - 2] === 255 &&
      data[data.length - 1] === 217,
  )
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let off = 2
  while (off + 8 < data.length && data[off] === 255) {
    const tag = data[off + 1],
      len = view.getUint16(off + 2)
    assert(len >= 2 && off + len + 2 <= data.length)
    if ([192, 193, 194].includes(tag)) {
      const w = view.getUint16(off + 7),
        h = view.getUint16(off + 5)
      assert(w >= 128 && h >= 128 && w <= SHEET_LIMITS.side && h <= SHEET_LIMITS.side && w * h <= SHEET_LIMITS.pixels)
      return { w, h }
    }
    off += 2 + len
  }
  throw bad()
}
export function checkProjectMap(m: ProjectMap) {
  assert(m && typeof m.name === 'string' && m.name.trim() && m.name.length <= 180)
  if (m.kind === 'streets') {
    assert(m.date === undefined || (typeof m.date === 'string' && Number.isFinite(Date.parse(m.date))))
    streetIndex(m)
  } else {
    assert((m.kind === 'pdf' || m.kind === 'geotiff') && m.registration)
    if (m.kind === 'geotiff')
      assert(
        !m.source && !m.quadrants && m.registration.page === 1 && m.registration.errorM <= SHEET_LIMITS.displacementM,
      )
    const { corners, errorM, crs, page } = m.registration
    assert(
      Array.isArray(corners) &&
        corners.length === 4 &&
        corners.every(validPoint) &&
        typeof crs === 'string' &&
        crs.length <= 160 &&
        Number.isInteger(page) &&
        page >= 1 &&
        page <= PDF_LIMITS.pages &&
        Number.isFinite(errorM) &&
        errorM >= 0 &&
        errorM <= PDF_LIMITS.registrationErrorM + SHEET_LIMITS.displacementM,
    )
    assert(validBounds(mapBounds(m)))
    const turns = corners.map(([x, y], i) => {
      const [u, v] = corners[(i + 1) % 4],
        [a, b] = corners[(i + 2) % 4]
      return (u - x) * (b - v) - (v - y) * (a - u)
    })
    assert(turns.every((t) => t < 0) || turns.every((t) => t > 0))
    const overview = checkJpeg(m.image)
    if (m.elevation) {
      const { grid, bytes } = m.elevation
      assert(
        m.kind === 'geotiff' &&
          validGrid(grid, crs) &&
          grid.width === overview.w &&
          grid.height === overview.h &&
          bytes.length === 4 * grid.width * grid.height,
      )
    }
    if (m.quadrants) {
      assert(m.quadrants.length === 4)
      const { w, h } = checkJpeg(m.quadrants[0])
      assert(Math.abs(((w / h) * overview.h) / overview.w - 1) < 0.01)
      for (const q of m.quadrants) {
        const tile = checkJpeg(q)
        assert(tile.w === w && tile.h === h)
      }
    }
    if (m.source) assert(m.source.length <= SHEET_LIMITS.bytes && strFromU8(m.source.subarray(0, 5)) === '%PDF-')
  }
}
export function projectParts(p: FieldProject) {
  const maps = p.maps ?? []
  assert(maps.length && maps.length <= maxMaps)
  const active = p.activeMap ?? -1
  assert(Number.isInteger(active) && active >= -1 && active < maps.length)
  const files: Record<string, Uint8Array> = { 'project.json': strToU8(writeProject({ ...p, maps: undefined }, true)) }
  const list = maps.map((map, i) => {
    checkProjectMap(map)
    const { name, kind } = map
    if (map.kind === 'streets') {
      files[i + '.pmtiles'] = map.tiles
      map.fonts.forEach((data, j) => (files[i + '-' + fontRanges[j] + '.pbf'] = data))
      return { name, kind, date: map.date }
    }
    files[i + '.jpg'] = map.image
    if (map.elevation) files[i + '.f32'] = map.elevation.bytes
    if (map.source) files[i + '.pdf'] = map.source
    map.quadrants?.forEach((q, j) => {
      files[i + '-q' + j + '.jpg'] = q
    })
    const { page, crs, errorM, corners } = map.registration
    return {
      name,
      kind,
      tiled: map.quadrants ? true : undefined,
      grid: map.elevation?.grid,
      registration: { page, crs, errorM, corners },
      source: !!map.source,
    }
  })
  files['maps.json'] = strToU8(
    JSON.stringify({
      format: 'pgmaps-offline-maps',
      version: maps.some((m) => m.kind === 'geotiff' && m.elevation)
        ? 4
        : maps.some((m) => m.kind === 'geotiff')
          ? 3
          : maps.some((m) => m.kind === 'pdf' && m.quadrants) || maps.length > 8
            ? 2
            : 1,
      active,
      list,
    }),
  )
  if (Object.values(files).reduce((s, d) => s + d.length + 160, 0) > bundleLimit)
    throw Error('This project exceeds 256 MiB. Remove maps or photos.')
  return storedParts(files)
}
// In-memory helpers for small projects and callers that already have the bytes.
export function bundleProject(p: FieldProject): Uint8Array {
  const parts = projectParts(p),
    bytes = new Uint8Array(parts.reduce((n, b) => n + b.length, 0))
  let at = 0
  for (const b of parts) {
    bytes.set(b, at)
    at += b.length
  }
  return bytes
}
export function openProjectFile(bytes: Uint8Array): FieldProject {
  const reader = projectReader(bytes.length)
  let next = reader.next()
  while (!next.done) next = reader.next(new Uint8Array(bytes.subarray(next.value.start, next.value.end)))
  return next.value
}
export function* projectReader(size: number): Generator<ByteRange, FieldProject, Uint8Array> {
  const files = yield* members(size)
  if (files instanceof Uint8Array) return readProject(strFromU8(files))
  const get = (name: string, limit = bundleLimit) => {
    const file = files.get(name)
    assert(file && file.length > 0 && file.length <= limit)
    files.delete(name)
    return file
  }
  const meta = JSON.parse(strFromU8(get('maps.json', 64000)))
  assert(
    meta?.format === 'pgmaps-offline-maps' &&
      (meta.version === 1 || meta.version === 2 || meta.version === 3 || meta.version === 4) &&
      Array.isArray(meta.list) &&
      meta.list.length >= 1 &&
      meta.list.length <= (meta.version === 1 ? 8 : maxMaps) &&
      Number.isInteger(meta.active) &&
      meta.active >= -1 &&
      meta.active < meta.list.length,
  )
  const maps = meta.list.map((row: Record<string, unknown>, i: number) => {
    assert(row && typeof row.name === 'string')
    const { name, kind } = row
    let m: ProjectMap
    if (kind === 'streets')
      m = {
        name,
        kind,
        date: row.date as string | undefined,
        tiles: get(i + '.pmtiles'),
        fonts: fontRanges.map((range) => get(i + '-' + range + '.pbf')),
      }
    else {
      assert(
        (kind === 'pdf' || (meta.version >= 3 && kind === 'geotiff')) &&
          (row.grid === undefined || (meta.version === 4 && kind === 'geotiff' && !!row.grid)) &&
          typeof row.source === 'boolean' &&
          (row.tiled === undefined || (meta.version >= 2 && row.tiled === true)),
      )
      const { page, crs, errorM, corners } = row.registration as PaperMap['registration']
      m = {
        name,
        kind,
        registration: { page, crs, errorM, corners },
        image: get(i + '.jpg'),
        ...(row.grid
          ? { elevation: { grid: row.grid as Elevation['grid'], bytes: get(i + '.f32', TIFF_LIMITS.samples * 4) } }
          : {}),
        quadrants: row.tiled ? [0, 1, 2, 3].map((j) => get(i + '-q' + j + '.jpg')) : undefined,
        source: row.source ? get(i + '.pdf') : undefined,
      }
    }
    checkProjectMap(m)
    return m
  })
  const project = readProject(strFromU8(get('project.json', maxFile)), true)
  assert(!files.size)
  return { ...project, maps, activeMap: meta.active }
}
