import { replayPath } from '../testing/replayPath'
import { readFile } from 'node:fs/promises'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CollapsibleSection } from '@/components/ui/map-panels'
import { CLOUD_REPLAY_TIME, decodeCloudReplay, MILTON_CLOUD_TIME } from '../imagery/cloudReplay'
import type { SatelliteGrid } from '../imagery/satelliteGrid'
import { CloudChangePanel } from './CloudChangePanel'
import { analyzePatterns, displacement, patternPosition, type MotionPair, type PatternAnalysis } from './motion'

/** About 10 km per cell across the antimeridian. Apply a known offset,
 * contrast change and bias. Edges without a source stay masked. */
function translation(dx = 2, dy = -1, sample?: (x: number, y: number) => number): MotionPair {
  const size = 58
  let seed = 7
  const grid = (offset: number): SatelliteGrid => {
    const time = Date.UTC(2024, 0, 1, 0, offset)
    return {
      width: size,
      height: size,
      bounds: [177.39, -2.61, -177.39, 2.61],
      time: new Date(time).toISOString(),
      startTime: new Date(time + 20_000).toISOString(),
      endTime: new Date(time + 590_000).toISOString(),
      site: 'GOES-18',
      source: 'goes',
      sourceUrl: 'https://example.com/' + offset,
      heights: new Float32Array(size * size).fill(NaN),
    }
  }
  const previous = grid(0),
    current = grid(10)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const v = sample ? sample(x, y) : 3000 + (seed % 6000)
      previous.heights[x + y * size] = v
      if (x + dx < 0 || x + dx >= size || y + dy < 0 || y + dy >= size) continue
      current.heights[x + dx + (y + dy) * size] = 1.25 * v + 600
    }
  return { current, previous }
}

describe('GOES height pattern matching', () => {
  it('recovers known horizontal and diagonal shifts with height bias and contrast changes', () => {
    for (const [dx, dy] of [
      [-2, 0],
      [0, 3],
      [2, -1],
    ]) {
      const { matches, tested } = analyzePatterns(translation(dx, dy))
      expect(tested).toBe(16)
      expect(matches).toHaveLength(tested)
      for (const m of matches) {
        expect(m).toMatchObject({ dx, dy })
        expect(m.correlation).toBeCloseTo(1)
        expect(m.separation).toBeGreaterThan(0.04)
      }
    }
  })

  it('expresses grid motion in the correct hemisphere and confines the estimate to the scan interval', () => {
    const pair = translation()
    const match = analyzePatterns(pair).matches[0]
    const shift = displacement(pair.previous, match)
    expect(shift.direction).toBe('SE')
    expect(shift.km).toBeCloseTo(22.4, 1)
    expect(patternPosition(match, -1)).toEqual({ x: match.x, y: match.y })
    expect(patternPosition(match, 0.5)).toEqual({ x: match.x + 1, y: match.y - 0.5 })
    expect(patternPosition(match, 2)).toEqual({ x: match.x + 2, y: match.y - 1 })
  })

  it('rejects flat, stationary, periodic, search-edge and poorly supported shifts', () => {
    const sparse = translation()
    for (let i = 0; i < sparse.current.heights.length; i += 3) sparse.current.heights[i] = NaN
    for (const pair of [
      sparse,
      translation(2, 0, () => 8000),
      translation(0, 0),
      translation(4, 0),
      translation(1, 0, (x, y) => ((x % 3) + 3 * (y % 3)) * 1000),
    ])
      expect(analyzePatterns(pair).matches).toHaveLength(0)
  })

  it('rejects a unique forward peak when the reverse match is ambiguous', () => {
    // The earlier scan repeats every four columns. Keep a single 15-column
    // strip of that texture in the later scan, shifted east by two cells.
    const pair = translation(2, 0, (x, y) => 3000 + 6000 * Math.abs(Math.sin((x % 4) * 71.5 + y * y * 7.3)))
    const { current, previous } = pair
    for (let i = 0; i < current.heights.length; i++) if (i % 58 < 10 || i % 58 > 24) current.heights[i] = 1000
    const matchesAt15 = () => analyzePatterns(pair).matches.filter((m) => m.x === 15)
    expect(matchesAt15()).toHaveLength(0)
    // Removing the duplicate leaves the true source patch unchanged.
    for (let i = 0; i < previous.heights.length; i++) if (i % 58 > 22) previous.heights[i] = 1000
    expect(matchesAt15()).toHaveLength(4)
  })

  it('excludes paths crossing missing returns and patches without nearby agreement', () => {
    const pair = translation()
    pair.current.heights[16 + 15 * 58] = NaN // intermediate path cell
    expect(analyzePatterns(pair).matches.some((m) => m.x === 15 && m.y === 15)).toBe(false)
    for (let y = 15; y <= 42; y += 9)
      for (let x = 15; x <= 42; x += 9) if (x !== 42 || y !== 42) pair.previous.heights[x + y * 58] = NaN
    expect(analyzePatterns(pair).matches).toHaveLength(0)
  })

  it('refuses mismatched or coarse pairs before matching', () => {
    const { current, previous } = translation()
    expect(analyzePatterns({ previous, current: { ...current, site: 'GOES-19' } }).tested).toBe(0)
    expect(analyzePatterns({ previous, current: { ...current, time: previous.time } }).tested).toBe(0)
    const bounds: SatelliteGrid['bounds'] = [-150, 20, -95, 60]
    expect(analyzePatterns({ previous: { ...previous, bounds }, current: { ...current, bounds } }).tested).toBe(0)
  })

  it.each([
    { name: 'pacific', time: CLOUD_REPLAY_TIME, counts: [9, 18, 12, 12, 12] },
    { name: 'milton', time: MILTON_CLOUD_TIME, counts: [12, 10] },
  ])(
    'finds sparse shifts in every adjacent pair of the $name archive',
    async ({ name, time, counts }) => {
      const bytes = await readFile(replayPath(name + '-clouds.bin'))
      const scans = await decodeCloudReplay(new Response(new Uint8Array(bytes)), time)
      const actual = scans.slice(1).map((current, i) => {
        const previous = scans[i]
        const { matches } = analyzePatterns({ previous, current })
        for (const m of matches) {
          expect(m.correlation).toBeGreaterThanOrEqual(0.85)
          expect(m.separation).toBeGreaterThanOrEqual(0.04)
          expect(Number.isFinite(previous.heights[m.x + m.y * previous.width])).toBe(true)
          expect(Number.isFinite(current.heights[m.x + m.dx + (m.y + m.dy) * current.width])).toBe(true)
        }
        return matches.length
      })
      expect(actual).toEqual(counts)
    },
    15000,
  )
})

