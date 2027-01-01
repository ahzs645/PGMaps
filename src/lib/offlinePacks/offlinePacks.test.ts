import { describe, expect, it } from 'vitest'
import { decode } from 'fast-png'
import { PMTiles, type Source } from 'pmtiles'
import { readPmtilesHeader, archivePrefix } from '@/lib/fieldNotes/streetTiles'
import { SLOPE_ANGLE_CLASSES, ASPECT_COLORS } from '@pgmaps/geo-toolkit/terrain/analysis'
import { corridorPolygon, planPack, selectorShape, selectorTiles, thinLine } from './coverage'
import { packFreshness, resourceFreshness } from './expiry'
import {
  generationFile,
  nextGeneration,
  orphanFiles,
  parseGenerationFile,
  previousGeneration,
  restoreGeneration,
  NEXT_MANIFEST,
} from './generation'
import { jobTransition, packUpdates, plannedJob, repairSources, validatePack } from './jobs'
import { packSummary, readPack, validPack, type Pack, type PackResource, type PackSelector } from './model'
import { PMTILES_PREFIX_BYTES, pmtilesPrefix, pmtilesTileId } from './pmtiles'
import { encodePng, isPng } from './png'
import {
  EXPIRED_RATING_COLOUR,
  avalancheExpiry,
  avalancheSnapshot,
  avalancheView,
  weatherExpiry,
  weatherSnapshot,
  weatherView,
} from './snapshots'
import { withPackTerrain } from './style'
import {
  borderedElevations,
  deriveTile,
  elevationRange,
  hillshadeRgba,
  terrariumElevations,
  terrainLegend,
} from './terrain'
import { DEM_CHECKPOINT_VERSION, transferPack, type PackIO } from './transfer'

const PG: PackSelector = { kind: 'bounds', bounds: [-122.8, 53.88, -122.7, 53.94] }
const decodePng = (bytes: Uint8Array) => {
  const image = decode(bytes)
  return {
    width: image.width,
    height: image.height,
    channels: image.channels,
    data: image.data,
    palette: image.palette,
  }
}

/** A Terrarium tile of a plane rising `rise` metres per pixel to the east from `base`. */
function terrariumTile(base: number, rise: number): Uint8Array {
  const rgba = new Uint8Array(256 * 256 * 4)
  for (let row = 0; row < 256; row++)
    for (let col = 0; col < 256; col++) {
      const v = base + col * rise + 32768
      const p = (row * 256 + col) * 4
      rgba[p] = Math.floor(v / 256)
      rgba[p + 1] = Math.floor(v) % 256
      rgba[p + 2] = Math.round((v % 1) * 256)
      rgba[p + 3] = 255
    }
  return encodePng(rgba, 256, 256)
}

function memorySource(bytes: Uint8Array): Source {
  return {
    getKey: () => 'memory',
    getBytes: async (offset: number, length: number) => ({
      data: bytes.slice(offset, offset + length).buffer,
    }),
  }
}

