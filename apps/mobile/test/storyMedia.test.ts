import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Directory, File, storage } from './fileSystem'
import { reader, withBase } from '../src/maps/source'
import { projectBook, type Package } from '../src/projects/book'
import { linkedBook } from '../src/projects/documents'
import { storyStops } from '../src/projects/reading'
import { selectTool } from '../src/offline/toolSnapshots'
import { archiveDocument, localStoryAsset, storedDocument, type DocumentArchive } from '../src/offline/storyMedia'
import { sizePreview } from '../src/offline/estimate'
import { downloadStatus } from '../src/offline/progress'
import { MAX_BYTES, type View } from '../src/offline/area'
import type { Download } from '../src/offline/transfer'

vi.mock('expo-file-system', () => ({ Directory, File, Paths: { document: storage } }))
vi.mock('expo-crypto', () => ({ randomUUID: () => '4e169cff-3ae3-42a7-b00e-80ea1edb0c63' }))
const requests = vi.fn<(url: string) => Promise<Response>>()
vi.mock('expo/fetch', () => ({ fetch: (url: string) => requests(url) }))
afterEach(() => {
  rmSync(storage, { recursive: true, force: true })
  requests.mockReset()
})
const view: View = { camera: { lng: -122.75, lat: 53.914, z: 14 }, bounds: [-122.76, 53.9, -122.74, 53.92] }
const data = (path: string) =>
  readFileSync(
    new URL(
      '../../../public' + path.replace('/data/story-documents/prague/', '/../vendor/pgmaps-story-prague/'),
      import.meta.url,
    ),
  )
async function documentFor(slug: string) {
  const pkg = JSON.parse(data('/data/projects/' + slug + '.json').toString()) as Package
  const r = {
    ...reader(new AbortController().signal),
    json: async <T>(path: string) => JSON.parse(data(path).toString()) as T,
  }
  const book = (await linkedBook(r, pkg, projectBook(pkg)))!
  const doc = archiveDocument(book)!
  return { doc, book }
}
function request(document?: DocumentArchive): Download {
  const selection = selectTool(view, 'projects', {
    kind: 'projects',
    document,
    story: {
      title: 'Story',
      project: 'example-prague',
      layer: 'Projects',
      detail: [],
      facts: { story: 'example/prague.json' },
    },
    chapters: (document?.steps ?? [[]]).map((_, i) => ({
      title: 'Chapter ' + i,
      label: 'Test',
      text: 'Retained guide',
      callout: '',
    })),
  })
  return { name: 'Story', selection, includeData: true }
}
const fetchFile = async (url: string) => new Response(new Uint8Array(data(url.slice(url.indexOf('/data/')))))

it.each(['example/prague', 'example/native-editorial', 'bc-rule-of-road'])(
  'saves %s and reopens its rich copy, local files and stops without requests',
  async (slug) => {
    const { doc, book } = await documentFor(slug)
    const { readArea, writeArea, removeFiles, downloadFiles, folder } = await import('../src/offline/files')
    const save = request(doc)
    const preview = sizePreview(save.selection.places, 'data')
    expect(preview.label).toContain('media')
    expect(doc.assets.length).toBeGreaterThan(0)
    expect(new Set(doc.assets).size).toBe(doc.assets.length)
    requests.mockImplementation(
      process.env.PGMAPS_LIVE_STORY_MEDIA === '1'
        ? (url) => fetch(url, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(12000) })
        : fetchFile,
    )
    const area = await writeArea(save, new AbortController(), (p) => {
      if (p.media) expect(downloadStatus(p).title).toContain('story media')
    })
    expect(requests.mock.calls.map(([url]) => url)).toEqual(doc.assets.map(withBase))
    if (process.env.PGMAPS_LIVE_STORY_MEDIA === '1')
      console.log({ slug, files: doc.assets.length, bytes: area.bytes, note: area.note })
    expect(area.bytes).toBeLessThanOrEqual(MAX_BYTES)
    expect(area.bytes).toBeGreaterThan(preview.bytes)
    expect(downloadFiles(area)).toEqual({ records: area.bytes, basemap: 0, pack: 0 })
    requests.mockReset()
    const { places } = await readArea(area)
    const saved = storedDocument(places[0])!
    expect(saved.steps).toHaveLength(doc.steps.length)
    for (const i of saved.steps.keys()) expect(storyStops(saved, i)).toEqual(storyStops(book, i))
    expect(saved.steps.flat().some((s) => s.type === 'text' && s.runs?.length)).toBe(true)
    expect(
      saved.steps.flat().some((s) => s.type === 'text' && s.runs?.some((r) => typeof r !== 'string' && r.href)),
    ).toBe(false)
    if (slug === 'example/native-editorial')
      expect(saved.steps.flat().some((s) => s.type === 'figure' && s.item.type === 'diagram')).toBe(true)
    for (const path of doc.assets) {
      const current = await localStoryAsset(saved, path)?.()
      expect(current, path).toBeDefined()
      if (path.endsWith('.svg')) expect(current).toMatch(/^data:image\/svg\+xml;base64,/)
      else if (path.endsWith('.mp4')) expect(current).toMatch(/^data:video\/mp4;base64,/)
      else expect(current!.startsWith(folder(area.id).uri)).toBe(true)
    }
    expect(JSON.stringify(places)).not.toContain(folder(area.id).uri)
    expect(requests).not.toHaveBeenCalled()
    removeFiles(area.id)
    expect(folder(area.id).exists).toBe(false)
    expect(await localStoryAsset(saved, doc.assets[0])?.()).toBeUndefined()
  },
  120000,
)

