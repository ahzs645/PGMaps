import { describe, expect, it } from 'vitest'
import proj4 from 'proj4'
import { cogWindow, decodeLzw, openCog, readCogWindow, type ReadRange } from '../src/relief/cog'
import { groundReader } from '../src/relief/ground'
import { groundReads } from '../src/relief/groundReads'

const live = () => new AbortController().signal

/** Codes packed as TIFF's LZW does: high bit first, each at its own width. */
function pack(codes: readonly [code: number, width: number][]) {
  const bits = codes.map(([code, width]) => code.toString(2).padStart(width, '0')).join('')
  return Uint8Array.from(bits.match(/.{1,8}/g)!, (byte) => parseInt(byte.padEnd(8, '0'), 2))
}
/** A plain dictionary encoder, written from the TIFF 6.0 description rather than from the decoder. */
function lzw(data: Uint8Array) {
  const codes: [number, number][] = [[256, 9]]
  let table = new Map<string, number>(),
    width = 9,
    text = ''
  const code = (s: string) => (s.length === 1 ? s.charCodeAt(0) : table.get(s)!)
  for (const byte of data) {
    const longer = text + String.fromCharCode(byte)
    if (longer.length === 1 || table.has(longer)) {
      text = longer
      continue
    }
    codes.push([code(text), width])
    table.set(longer, 258 + table.size)
    const newest = 257 + table.size
    if (newest === 511 || newest === 1023 || newest === 2047) width++
    if (newest === 4094) {
      codes.push([256, width])
      table = new Map()
      width = 9
    }
    text = String.fromCharCode(byte)
  }
  codes.push([code(text), width], [257, width])
  return pack(codes)
}

interface Sample {
  west: number
  north: number
  cell: number
  /** Cells a side of each level, the full one first. */
  sides: number[]
  tile: number
  height: (x: number, y: number) => number | null
  compress?: boolean
  predictor?: number
}
/** A little-endian BigTIFF of made-up ground; a tile with no height anywhere is left out, as in a sparse file. */
function bigTiff({ west, north, cell, sides, tile, height, compress = false, predictor = 1 }: Sample) {
  const levels = sides.map((side) => {
    const step = (cell * sides[0]) / side,
      across = Math.ceil(side / tile)
    return Array.from({ length: across * across }, (_, i) => {
      const heights = new Float32Array(tile * tile).fill(-32767)
      let any = false
      for (let p = 0; p < heights.length; p++) {
        const col = (i % across) * tile + (p % tile),
          row = Math.floor(i / across) * tile + Math.floor(p / tile)
        const z = col < side && row < side ? height(west + (col + 0.5) * step, north - (row + 0.5) * step) : null
        if (z === null) continue
        heights[p] = z
        any = true
      }
      const bytes = new Uint8Array(heights.buffer)
      return any ? (compress ? lzw(bytes) : bytes) : new Uint8Array(0)
    })
  })
  const tags = 14
  const ifd = (l: number) => 16 + l * (8 + tags * 20 + 8)
  let at = ifd(sides.length)
  const extra = at
  at += 24 + 48
  const lists = levels.map((tiles) => {
    const offsets = at
    at += tiles.length * 8
    const sizes = at
    at += tiles.length * 4 + (tiles.length % 2) * 4
    return { offsets, sizes }
  })
  // Pixels start past the header read, so a reader has to go and get them.
  let pixels = Math.max(at, 1 << 16)
  const starts = levels.map((tiles) =>
    tiles.map((t) => {
      const start = pixels
      pixels += t.length
      return t.length ? start : 0
    }),
  )
  const file = new Uint8Array(pixels),
    view = new DataView(file.buffer)
  const big = (o: number, n: number) => view.setBigUint64(o, BigInt(n), true)
  file.set([73, 73, 43, 0, 8, 0, 0, 0])
  big(8, 16)
  ;[cell, cell, 0, 0, 0, 0, west, north, 0].forEach((n, i) => view.setFloat64(extra + i * 8, n, true))
  levels.forEach((tiles, l) => {
    const base = ifd(l)
    big(base, tags)
    const entries: [number, number, number, number][] = [
      [254, 4, 1, l ? 1 : 0],
      [256, 4, 1, sides[l]],
      [257, 4, 1, sides[l]],
      [258, 3, 1, 32],
      [259, 3, 1, compress ? 5 : 1],
      [317, 3, 1, predictor],
      [322, 3, 1, tile],
      [323, 3, 1, tile],
      [324, 16, tiles.length, tiles.length === 1 ? starts[l][0] : lists[l].offsets],
      [325, 4, tiles.length, tiles.length <= 2 ? tiles[0].length : lists[l].sizes],
      [339, 3, 1, 3],
      [33550, 12, 3, extra],
      [33922, 12, 6, extra + 24],
      [42113, 2, 7, 0],
    ]
    entries.forEach(([tag, type, count, value], i) => {
      const o = base + 8 + i * 20
      view.setUint16(o, tag, true)
      view.setUint16(o + 2, type, true)
      big(o + 4, count)
      if (tag === 42113) file.set(new TextEncoder().encode('-32767'), o + 12)
      else big(o + 12, value)
    })
    big(base + 8 + tags * 20, l + 1 < levels.length ? ifd(l + 1) : 0)
    tiles.forEach((t, i) => {
      big(lists[l].offsets + i * 8, starts[l][i])
      view.setUint32(lists[l].sizes + i * 4, t.length, true)
      file.set(t, starts[l][i])
    })
  })
  return file
}
const serve =
  (files: Record<string, Uint8Array>, log: number[] = []): ReadRange =>
  async (url, start, length) => {
    if (!files[url]) throw Error('Unexpected read of ' + url)
    log.push(length)
    return files[url].slice(start, start + length)
  }

