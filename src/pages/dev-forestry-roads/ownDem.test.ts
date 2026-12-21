import { describe, expect, it } from 'vitest'
import { fromArrayBuffer, writeArrayBuffer } from 'geotiff'
import {
  defaultOwnDemChoice,
  isRefused,
  ownDemExtension,
  ownDemExtent,
  ownDemFingerprint,
  ownDemPlan,
  parseOwnDemRef,
  rasterBox,
  readsByWindow,
  snapToGrid,
  wholeFileFactor,
  type OwnDemInfo,
  type OwnDemPlan,
} from './ownDem'
import { readOwnDem, readOwnDemBox, readOwnDemHeader } from './ownDemImport'
import { loadRaster, MAX_ROAD_RASTER_CELLS, roadProjection, TerrainImportQuestion } from './terrain'
import type { Coordinate } from './types'

/** A north-up Float32 DEM in NAD83(CSRS) / UTM 10N with no vertical key, as LidarBC writes them. */
async function utmDem(
  name: string,
  corner: [number, number],
  width: number,
  height: number,
  value: (col: number, row: number) => number,
  cellM = 1,
) {
  const count = width * height
  const header = writeArrayBuffer(new Uint8Array(count), {
    width,
    height,
    BitsPerSample: [32],
    SampleFormat: [3],
    SamplesPerPixel: [1],
    StripByteCounts: [count * 4],
    ModelPixelScale: [cellM, cellM, 0],
    ModelTiepoint: [0, 0, 0, corner[0], corner[1], 0],
    GTModelTypeGeoKey: 1,
    GTRasterTypeGeoKey: 1,
    ProjectedCSTypeGeoKey: 3157,
    ProjLinearUnitsGeoKey: 9001,
    GeoKeyDirectory: [1, 1, 0, 4, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 3157, 3076, 0, 1, 9001],
    GDAL_NODATA: '-32767',
  }) as ArrayBuffer
  const offset = (await (await fromArrayBuffer(header)).getImage()).fileDirectory.StripOffsets[0]
  const bytes = new Uint8Array(offset + count * 4)
  bytes.set(new Uint8Array(header))
  const view = new DataView(bytes.buffer)
  const littleEndian = view.getUint16(0) === 0x4949
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++)
      view.setFloat32(offset + (row * width + col) * 4, value(col, row), littleEndian)
  return new File([bytes], name, { lastModified: 1 })
}

/** The Saxton cut-out's shape: 5,000 × 5,000 cells of 1 m. */
const saxton: OwnDemInfo = {
  name: 'cut_bem.tif',
  size: 54_000_000,
  epsg: 3153,
  corner: [1170853, 1004733],
  cell: [1, -1],
  width: 5000,
  height: 5000,
}
const plan = (result: ReturnType<typeof ownDemPlan>) => {
  if (isRefused(result)) throw Error(result.refused)
  return result
}

describe('which part of a large file is read', () => {
  it('reads by window past the cell limit or 64 MB, and finds the cells that read it whole', () => {
    expect(readsByWindow(saxton)).toBe(true)
    expect(readsByWindow({ size: 10_000_000, width: 2000, height: 2000 })).toBe(false)
    expect(readsByWindow({ size: 70_000_000, width: 2000, height: 2000 })).toBe(true)
    expect(wholeFileFactor(saxton)).toBe(3)
    // The 1.07 GB operating-area file does not fit whole even at 4 m.
    expect(wholeFileFactor({ width: 17000, height: 16000 })).toBeNull()
  })

  it('reads the whole file at coarser cells, refused at the file’s own', () => {
    const whole = plan(ownDemPlan(saxton, { area: 'whole', cellFactor: 3 }))
    expect([whole.width, whole.height, whole.cellM]).toEqual([1667, 1667, 3])
    // 1,667 cells of 3 m run 1 m past the 5,000 m file: the last cells average the file's cells they hold.
    expect(ownDemExtent(saxton)).toEqual([1170853, 999733, 1175853, 1004733])
    expect(whole.box).toEqual([1170853, 999732, 1175854, 1004733])
    const refused = ownDemPlan(saxton, { area: 'whole', cellFactor: 1 })
    expect(isRefused(refused) && refused.refused).toMatch(/needs 25\.0 million cells; the limit is 4\.2 million/)
  })

  it('reads the largest square piece the limit allows, moved inside the file', () => {
    const centre = plan(ownDemPlan(saxton, { area: 'centre', cellFactor: 1 }))
    expect([centre.width, centre.height]).toEqual([2048, 2048])
    // Near the north-west corner, the piece starts at the corner rather than running off the file.
    const corner = plan(ownDemPlan(saxton, { area: 'view', cellFactor: 2 }, { view: [1170900, 1004700] }))
    expect(corner.box[0]).toBe(1170853)
    expect(corner.box[3]).toBe(1004733)
    expect([corner.width, corner.height, corner.cellM]).toEqual([2048, 2048, 2])
    expect(isRefused(ownDemPlan(saxton, { area: 'view', cellFactor: 1 }, { view: [0, 0] }))).toBe(true)
  })

  it('reads under the roads, and refuses roads off the file', () => {
    const roads = plan(
      ownDemPlan(saxton, { area: 'roads', cellFactor: 1 }, { roads: [1172000, 1002000, 1172500.4, 1002800] }),
    )
    expect(roads.box).toEqual([1172000, 1002000, 1172501, 1002800])
    expect(isRefused(ownDemPlan(saxton, { area: 'roads', cellFactor: 1 }, { roads: [0, 0, 10, 10] }))).toBe(true)
  })

  it('starts on the roads, then the view, then the whole file at 1 or 2 m, then the centre', () => {
    expect(defaultOwnDemChoice(saxton, { roads: [1172000, 1002000, 1172500, 1002800] })).toEqual({
      area: 'roads',
      cellFactor: 1,
    })
    expect(defaultOwnDemChoice(saxton, { view: [1172000, 1002000] })).toEqual({ area: 'view', cellFactor: 1 })
    expect(defaultOwnDemChoice(saxton)).toEqual({ area: 'centre', cellFactor: 1 })
    expect(defaultOwnDemChoice({ ...saxton, width: 2500, height: 2500 })).toEqual({ area: 'whole', cellFactor: 2 })
  })

  it('snaps every box to whole output cells from the file’s corner', () => {
    const snapped = snapToGrid(saxton, [1171000.5, 1003000.2, 1171100.1, 1003100.9], 4)
    expect(snapped.box).toEqual([1170997, 1002997, 1171101, 1003101])
    for (const edge of [snapped.box[0] - 1170853, 1004733 - snapped.box[3]]) expect(edge % 4).toBe(0)
  })
})

