import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { joinWinterHill, rideStart } from '@/pages/dev-ski-hills/joinWinterHill'
import { readDefaultMap, shownRecents, withRecent } from '../src/indoor/catalogue'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'
import { hillCredits, hills, matchingHills, rideFile, ridePackage, skiEntry, transferRide } from '../src/ski/catalogue'
import { dispatchControl } from '../src/ski/rideControls'
import { loadRide } from '../src/ski/loadRide'
import { trailMap, trailCamera, winterLayers, winterPaper } from '../src/ski/style'

const sha = async (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const read = (folder: string, name: string) =>
  new Uint8Array(
    readFileSync(new URL('../../../vendor/hart-ski-hill/public/hills/' + folder + '/' + name, import.meta.url)),
  )

describe('Ski Hills in Field', () => {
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
    for (const term of ['Prince George', 'hart ski']) expect(matchingHills(term).map((h) => h.id)).toEqual(['hart'])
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

  for (const hill of hills) {
    it('provides the complete credits for ' + hill.name + ' before downloading', () => {
      const meta = JSON.parse(new TextDecoder().decode(read(hill.ride.package, 'hill.json')))
      expect(hillCredits(hill.id)).toEqual(meta.attribution)
      expect(hillCredits(hill.id).some((source) => source.id === 'osm')).toBe(true)
      for (const source of hillCredits(hill.id)) {
        expect(source.licence).toBeTruthy()
        expect(new URL(source.url).protocol).toBe('https:')
      }
    })
    it('draws ' + hill.name + ' with local map data and no online style', () => {
      const { shapes, items, data } = trailMap(hill.id)
      expect(data.id).toBe(hill.id)
      const ids = new Set(shapes.features.map((f) => f.properties?.id))
      for (const item of items) if (item.type !== 'boundary') expect(ids.has(item.id), item.title).toBe(true)
      expect(new Set(winterLayers().map((layer) => layer.id)).size).toBe(winterLayers().length)
      expect(JSON.stringify(winterPaper)).not.toMatch(/https?:/)
      const view = trailCamera(data.boundary, {
        width: 390,
        height: 844,
        insets: { top: 92, left: 24, right: 24, bottom: 160 },
      })
      expect(view?.zoom).toBeGreaterThan(9)
    })
    it('downloads every required file for ' + hill.name + ' and starts every run using local bytes', async () => {
      const pack = ridePackage(hill.id)
      const saved = new Map<string, string>()
      const progress: number[] = []
      const controller = new AbortController()
      await transferRide(
        pack,
        controller.signal,
        async (url) => {
          expect(url.startsWith(pack.base)).toBe(true)
          return read(hill.ride.package, url.slice(pack.base.length))
        },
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
      expect(() => rideFile(pack, '../hill.json')).toThrow()
      const { items } = trailMap(hill.id)
      const runs = items.filter((i) => i.type === 'run')
      const online = globalThis.fetch
      const fetchLocal = vi.spyOn(globalThis, 'fetch').mockImplementation((url, options) => {
        if (!String(url).startsWith('blob:')) throw Error('Unexpected network read')
        return online(url, options)
      })
      try {
        const result = await loadRide(hill.id, runs[0].id, async (name) => saved.get(name)!, controller.signal)
        expect(result.hill.meta.id).toBe(hill.ride.package)
        expect(result.start.label).toBe(runs[0].title)
        const winter = joinWinterHill(result.hill, items)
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
    const pack = ridePackage(hill.id)
    const controller = new AbortController()
    const bytes = read(hill.ride.package, pack.files[0].name)
    const progress = vi.fn()
    const write = vi.fn(async () => {})
    const run = () => transferRide(pack, controller.signal, async () => bytes, sha, write, progress)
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
})