describe('pmtiles', () => {
  it('writes an archive the pmtiles reader opens, with the tile type and zooms asked for', async () => {
    const tiles = [
      { z: 10, x: 162, y: 329 },
      { z: 11, x: 325, y: 658 },
    ].map((t) => ({ ...t, id: pmtilesTileId(t.z, t.x, t.y) }))
    tiles.sort((a, b) => a.id - b.id)
    const bodies = tiles.map((_, i) => encodePng(new Uint8Array(256 * 256 * 4).fill(i * 40 + 10), 256, 256))
    const metadata = new TextEncoder().encode('{"attribution":"test"}')
    const prefix = pmtilesPrefix(
      tiles.map((t, i) => ({ id: t.id, length: bodies[i].length })),
      { tileType: 'png', minZoom: 10, maxZoom: 11, bounds: [-123, 53, -122, 54], metadataLength: metadata.length },
    )
    const file = new Uint8Array(PMTILES_PREFIX_BYTES + metadata.length + bodies.reduce((n, b) => n + b.length, 0))
    file.set(prefix)
    file.set(metadata, PMTILES_PREFIX_BYTES)
    let at = PMTILES_PREFIX_BYTES + metadata.length
    for (const b of bodies) {
      file.set(b, at)
      at += b.length
    }
    expect(readPmtilesHeader(file)).toMatchObject({ tileType: 'png', minZoom: 10, maxZoom: 11 })
    const archive = new PMTiles(memorySource(file))
    const tile = await archive.getZxy(11, 325, 658)
    expect(new Uint8Array(tile!.data)).toEqual(bodies[tiles.findIndex((t) => t.z === 11)])
    expect(await archive.getMetadata()).toEqual({ attribution: 'test' })
  })

  it('keeps the street basemap prefix an MVT archive from the first street zoom', () => {
    const prefix = archivePrefix([{ id: pmtilesTileId(6, 10, 20), length: 5 }], [-123, 53, -122, 54], 12, 2)
    expect(readPmtilesHeader(prefix)).toMatchObject({ tileType: 'mvt', minZoom: 6, maxZoom: 12 })
  })
})

describe('selectors and coverage', () => {
  it('buffers a corridor into capsules that cover the line and its width, never a hole at a bend', () => {
    const line: [number, number][] = [
      [-122.75, 53.9],
      [-122.65, 53.9],
      [-122.65, 53.97],
    ]
    const corridor = corridorPolygon(line, 500)
    expect(corridor.coordinates).toHaveLength(2)
    const { bounds } = selectorShape({ kind: 'corridor', line, bufferMetres: 500 })
    // 500 m is about 0.0045° of latitude and 0.0076° of longitude at 54° N.
    expect(bounds[1]).toBeCloseTo(53.9 - 0.0045, 3)
    expect(bounds[0]).toBeCloseTo(-122.75 - 0.0076, 3)
    const corridorTiles = selectorTiles({ kind: 'corridor', line, bufferMetres: 500 }, 12, 14)
    const boxTiles = selectorTiles({ kind: 'bounds', bounds }, 12, 14)
    expect(corridorTiles.count).toBeGreaterThan(0)
    expect(corridorTiles.count).toBeLessThan(boxTiles.count)
    // The tile under the bend is covered.
    const n = 2 ** 14
    const x = Math.floor(((-122.65 + 180) / 360) * n)
    const y = Math.floor(((1 - Math.asinh(Math.tan((53.9 * Math.PI) / 180)) / Math.PI) / 2) * n)
    expect(corridorTiles.tiles.some((t) => t.z === 14 && t.x === x && t.y === y)).toBe(true)
  })

  it('thins a dense line but keeps its ends', () => {
    const line = Array.from({ length: 100 }, (_, i) => [-122.7 + i * 0.00001, 53.9] as [number, number])
    const thin = thinLine(line, 50)
    expect(thin[0]).toEqual(line[0])
    expect(thin[thin.length - 1]).toEqual(line[99])
    expect(thin.length).toBeLessThan(10)
  })

  it('plans elevation whenever a derived layer is asked for, and refuses an area past the tile limit', () => {
    const plan = planPack(PG, { slope: true, weather: true })
    expect(plan.sources.map((s) => s.source)).toEqual(['elevation', 'slope', 'weather'])
    expect(plan.problem).toBeUndefined()
    expect(plan.estimateBytes).toBeGreaterThan(0)
    const huge = planPack({ kind: 'bounds', bounds: [-130, 48, -114, 60] }, { elevation: true })
    expect(huge.problem).toMatch(/tiles/)
  })
})

describe('png', () => {
  it('writes indexed PNGs for classed tiles and RGBA past 256 colours, both decodable', () => {
    const classed = new Uint8Array(64 * 64 * 4)
    for (let i = 0; i < 64 * 64; i++) classed.set(i % 3 ? [242, 215, 44, 255] : [0, 0, 0, 0], i * 4)
    const indexed = encodePng(classed, 64, 64)
    expect(isPng(indexed)).toBe(true)
    const back = decode(indexed)
    expect(back.palette).toHaveLength(2)
    const many = new Uint8Array(32 * 32 * 4).map((_, i) => [(i >> 2) % 256, i >> 10, 7, 255][i % 4])
    const rgba = decode(encodePng(many, 32, 32))
    expect(rgba.channels).toBe(4)
    expect(Array.from(rgba.data)).toEqual(Array.from(many))
  })
})