describe('LZW', () => {
  it('reads the example in the TIFF 6.0 specification', () => {
    const codes = [256, 7, 258, 8, 8, 258, 6, 6, 257].map((c) => [c, 9] as [number, number])
    expect([...decodeLzw(pack(codes), 9)]).toEqual([7, 7, 7, 8, 8, 7, 7, 6, 6])
  })
  it('follows codes through every width and a full table', () => {
    let seed = 7
    const data = Uint8Array.from({ length: 40_000 }, () => (seed = (seed * 16807) % 2147483647) % 23)
    expect(decodeLzw(lzw(data), data.length)).toEqual(data)
    const same = new Uint8Array(30_000).fill(5)
    expect(decodeLzw(lzw(same), same.length)).toEqual(same)
  })
  it('says so when a tile is cut short or damaged', () => {
    const data = Uint8Array.from({ length: 2000 }, (_, i) => (i * 7) % 251)
    expect(() => decodeLzw(lzw(data).slice(0, 500), data.length)).toThrow('Incomplete')
    expect(() =>
      decodeLzw(
        pack([
          [256, 9],
          [300, 9],
        ]),
        9,
      ),
    ).toThrow('Damaged')
  })
})

describe('a window of a cloud-optimized GeoTIFF', () => {
  const sample: Sample = {
    west: 1000,
    north: 9000,
    cell: 2,
    sides: [96, 48],
    tile: 16,
    // The south-east quarter has no ground.
    height: (x, y) => (x > 1096 && y < 8904 ? null : x / 8 + y / 16),
    compress: true,
  }
  it('puts each height where the file says it is, at each resolution', async () => {
    const read = serve({ a: bigTiff(sample) })
    const cog = await openCog('a', read, live())
    expect(cog).toMatchObject({ west: 1000, north: 9000, cell: 2, nodata: -32767 })
    expect(cog.levels.map((l) => l.width)).toEqual([96, 48])
    for (const level of [0, 1]) {
      const cell = 2 * 2 ** level
      const window = cogWindow(cog, level, 1050, 8950, 20)
      const heights = await readCogWindow(cog, window, read, live())
      for (let i = 0; i < heights.length; i++) {
        const x = 1000 + (window.col + (i % 20) + 0.5) * cell,
          y = 9000 - (window.row + Math.floor(i / 20) + 0.5) * cell
        expect(heights[i]).toBeCloseTo(x / 8 + y / 16, 3)
      }
    }
  })
  it('leaves blanks off the file and where a sparse file has no tile', async () => {
    const read = serve({ a: bigTiff(sample) })
    const cog = await openCog('a', read, live())
    const corner = await readCogWindow(cog, cogWindow(cog, 0, 1000, 9000, 20), read, live())
    expect(corner[0]).toBeNaN()
    expect(corner[10 * 20 + 10]).toBeCloseTo(1001 / 8 + 8999 / 16, 3)
    const gap = await readCogWindow(cog, cogWindow(cog, 0, 1096, 8904, 20), read, live())
    expect(gap[0]).toBeGreaterThan(0)
    expect(gap[19 * 20 + 19]).toBeNaN()
    const away = await readCogWindow(cog, cogWindow(cog, 0, 90_000, 0, 20), read, live())
    expect(away.every((z) => z !== z)).toBe(true)
  })
  it('refuses layouts it does not know rather than guessing', async () => {
    const refuse = (file: Uint8Array) =>
      expect(openCog('a', serve({ a: file }), live())).rejects.toThrow('layout Field cannot read')
    await refuse(bigTiff({ ...sample, predictor: 3 }))
    await refuse(new Uint8Array(4000))
  })
})

