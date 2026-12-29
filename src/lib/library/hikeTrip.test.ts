import { readFileSync } from 'node:fs'
import { describe, it, expect, vi } from 'vitest'
import { cumulativeMetres, type LngLat } from '../routeTools/geometry'
import { daylight, followFix, progress, startWalk } from '../routeTools/hikeNavigation'
import { topoKeys, saveTopo, topoReader } from '../routeTools/trailTopo'
import { unzipSync } from 'fflate'
import { mapMember, readRelief, routeMap } from '../routeTools/relief'
import { history, tripDays } from './hikeTrip'
import { conditions } from './hooks/tripConditions'
import { readHikeGuide, saveHikes } from './hikes'
import { createLibraryStore, memoryBackend } from './store'
import { editAgainst, splitDraft } from './trailEdits'
import { listShareFile } from './share'
import { privateItems } from './privacy'
import { PRIVATE_COPY } from '../share/privacy'
import { itemsToGpx, itemsToGeoJson } from './files'
import { itemLine } from './stats'

const guide = readHikeGuide(readFileSync('src/lib/library/bc-hikes.zip'))
const store = () => createLibraryStore(memoryBackend(), { now: () => new Date().toISOString() })
const start: LngLat = [-123, 49]
const at = Date.parse('2026-06-21T19:00:00Z')
describe('hiking tools', () => {
  it('matches the correct leg of a retraced hike, ignores bad fixes, warns twice-confirmed and clears on return', () => {
    const points: LngLat[] = [start, [-123, 49.005], start]
    const line = { points, distances: cumulativeMetres(points) }
    let w = startWalk(),
      ms = at
    function fix(y: number, x = -123, accuracy = 5) {
      ms += 30000
      w = followFix(line, w, { at: ms, accuracy, point: [x, y] }, true, ms)
    }
    fix(49)
    fix(49.001)
    fix(49.002)
    const p = progress(line, w, 1, ms)
    expect(p.percent).toBeCloseTo(20, 0)
    expect(p.eta).toBeGreaterThan(ms)
    expect(progress(line, w, 1, ms + 60000).eta).toBeUndefined()
    fix(49.002, -122, 200)
    expect(w.track).toHaveLength(3)
    fix(49.002, -123.002)
    expect(w.warning).toBe(false)
    fix(49.002, -123.0021)
    expect(w.warning).toBe(true)
    expect(progress(line, w, 1, ms).eta).toBeUndefined()
    fix(49.003)
    fix(49.004)
    fix(49.005)
    fix(49.004)
    expect(w.warning).toBe(false)
    expect(progress(line, w, 1, ms).percent).toBeGreaterThan(55)
    fix(49.003)
    fix(49.002)
    fix(49.001)
    fix(49)
    expect(progress(line, w, 1, ms).remaining).toBeCloseTo(0)
  })
  it('covers the entire guide at native DEM spacing and reads a long route without a connection', async () => {
    const data = [0, 1, 2, 3].map((i) => readFileSync('src/lib/library/bc-topo-' + i + '.zip'))
    const names = data.map((bytes) => {
      const keys = new Set<string>()
      unzipSync(bytes, {
        filter: (f) => {
          keys.add(f.name)
          return false
        },
      })
      return keys
    })
    let count = 0
    for (const area of guide.areas.values())
      for (const h of area) {
        const points = itemLine(guide.detail(h).items[0])!.points
        for (const [part, keys] of topoKeys(points))
          for (const key of keys) if (!names[part].has(key)) throw Error(h.title + ' missing ' + key)
        count++
      }
    expect(count).toBe(2960)
    const longest = guide.index.rows.reduce((a, b) => (a.metres > b.metres ? a : b))
    const path = itemLine(guide.detail(longest).items[0])!.points
    const read = topoReader(await saveTopo(path, async (i) => data[i]))!
    const start = read(path[0])!
    const end = read(path[Math.floor(path.length / 2)])!
    expect(start.detail).toBe(true)
    expect(start.extent[3]).toBeCloseTo(0.015, 5)
    expect(end.extent[0]).not.toEqual(start.extent[0])
    expect(start.step).toBeLessThanOrEqual(20)
    expect(read([0, 0])).toBeUndefined()
    await expect(
      saveTopo(
        [
          [0, 0],
          [1, 1],
        ],
        async (i) => data[i],
      ),
    ).rejects.toThrow()
    await expect(saveTopo(path, async () => new Uint8Array())).rejects.toThrow()
  }, 60000)
  it('uses the local solar day even after midnight UTC', () => {
    const sun = daylight(start, at)!
    expect(new Date(sun.rise).toISOString().slice(0, 13)).toBe('2026-06-21T12')
    expect(new Date(sun.set).toISOString().slice(0, 13)).toBe('2026-06-22T04')
    expect(daylight(start, at + 6 * 3600000)).toEqual(sun)
  })
  it('shows missing conditions explicitly and never sends the whole route', async () => {
    const request = vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes('bcparks')
          ? { data: [{ title: 'Closed' }], meta: { pagination: { total: 1 } } }
          : url.includes('arcgis')
            ? {
                features: [
                  {
                    geometry: { type: 'Point', coordinates: start },
                    properties: { FIRE_NUMBER: 'BC1', FIRE_STATUS: 'Active' },
                  },
                ],
              }
            : {},
    }))
    vi.stubGlobal('fetch', request)
    try {
      const r = await conditions([start, [-123.456789, 49.1]], 'Test Park', new AbortController().signal)
      expect(r[1]).toContain('unavailable')
      expect(r[2]).toContain('Fire BC1')
      expect(r[3]).toContain('Closed')
      expect(JSON.stringify(request.mock.calls)).not.toContain('123.456789')
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('stores a contour map and trip notes locally while excluding private activity from shares', async () => {
    const db = store()
    const row = guide.index.rows.find((h) => h.title === 'Grouse Grind' && h.returnBy)!
    const saved = await saveHikes(db, guide, [row])
    const item = saved.items[0]
    const text = mapMember(readFileSync('src/lib/library/bc-relief.zip'), item.trail!.ref!)
    const relief = readRelief(text)!
    expect(relief.lines.length).toBeGreaterThan(100)
    const path = itemLine(item)!.points,
      m = routeMap(path, relief.extent)
    expect(path.every((p) => m.project(p).every((c) => c > 0 && c < 64))).toBe(true)
    expect(readRelief('bad data')).toBeUndefined()
    const stages = [
      { name: 'Private night', kind: 'camp' as const, km: 1 },
      { name: 'Spring', kind: 'water' as const, km: 1.5 },
    ]
    expect(tripDays(1900, stages)[1]).toContain('0.90 km to Finish')
    const topo = await saveTopo(path, async (i) => readFileSync('src/lib/library/bc-topo-' + i + '.zip'))
    await db.update(item.id, { relief: text, stages, topo })
    await db.checkIn(item.id, 'personal note', undefined, { seconds: 8000, metres: 1900, climb: 800 })
    const records = await db.records()
    expect(history(records).total).toContain('1.90 km')
    const full = listShareFile(saved.list, records, 'local-abc123').text
    for (const file of [full, itemsToGpx(records.items), JSON.stringify(itemsToGeoJson(records.items))]) {
      expect(file).not.toContain('Private night')
      expect(file).not.toContain('personal note')
      expect(file).not.toContain('relief')
      expect(file).not.toContain('"topo"')
    }
    const redacted = privateItems(records.items, PRIVATE_COPY).items[0]
    expect(redacted.trail?.oneWay).toBe(row.returnBy)
    expect(redacted.trail?.stops ?? []).toHaveLength(0)
    expect(redacted.stages).toBeUndefined()
    expect(redacted.topo).toBeUndefined()
    expect(topoReader((await db.get(item.id))?.topo)?.(path[0])?.centre).toBeGreaterThan(100)
    await db.update(item.id, { topo: '' })
    expect((await db.get(item.id))?.topo).toBeUndefined()
  })
  it('snaps only on a selected reference, never bridges gaps, and splits into independent lines', async () => {
    const db = store()
    const points: LngLat[] = [start, [-123.001, 49.001], [-123, 49.002]]
    const [{ item }] = await db.save([
      { kind: 'route', title: 'Bend', geometry: { type: 'LineString', coordinates: points } },
    ])
    const near: LngLat[] = [start, [-123.00001, 49.002]]
    expect(editAgainst(near, item, 'leg', 1, 'Path')).toHaveLength(3)
    expect(editAgainst(near, item, 'snap', 1, 'Path')[1][1]).toBeCloseTo(49.002, 4)
    expect(() => editAgainst(near, item, 'join', 1, 'Path')).toThrow()
    expect(() => editAgainst(near, { ...item, trail: { oneWay: 'Lift' } }, 'snap', 1, 'Path')).toThrow()
    expect(editAgainst([[-123, 48.999], start], item, 'join', 1, 'Path')).toHaveLength(4)
    await splitDraft(db, points, 1, 'Bend', '')
    expect((await db.records()).items).toHaveLength(3)
  })
})