describe('terrain', () => {
  it('derives slope classes from a plane and seams tiles with their neighbours', () => {
    // A z12 pixel near 54° N is about 22.5 m: a rise of 14 m a pixel is about 32°.
    const elevations = terrariumElevations(decodePng(terrariumTile(600, 14)))
    expect(elevations[0]).toBeCloseTo(600, 1)
    expect(elevations[255]).toBeCloseTo(600 + 255 * 14, 1)
    const png = deriveTile('slope', 12, 1316, () => elevations)!
    const image = decode(png)
    const pixel = (i: number) => {
      const index = image.data[i]
      return image.palette![index]
    }
    const band = SLOPE_ANGLE_CLASSES.find((c) => c.min === 30)!
    const hex =
      '#' +
      pixel(128 * 256 + 128)
        .slice(0, 3)
        .map((v) => v.toString(16).padStart(2, '0'))
        .join('')
    expect(hex).toBe(band.color)
    // The plane rises to the east, so the ground faces west.
    const aspect = decode(deriveTile('aspect', 12, 1316, () => elevations)!)
    const a = aspect.palette![aspect.data[128 * 256 + 128]]
    expect(
      '#' +
        a
          .slice(0, 3)
          .map((v) => v.toString(16).padStart(2, '0'))
          .join(''),
    ).toBe(ASPECT_COLORS.W)
  })

  it('borders a tile with its neighbours and leaves the pack edge missing', () => {
    const centre = new Float32Array(4 * 4).fill(1)
    const east = new Float32Array(4 * 4).fill(2)
    const grid = borderedElevations((dx, dy) => (dx === 0 && dy === 0 ? centre : dx === 1 && dy === 0 ? east : null), 4)
    expect(grid[1 * 6 + 5]).toBe(2)
    expect(Number.isNaN(grid[0])).toBe(true)
    expect(grid[1 * 6 + 1]).toBe(1)
  })

  it('bakes hillshade that meets its neighbours without a seam, and no tile for flat ground', () => {
    // Rolling ground across two tiles side by side, in the tiles' own pixels.
    const size = 64
    const ground = (x: number, y: number) => 400 + 60 * Math.sin(x / 23) + 40 * Math.cos(y / 17)
    const tileAt = (tx: number, ty: number) => {
      const t = new Float32Array(size * size)
      for (let row = 0; row < size; row++)
        for (let col = 0; col < size; col++) t[row * size + col] = ground(tx * size + col, ty * size + row)
      return t
    }
    const shade = (tx: number, neighbours: boolean) =>
      hillshadeRgba(
        borderedElevations(
          (dx, dy) => (dx === 0 && dy === 0 ? tileAt(tx, 0) : neighbours ? tileAt(tx + dx, dy) : null),
          size,
        ),
        20,
        size,
      )
    /** The largest jump in alpha between two columns next to each other, with `edge` the step across the tile edge. */
    const jumps = (west: Uint8ClampedArray, east: Uint8ClampedArray) => {
      let inside = 0,
        edge = 0
      for (let row = 0; row < size; row++) {
        const a = (col: number) =>
          col < size
            ? west[(row * size + col) * 4 + 3] * (west[(row * size + col) * 4] === 255 ? 1 : -1)
            : east[(row * size + col - size) * 4 + 3] * (east[(row * size + col - size) * 4] === 255 ? 1 : -1)
        for (let col = size - 8; col < size + 7; col++) {
          const step = Math.abs(a(col + 1) - a(col))
          if (col === size - 1) edge = Math.max(edge, step)
          else inside = Math.max(inside, step)
        }
      }
      return { inside, edge }
    }
    const seamless = jumps(shade(0, true), shade(1, true))
    expect(seamless.edge).toBeLessThanOrEqual(seamless.inside)
    // Without the neighbours' border the edge column falls back to one-sided differences (the seam
    // MapLibre Native shows); the inside of the tile is the same either way.
    const alone = shade(0, false),
      joined = shade(0, true)
    const differs = (col: number) => {
      let n = 0
      for (let row = 1; row < size - 1; row++)
        if (alone[(row * size + col) * 4 + 3] !== joined[(row * size + col) * 4 + 3]) n++
      return n
    }
    expect(differs(size - 1)).toBeGreaterThan(size / 4)
    expect(differs(size - 2)).toBe(0)
    expect(deriveTile('hillshade', 12, 1316, () => new Float32Array(256 * 256).fill(800))).toBeNull()
    // Ground rising to the east faces west, toward the light: a white highlight.
    const west = decode(
      deriveTile('hillshade', 12, 1316, () => terrariumElevations(decodePng(terrariumTile(600, 14))))!,
    )
    const px = west.palette
      ? west.palette[west.data[128 * 256 + 128]]
      : Array.from(west.data.slice((128 * 256 + 128) * 4, (128 * 256 + 128) * 4 + 4))
    expect(px.slice(0, 3)).toEqual([255, 255, 255])
    expect(px[3]).toBeGreaterThan(0)
  })

  it('rounds the elevation range out to 50 m and lists legends', () => {
    expect(elevationRange([Float32Array.of(612, 1288, NaN)])).toEqual([600, 1300])
    expect(terrainLegend('elevation', [600, 1300])[0].label).toBe('600 m')
    expect(terrainLegend('slope').length).toBe(SLOPE_ANGLE_CLASSES.length)
  })
})

