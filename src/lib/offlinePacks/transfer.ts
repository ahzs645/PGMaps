/**
 * Downloads a pack's terrain and conditions into its folder: Terrarium tiles streamed in tile-id
 * order into one PMTiles archive, slope, aspect and (optionally) baked hillshade tiles computed from
 * them into one archive each,
 * then the avalanche and weather snapshots as JSON. Every file carries the pack's generation in its
 * name, so the caller commits the pack by writing its manifest last (`generation.ts`).
 *
 * The caller passes the network, the files, the PNG decoder and a pause that lets the phone's JS
 * thread breathe between derived tiles (each costs about 100 ms on Hermes, `docs/offline-packs.md`).
 *
 * Pure: no DOM, React Native or network access.
 */
import type { TileCheckpoint } from '@/lib/fieldNotes/streetTransfer'
import type { Tile } from '@/lib/fieldNotes/streetTiles'
import { planPack, selectorShape } from './coverage'
import { generationFile } from './generation'
import {
  PACK_MAX_BYTES,
  PACK_SOURCES,
  TERRARIUM_PACK_URL,
  type ExtraSourceId,
  type LngLat,
  type PackRequest,
  type PackResource,
  type PackSelector,
} from './model'
import { PMTILES_PREFIX_BYTES, pmtilesPrefix, pmtilesTileId, type PmtilesEntry } from './pmtiles'
import { encodePng, isPng } from './png'
import {
  avalancheExpiry,
  avalanchePointUrl,
  avalancheSamplePoints,
  avalancheSnapshot,
  weatherExpiry,
  weatherSnapshot,
  weatherSnapshotUrl,
  weatherStaleAt,
} from './snapshots'
import { AVALANCHE_AREAS_URL, AVALANCHE_PRODUCTS_URL, readAvalancheRegions, regionPoints } from './avalancheOffer'
import { DEM_TILE, deriveTile, elevationRange, isDerivedKind, terrariumElevations, type DecodePng } from './terrain'

/** Checkpoint version for elevation tiles: the AWS Terrarium set does not change between downloads. */
export const DEM_CHECKPOINT_VERSION = 'dem_terrarium_v1'

export interface PackArchive {
  append(body: Uint8Array): Promise<void>
  /** Writes the 16 KiB prefix over the bytes reserved at the start and closes the file. */
  finish(prefix: Uint8Array): Promise<void>
}

export interface PackIO {
  /** A tile or file's bytes; null where the host has no tile (204, 404). Throws on any other failure. */
  get(url: string): Promise<Uint8Array | null>
  getJson(url: string): Promise<unknown>
  archive(file: string): Promise<PackArchive>
  write(file: string, body: Uint8Array): Promise<void>
  decodePng: DecodePng
  checkpoint?: TileCheckpoint
  /** Called between derived tiles so the UI can draw. */
  breathe?(): Promise<void>
  now(): Date
}

export interface PackDownload {
  selector: PackSelector
  request: PackRequest
  generation: number
  /** Download only these (a repair or a refresh); the rest of the request is left alone. */
  only?: readonly ExtraSourceId[]
}

export type PackProgress = { done: number; total: number; bytes: number }

const encoder = new TextEncoder()

function fill(template: string, t: Pick<Tile, 'z' | 'x' | 'y'>) {
  return template.replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y))
}