describe('reading more of the file as roads run past', () => {
  const ref = {
    name: 'cut_bem.tif',
    extent: [1170853, 999733, 1175853, 1004733] as [number, number, number, number],
    cellM: 1,
    cellFactor: 1,
  }
  // The terrain read: a 1 km square in the middle of the file, at 1 m cells (origin is a cell centre).
  const raster = {
    origin: [1172853.5, 1002732.5] as [number, number],
    pixelSize: [1, -1] as [number, number],
    width: 1000,
    height: 1000,
  }

  it('reads the window and the roads together, lined up with the cells read before', () => {
    expect(rasterBox(raster)).toEqual([1172853, 1001733, 1173853, 1002733])
    const next = ownDemExtension(ref, raster, {
      box: [1173500, 1002000, 1174200.5, 1002300],
      reachM: 0,
      marginM: 0,
    }) as OwnDemPlan & {
      roadsOnly?: boolean
    }
    expect(isRefused(next)).toBe(false)
    expect(next.box).toEqual([1172853, 1001733, 1174201, 1002733])
    expect(next.roadsOnly).toBe(false)
  })

  it('keeps as much ground round the roads as the limit allows when both together pass it', () => {
    const next = ownDemExtension(ref, raster, {
      box: [1170900, 1000000, 1171400, 1000600],
      reachM: 0,
      marginM: 0,
    }) as OwnDemPlan & {
      roadsOnly?: boolean
    }
    expect(next.roadsOnly).toBe(true)
    // It holds the roads, stays inside the window and the roads together, and fills the limit to a row.
    expect(next.box[0]).toBe(1170900)
    expect(next.box[1]).toBe(1000000)
    expect(next.box[2]).toBeGreaterThan(1171400)
    expect(next.box[3]).toBeGreaterThan(1000600)
    expect(next.width * next.height).toBeLessThanOrEqual(MAX_ROAD_RASTER_CELLS)
    expect(next.width * next.height).toBeGreaterThan(MAX_ROAD_RASTER_CELLS - 2 * (next.width + next.height))
  })

  it('requires only the sections, and keeps the margin where the limit allows', () => {
    // Roads spanning 1.9 × 1.9 km: with 335 m round them they pass the limit, with their 55 m they fit.
    const roads = { box: [1172900, 1001500, 1174800, 1003400] as const, reachM: 55, marginM: 335 }
    const next = ownDemExtension(ref, raster, roads) as OwnDemPlan & { roadsOnly?: boolean }
    expect(isRefused(next)).toBe(false)
    expect(next.roadsOnly).toBe(true)
    expect(next.box[0]).toBeLessThanOrEqual(1172900 - 55)
    expect(next.box[2]).toBeGreaterThanOrEqual(1174800 + 55)
    expect(next.width * next.height).toBeLessThanOrEqual(MAX_ROAD_RASTER_CELLS)
  })

  it('says when the file holds nothing more under the roads, and when the roads alone are too large', () => {
    const edge = ownDemExtension(
      ref,
      { ...raster, origin: [1174853.5, 1002732.5] },
      { box: [1175500, 1002000, 1176500, 1002300], reachM: 0, marginM: 0 },
    )
    expect(isRefused(edge) && edge.refused).toMatch(/no ground past what was already read/)
    const far = ownDemExtension(ref, raster, { box: [1170853, 999733, 1175853, 1004733], reachM: 0, marginM: 0 })
    expect(isRefused(far) && far.refused).toMatch(
      /The roads and their sections span 5\.0 × 5\.0 km, 25\.0 million cells at 1 m/,
    )
  })
})