const avalanchePayload = (id: string, validUntil: string | null) => ({
  id,
  url: 'https://avalanche.ca/forecasts/' + id,
  area: { id: 'area-' + id, name: 'Cariboos' },
  report: {
    title: 'Cariboos',
    dateIssued: '2026-12-18T23:00:00Z',
    validUntil,
    timezone: 'America/Vancouver',
    dangerRatings: [
      {
        date: { value: '2026-12-19T23:00:00Z', display: 'Saturday' },
        ratings: {
          alp: { rating: { value: 'considerable', display: '3 - Considerable' } },
          tln: { rating: { value: 'moderate', display: '2 - Moderate' } },
          btl: { rating: { value: 'low', display: '1 - Low' } },
        },
      },
    ],
  },
})

describe('snapshots', () => {
  it('greys an avalanche forecast once its valid-until passes, never showing its danger colours as current', () => {
    const snapshot = avalancheSnapshot(
      [avalanchePayload('a', '2026-12-19T23:00:00Z'), avalanchePayload('a', '2026-12-19T23:00:00Z'), { id: '' }],
      new Date('2026-12-19T18:00:00Z'),
    )
    expect(snapshot.payloads).toHaveLength(1)
    expect(avalancheExpiry(snapshot)).toBe('2026-12-19T23:00:00.000Z')
    const format = (iso: string) => iso.slice(0, 16)
    const before = avalancheView(snapshot, new Date('2026-12-19T20:00:00Z'), format)[0]
    expect(before.expired).toBe(false)
    expect(before.days[0].bands[0].colour).not.toBe(EXPIRED_RATING_COLOUR)
    expect(before.days[0].date).toBe('2026-12-19T23:00:00Z')
    const after = avalancheView(snapshot, new Date('2026-12-20T01:00:00Z'), format)[0]
    expect(after.expired).toBe(true)
    expect(after.status).toBe('Expired · was valid until 2026-12-19T23:00')
    expect(after.days[0].bands.every((b) => b.colour === EXPIRED_RATING_COLOUR)).toBe(true)
    // A forecast with no valid-until lasts a day from its issue and is then expired.
    expect(avalancheExpiry(avalancheSnapshot([avalanchePayload('b', null)], new Date()))).toBe(
      '2026-12-19T23:00:00.000Z',
    )
  })

  it('labels a weather snapshot with its fetch time, marks it stale after three hours and expires it after the last day', () => {
    const payload = {
      utc_offset_seconds: -8 * 3600,
      current: { temperature_2m: -4, time: '2026-12-19T10:00', weather_code: 3, is_day: 1 },
      daily: {
        time: ['2026-12-19', '2026-12-20'],
        weather_code: [3, 71],
        temperature_2m_max: [-2, -5],
        temperature_2m_min: [-9, -12],
        precipitation_sum: [0, 4],
        sunset: ['2026-12-19T15:55', '2026-12-20T15:55'],
      },
    }
    const snapshot = weatherSnapshot(payload, [-122.75, 53.91], new Date('2026-12-19T18:00:00Z'))
    expect(weatherExpiry(snapshot)).toBe('2026-12-21T08:00:00.000Z')
    const fresh = weatherView(snapshot, new Date('2026-12-19T19:00:00Z'), (iso) => iso)
    expect(fresh.stale).toBe(false)
    expect(fresh.then.at).toBe('10:00 am')
    const old = weatherView(snapshot, new Date('2026-12-20T20:00:00Z'), (iso) => iso)
    expect(old.stale).toBe(true)
    expect(old.expired).toBe(false)
    expect(old.days.map((d) => d.past)).toEqual([true, false])
    expect(() => weatherSnapshot({}, [0, 0], new Date())).toThrow()
  })
})

