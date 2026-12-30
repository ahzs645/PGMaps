import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { joinWinterHill, rideStart } from '@/pages/dev-ski-hills/joinWinterHill'
import { fieldMapHost, postToField, skiMapPath } from '@/pages/dev-ski-hills/fieldMap'
import { readShareLink, phoneShareLink } from '@/lib/share/envelope'
import { readSkiRoute, shareSkiRoute } from '@/lib/share/skiRoute'
import { matchesSkiRoute, restorePoint } from '@/pages/dev-ski-hills/routePlan'
import { skiRouteItem } from '@/pages/dev-ski-hills/routeLibrary'
import { connections, itemProfile, LABEL_ZOOM, NUMBER_ZOOM } from '@/pages/dev-ski-hills/skiHill'
import { onHill, readSkiMessage } from '../src/ski/online'
import { readLand } from '../../../scripts/ski-hills/elevation-archive.mjs'
import { hillContent, hillFiles, readHillFile } from './skiFiles'
import { readDefaultMap, shownRecents, withRecent } from '../src/indoor/catalogue'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'
import {
  hillBytes,
  hills,
  matchingHills,
  readHillFiles,
  readHillIndex,
  rideNames,
  skiEntry,
  transferHill,
  type HillFiles,
} from '../src/ski/catalogue'
import { readHill } from '../src/ski/trails'
import type { SkiId } from '../src/ski/catalogue'
import { dispatchControl } from '../src/ski/rideControls'
import { loadRide } from '../src/ski/loadRide'
import { hillView } from '@/pages/dev-ski-hills/skiHill'
import { plannerHill } from '../src/ski/planner'
import { fillTreeInstances, readForest, readTreeInstances, TREE_FLOATS } from '@/pages/dev-ski-hills/forest'
import {
  skiElevation,
  skiDem,
  skiRelief,
  snowLayer,
  trailMap,
  trailCamera,
  winterLayers,
  winterPaper,
} from '../src/ski/style'
import { ratingColor } from '@/pages/dev-ski-hills/skiHill'
import { WINTER, WINTER_NIGHT } from '@/pages/dev-ski-hills/winterStyle'
import { contourLayers } from '../src/ski/contours'
import { aroundLayers } from '../src/ski/around'
import { runClosed } from '@/pages/dev-ski-hills/runReport'