describe('ground for a place', () => {
  const LAMBERT = '+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs'
  const place = [-122.75, 53.9] as const
  const [x, y] = proj4('EPSG:4326', LAMBERT, [...place])
  const west = Math.floor(x) - 1024,
    north = Math.floor(y) + 1024
  const FINE = 'https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/8_2-mosaic-1m-dtm.tif'
  const COARSE = 'https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-dtm.tif'
  const slope = (px: number, py: number) => 600 + (px - x) / 10 + (py - y) / 20
  const fine = (height: Sample['height']) =>
    bigTiff({ west, north, cell: 1, sides: [2048, 1024, 512, 256], tile: 512, height })
  const coarse = bigTiff({
    west: Math.floor(x) - 15360,
    north: Math.floor(y) + 15360,
    cell: 30,
    sides: [1024],
    tile: 512,
    height: () => 900,
  })
  const catalogue =
    (href: string | null, asked: string[] = []) =>
    async (url: string) => {
      asked.push(url)
      return { features: href ? [{ assets: { dtm: { href } }, properties: { 'proj:epsg': 3979 } }] : [] }
    }

  it('reads the fine mosaic with its true cell size, corners and lean', async () => {
    const log: number[] = [],
      asked: string[] = []
    const reader = groundReader({ range: serve({ [FINE]: fine(slope) }, log), json: catalogue(FINE, asked) })
    const ground = await reader.read(place, 1000, live())
    expect(ground).toMatchObject({ width: 512, height: 512, source: 'fine', covered: 1 })
    // The picture is round the place, and its middle has the height made up for it.
    const middle = [0, 1].map((i) => ground.coordinates.reduce((sum, c) => sum + c[i], 0) / 4)
    expect(middle[0]).toBeCloseTo(place[0], 3)
    expect(middle[1]).toBeCloseTo(place[1], 3)
    expect(ground.elevations[256 * 512 + 256]).toBeCloseTo(600, 0)
    // True ground metres, worked out here from a degree of latitude; the projection's own are 2 m.
    const [nw, , , sw] = ground.coordinates
    const metres = Math.hypot((nw[1] - sw[1]) * 111_300, (nw[0] - sw[0]) * 111_300 * Math.cos((53.9 * Math.PI) / 180))
    expect(ground.cellSizeMeters).toBeCloseTo(metres / 512, 2)
    // West of the projection's 95° W the grid's up points west of north.
    expect(ground.north).toBeLessThan(-20)
    expect(ground.north).toBeGreaterThan(-30)
    expect(asked[0]).toContain('collections=hrdem-mosaic-1m')
    // A second place in the same file reads its tiles, not the header again.
    const before = log.length
    await reader.read(place, 500, live())
    expect(log.slice(before)).not.toContain(log[0])
  })
  it('falls back to the 30 m model, and says so, where nothing fine is published', async () => {
    const sliver = fine((px) => (px < west + 800 ? 600 : null))
    for (const href of [null, FINE]) {
      const reader = groundReader({ range: serve({ [FINE]: sliver, [COARSE]: coarse }), json: catalogue(href) })
      const ground = await reader.read(place, 500, live())
      expect(ground).toMatchObject({ width: 256, source: 'coarse', lowest: 900, highest: 900 })
      expect(ground.cellSizeMeters).toBeGreaterThan(29)
    }
  })
  it('reads no address the catalogue names outside NRCan’s own mosaic', async () => {
    const reader = groundReader({
      range: serve({ [COARSE]: coarse }),
      json: catalogue('https://example.com/hrdem-mosaic-1m/a.tif'),
    })
    expect((await reader.read(place, 500, live())).source).toBe('coarse')
  })
  it('says when there is no ground at all', async () => {
    const reader = groundReader({ range: serve({ [COARSE]: coarse }), json: catalogue(null) })
    await expect(reader.read([-60, 30], 500, live())).rejects.toThrow('no ground here')
  })
})

describe('byte ranges', () => {
  const answer = (status: number, bytes = new Uint8Array([1, 2, 3])) => ({
    ok: status < 300,
    status,
    arrayBuffer: async () => bytes.buffer,
    json: async () => ({ features: [] }),
  })
  it('asks for the exact bytes', async () => {
    let asked: string | undefined
    const reads = groundReads(async (_, init) => {
      asked = init.headers?.Range
      return answer(206)
    })
    expect(await reads.range('a', 10, 3, live())).toEqual(new Uint8Array([1, 2, 3]))
    expect(asked).toBe('bytes=10-12')
  })
  it('drops a server that would send the whole file', async () => {
    let stopped = false
    const reads = groundReads(async (_, init) => {
      init.signal.addEventListener('abort', () => (stopped = true))
      return { ...answer(200), arrayBuffer: () => Promise.reject(Error('read the body')) }
    })
    await expect(reads.range('a', 0, 3, live())).rejects.toThrow('Check the connection')
    expect(stopped).toBe(true)
  })
  it('gives up on a silent server, and tells a cancel from a failure', async () => {
    const silent = groundReads(
      (_, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(Error('aborted')))),
      20,
    )
    await expect(silent.json('a', live())).rejects.toThrow('Check the connection')
    const stop = new AbortController()
    const asked = silent.json('a', stop.signal)
    stop.abort()
    await expect(asked).rejects.toThrow('Cancelled')
  })
})