const resource = (source: PackResource['source'], extra: Partial<PackResource> = {}): PackResource => ({
  source,
  kind: source === 'avalanche' || source === 'weather' ? 'snapshot' : 'tiles',
  file: generationFile(source, 1, source === 'avalanche' || source === 'weather' ? 'json' : 'pmtiles'),
  bytes: 100,
  fetchedAt: '2026-12-19T18:00:00Z',
  credit: 'test',
  ...extra,
})
const pack = (resources: PackResource[]): Pack => ({
  format: 1,
  id: 'p',
  name: 'Pack',
  selector: PG,
  bounds: [-122.8, 53.88, -122.7, 53.94],
  createdAt: '2026-12-19T18:00:00Z',
  generation: 1,
  budgetBytes: 80_000_000,
  resources,
})

describe('lifecycle', () => {
  it('moves a job through its states and ignores events that do not apply', () => {
    let job = plannedJob()
    job = jobTransition(job, { type: 'start', total: 10 })
    job = jobTransition(job, { type: 'progress', done: 4, bytes: 400 })
    expect(job).toMatchObject({ status: 'downloading', done: 4 })
    job = jobTransition(job, { type: 'pause' })
    expect(jobTransition(job, { type: 'progress', done: 6, bytes: 600 })).toBe(job)
    job = jobTransition(jobTransition(job, { type: 'resume' }), { type: 'fail', error: 'offline' })
    expect(job.status).toBe('failed')
    job = jobTransition(jobTransition(job, { type: 'retry' }), { type: 'finish' })
    expect(job).toMatchObject({ status: 'ready', done: 10, error: undefined })
    expect(jobTransition(job, { type: 'finish' })).toBe(job)
  })

  it('validates files, repairs derived layers with their elevation and lists orphans', () => {
    const p = pack([resource('elevation'), resource('slope'), resource('weather')])
    const magic = Uint8Array.of(80, 77, 84, 105, 108, 101, 115, 3)
    const ok = validatePack(p, [
      { name: 'elevation.g1.pmtiles', size: 100, head: magic },
      { name: 'slope.g1.pmtiles', size: 100, head: magic },
      { name: 'weather.g1.json', size: 100 },
      { name: 'slope.g2.pmtiles', size: 7 },
      { name: 'map.pmtiles', size: 9 },
    ])
    expect(ok).toEqual({ ok: true, broken: [], orphans: ['slope.g2.pmtiles'] })
    const broken = validatePack(p, [
      { name: 'elevation.g1.pmtiles', size: 50, head: magic },
      { name: 'slope.g1.pmtiles', size: 100, head: magic },
    ])
    expect(broken.broken).toEqual(['elevation', 'weather'])
    expect(repairSources(p, broken)).toEqual(['elevation', 'slope', 'weather'])
  })

  it('swaps a generation by naming new files and listing the old ones to delete', () => {
    const p = pack([resource('elevation'), resource('weather')])
    const fresh = resource('weather', { file: generationFile('weather', 2, 'json') })
    const { pack: next, obsolete } = nextGeneration(p, [fresh])
    expect(next.generation).toBe(2)
    expect(next.resources.map((r) => r.file)).toEqual(['elevation.g1.pmtiles', 'weather.g2.json'])
    expect(obsolete).toEqual(['weather.g1.json'])
    expect(orphanFiles(p, ['weather.g2.json', NEXT_MANIFEST, 'records.json'])).toEqual([
      'weather.g2.json',
      NEXT_MANIFEST,
    ])
    expect(parseGenerationFile('elevation.g12.pmtiles')).toEqual({ source: 'elevation', generation: 12 })
  })

  it('keeps the forecasts a refresh replaced, never a second tile archive, and puts them back', () => {
    const p = pack([resource('elevation'), resource('slope'), resource('avalanche'), resource('weather')])
    const kept = previousGeneration(p, ['elevation', 'slope', 'weather'], ['elevation'])!
    expect(kept.resources.map((r) => r.source)).toEqual(['avalanche', 'weather'])
    expect(previousGeneration(pack([resource('elevation')]), ['elevation'], [])).toBeUndefined()
    const { pack: next } = nextGeneration(p, [resource('weather', { file: 'weather.g2.json' })])
    expect(orphanFiles(next, ['weather.g1.json', 'weather.g2.json', 'weather.g3.json'], kept)).toEqual([
      'weather.g3.json',
    ])
    // Avalanche was not replaced: there is no earlier copy to go back to.
    expect(restoreGeneration(next, kept, ['avalanche'], () => true)).toBeUndefined()
    expect(restoreGeneration(next, kept, ['weather'], () => false)).toBeUndefined()
    const back = restoreGeneration(next, kept, ['avalanche', 'weather'], () => true)!
    expect(back.restored).toEqual(['weather'])
    expect(back.pack.generation).toBe(3)
    expect(back.pack.resources.map((r) => r.file)).toContain('weather.g1.json')
  })

  it('expires forecasts, keeps terrain permanent and reports dated snapshots as changed once old', () => {
    const now = new Date('2026-12-20T00:00:00Z')
    expect(resourceFreshness(resource('elevation'), now)).toBe('permanent')
    expect(resourceFreshness(resource('avalanche', { expiresAt: '2026-12-19T23:00:00Z' }), now)).toBe('expired')
    expect(resourceFreshness(resource('weather', { staleAt: '2026-12-19T21:00:00Z' }), now)).toBe('stale')
    const p = pack([
      resource('elevation'),
      resource('avalanche', { expiresAt: '2026-12-19T23:00:00Z' }),
      resource('weather', { staleAt: '2026-12-20T03:00:00Z', expiresAt: '2026-12-22T08:00:00Z' }),
    ])
    expect(packUpdates(p, now).map((u) => u.status)).toEqual(['same', 'changed', 'same'])
    const summary = packSummary(p)
    expect(summary).toMatchObject({ sources: ['elevation', 'avalanche', 'weather'], expiresAt: '2026-12-19T23:00:00Z' })
    expect(packFreshness(summary, now)).toBe('expired')
    expect(validPack(p)).toBe(true)
    expect(readPack(JSON.stringify(p))).toEqual(p)
    expect(() => readPack('{"format":1}')).toThrow(/incomplete/)
  })
})

