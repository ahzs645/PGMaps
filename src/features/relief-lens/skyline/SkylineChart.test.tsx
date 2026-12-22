import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import { readAnalysis } from '@/lib/reportFigure'
import { SKYLINE_FLAG, type Skyline } from '@pgmaps/geo-toolkit/terrain/skyline'
import type { SkylineChartScales } from './chartLayout'
import { SkylineChart, type SkylineChartProps } from './SkylineChart'

let width = 1000
vi.mock('@/hooks/useElementSize', () => ({ useElementSize: () => ({ width, height: 200 }) }))

const count = 360
const skyline = {
  observer: { lng: -122.75, lat: 53.917, eyeMeters: 1.6 },
  count,
  altitude: new Float32Array(count).fill(3),
  distance: new Float32Array(count).fill(5000),
  elevation: new Float32Array(count).fill(900),
  positions: new Float64Array(count * 2),
  flags: new Uint8Array(count),
  rivalDistance: new Float32Array(count),
} as unknown as Skyline
skyline.flags[91] = SKYLINE_FLAG.rivalRidge
skyline.rivalDistance[91] = 20_000

function show(props: Partial<SkylineChartProps> = {}) {
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(<SkylineChart skyline={skyline} {...props} />)
  })
  const slider = () => tree.root.findByProps({ role: 'slider' })
  const press = (key: string, shiftKey = false) =>
    act(() => slider().props.onKeyDown({ key, shiftKey, preventDefault: () => {} }))
  return { slider, press, root: tree.root }
}

describe('SkylineChart', () => {
  it('gives its report figure the whole circle, with a gap where no ground was read', () => {
    width = 400
    const altitude = skyline.altitude.slice()
    altitude[10] = NaN
    const { root } = show({ skyline: { ...skyline, altitude } })
    const figure = readAnalysis(root.findByType(AnalysisFigureButton).props.build())
    const points = figure.kind === 'panels' ? figure.panels[0].series[0].points : []
    expect(points).toHaveLength(count)
    expect(points[10].y).toBeNull()
    expect(points[11]).toMatchObject({ x: 11, y: 3 })
  })

  it('reads bearings from the keyboard, round through north', () => {
    width = 1000
    const onBearingChange = vi.fn()
    const { slider, press } = show({ onBearingChange, initialBearing: 90 })
    expect(slider().props['aria-valuetext']).toBe('No bearing chosen')
    press('ArrowRight')
    expect(slider().props['aria-valuetext']).toMatch(/091\.0° E, skyline 3\.0°, 5\.0 km away.*a ridge 20\.0 km away/)
    press('Home')
    press('ArrowLeft')
    expect(onBearingChange.mock.calls.map(([bearing]) => bearing)).toEqual([91, 0, 359])
    press('Escape')
    expect(onBearingChange).toHaveBeenLastCalledWith(null)
  })

  it('gives the overlay its axes: the whole circle when wide, a third when narrow', () => {
    const seen: SkylineChartScales[] = []
    const overlay = (scales: SkylineChartScales) => {
      seen.push(scales)
      return null
    }
    width = 1000
    show({ overlay, includeAltitudes: [0, 40] })
    expect(seen[0].spanDegrees).toBe(360)
    expect(seen[0].maxAltitude).toBeGreaterThan(40)
    width = 380
    seen.length = 0
    show({ overlay, initialBearing: 180 })
    expect([seen[0].startBearing, seen[0].spanDegrees]).toEqual([120, 120])
  })

  it('pans a narrow chart with a drag and reads with a tap', () => {
    width = 380
    const seen: SkylineChartScales[] = []
    const onBearingChange = vi.fn()
    const { slider } = show({
      onBearingChange,
      overlay: (scales) => {
        seen.push(scales)
        return null
      },
    })
    const at = (clientX: number) => ({
      clientX,
      button: 0,
      pointerId: 1,
      pointerType: 'touch',
      currentTarget: { setPointerCapture: () => {}, getBoundingClientRect: () => ({ left: 0 }) },
    })
    act(() => slider().props.onPointerDown(at(200)))
    act(() => slider().props.onPointerMove(at(100)))
    act(() => slider().props.onPointerUp(at(100)))
    expect(onBearingChange).not.toHaveBeenCalled()
    // Dragged 100 px left over 336 px of plot: 35.7° further round.
    expect(seen[seen.length - 1].startBearing).toBeCloseTo(120 + (100 * 120) / 336, 1)
    act(() => slider().props.onPointerDown(at(204)))
    act(() => slider().props.onPointerUp(at(204)))
    expect(onBearingChange.mock.calls[0][0]).toBeCloseTo(180 + (100 * 120) / 336, 0)
  })
})