/** Terrain and conditions for one pack. Returns the resources in download order. */
export async function transferPack(
  download: PackDownload,
  io: PackIO,
  signal: AbortSignal,
  onProgress: (p: PackProgress) => void,
): Promise<PackResource[]> {
  const { selector, generation } = download
  const plan = planPack(selector, download.request)
  if (plan.problem) throw Error(plan.problem)
  const wanted = (s: ExtraSourceId) => !download.only || download.only.includes(s)
  const sources = plan.sources.filter((s) => wanted(s.source))
  const derivedKinds = sources.map((s) => s.source).filter(isDerivedKind)
  const elevationPlan = plan.sources.find((s) => s.source === 'elevation')
  // Derived layers need the elevation tiles even when only they are being repaired.
  const needElevation = !!elevationPlan && (wanted('elevation') || derivedKinds.length > 0)
  const total =
    (needElevation ? elevationPlan.count : 0) +
    sources.reduce((n, s) => n + (isDerivedKind(s.source) ? s.count : 0), 0) +
    sources.filter((s) => PACK_SOURCES[s.source].kind === 'snapshot').length
  let done = 0,
    bytes = 0
  const check = () => {
    if (signal.aborted) throw Error('Cancelled')
  }
  const report = () => {
    check()
    onProgress({ done, total, bytes })
  }
  const add = (n: number) => {
    bytes += n
    if (bytes > PACK_MAX_BYTES)
      throw Error(`Terrain and conditions exceed ${PACK_MAX_BYTES / 1e6} MB. Choose a smaller area.`)
  }
  const resources: PackResource[] = []
  const derivedMin = Math.min(...derivedKinds.map((k) => PACK_SOURCES[k].minZoom!), PACK_SOURCES.slope.minZoom!)
  /** Raw elevation PNGs at the derived zooms, kept to draw the derived layers after the archive is written. */
  const kept = new Map<number, Uint8Array>()
  report()

  if (needElevation) {
    const info = PACK_SOURCES.elevation
    const file = generationFile('elevation', generation, 'pmtiles')
    // Written to the folder only when elevation itself was asked for; a derived repair just reads the tiles.
    const archive = wanted('elevation') ? await io.archive(file) : undefined
    const metadata = encoder.encode(JSON.stringify({ attribution: info.credit, encoding: 'terrarium' }))
    if (archive) {
      add(PMTILES_PREFIX_BYTES + metadata.length)
      await archive.append(new Uint8Array(PMTILES_PREFIX_BYTES))
      await archive.append(metadata)
    }
    const entries: PmtilesEntry[] = []
    const tiles = elevationPlan.tiles
    // Two requests at a time, written in tile-id order.
    for (let i = 0; i < tiles.length; i += 2) {
      const pair = tiles.slice(i, i + 2)
      const bodies = await Promise.all(
        pair.map(async (t) => {
          const cached = await io.checkpoint?.read(DEM_CHECKPOINT_VERSION, t.id)
          if (cached && (!cached.length || isPng(cached))) return cached
          check()
          return (await io.get(fill(TERRARIUM_PACK_URL, t))) ?? new Uint8Array()
        }),
      )
      check()
      for (const [j, body] of bodies.entries()) {
        const t = pair[j]
        if (body.length && !isPng(body)) throw Error('The elevation server returned an invalid tile.')
        await io.checkpoint?.save(DEM_CHECKPOINT_VERSION, t.id, body)
        done++
        if (!body.length) continue
        if (t.z >= derivedMin) kept.set(t.id, body)
        if (!archive) continue
        add(body.length)
        entries.push({ id: t.id, length: body.length })
        await archive.append(body)
      }
      report()
    }
    if (archive) {
      // Bands are spread across the ground the derived zooms cover (a few tiles at the lowest of them).
      const range = elevationRange(
        [...kept.entries()]
          .filter(([id]) => id < pmtilesTileId(derivedMin + 1, 0, 0))
          .map(([, body]) => terrariumElevations(io.decodePng(body))),
      )
      const { bounds } = selectorShape(selector)
      await archive.finish(
        pmtilesPrefix(entries, {
          tileType: 'png',
          minZoom: info.minZoom!,
          maxZoom: info.maxZoom!,
          bounds,
          metadataLength: metadata.length,
        }),
      )
      resources.push({
        source: 'elevation',
        kind: 'tiles',
        file,
        bytes: PMTILES_PREFIX_BYTES + metadata.length + entries.reduce((n, e) => n + e.length, 0),
        tiles: entries.length,
        minZoom: info.minZoom,
        maxZoom: info.maxZoom,
        revision: 'aws-terrarium',
        fetchedAt: io.now().toISOString(),
        range,
        credit: info.credit,
        licence: info.licence,
      })
    }
  }

  // Derived layers from the kept elevation tiles, decoded on demand with a small cache: tile-id
  // order walks the Hilbert curve, so neighbours are usually still decoded.
  const decoded = new Map<number, Float32Array | null>()
  const elevations = (z: number, x: number, y: number) => {
    const n = 2 ** z
    if (y < 0 || y >= n) return null
    const id = pmtilesTileId(z, ((x % n) + n) % n, y)
    let value = decoded.get(id)
    if (value === undefined) {
      const body = kept.get(id)
      value = body ? terrariumElevations(io.decodePng(body)) : null
      decoded.set(id, value)
      if (decoded.size > 24) decoded.delete(decoded.keys().next().value!)
    } else {
      decoded.delete(id)
      decoded.set(id, value)
    }
    return value
  }
  for (const kind of derivedKinds) {
    const info = PACK_SOURCES[kind]
    const tiles = sources.find((s) => s.source === kind)!.tiles
    const file = generationFile(kind, generation, 'pmtiles')
    const archive = await io.archive(file)
    const metadata = encoder.encode(JSON.stringify({ attribution: info.credit }))
    add(PMTILES_PREFIX_BYTES + metadata.length)
    await archive.append(new Uint8Array(PMTILES_PREFIX_BYTES))
    await archive.append(metadata)
    const entries: PmtilesEntry[] = []
    for (const t of tiles) {
      check()
      const png = elevations(t.z, t.x, t.y)
        ? deriveTile(kind, t.z, t.y, (dx, dy) => elevations(t.z, t.x + dx, t.y + dy))
        : null
      done++
      if (png) {
        add(png.length)
        entries.push({ id: t.id, length: png.length })
        await archive.append(png)
      }
      if (done % 4 === 0) {
        report()
        await io.breathe?.()
      }
    }
    if (!entries.length) {
      // Flat ground everywhere (no slope class): keep one clear tile so the archive is valid.
      const id = tiles[0]?.id
      if (id === undefined) throw Error('No terrain tiles for this area.')
      const clear = encodePng(new Uint8Array(DEM_TILE * DEM_TILE * 4), DEM_TILE, DEM_TILE)
      add(clear.length)
      entries.push({ id, length: clear.length })
      await archive.append(clear)
    }
    const { bounds } = selectorShape(selector)
    await archive.finish(
      pmtilesPrefix(entries, {
        tileType: 'png',
        minZoom: info.minZoom!,
        maxZoom: info.maxZoom!,
        bounds,
        metadataLength: metadata.length,
      }),
    )
    resources.push({
      source: kind,
      kind: 'tiles',
      file,
      bytes: PMTILES_PREFIX_BYTES + metadata.length + entries.reduce((n, e) => n + e.length, 0),
      tiles: entries.length,
      minZoom: info.minZoom,
      maxZoom: info.maxZoom,
      revision: 'aws-terrarium',
      fetchedAt: io.now().toISOString(),
      credit: info.credit,
      licence: info.licence,
    })
    report()
  }
  kept.clear()
  decoded.clear()

  const { bounds } = selectorShape(selector)
  if (sources.some((s) => s.source === 'avalanche')) {
    const info = PACK_SOURCES.avalanche
    const payloads: unknown[] = []
    // A point inside each region the area overlaps (the offer's own test), then the centre and corners as before
    // in case the region list cannot be read; avalancheSnapshot keeps one payload per forecast.
    let inRegions: LngLat[] = []
    try {
      inRegions = regionPoints(
        readAvalancheRegions(await io.getJson(AVALANCHE_AREAS_URL), await io.getJson(AVALANCHE_PRODUCTS_URL)),
        selector,
      )
    } catch {
      inRegions = []
    }
    for (const point of [...inRegions, ...avalancheSamplePoints(bounds)]) {
      check()
      payloads.push(await io.getJson(avalanchePointUrl(point)))
    }
    const fetchedAt = io.now()
    const snapshot = avalancheSnapshot(payloads, fetchedAt)
    const body = encoder.encode(JSON.stringify(snapshot))
    const file = generationFile('avalanche', generation, 'json')
    add(body.length)
    await io.write(file, body)
    done++
    resources.push({
      source: 'avalanche',
      kind: 'snapshot',
      file,
      bytes: body.length,
      revision: snapshot.payloads.map((p) => (p as { id?: unknown })?.id).join(',') || undefined,
      fetchedAt: snapshot.fetchedAt,
      // No forecast area: nothing to expire, and nothing coloured to mislead.
      expiresAt: avalancheExpiry(snapshot),
      credit: info.credit,
      licence: info.licence,
      note: snapshot.payloads.length ? undefined : 'No Avalanche Canada forecast area covers this pack.',
    })
    report()
  }
  if (sources.some((s) => s.source === 'weather')) {
    const info = PACK_SOURCES.weather
    const centre: LngLat = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]
    check()
    const payload = await io.getJson(weatherSnapshotUrl(centre))
    const snapshot = weatherSnapshot(payload, centre, io.now())
    const body = encoder.encode(JSON.stringify(snapshot))
    const file = generationFile('weather', generation, 'json')
    add(body.length)
    await io.write(file, body)
    done++
    resources.push({
      source: 'weather',
      kind: 'snapshot',
      file,
      bytes: body.length,
      revision: snapshot.fetchedAt,
      fetchedAt: snapshot.fetchedAt,
      staleAt: weatherStaleAt(snapshot),
      expiresAt: weatherExpiry(snapshot),
      credit: info.credit,
      licence: info.licence,
    })
    report()
  }
  check()
  return resources
}
