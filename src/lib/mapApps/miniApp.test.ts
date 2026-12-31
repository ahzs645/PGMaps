import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { compareCopy, decideImport, miniMapLinkPrompt, sameMapBytes } from './miniMapImport'
import { miniMapLink, driveNotice } from './miniMapDownload'
import { miniMapLineLabel, miniMapPalette } from './miniMapStyle'
import { miniMapRowTitle, miniMapRowDetails, parseMiniMapIndex, searchMiniMap } from './miniMapIndex'
import { storedZipParts } from '../storedZip'
import {
  initialHidden,
  miniMapCamera,
  switchMiniMapView,
  MAX_MINI_APP_BYTES,
  miniAppFeature,
  miniAppLegend,
  miniAppPaint,
  miniAppUrl,
  parseMiniAppManifest,
  readMiniApp,
  toggleMiniAppLayer,
  type MiniAppManifest,
} from './miniApp'

// Real PMTiles v3 fixture from two synthetic line features near Prince George.
const zip = readFileSync('tests/fixtures/example.pgmaps.zip')
const fixture = unzipSync(zip)
const tile = fixture['map.pmtiles']
const manifest = JSON.parse(Buffer.from(fixture['manifest.json']).toString()) as MiniAppManifest
const walks = manifest.layers[0]
it('keeps the camera across overlapping maps and fits unrelated maps', () => {
  const view = { center: [-122.83, 53.89] as [number, number], zoom: 15.4, pitch: 30, bearing: 24 }
  expect(switchMiniMapView([-124, 51, -121, 54], view)).toEqual(view)
  expect(switchMiniMapView([-124, 51, -121, 54], { ...view, center: [237, 53] })?.center).toEqual([-123, 53])
  expect(switchMiniMapView([-130, 49, -129, 50], view)).toBeUndefined()
  expect(switchMiniMapView([-124, 51, -121, 54], { ...view, zoom: NaN })).toBeUndefined()
})
const source = (bytes: Uint8Array) => ({
  size: bytes.length,
  read: (offset: number, length: number) => bytes.subarray(offset, offset + length),
})
const pack = (entries: Record<string, Uint8Array>) =>
  source(Buffer.concat(storedZipParts(entries, MAX_MINI_APP_BYTES, 'Too large')))
const files = (map = tile, config = manifest) => ({
  'manifest.json': strToU8(JSON.stringify(config)),
  'map.pmtiles': map,
})