it('remains readable on partial transfer and rejects oversized, redirected, external and corrupt media', async () => {
  const { doc } = await documentFor('bc-rule-of-road')
  const { writeArea, readArea, folder } = await import('../src/offline/files')
  const paths = doc.assets.slice(0, 6)
  const redirect = Object.defineProperty(new Response('<svg></svg>'), 'redirected', { value: true })
  requests
    .mockResolvedValueOnce(new Response('missing', { status: 404 }))
    .mockResolvedValueOnce(new Response('x', { headers: { 'Content-Length': '2000001' } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(2_000_001)))
    .mockResolvedValueOnce(new Response('<svg><image href="https://example.com/foreign"/></svg>'))
    .mockResolvedValueOnce(redirect)
    .mockImplementation(fetchFile)
  const area = await writeArea(request({ ...doc, assets: paths }), new AbortController(), () => {})
  expect(area.note).toContain('Saved 1 of 6 media files')
  const { places } = await readArea(area)
  const archived = storedDocument(places[0])!
  expect(archived.steps.length).toBe(doc.steps.length)
  for (const skipped of paths.slice(0, 5)) expect(localStoryAsset(archived, skipped)).toBeUndefined()
  expect(localStoryAsset(archived, paths[5])).toBeDefined()
  const path = folder(area.id).uri
  const name = readdirSync(path).find((v) => v.startsWith('story-'))!
  writeFileSync(join(path, name), 'truncated')
  expect(await localStoryAsset(archived, paths[5])?.()).toBeUndefined()
  expect(localStoryAsset(storedDocument((await readArea(area)).places[0])!, paths[5])).toBeUndefined()
})

it('keeps legacy guides, refuses injected file locations and cancels the entire staging folder', async () => {
  const { doc, book } = await documentFor('example/native-editorial')
  const { readArea, writeArea, removeFiles } = await import('../src/offline/files')
  for (const document of [undefined, archiveDocument(book, false)]) {
    const area = await writeArea(request(document), new AbortController(), () => {})
    const { places } = await readArea(area)
    expect(storedDocument(places[0])?.assets).toEqual(document?.assets)
    expect(places[0].facts?.chapters?.[0].text).toBe('Retained guide')
    removeFiles(area.id)
  }
  for (const unsafe of [
    'https://example.com/file.png',
    'file:///tmp/photo.png',
    '/data/story-documents/a/../b.png',
    '/data/private.png',
  ]) {
    expect(storedDocument(request({ ...doc, assets: [unsafe] }).selection.places[0])).toBeUndefined()
  }
  expect(requests).not.toHaveBeenCalled()
  const controller = new AbortController()
  requests.mockImplementation(fetchFile)
  await expect(
    writeArea(request(doc), controller, (p) => {
      if (p.media && p.done) controller.abort()
    }),
  ).rejects.toThrow('Cancelled')
  expect(readdirSync(join(storage, 'map-areas'))).toEqual([])
})

it('budgets by actual bytes and skips a large file while preserving the next small one', async () => {
  const { doc } = await documentFor('bc-rule-of-road')
  const { writeStoryMedia } = await import('../src/offline/storyMediaFiles')
  const { folder } = await import('../src/offline/files')
  const dir = folder('4e169cff-3ae3-42a7-b00e-80ea1edb0c63')
  dir.create({ intermediates: true })
  const assets = [...doc.assets].sort((a, b) => data(b).length - data(a).length)
  const smallest = assets.at(-1)!
  const limit = data(smallest).length
  requests.mockImplementation(fetchFile)
  const result = await writeStoryMedia(
    dir,
    { ...doc, assets: [assets[0], smallest, assets[1]] },
    limit,
    new AbortController().signal,
    () => {},
  )
  expect(result).toEqual({ saved: 1, bytes: limit })
  expect(requests).toHaveBeenCalledTimes(2)
  expect(dir.list().map((file) => file.name)).toEqual(['story-1-' + limit + '.svg'])
})

it('rejects a stale or malformed archive and never trusts a saved location as a local file', async () => {
  const { doc } = await documentFor('example/native-editorial')
  const saved = (value: unknown) => storedDocument({ ...request(doc).selection.places[0], ...{ savedDocument: value } })
  for (const copy of [
    { ...doc, v: 2 },
    { ...doc, options: [] },
    { ...doc, places: [{ id: 'bad', label: 'bad', coordinates: [23, 490] }] },
    {
      ...doc,
      assets: Array.from({ length: 65 }, (_, i) => '/data/story-documents/native-example/image-' + i + '.png'),
    },
    { ...doc, assets: [doc.assets[0], doc.assets[0]] },
    { ...doc, poster: 'file://outside.jpg' },
  ])
    expect(saved(copy)).toBeUndefined()
  const candidate = saved({ ...doc, files: { [doc.assets[0]]: 'file://outside.svg' } })
  expect(candidate).toBeDefined()
  expect(localStoryAsset(candidate!, doc.assets[0])).toBeUndefined()
})