describe('style', () => {
  it('puts the terrain over land cover and under water, roads and labels', () => {
    const style = {
      version: 8,
      sources: { area: {} },
      layers: [
        { id: 'background', type: 'background' },
        { id: 'area-landcover', type: 'fill' },
        { id: 'area-water', type: 'fill' },
        { id: 'area-place', type: 'symbol' },
      ],
    }
    const out = withPackTerrain(
      style,
      { elevation: 'file:///e.pmtiles', slope: 'file:///s.pmtiles', range: [600, 1300] },
      { hillshade: true, overlay: 'slope' },
    )
    expect(out.layers.map((l) => l.id)).toEqual([
      'background',
      'area-landcover',
      'pack-hillshade',
      'pack-slope',
      'area-water',
      'area-place',
    ])
    expect(out.sources).toMatchObject({
      'pack-dem': { type: 'raster-dem', url: 'pmtiles://file:///e.pmtiles', encoding: 'terrarium' },
      'pack-slope': { type: 'raster', tileSize: 256 },
    })
    const relief = withPackTerrain(
      style,
      { elevation: 'file:///e.pmtiles' },
      { hillshade: false, overlay: 'elevation' },
    )
    expect(relief.layers[2]).toMatchObject({ id: 'pack-elevation', type: 'color-relief' })
    expect(withPackTerrain(style, {}, { hillshade: true, overlay: 'slope' })).toBe(style)
    // A pack without baked hillshade (every pack written before it existed) keeps the native layer at every zoom.
    expect(out.layers.find((l) => l.id === 'pack-hillshade')).not.toHaveProperty('maxzoom')
  })

  it('draws baked hillshade at its own zooms and the native layer only below them', () => {
    const style = {
      version: 8,
      sources: {} as Record<string, unknown>,
      layers: [{ id: 'background', type: 'background' }],
    }
    const files = {
      elevation: 'file:///e.pmtiles',
      hillshade: 'file:///h.pmtiles',
      derivedMinZoom: 10,
      derivedMaxZoom: 12,
    }
    const out = withPackTerrain(style, files, { hillshade: true, overlay: 'none' })
    expect(out.layers.slice(1)).toMatchObject([
      { id: 'pack-hillshade', type: 'hillshade', maxzoom: 10 },
      { id: 'pack-baked-hillshade', type: 'raster', source: 'pack-baked-hillshade', minzoom: 10 },
    ])
    expect(out.sources['pack-baked-hillshade']).toMatchObject({ type: 'raster', url: 'pmtiles://file:///h.pmtiles' })
    expect(withPackTerrain(style, files, { hillshade: false, overlay: 'none' })).toBe(style)
  })

  it('still reads a pack written before baked hillshade, and one that holds it', () => {
    // A manifest as the app wrote it before the hillshade source existed.
    const before = JSON.stringify(
      pack([resource('elevation', { minZoom: 8, maxZoom: 12 }), resource('slope', { minZoom: 10, maxZoom: 12 })]),
    )
    expect(readPack(before).resources.map((r) => r.source)).toEqual(['elevation', 'slope'])
    const withShade = pack([resource('elevation'), resource('hillshade', { minZoom: 10, maxZoom: 12 })])
    expect(validPack(withShade)).toBe(true)
    // Several avalanche regions list every forecast they hold.
    expect(validPack(pack([resource('avalanche', { revision: 'a1b2c3d4'.repeat(100) })]))).toBe(true)
    // A broken elevation archive takes the baked hillshade with it on repair.
    expect(repairSources(withShade, { ok: false, broken: ['elevation'], orphans: [] })).toEqual([
      'elevation',
      'hillshade',
    ])
  })
})