describe('opt-in motion inset', () => {
  let view: ReactTestRenderer
  afterEach(() => {
    act(() => view?.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function setup(reduced = false) {
    vi.useFakeTimers()
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: reduced, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const tasks: FakeWorker[] = []
    class FakeWorker {
      constructor() {
        tasks.push(this)
      }
      onmessage!: (event: { data: PatternAnalysis }) => void
      postMessage = vi.fn()
      terminate = vi.fn()
      finish() {
        const pair = this.postMessage.mock.calls[0][0] as MotionPair
        this.onmessage({ data: analyzePatterns(pair) })
      }
    }
    vi.stubGlobal('Worker', FakeWorker)
    const props = translation()
    act(() => {
      view = create(<CloudChangePanel {...props} live={false} />)
    })
    const root = view.root
    act(() => root.findByType(CollapsibleSection).props.onOpenChange(true))
    const tab = (name: string) => root.findAllByType('button').find((b) => b.children.includes(name))!
    const toggle = (name: string) => act(() => tab(name).props.onClick())
    const slider = () => root.findByType('input')
    const play = () => root.findAllByProps({ 'aria-label': 'Play pattern motion' })
    return { tasks, root, toggle, slider, play }
  }

  it('starts the worker only on request, scrubs, pauses and switches back to fixed samples', () => {
    const { tasks, root, toggle, slider, play } = setup()
    expect(tasks).toHaveLength(0)
    toggle('Pattern motion')
    expect(tasks).toHaveLength(1)
    act(() => tasks[0].finish())
    expect(tasks[0].terminate).toHaveBeenCalled()
    expect(slider().props.value).toBe(0)
    act(() => play()[0].props.onClick())
    act(() => {
      vi.advanceTimersByTime(50)
    })
    expect(slider().props.value).toBe(2)
    act(() => slider().props.onChange({ target: { value: '50' } }))
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(slider().props['aria-valuetext']).toContain('Estimated')
    expect(slider().props.value).toBe(50)
    const dot = () => root.findAllByType('circle').at(-1)!
    expect(dot().props.cx).toBe(8.5)
    expect(dot().props.cy).toBe(8)
    act(() => slider().props.onChange({ target: { value: '100' } }))
    expect(slider().props['aria-valuetext']).toBe('End')
    expect(dot().props.cx).toBe(9.5)
    toggle('Height change')
    expect(root.findAllByType('dd')).toHaveLength(3)
    toggle('Pattern motion')
    expect(tasks).toHaveLength(1)
    expect(slider().props.value).toBe(0)
  })

  it('drops outdated tasks and exposes only manual position changes for reduced motion', () => {
    const { tasks, root, toggle, slider, play } = setup(true)
    toggle('Pattern motion')
    const pair = translation(-2, 0)
    act(() => view.update(<CloudChangePanel {...pair} live={false} />))
    expect(tasks[0].terminate).toHaveBeenCalled()
    act(() => tasks[0].finish())
    expect(root.findAllByType('input')).toHaveLength(0)
    act(() => tasks[1].finish())
    expect(play()).toHaveLength(0)
    act(() => slider().props.onChange({ target: { value: '25' } }))
    expect(slider().props.value).toBe(25)
    const start = () =>
      root
        .findByProps({ role: 'status' })
        .findAllByType('div')
        .find((d) => d.children[0] === 'Start ')!
        .children.join('')
    const before = start()
    act(() => root.findAllByProps({ 'aria-label': 'Next matched patch' })[0].props.onClick())
    expect(start()).not.toBe(before)
    const region = root.findAllByType('canvas')[0]
    act(() => region.props.onKeyDown({ key: 'ArrowLeft', preventDefault: vi.fn(), stopPropagation: vi.fn() }))
    expect(start()).toBe(before)
    act(() => view.update(<CloudChangePanel current={null} previous={null} live={false} />))
    expect(root.findAllByType('canvas')).toHaveLength(0)
  })
})
