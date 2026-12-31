import { readFileSync } from 'node:fs'
import { Atom } from 'effect/reactivity'
import { expect, it, vi } from 'vitest'
import { settledValue, testRegistry } from '@/lib/state/testing'
import type { FetchFn } from '@/lib/state/services'
import { projectionDefinition } from '@/lib/geo/projectedCrs'
import { regionRunAtom, regionViewAtom } from '../state/web/regional'
import { copcGetter, loadPointSource } from './pointSource'
import { indexAddress, readRegion, regionalPoint, blockAvailable } from './regional'

const folder = new URL('../../../../tests/fixtures/regional-copc/', import.meta.url)
const raw = readFileSync(new URL('index.json', folder), 'utf8')
const manifest = JSON.parse(raw)
const [west, east] = manifest.files.map((b: { file: string }) => b.file) as string[]
const block = Uint8Array.from(readFileSync(new URL(west, folder)))
const url = 'https://survey.example.org/folder/index.json?access=index-only'
const network: FetchFn = async () => {
  throw Error('Unexpected request')
}
const signal = new AbortController().signal
const file = (path: string, content: BlobPart) => {
  const f = new File([content], path.split('/').pop()!)
  if (path.includes('/')) Object.defineProperty(f, 'webkitRelativePath', { value: path })
  return f
}

it('reads a partial folder without opening any point files and checks a selected block before handing it over', async () => {
  const index = file('region/index.json', raw)
  const local = file('region/' + west, block)
  const slice = vi.spyOn(local, 'slice')
  const all = vi.spyOn(local, 'arrayBuffer')
  const region = await readRegion({ files: [file('region/nested/index.json', 'bad'), local, index] }, network, signal)
  expect(slice).not.toHaveBeenCalled()
  expect(region.grid.features.map((f) => f.properties.available)).toEqual([true, false])
  expect(blockAvailable(region, region.index.files[1])).toBe(false)
  expect(region.extent[0]).toBeCloseTo(-122.82, 1)
  expect(region.extent[3]).toBeCloseTo(53.897, 1)
  await expect(regionalPoint(region, east, network, signal)).rejects.toThrow(/missing/)
  const source = await regionalPoint(region, west, network, signal)
  expect(source.file).toBe(local)
  expect(source.survey?.evidence).toMatchObject({
    format: 'copc',
    points: 272,
    verticalDatum: 'EPSG:6647',
    crs: 'EPSG:3157',
  })
  expect(slice.mock.calls).toHaveLength(2)
  expect(all).not.toHaveBeenCalled()
  await expect(readRegion({ files: [index, index, local] }, network, signal)).rejects.toThrow(/one regional/)
  await expect(readRegion({ files: [index, file('region/' + west, block.slice(1))] }, network, signal)).rejects.toThrow(
    /Size mismatch/,
  )
})
it('accepts the earlier PDAL index, recovers both EPSG codes from WKT, and rejects a conflicting declaration', async () => {
  const old = readFileSync(
    new URL('../../../../docs/research/lidar-storage/blocks-index.json', import.meta.url),
    'utf8',
  )
  const region = await readRegion({ url }, async () => new Response(old), signal)
  expect(region.index.files[0]).toMatchObject({ horizontalEpsg: 3157, verticalEpsg: 6647 })
  expect(region.index.points).toBe(84608005)
  const wrong = JSON.parse(raw)
  wrong.files[0].horizontal_epsg = 3005
  await expect(readRegion({ url }, async () => new Response(JSON.stringify(wrong)), signal)).rejects.toThrow(
    /conflicting/,
  )
})
it('rejects a stale header or an unjoinable block, including a row field with the wrong integer type', async () => {
  for (const defect of ['points', 'wrong name', 'wrong type', 'wrong bounds']) {
    const bytes = block.slice()
    const offset = Buffer.from(bytes).indexOf('original_row')
    expect(offset).toBeGreaterThan(0)
    if (defect === 'points') new DataView(bytes.buffer).setBigUint64(247, 12n, true)
    else if (defect === 'wrong bounds') new DataView(bytes.buffer).setFloat64(187, 0, true)
    else if (defect === 'wrong type') bytes[offset - 2] = 6
    else bytes[offset] = 65
    const region = await readRegion({ files: [file('index.json', raw), file(west, bytes)] }, network, signal)
    await expect(regionalPoint(region, west, network, signal)).rejects.toThrow(/does not match|original_row/)
  }
})
it('keeps index credentials off child requests and checks ranges again for viewer reads', async () => {
  const reads: string[] = []
  const fetch: FetchFn = async (target, init) => {
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
    if (target === url) return new Response(raw)
    expect(target).toBe('https://survey.example.org/folder/' + west)
    const range = new Headers(init?.headers).get('Range')!
    reads.push(range)
    const [start, end] = range.slice(6).split('-').map(Number)
    return new Response(block.slice(start, end + 1), {
      status: 206,
      headers: { 'Content-Range': 'bytes ' + start + '-' + end + '/' + block.length },
    })
  }
  const region = await readRegion({ url }, fetch, signal)
  expect(reads).toHaveLength(0)
  const source = await regionalPoint(region, west, fetch, signal)
  expect(reads[0]).toBe('bytes=0-374')
  const loadPointCloudStreaming = vi.fn()
  const controller = new AbortController()
  await loadPointSource(
    { loadPointCloudStreaming, loadPointCloud: vi.fn(), loadPointCloudEptStreaming: vi.fn() },
    source,
    controller.signal,
  )
  const { getRange: getter, horizontalProjection } = loadPointCloudStreaming.mock.calls[0][1]
  expect(horizontalProjection(manifest.files[0].crs)).toBe(projectionDefinition(3157))
  expect(
    horizontalProjection('COMPOUNDCRS["Plot",PROJCRS["UTM",ID["EPSG",3157]],VERTCRS["Height",ID["EPSG",6647]]]'),
  ).toBe(projectionDefinition(3157))
  expect(horizontalProjection('PROJCS["Unregistered grid"]')).toBeNull()
  expect(await getter(2020, 2030)).toEqual(block.slice(2020, 2030))
  expect(reads.at(-1)).toBe('bytes=2020-2029')
  controller.abort()
  await expect(getter(2020, 2030)).rejects.toThrow()
  expect(reads).toHaveLength(3)
})
it('refuses whole file, incorrect size, truncated and oversized responses and unsafe URLs', async () => {
  for (const address of [
    'http://survey.example/index.json',
    'https://id:pass@survey.example/index.json',
    url + '#test',
  ])
    expect(() => indexAddress(address)).toThrow(/HTTPS/)
  expect(indexAddress('https://example.org/ept.json')).toBeUndefined()
  const region = await readRegion({ url }, async () => new Response(raw), signal)
  for (const response of [
    new Response(block),
    new Response(block.slice(0, 375), { status: 206 }),
    new Response(block.slice(0, 375), { status: 206, headers: { 'Content-Range': 'bytes 0-374/9000' } }),
    ...[374, 376].map(
      (n) =>
        new Response(block.slice(0, n), { status: 206, headers: { 'Content-Range': 'bytes 0-374/' + block.length } }),
    ),
  ])
    await expect(regionalPoint(region, west, async () => response, signal)).rejects.toThrow(/range|limit/i)
  await expect(
    readRegion({ url }, async () => new Response(raw, { headers: { 'Content-Length': '99999999' } }), signal),
  ).rejects.toThrow(/oversized/)
  const getter = copcGetter(file(west, block), signal)
  expect(await getter(0, 65536)).toEqual(block)
  await expect(getter(0, block.length + 1)).rejects.toThrow(/byte range/)
  await expect(getter(10, 65536)).rejects.toThrow(/byte range/)
  await expect(getter(0, 17 * 1024 ** 2)).rejects.toThrow(/oversized/)
  await expect(getter(-1, 1)).rejects.toThrow()
})
it('reads the short hierarchy pages at the end of a Rust block in one bounded request', async () => {
  const size = 200000
  const content = Uint8Array.from({ length: size }, (_, i) => i % 251)
  const source = file(west, content)
  const reads = vi.spyOn(source, 'slice')
  const controller = new AbortController()
  const get = copcGetter(source, controller.signal)
  const start = size - 23036
  const [header, page] = await Promise.all([get(start, start + 60), get(start + 60, start + 92)])
  expect(header).toEqual(content.slice(start, start + 60))
  expect(page).toEqual(content.slice(start + 60, start + 92))
  // The decoder may transfer a page to a worker. Another read must still work.
  structuredClone(page, { transfer: [page.buffer] })
  expect(await get(start + 60, start + 92)).toEqual(content.slice(start + 60, start + 92))
  expect(await get(size - 32, size)).toEqual(content.slice(-32))
  await expect(get(size - 32, size + 1)).rejects.toThrow(/byte range/)
  expect(reads.mock.calls).toEqual([[start, size]])
  expect(await get(70000, 70032)).toEqual(content.slice(70000, 70032))
  expect(reads.mock.calls.at(-1)).toEqual([70000, 70032])
  controller.abort()
  await expect(get(start, start + 60)).rejects.toThrow()
})