describe('PGMaps mini maps', () => {
  it('shows only the shared file and host, including for signed links, before download', () => {
    const url = new URL('https://example.org/private/BC%20trails.pgmaps.zip?token=secret')
    const prompt = miniMapLinkPrompt(url)
    expect(prompt).toMatchObject({ host: 'example.org', filename: 'BC trails.pgmaps.zip', action: 'Import map' })
    expect(JSON.stringify(prompt)).not.toMatch(/secret|private/)
    expect(miniMapLinkPrompt(url, 'BC trails').action).toBe('Check for update')
    for (const name of ['download', 'bad%F.zip', 'a%2Fb.zip', 'fake%E2%80%AE.zip'])
      expect(miniMapLinkPrompt(new URL('https://example.org/' + name)).filename).toBe('Mini map ZIP')
  })

  it('recognizes Drive shares and keeps account details and confirmation parameters out of the download address', () => {
    const drive = 'https://drive.google.com/file/d/test_copy-123/view?usp=sharing'
    const direct = 'https://drive.usercontent.google.com/download?id=test_copy-123&export=download'
    for (const share of [
      drive + '&authuser=2&confirm=t',
      drive.replace('/file/d/', '/file/u/0/d/'),
      'https://drive.google.com/open?id=test_copy-123',
      'https://drive.google.com/uc?id=test_copy-123&export=download',
      direct + '&confirm=t',
    ]) {
      expect(miniMapLink(share).driveDownload).toBe(direct)
    }
    expect(miniMapLink(drive + '&resourcekey=0-access_Key').driveDownload).toBe(direct + '&resourcekey=0-access_Key')
    expect(miniMapLink(drive.replace('google.com', 'google.com.example.org')).driveDownload).toBeUndefined()
    const prompt = miniMapLinkPrompt(new URL(drive + '&resourcekey=0-access_Key'))
    expect(prompt.description).toContain(driveNotice)
    expect(JSON.stringify(prompt)).not.toMatch(/test_copy|access_Key/)
    expect(() => miniMapLink('https://drive.google.com/drive/folders/xyz')).toThrow(/Folder/)
    expect(() => miniMapLink('https://drive.google.com/open?id=bad%26confirm%3Dt')).toThrow()
  })

  it('validates release revisions independently of the archive format', async () => {
    expect(parseMiniAppManifest(manifest).revision).toBeUndefined()
    for (const revision of [0, -1, 1.1, Number.MAX_SAFE_INTEGER + 1, null, true, '2'])
      expect(() => parseMiniAppManifest({ ...manifest, revision })).toThrow(/revision/)
    expect((await readMiniApp(pack(files(tile, { ...manifest, revision: 12 })))).manifest.revision).toBe(12)
  })

  it('matches by ID, prioritizes an exact copy and checks bytes beyond the first chunk', async () => {
    const signal = new AbortController().signal
    const data = new Uint8Array(524289)
    const other = data.slice()
    other[524288] = 1
    expect(await sameMapBytes(source(data), source(other), signal)).toBe(false)
    expect(await sameMapBytes(source(data), source(data), signal)).toBe(true)
    const incoming = { ...manifest, revision: 2 }
    const copies = [
      { key: 1, manifest: { ...incoming, id: 'unrelated' } },
      { key: 2, manifest: { ...manifest, revision: 1 } },
      { key: 3, manifest: incoming },
    ]
    const result = await decideImport(
      incoming,
      copies,
      async ({ key }) => key === 3,
      async (_, matches) => {
        expect(matches).toHaveLength(1)
        expect(matches[0]).toMatchObject({ key: 3, status: 'identical' })
        return { action: 'open', key: 3 }
      },
      signal,
    )
    expect(result).toEqual({ action: 'open', saved: copies[2] })
  })

  it('flags a reused revision and describes layer changes without guessing the age of legacy data', async () => {
    const incoming = { ...manifest, revision: 2 }
    const old = { ...manifest, layers: [{ ...walks, count: walks.count + 1 }] }
    await decideImport(
      incoming,
      [
        { key: 1, manifest: incoming },
        { key: 2, manifest: old },
      ],
      async () => false,
      async (_, matches) => {
        expect(matches.map((match) => match.status)).toEqual(['conflict', 'unknown'])
        expect(compareCopy(incoming, matches[1]).changes).toEqual([
          walks.label + ' · ' + (walks.count + 1) + ' → ' + walks.count,
          'Added ' + manifest.layers[1].label + ' · ' + manifest.layers[1].count,
        ])
        return { action: 'both' }
      },
      new AbortController().signal,
    )
  })

  it('centres only on recent in-bounds positions, and widens the view for coarse fixes', () => {
    const b = manifest.bounds
    const now = 120000
    const here = { lon: -122.76, lat: 53.91, at: now, accuracyM: 8 }
    expect(miniMapCamera(b, here, now)).toEqual({ center: [here.lon, here.lat], zoom: 12 })
    expect(miniMapCamera(b, { ...here, accuracyM: 2500 }, now)?.zoom).toBe(10)
    for (const fix of [
      null,
      { ...here, at: 0 },
      { ...here, at: NaN },
      { ...here, lon: NaN },
      { ...here, lat: 50 },
      { ...here, accuracyM: 55555 },
    ])
      expect(miniMapCamera(b, fix, now)).toBeUndefined()
  })
  it('streams a real map in bounded slices and identifies the same byte range for the web', async () => {
    const output: Uint8Array[] = []
    const {
      offset,
      length,
      manifest: result,
    } = await readMiniApp(source(zip), (chunk) => {
      output.push(chunk)
    })
    expect(result).toEqual(manifest)
    expect(zip.subarray(offset, offset + length)).toEqual(Buffer.from(tile))
    expect(Buffer.concat(output)).toEqual(Buffer.from(tile))
  })

  it('checks the CRC across multiple reads without needing the entire archive in memory', async () => {
    const larger = new Uint8Array(1048577)
    larger.set(tile)
    const input = pack(files(larger))
    const sizes: number[] = []
    await readMiniApp(input, (chunk) => {
      sizes.push(chunk.length)
    })
    expect(sizes).toEqual([524288, 524288, 1])
    input.read(650000, 1)[0] ^= 1
    await expect(readMiniApp(input)).rejects.toThrow(/Damaged/)
  })

  it('rejects an extra file, a path, compressed ZIP, damaged manifest, or incomplete copy', async () => {
    const corrupt = Uint8Array.from(zip)
    corrupt[50] ^= 1
    for (const value of [
      pack({ ...files(), 'extra.js': strToU8('bad') }),
      pack({ '../map.pmtiles': tile, 'manifest.json': fixture['manifest.json'] }),
      source(zipSync(files())),
      source(corrupt),
      source(zip.subarray(0, zip.length - 1)),
      { size: zip.length, read: () => new Uint8Array(0) },
    ])
      await expect(readMiniApp(value)).rejects.toThrow()
    await expect(
      readMiniApp({
        size: MAX_MINI_APP_BYTES + 1,
        read: () => {
          throw Error('should not read')
        },
      }),
    ).rejects.toThrow(/200 MiB/)
  })

  it('requires supported vector archive headers, bounded sections and matching metadata', async () => {
    for (const [position, value] of [
      [7, 2],
      [99, 2],
      [98, 4],
      [15, 2],
      [24, 8],
      [100, 28],
    ]) {
      const invalid = tile.slice()
      invalid[position] = value
      await expect(readMiniApp(pack(files(invalid)))).rejects.toThrow()
    }
    await expect(readMiniApp(pack(files(tile, { ...manifest, layers: [walks] })))).rejects.toThrow(/legend/)
  })

  it('accepts only declarative, bounded settings', () => {
    for (const update of [
      { format: 'v2' },
      { url: 'https://example.com/' },
      { title: '<a>bad</a>' },
      { id: '../other' },
      { bounds: [-123, 53, -124, 56] },
      { layers: [] },
      { layers: [walks, walks] },
      { layers: [{ ...walks, visible: false }] },
      ...[{ id: '../layer' }, { geometry: 'image' }, { count: -1 }, { color: 'var(--link)' }, { script: 'x' }].map(
        (overrides) => ({ layers: [{ ...walks, ...overrides }] }),
      ),
    ])
      expect(() => parseMiniAppManifest({ ...manifest, ...update })).toThrow()
  })

  it('retains hidden rows and counts, and uses consistent styling and plain details', () => {
    const app = { ...manifest, layers: [walks, { ...manifest.layers[1], visible: false }] }
    const before = initialHidden(app)
    expect(before).toEqual(['bikes'])
    const none = toggleMiniAppLayer(before, 'walks')
    expect(miniAppLegend(app, none).map((row) => [row.hidden, row.count])).toEqual([
      [true, 1],
      [true, 1],
    ])
    expect(toggleMiniAppLayer(none, 'walks')).toEqual(before)
    expect(miniAppPaint(walks)).toHaveProperty('line-color', walks.color)
    expect(miniAppPaint({ ...walks, geometry: 'point' })).toHaveProperty('circle-color', walks.color)
    expect(miniAppPaint({ ...walks, geometry: 'polygon' })).toHaveProperty('fill-color', walks.color)
    expect(
      miniAppFeature(
        { name: '', layer_label: 'Trails', source: 'bc_data', source_label: 'Province', quality: {} },
        'Map',
      ),
    ).toEqual({
      name: 'Trails',
      source: 'Province',
      quality: '',
      difficulty: '',
      region: '',
      activities: '',
      lengthM: 0,
    })
  })

  it('requires a direct HTTPS link without credentials outside the loopback dev exception', () => {
    expect(miniAppUrl(' https://example.org/my.zip?source=2 ')).toBe('https://example.org/my.zip?source=2')
    expect(miniAppUrl('http://127.0.0.1/test', true)).toBe('http://127.0.0.1/test')
    for (const url of [
      'http://localhost/test',
      'file:///tmp/a.zip',
      'data:text/plain,map',
      'https://user@example.org/map',
      'https://name:pass@a.com/map',
      '//example.org',
      'https://a b.test/',
    ])
      expect(() => miniAppUrl(url)).toThrow(/HTTPS/)
    expect(() => miniAppUrl('http://localhost.example.org/test', true)).toThrow()
  })
})

