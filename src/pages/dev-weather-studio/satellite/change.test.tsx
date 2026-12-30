import { replayPath } from '../testing/replayPath'
import { readFile } from 'node:fs/promises'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { CollapsibleSection } from '@/components/ui/map-panels'
import { CLOUD_REPLAY_TIME, decodeCloudReplay, MILTON_CLOUD_TIME } from '../imagery/cloudReplay'
import type { SatelliteGrid } from '../imagery/satelliteGrid'
import { CHANGE_COLORS, cloudChange, readChange } from './change'
import { CloudChangePanel, usePreviousCloudScan } from './index'

function scan(index: number, changes: Partial<SatelliteGrid> = {}): SatelliteGrid {
  const t = Date.UTC(2025, 0, 1, 23, 50 + index * 10)
  const time = new Date(t).toISOString()
  return {
    time,
    startTime: new Date(t + 20_000).toISOString(),
    endTime: new Date(t + 590_000).toISOString(),
    site: 'GOES-18',
    source: 'goes',
    sourceUrl: 'https://example.com/' + time,
    bounds: [177, -2, -177, 2],
    width: 3,
    height: 2,
    heights: Float32Array.of(0, 1000, NaN, 3000, 4000, 7000),
    ...changes,
  }
}
const previous = scan(0)
const current = scan(1, { heights: Float32Array.of(0, 1500, 2000, NaN, 0, 20000) })

it('keeps the joint quality mask north up, clips only colour and wraps the date line', () => {
  const { rgba, paired } = cloudChange(current, previous)!
  expect(paired).toBe(4)
  const pixel = (i: number) => Buffer.from(rgba.subarray(i * 4, i * 4 + 4)).toString('hex')
  expect([pixel(0), pixel(5)]).toEqual(['00000000', '00000000'])
  for (const [i, color] of [
    [1, 0],
    [2, 6],
    [3, 3],
  ])
    expect(pixel(i)).toBe(CHANGE_COLORS[color].slice(1) + 'ff')
  expect(readChange(current, previous, 2, 0)).toEqual({ lat: 1, lng: -178, before: 7000, after: 20000, delta: 13000 })
  expect(readChange(current, previous, 0, 1)).toEqual({ lat: -1, lng: 178, before: 0, after: 0, delta: 0 })
  expect(readChange(current, previous, 2, 1)).toMatchObject({ before: NaN, after: 2000, delta: NaN })
  expect(cloudChange(scan(1, { heights: Float32Array.of(-1, NaN, 1, Infinity, 20001, NaN) }), previous)?.paired).toBe(0)
})

it('rejects a skipped, reversed or overlapping scan, a platform switch and a different crop', () => {
  for (const other of [
    scan(2),
    scan(-1),
    scan(1, { startTime: previous.startTime }),
    scan(1, { site: 'GOES-17' }),
    scan(1, { source: 'goes-east' }),
    scan(1, { bounds: [178, -2, -176, 2] }),
    scan(1, { width: 2, height: 3 }),
  ])
    expect(cloudChange(other, previous)).toBeNull()
})

it('reproduces the paired footprints from both real NOAA replays', async () => {
  for (const [name, time, count] of [
    ['pacific', CLOUD_REPLAY_TIME, 53895],
    ['milton', MILTON_CLOUD_TIME, 25631],
  ] as const) {
    const bytes = await readFile(replayPath(name + '-clouds.bin'))
    const [first, next] = await decodeCloudReplay(new Response(new Uint8Array(bytes)), time)
    expect(cloudChange(next, first)?.paired).toBe(count)
  }
})

let view: ReactTestRenderer
afterEach(() => {
  act(() => view?.unmount())
  vi.unstubAllGlobals()
})

it('reuses visited scans only, never requests data and clears a stale result while loading or changing area', () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  function Harness({ grid, refresh }: { grid: SatelliteGrid | null; refresh: number }) {
    const prior = usePreviousCloudScan(grid, refresh)
    return <output>{prior?.time ?? 'none'}</output>
  }
  act(() => {
    view = create(<Harness grid={previous} refresh={0} />)
  })
  function seek(grid: SatelliteGrid | null, refresh = 0) {
    act(() => view.update(<Harness grid={grid} refresh={refresh} />))
    return view.root.findByType('output').children[0]
  }
  expect(seek(scan(2))).toBe('none')
  expect(seek(null)).toBe('none')
  expect(seek(current)).toBe(previous.time)
  expect(seek(scan(2))).toBe(current.time)
  expect(seek(scan(3, { bounds: [0, 0, 2, 2] }))).toBe('none')
  expect(seek(current)).toBe('none')
  expect(seek(scan(2), 1)).toBe('none')
  expect(fetch).not.toHaveBeenCalled()
})

it('lets keyboard and pointer users inspect a fixed point across scans without stale readings', () => {
  act(() => {
    view = create(<CloudChangePanel previous={null} current={previous} live={false} />)
  })
  const root = view.root
  act(() => root.findByType(CollapsibleSection).props.onOpenChange(true))
  expect(root.findByType('p').children.join('')).toContain('Advance one frame')
  act(() => view.update(<CloudChangePanel previous={previous} current={current} live={false} />))
  const canvas = root.findByType('canvas')
  const values = () => root.findAllByType('dd').map((v) => v.children.join(''))
  const key = (key: string) =>
    act(() => canvas.props.onKeyDown({ key, preventDefault: vi.fn(), stopPropagation: vi.fn() }))
  expect(canvas.props['aria-describedby']).toBe(root.findByProps({ role: 'status' }).props.id)
  expect(values()).toEqual(['1.0 km', '1.5 km', '+0.5 km'])
  key('ArrowUp')
  expect(values()).toEqual(['4.0 km', '0.0 km', '-4.0 km'])
  key('ArrowLeft')
  expect(values()).toEqual(['3.0 km', '—', '—'])
  key('Enter')
  expect(values()[2]).toBe('+0.5 km')
  act(() =>
    canvas.props.onClick({
      detail: 1,
      clientX: 275,
      clientY: 2,
      currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 200 }) },
    }),
  )
  expect(values()[2]).toBe('+13.0 km')
  act(() => view.update(<CloudChangePanel previous={null} current={null} live />))
  expect(values()).toEqual([])
  act(() => view.update(<CloudChangePanel previous={current} current={scan(2)} live />))
  expect(values()[2]).toBe('-13.0 km')
  act(() => view.update(<CloudChangePanel previous={null} current={scan(3)} live />))
  expect(values()).toEqual([])
  expect(root.findAllByType('canvas')).toHaveLength(0)
})