it('rejects a short combined range even if it contains the first page', async () => {
  const get = copcGetter({ size: 200000, slice: () => ({ arrayBuffer: async () => new ArrayBuffer(60) }) }, signal)
  await expect(get(190000, 190060)).rejects.toThrow(/Truncated/)
})

it('keeps a loaded index across failures and aborts a pending replacement without firing its callback', async () => {
  let pending: AbortSignal | undefined
  const registry = testRegistry({
    fetch: async (target) => {
      throw Error(target)
    },
  })
  const opened = vi.fn()
  const release = registry.mount(regionRunAtom)
  try {
    registry.set(regionRunAtom, {
      kind: 'index',
      source: { files: [file('index.json', raw), file(west, block)] },
      opened,
    })
    await settledValue(registry, regionRunAtom)
    const view = registry.get(regionViewAtom)!
    expect(view.selected).toBe(west)
    registry.set(regionRunAtom, { kind: 'index', source: { url }, opened })
    await expect(settledValue(registry, regionRunAtom)).rejects.toThrow()
    expect(registry.get(regionViewAtom)).toBe(view)
    expect(opened).toHaveBeenCalledTimes(1)
  } finally {
    release()
    registry.dispose()
  }
  const stalled = testRegistry({
    fetch: (_, init) =>
      new Promise((_, reject) => {
        pending = init?.signal ?? undefined
        pending?.addEventListener('abort', () => reject(Error('Stopped')))
      }),
  })
  const stop = stalled.mount(regionRunAtom)
  try {
    stalled.set(regionRunAtom, { kind: 'index', source: { url }, opened })
    await vi.waitFor(() => expect(pending).toBeDefined())
    stalled.set(regionRunAtom, Atom.Reset)
    expect(pending?.aborted).toBe(true)
    expect(stalled.get(regionViewAtom)).toBeNull()
    expect(opened).toHaveBeenCalledTimes(1)
  } finally {
    stop()
    stalled.dispose()
  }
})