describe('transfer', () => {
  it('downloads elevation, derives slope and keeps dated snapshots, resuming tiles from a checkpoint', async () => {
    const files = new Map<string, Uint8Array>()
    const requested: string[] = []
    const saved = new Map<string, Uint8Array>()
    const dem = terrariumTile(700, 18)
    const io: PackIO = {
      async get(url) {
        requested.push(url)
        return dem
      },
      async getJson(url) {
        requested.push(url)
        if (url.includes('avalanche')) return avalanchePayload('x', '2026-12-19T23:00:00Z')
        return {
          utc_offset_seconds: -28800,
          current: { temperature_2m: -4, time: '2026-12-19T10:00', weather_code: 3, is_day: 1 },
          daily: { time: ['2026-12-19'], temperature_2m_max: [-2], temperature_2m_min: [-9] },
        }
      },
      async archive(file) {
        const parts: Uint8Array[] = []
        return {
          append: async (b) => void parts.push(b),
          finish: async (prefix) => {
            const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
            let at = 0
            for (const p of parts) {
              all.set(p, at)
              at += p.length
            }
            all.set(prefix)
            files.set(file, all)
          },
        }
      },
      write: async (file, body) => void files.set(file, body),
      decodePng,
      checkpoint: {
        read: async (version, id) => saved.get(version + id),
        save: async (version, id, body) => void saved.set(version + id, body),
      },
      now: () => new Date('2026-12-19T18:00:00Z'),
    }
    const progress: { done: number; total: number }[] = []
    const resources = await transferPack(
      { selector: PG, request: { slope: true, avalanche: true, weather: true }, generation: 1 },
      io,
      new AbortController().signal,
      (p) => progress.push(p),
    )
    expect(resources.map((r) => r.source)).toEqual(['elevation', 'slope', 'avalanche', 'weather'])
    const elevation = resources[0]
    expect(elevation.range).toEqual([700, 5300])
    expect(files.get('elevation.g1.pmtiles')!.length).toBe(elevation.bytes)
    const archive = new PMTiles(memorySource(files.get('slope.g1.pmtiles')!))
    expect((await archive.getHeader()).maxZoom).toBe(12)
    expect(resources[2]).toMatchObject({ expiresAt: '2026-12-19T23:00:00.000Z', file: 'avalanche.g1.json' })
    expect(resources[3].staleAt).toBe('2026-12-19T21:00:00.000Z')
    const last = progress[progress.length - 1]
    expect(last.done).toBe(last.total)
    expect(last.total).toBeGreaterThanOrEqual(elevation.tiles! + resources[1].tiles! + 2)
    // A second run reads every elevation tile from the checkpoint.
    const before = requested.filter((u) => u.endsWith('.png')).length
    expect([...saved.keys()].every((k) => k.startsWith(DEM_CHECKPOINT_VERSION))).toBe(true)
    await transferPack(
      { selector: PG, request: { elevation: true }, generation: 2 },
      io,
      new AbortController().signal,
      () => {},
    )
    expect(requested.filter((u) => u.endsWith('.png')).length).toBe(before)
  })

  it('bakes hillshade from the kept elevation tiles when asked, keeping elevation for the native layer', async () => {
    const files = new Map<string, Uint8Array>()
    const dem = terrariumTile(700, 18)
    const io: PackIO = {
      get: async () => dem,
      getJson: async () => ({}),
      async archive(file) {
        const parts: Uint8Array[] = []
        return {
          append: async (b) => void parts.push(b),
          finish: async (prefix) => {
            const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
            let at = 0
            for (const p of parts) {
              all.set(p, at)
              at += p.length
            }
            all.set(prefix)
            files.set(file, all)
          },
        }
      },
      write: async (file, body) => void files.set(file, body),
      decodePng,
      now: () => new Date('2026-12-19T18:00:00Z'),
    }
    const resources = await transferPack(
      { selector: PG, request: { hillshade: true }, generation: 1 },
      io,
      new AbortController().signal,
      () => {},
    )
    expect(resources.map((r) => r.source)).toEqual(['elevation', 'hillshade'])
    expect(resources[1]).toMatchObject({ minZoom: 10, maxZoom: 12, file: 'hillshade.g1.pmtiles' })
    const header = await new PMTiles(memorySource(files.get('hillshade.g1.pmtiles')!)).getHeader()
    expect([header.minZoom, header.maxZoom]).toEqual([10, 12])
  })

  it('stops on cancel', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(
      transferPack(
        { selector: PG, request: { weather: true }, generation: 1 },
        {} as PackIO,
        controller.signal,
        () => {},
      ),
    ).rejects.toThrow('Cancelled')
  })
})