const sha = async (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
/** The list the site would publish for a hill. The elevation archive is made by its own script. */
function published(id: SkiId): HillFiles {
  const files = { ...hillFiles(id), 'elevation.pmtiles': new Uint8Array([1, 2, 3]) }
  return {
    version: '0123456789ab',
    files: Object.fromEntries(
      Object.entries(files).map(([name, bytes]) => [
        name,
        { path: id + '/' + name.replace('/', '-'), bytes: bytes.length, sha256: digest(bytes) },
      ]),
    ),
  }
}
const publishedFile = (id: SkiId) => async (name: string) =>
  name === 'elevation.pmtiles' ? new Uint8Array([1, 2, 3]) : readHillFile(id)(name)

describe('Ski Hills in Field', () => {
  it('opens the full map on the same hill and keeps the selected feature', () => {
    const target = { hill: 'revelstoke', item: 'critical-path' } as const
    expect(skiMapPath({ hill: 'hart' })).toBe('/dev/ski-hills/?field=1&hill=hart')
    expect(skiMapPath(target)).toBe('/dev/ski-hills/?field=1&hill=revelstoke&item=critical-path')
    expect(skiMapPath(target, 'conditions')).toBe('/dev/ski-hills/?field=1&hill=revelstoke&conditions=1')
    expect(skiMapPath({ hill: 'otway' }, 'conditions')).toBe('/dev/ski-hills/?field=1&hill=otway&conditions=1')
    expect(skiMapPath({ hill: 'otway' }, 'ride')).toBe('/dev/ski-hills/?field=1&hill=otway')
    expect(skiMapPath(target, 'plan')).toBe('/dev/ski-hills/?field=1&hill=revelstoke&plan=1')
    expect(skiMapPath(target, 'ride')).toBe(skiMapPath(target) + '&show=ride')
    expect(skiMapPath(target, 'fall-line')).toBe(skiMapPath(target) + '&show=fall-line')
    expect(skiMapPath({ hill: 'otway' }, 'fall-line')).toBe('/dev/ski-hills/?field=1&hill=otway')
    expect(skiMapPath({ ...target, item: 'abc&hill=hart' })).toContain('item=abc%26hill%3Dhart')
    expect(fieldMapHost(new URLSearchParams('field=1'))).toBeUndefined()
  })
  it('only accepts selections and route previews from the configured Ski Hills document', () => {
    const site = 'https://example.org/app'
    const url = site + skiMapPath({ hill: 'hart' })
    const messages: string[] = []
    const host = { postMessage: (data: string) => messages.push(data) }
    const selection = { hill: 'hart', item: 'lift-12' } as const
    postToField(host, { type: 'ski-selection', ...selection })
    const read = (data: string, source = url) => readSkiMessage(site, { url: source, data })
    expect(read(messages[0])).toEqual({ type: 'selection', selection })
    expect(read(JSON.stringify({ type: 'ski-selection', hill: 'otway' }))).toEqual({
      type: 'selection',
      selection: { hill: 'otway' },
    })
    expect(read(messages[0], url.replace('example.org', 'example.org.invalid'))).toBeUndefined()
    expect(read(messages[0], url.replace('ski-hills', 'other'))).toBeUndefined()
    expect(read(messages[0].replace('hart', 'constructor'))).toBeUndefined()
    expect(read('')).toBeUndefined()
    expect(read('x'.repeat(600_000))).toBeUndefined()
    const { data, destination } = trailMap('hart', hillContent('hart'))
    const line = data.lifts[0].line
    const route = skiRouteItem({ hill: destination.name, hillId: 'hart', start: 'Base', finish: 'Summit', line })
    postToField(host, { type: 'ski-save-route', hill: 'hart', route })
    const offered = read(messages[1])
    expect(offered).toMatchObject({ type: 'route', hill: 'hart', route: { title: route.title, kind: 'route' } })
    if (offered?.type !== 'route') throw Error('No route')
    expect(onHill(offered.route, data)).toBe(true)
    expect(onHill(offered.route, hillContent('revelstoke').data)).toBe(false)
    const point = { type: 'Point', coordinates: line[0] }
    expect(
      read(JSON.stringify({ type: 'ski-save-route', hill: 'hart', route: { ...route, geometry: point } })),
    ).toBeUndefined()
  })
  it('keeps simultaneous holds separate and rejects incomplete or unknown commands', () => {
    const send = vi.fn()
    dispatchControl(send, 'jump', 'down')
    dispatchControl(send, 'boost', 'down')
    dispatchControl(send, 'jump', 'cancel')
    dispatchControl(send, 'boost', 'up')
    dispatchControl(send, 'wing')
    dispatchControl(send, 'wind')
    dispatchControl(send, '__proto__')
    dispatchControl(send, 'jump')
    dispatchControl(send, 'sound', 'down')
    dispatchControl(send, 'grab', 'invalid')
    expect(send.mock.calls).toEqual([
      ['jump', 'down'],
      ['boost', 'down'],
      ['jump', 'cancel'],
      ['boost', 'up'],
      ['wing'],
      ['wind'],
    ])
  })
  it('searches places and remembers the hill and the recent map', () => {
    expect(matchingHills('Prince George').map((h) => h.id)).toEqual(['hart', 'otway'])
    expect(matchingHills('hart ski').map((h) => h.id)).toEqual(['hart'])
    for (const term of ['Otway', 'Caledonia', 'cross country', 'Nordic'])
      expect(matchingHills(term).map((h) => h.id)).toEqual(['otway'])
    for (const term of ['Troll', 'Quesnel']) expect(matchingHills(term).map((h) => h.id)).toEqual(['troll'])
    expect(matchingHills('Revelstoke').map((h) => h.id)).toEqual(['revelstoke'])
    expect(matchingHills('snowboard')).toEqual(hills)
    expect(matchingHills('forestry')).toEqual([])
    const recentMaps = withRecent(['food', skiEntry.id], skiEntry.id)
    const state = parseAppState(serializeAppState({ ...EMPTY_STATE, recentMaps, defaultMap: { ski: 'hart' } }))
    expect(state.defaultMap).toEqual({ ski: 'hart' })
    expect(state.recentMaps).toEqual([skiEntry.id, 'food'])
    expect(shownRecents(state.recentMaps, { active: 'explorer', inField: false, indoor: false, ski: true })).toEqual([
      'food',
    ])
    expect(readDefaultMap({ ski: '../private' }, () => false)).toBeUndefined()
  })

  it('recolours the same layers for the dark map, so it changes in place and keeps the terrain', () => {
    const { data: hill } = trailMap('revelstoke', hillContent('revelstoke'))
    const shape = (layers: ReturnType<typeof winterLayers>) => layers.map(({ paint: _, ...layer }) => layer)
    expect(shape(winterLayers(hill, 'x', true, WINTER_NIGHT))).toEqual(shape(winterLayers(hill, 'x')))
    expect(shape(contourLayers(true, WINTER_NIGHT))).toEqual(shape(contourLayers(true)))
    expect(Object.values(aroundLayers(true, WINTER_NIGHT)).map(shape)).toEqual(
      Object.values(aroundLayers(true)).map(shape),
    )
    // The mounted ground takes over the base style's own layer: a second background would hide the trails.
    expect(winterPaper(WINTER_NIGHT).layers).toEqual([snowLayer(WINTER_NIGHT)])
    expect(snowLayer(WINTER).id).toBe(snowLayer(WINTER_NIGHT).id)
    const day = JSON.stringify([winterPaper(), skiRelief(0.5), winterLayers(hill, 'x'), contourLayers(true)])
    const night = JSON.stringify([
      winterPaper(WINTER_NIGHT),
      skiRelief(0.5, true, WINTER_NIGHT),
      winterLayers(hill, 'x', true, WINTER_NIGHT),
      contourLayers(true, WINTER_NIGHT),
    ])
    for (const colour of [WINTER.snow, WINTER.forest, WINTER.shadow, WINTER.contour]) {
      expect(day).toContain(colour)
      expect(night).not.toContain(colour)
    }
  })
  it('keeps every run readable against its groomed edge, and the edge against the ground, day and night', () => {
    const light = (hex: string) =>
      [1, 3, 5]
        .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
    const contrast = (a: string, b: string) => {
      const [low, high] = [light(a), light(b)].sort((x, y) => x - y)
      return (high + 0.05) / (low + 0.05)
    }
    for (const { groomed } of [WINTER, WINTER_NIGHT])
      for (const rating of ['easy', 'intermediate', 'advanced', 'expert'] as const)
        expect(contrast(ratingColor(rating), groomed), rating).toBeGreaterThan(2.4)
    expect(contrast(WINTER_NIGHT.groomed, WINTER_NIGHT.snow)).toBeGreaterThan(7)
  })

  it('marks the runs the resort reported closed, and has every picture the layers name', () => {
    const { data, report, shapes } = trailMap('revelstoke', hillContent('revelstoke'))
    const closed = new Set(shapes.features.filter((f) => f.properties?.closed).map((f) => f.properties?.id))
    const whole = data.runs.filter((run) => runClosed(run, report))
    expect(whole.length).toBeGreaterThan(10)
    for (const run of whole) expect(closed.has(run.id), run.name ?? run.id).toBe(true)
    // Hart publishes no report, so nothing there is marked.
    expect(trailMap('hart', hillContent('hart')).shapes.features.some((f) => f.properties?.closed)).toBe(false)
    expect(trailMap('hart', hillContent('hart')).report).toBeNull()
    const ratings = new Set(shapes.features.map((f) => f.properties?.rating).filter(Boolean))
    const pictures = [
      ...[...ratings].flatMap((rating) => ['ski-' + rating, 'ski-closed-' + rating]),
      ...['ski-boundary-plain', 'ski-boundary-not-patrolled', 'ski-arrow', 'ski-lift-bar'],
      ...['ski-station-on', 'ski-station-off'],
    ]
    const bundle = readFileSync(new URL('../src/ski/scenery.ts', import.meta.url), 'utf8')
    for (const name of pictures) {
      expect(existsSync(new URL(`../assets/ski/${name}@3x.png`, import.meta.url)), name).toBe(true)
      expect(bundle).toContain(`'${name}': require('../../assets/ski/${name}.png')`)
    }
  })
  it('draws the country round the hill only when it is wanted, under the trails', () => {
    const { ground, over, names } = aroundLayers(true)
    const all = [...ground, ...over, ...names]
    expect(new Set(all.map((layer) => layer.id)).size).toBe(all.length)
    const hidden = aroundLayers(false)
    // A hidden layer asks for no tiles. It stays mounted because the shading and contours are placed by its name.
    for (const layer of [...hidden.ground, ...hidden.over, ...hidden.names])
      expect(layer.layout?.visibility, layer.id).toBe('none')
  })

  for (const hill of hills) {
    it('sets ' + hill.name + ' at its own height among the mountains round it', () => {
      const file = new URL(`../../../src/pages/dev-ski-hills/data/${hill.id}-land.bin`, import.meta.url)
      const land = readLand(readFileSync(file))
      const { data } = trailMap(hill.id, hillContent(hill.id))
      const apart = data.boundary.map(([lng, lat, height]) => {
        const y = (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2
        return Math.abs(land.at((lng + 180) / 360, y) - height)
      })
      // Two surveys at 48 m and 2 to 4 m a cell differ on a steep slope, and never by a different place's height.
      expect(apart.reduce((a, b) => a + b, 0) / apart.length).toBeLessThan(12)
      expect(Math.max(...apart)).toBeLessThan(60)
    })
    it('reads ' + hill.name + ' and its complete credits from its own files', async () => {
      const content = await readHill(published(hill.id).files, readHillFile(hill.id))
      expect(content).toEqual(hillContent(hill.id))
      expect(content.surroundings).toHaveLength(3)
      const { credits } = content
      expect(credits.some((source) => source.id === 'osm')).toBe(true)
      for (const source of credits) {
        expect(source.licence).toBeTruthy()
        expect(new URL(source.url).protocol).toBe('https:')
      }
    })
    it('keeps ' + hill.name + ' local beneath optional lettering and above bundled relief', () => {
      const { shapes, items, data } = trailMap(hill.id, hillContent(hill.id))
      expect(data.id).toBe(hill.id)
      const ids = new Set(shapes.features.map((f) => f.properties?.id))
      for (const item of items) if (item.type !== 'boundary') expect(ids.has(item.id), item.title).toBe(true)
      expect(new Set(winterLayers(data).map((layer) => layer.id)).size).toBe(winterLayers(data).length)
      expect(winterPaper().sources).toEqual({})
      expect(winterPaper().layers[0].type).toBe('background')
      expect(skiRelief(hill.shading, false)).toMatchObject({ source: skiDem.id, layout: { visibility: 'none' } })
      const lines = shapes.features.filter((f) => ['lift', 'run'].includes(f.properties?.kind))
      expect(lines.every((f) => !!f.properties?.label)).toBe(true)
      expect(new Set(lines.filter((f) => f.properties?.slow).map((f) => f.properties?.id))).toEqual(
        new Set(data.runs.filter((r) => r.slow).map((r) => r.id)),
      )
      const withoutNames = winterLayers(data, undefined, false)
      // A name's own zoom is a size, so the tilted map's coarser far tiles still carry it.
      const size = (id: string) => withoutNames.find((layer) => layer.id === id)!.layout as { 'text-size': unknown[] }
      expect(size('ski-names')['text-size'].slice(4, 6)).toEqual([0, LABEL_ZOOM])
      expect(size('ski-numbers')['text-size'].slice(4, 6)).toEqual([0, NUMBER_ZOOM])
      const byId = new Map(items.map((item) => [item.id, item]))
      for (const item of items) {
        const profile = itemProfile(item)
        if (item.type === 'run' || item.type === 'lift') {
          expect(profile!.distance).toBeGreaterThan(0)
          for (const other of connections(item, data, byId)) expect(connections(other, data, byId)).toContain(item)
        } else expect(profile).toBeUndefined()
      }
      expect(
        withoutNames
          .filter((layer) => layer.layout && 'text-field' in layer.layout)
          .every((layer) => layer.layout?.visibility === 'none'),
      ).toBe(true)
      expect(withoutNames.filter((layer) => layer.type !== 'symbol')).toEqual(
        winterLayers(data).filter((layer) => layer.type !== 'symbol'),
      )
      const view = trailCamera(data.boundary, {
        width: 390,
        height: 844,
        insets: { top: 92, left: 24, right: 24, bottom: 160 },
      })
      expect(view?.zoom).toBeGreaterThan(9)
      const direction = hillView(data)
      const raised = trailCamera(
        data.boundary,
        { width: 390, height: 844, insets: { top: 140, left: 30, right: 30, bottom: 160 } },
        { ...direction, exaggeration: hill.exaggeration },
      )
      expect(raised).toMatchObject(direction)
      expect(raised!.pitch).toBeGreaterThan(0)
      expect(skiElevation('file:///hill.pmtiles')).toMatchObject({
        url: 'pmtiles://file:///hill.pmtiles',
        encoding: 'terrarium',
        tileSize: 256,
        id: 'ski-dem',
      })
    })
    it('packs every ' + hill.name + ' tree directly into the same bytes as the web vertex buffer', () => {
      const file = readFileSync(
        new URL('../../../src/pages/dev-ski-hills/data/' + hill.id + '-trees.bin', import.meta.url),
      )
      const trees = readForest(new Uint8Array(file).buffer)
      const reference = new Float32Array(trees.count * TREE_FLOATS)
      fillTreeInstances(trees, reference)
      // A file can occupy just a subrange of the byte buffer supplied by Expo.
      const storage = new Uint8Array(file.length + 8)
      storage.set(file, 3)
      const bytes = storage.subarray(3, 3 + file.length)
      const { instances: native, origin, perSquareMetre } = readTreeInstances(bytes)
      expect(origin).toEqual(trees.origin)
      expect(perSquareMetre).toBe(trees.perSquareMetre)
      expect(Buffer.from(native.buffer).equals(Buffer.from(reference.buffer))).toBe(true)
      expect(() => readTreeInstances(bytes.subarray(0, -1))).toThrow(/cut short/)
      const web = new Float32Array(TREE_FLOATS)
      fillTreeInstances(trees, web, new Uint32Array([trees.count - 1]))
      expect(native.slice(-TREE_FLOATS)).toEqual(web)
      expect(native.every(Number.isFinite)).toBe(true)
    })
    it('downloads every required file for ' + hill.name + ' and starts every run using local bytes', async () => {
      const pack = published(hill.id)
      const saved = new Map<string, string>()
      const progress: number[] = []
      const controller = new AbortController()
      await transferHill(
        pack,
        controller.signal,
        publishedFile(hill.id),
        sha,
        async (name, data) => {
          await Promise.resolve()
          saved.set(name, Buffer.from(data).toString('base64'))
        },
        (fraction) => {
          expect(saved.size).toBe(progress.length + 1)
          progress.push(fraction)
        },
      )
      expect(progress.at(-1)).toBe(1)
      expect([...saved.keys()].sort()).toEqual(Object.keys(pack.files).sort())
      const names = rideNames(pack)
      const { items } = trailMap(hill.id, hillContent(hill.id))
      const runs = items.filter((i) => i.type === 'run')
      const online = globalThis.fetch
      const fetchLocal = vi.spyOn(globalThis, 'fetch').mockImplementation((url, options) => {
        if (!String(url).startsWith('blob:')) throw Error('Unexpected network read')
        return online(url, options)
      })
      try {
        const result = await loadRide(hill.id, runs[0].id, names, async (name) => saved.get(name)!, controller.signal)
        expect(result.hill.meta.id).toBe(hill.ride.package)
        expect(result.start.label).toBe(runs[0].title)
        const winter = joinWinterHill(result.hill, items)
        const files: string[] = []
        const local = await plannerHill(items, async (name) => {
          files.push(name)
          return readHillFile(hill.id)(name)
        })
        expect(files).toHaveLength(5)
        expect(local.places).toEqual(winter.places)
        const point = (id: string) => local.places.find((p) => p.id === id)!.point
        const from = point('hill:summit'),
          to = point('hill:base')
        const route = local.plan(from, to)
        expect(route).toBeTruthy()
        expect(route).toEqual(winter.plan(from, to))
        const shared = shareSkiRoute({
          hill: hill.id,
          name: hill.name,
          start: restorePoint(local, 'hill:summit')!,
          finish: restorePoint(local, 'hill:base')!,
          line: route!.geometry.map(local.placeOf),
          directions: route!.steps.map((step) => step.instruction),
        })
        if (shared.kind !== 'link') throw Error('Default ski route did not fit a link')
        const received = readSkiRoute(readShareLink(phoneShareLink(shared.link)))
        const trip = winter.plan(
          restorePoint(winter, received.start)!.point,
          restorePoint(winter, received.finish)!.point,
        )!
        expect(matchesSkiRoute(received, trip.geometry.map(winter.placeOf))).toBe(true)
        const planned = await loadRide(hill.id, null, names, async (name) => saved.get(name)!, controller.signal, {
          from,
          to,
          label: 'Summit to base',
        })
        expect(planned.start.label).toBe('Summit to base')
        for (const run of runs) {
          const leg = rideStart(winter, run.id)
          expect(leg.label, run.id).toBe(run.title)
          const candidates = result.hill.runs.filter((r) => winter.drawn(run.id).includes(r.id))
          const highest = candidates.reduce((a, b) => (a.startElevation >= b.startElevation ? a : b))
          expect(leg.runId).toBe(highest.id)
        }
        expect(result.hill.trees.length).toBeGreaterThan(0)
        expect(result.hill.lifts.length).toBeGreaterThan(0)
      } finally {
        fetchLocal.mockRestore()
      }
    })
  }

  it('does not report success for corrupt bytes, a failed disk write or cancellation', async () => {
    const hill = hills[0]
    const pack = published(hill.id)
    const controller = new AbortController()
    const bytes = await readHillFile(hill.id)(Object.keys(pack.files)[0])
    const progress = vi.fn()
    const write = vi.fn(async () => {})
    const run = () => transferHill(pack, controller.signal, async () => bytes, sha, write, progress)
    bytes[0] ^= 1
    await expect(run()).rejects.toThrow('Invalid')
    expect(write).not.toHaveBeenCalled()
    bytes[0] ^= 1
    write.mockRejectedValueOnce(Error('No space'))
    await expect(run()).rejects.toThrow('No space')
    write.mockImplementationOnce(async () => controller.abort())
    await expect(run()).rejects.toThrow('Cancelled')
    expect(progress).not.toHaveBeenCalled()
  })

  it('refuses a list of files that could write or read outside a hill, or that a newer site has changed', () => {
    const good = published('hart')
    expect(readHillFiles(JSON.parse(JSON.stringify(good)))).toEqual(good)
    expect(hillBytes(good)).toBeGreaterThan(1e6)
    const index = { format: 1, hills: { hart: good } }
    expect(readHillIndex(index, 'hart')).toEqual(good)
    expect(() => readHillIndex({ ...index, format: 2 }, 'hart')).toThrow('Update PGMaps Field')
    expect(() => readHillIndex(null, 'hart')).toThrow('Update PGMaps Field')
    expect(() => readHillIndex(index, 'troll')).toThrow('not available')
    const file = good.files['map.json']
    const { 'map.json': _, ...rest } = good.files
    expect(() => readHillFiles({ ...good, files: rest })).toThrow('missing files')
    expect(() => readHillFiles({ ...good, version: '../hart' })).toThrow('not available')
    for (const files of [
      { '../map.json': file },
      { 'ride/../../map.json': file },
      { 'map.json': { ...file, path: '../../secret.json' } },
      { 'map.json': { ...file, path: 'https://example.org/map.json' } },
      { 'map.json': { ...file, sha256: 'x' } },
      { 'map.json': { ...file, bytes: 1e12 } },
    ])
      expect(() => readHillFiles({ ...good, files: { ...rest, ...files } })).toThrow('Invalid')
  })
})