const v2 = readFileSync('tests/fixtures/indexed.pgmaps.zip')
const entries = unzipSync(v2)
const config = JSON.parse(Buffer.from(entries['manifest.json']).toString()) as MiniAppManifest
const index = Buffer.from(entries['index.ndjson']).toString()
describe('Indexed mini maps', () => {
  it('opens a mix of ordinary rows and searchable trail profiles', async () => {
    const entries = index
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const trail = { at: [-122.78, 53.91], profile: [100, 140, 135], surface: 'Dirt', area: 'East hill' }
    entries[1].push(trail)
    const rows = await parseMiniMapIndex(entries.map((entry) => JSON.stringify(entry)).join('\n'), config)
    expect(rows[0].trail).toBeUndefined()
    expect(rows[1].trail).toEqual(trail)
    expect(searchMiniMap(rows, 'east hill profile dirt')).toEqual([rows[1]])
  })
  it('finds offscreen and hidden features by name, type, source, region or rating', async () => {
    const chunks: Uint8Array[] = []
    const app = await readMiniApp(source(v2), undefined, (chunk) => {
      chunks.push(chunk)
    })
    expect(app.index).toBeDefined()
    expect(v2.subarray(app.index!.offset, app.index!.offset + app.index!.length)).toEqual(Buffer.concat(chunks))
    const rows = await parseMiniMapIndex(index, {
      ...config,
      layers: config.layers.map((l) => ({ ...l, visible: l.id === 'walks' })),
    })
    expect(searchMiniMap(rows, 'LOOP prince biking Intermediate example')).toEqual([rows[1]])
    expect(searchMiniMap(rows, 'cycling trails')).toEqual([rows[1]])
    expect(searchMiniMap(rows, 'Hiking')).toEqual([rows[0]])
    expect(searchMiniMap(rows, 'missing')).toEqual([])
    expect(searchMiniMap(rows, '')).toHaveLength(2)
    expect(rows[1].bounds).toEqual([-122.788, 53.888, -122.77, 53.94])
    expect(miniMapRowTitle({ ...rows[1], name: '' }, config)).toBe('Cycling trails #2')
    expect(miniMapRowDetails(rows[1])).toContain('Intermediate · 6.12 km · Mountain biking')
  })
  it('prefers a complete trail name over longer matches even with extra search filters', async () => {
    const [base] = await parseMiniMapIndex(index, config)
    const rows = ['Bluff Lake & Trout Creek', 'Trout Creek Access', 'Trout'].map((name, id) => ({
      ...base,
      name,
      id,
    }))
    expect(searchMiniMap(rows, 'Trout Hiking')).toEqual([rows[2], rows[1], rows[0]])
    expect(searchMiniMap(rows, '')).toEqual(rows)
  })
  it('maps difficulty into matching line and label colours using a single palette', () => {
    const layer = config.layers[1]
    const label = miniMapLineLabel(layer)
    expect(label.layout['symbol-placement']).toBe('line')
    expect(label.layout['text-font']).toEqual(['Noto Sans Bold'])
    expect(label.layout['text-field']).toEqual(['get', 'name'])
    expect(miniAppPaint(layer)).toMatchObject({ 'line-color': label.paint['text-color'], 'line-dasharray': [3, 2] })
    expect(label.paint['text-color']).toContain('#148CF0')
    expect(miniMapPalette({ ...config, layers: [layer, layer] })).toEqual(layer.palette)
    expect(() =>
      parseMiniAppManifest({ ...config, layers: [{ ...layer, palette: [{ label: 'Easy', color: 'url(abc)' }] }] }),
    ).toThrow()
    expect(() => parseMiniAppManifest({ ...config, layers: [{ ...layer, dashed: 2 }] })).toThrow()
  })
  it('rejects missing, damaged, duplicate, malformed and mismatched records before install', async () => {
    const corrupted = Uint8Array.from(v2)
    corrupted[v2.indexOf('Creek Walk', v2.indexOf('index.ndjson'))] ^= 1
    await expect(readMiniApp(source(corrupted))).rejects.toThrow(/Damaged/)
    await expect(readMiniApp(pack(files(entries['map.pmtiles'], config)))).rejects.toThrow()
    await expect(readMiniApp(pack({ ...files(), 'index.ndjson': entries['index.ndjson'] }))).rejects.toThrow()
    const lines = index
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    for (const bad of [
      [lines[0]],
      [lines[0], lines[0]],
      [lines[0], []],
      [lines[0], [2, 'other', ...lines[1].slice(2)]],
      [lines[0], [2, 'bikes', 'name', 181, ...lines[1].slice(4)]],
    ]) {
      await expect(
        readMiniApp(pack({ ...entries, 'index.ndjson': strToU8(bad.map((row) => JSON.stringify(row)).join('\n')) })),
      ).rejects.toThrow()
    }
  })
  it('keeps Unicode and complete rows across streamed index chunks', async () => {
    const m = { ...config, layers: config.layers.map((l) => ({ ...l, count: 600 })) }
    const lines = index
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const long = Array.from({ length: 1200 }, (_, i) =>
      JSON.stringify([i + 1, lines[i % 2][1], 'Lac de l’Été', ...lines[i % 2].slice(3)]),
    ).join('\n')
    expect(strToU8(long).length).toBeGreaterThan(128 * 1024)
    await readMiniApp(pack({ ...files(entries['map.pmtiles'], m), 'index.ndjson': strToU8(long) }))
    expect(searchMiniMap(await parseMiniMapIndex(long, m), 'lete')).toHaveLength(1200)
  })
})