describe('the file record', () => {
  it('fingerprints the file by its size and its two ends', async () => {
    const a = new Blob([new Uint8Array(3_000_000).fill(1)])
    const b = new Uint8Array(3_000_000).fill(1)
    expect(await ownDemFingerprint(a)).toBe(await ownDemFingerprint(new Blob([b])))
    b[10] = 2
    expect(await ownDemFingerprint(a)).not.toBe(await ownDemFingerprint(new Blob([b])))
    // The middle is not read.
    const c = new Uint8Array(3_000_000).fill(1)
    c[1_500_000] = 2
    expect(await ownDemFingerprint(a)).toBe(await ownDemFingerprint(new Blob([c])))
  })

  it('reads a stored record back and refuses a broken one', () => {
    const ref = {
      name: 'cut_bem.tif',
      size: 54_000_000,
      lastModified: 1,
      fingerprint: 'a'.repeat(64),
      epsg: 3153,
      cellM: 1,
      cellFactor: 2,
      extent: [0, 0, 10, 10],
      readSha256: 'b'.repeat(64),
    }
    expect(parseOwnDemRef(JSON.parse(JSON.stringify(ref)))).toEqual(ref)
    expect(() => parseOwnDemRef({ ...ref, cellFactor: 5 })).toThrow(/cell multiple/)
    expect(() => parseOwnDemRef({ ...ref, extent: [10, 0, 0, 10] })).toThrow(/extent/)
    expect(() => parseOwnDemRef({ ...ref, fingerprint: 'x' })).toThrow(/SHA-256/)
  })
})

describe('the windowed import', () => {
  const utm = roadProjection(3157)

  it('reads the whole file at 2 m and a later piece that lines up cell for cell', async () => {
    const file = await utmDem('own.tif', [595000, 5995000], 100, 60, (c, r) => 800 + c + r / 1000)
    const info = await readOwnDemHeader(file)
    expect([info.width, info.height, info.epsg]).toEqual([100, 60, 3157])
    const whole = await readOwnDem(file, info, { area: 'whole', cellFactor: 2 }, {}, 'CGVD2013 · test')
    const raster = whole.metadata.raster!
    expect([raster.width, raster.height, raster.pixelSize]).toEqual([50, 30, [2, -2]])
    expect(whole.summary).toMatch(/^Read all of own\.tif at 2 m cells, each the mean of 2 × 2 of its 1 m cells; 100%/)
    const ref = whole.metadata.ownDem!
    expect(ref).toMatchObject({
      name: 'own.tif',
      epsg: 3157,
      cellM: 1,
      cellFactor: 2,
      extent: [595000, 5994940, 595100, 5995000],
    })
    expect(ref.readSha256).toBe(whole.metadata.sha256)
    // A piece read later: its cells are the same blocks of the file's cells as the whole read's.
    const piece = await readOwnDemBox(file, info, [595010, 5994960, 595030, 5994980], 2, 'CGVD2013 · test')
    const p = piece.metadata.raster!
    const col = (p.origin[0] - raster.origin[0]) / 2,
      row = (raster.origin[1] - p.origin[1]) / 2
    expect(Number.isInteger(col) && Number.isInteger(row)).toBe(true)
    expect(p.values[0]).toBeCloseTo(raster.values[row * raster.width + col]!, 6)
  })

  it('asks which part to read, with the datum, for a file past the cell limit', async () => {
    const side = Math.ceil(Math.sqrt(MAX_ROAD_RASTER_CELLS)) + 1
    const file = await utmDem('big.tif', [595000, 5995000], side, side, () => 700)
    const view = utm.inverse([595500, 5994500]) as Coordinate
    const question = await loadRaster(file, '', { where: { view } }).catch((error: unknown) => error)
    expect(question).toBeInstanceOf(TerrainImportQuestion)
    const needs = (question as TerrainImportQuestion).needs
    expect(needs.verticalDatum).toEqual({ files: ['big.tif'] })
    expect(needs.window?.suggested).toEqual({ area: 'view', cellFactor: 1 })
    expect(needs.window?.view?.[0]).toBeCloseTo(595500, 3)
    const loaded = await loadRaster(file, 'CGVD2013 · test', { window: { area: 'whole', cellFactor: 2 } })
    expect(loaded.metadata.raster!.width).toBe(Math.ceil(side / 2))
    expect(loaded.metadata.ownDem?.cellFactor).toBe(2)
  }, 30_000)
})
