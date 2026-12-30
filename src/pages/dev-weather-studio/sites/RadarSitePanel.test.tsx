import type { Map as MapLibre } from 'maplibre-gl'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ECCC_RADAR_SITES, SCAN_STEP_MS, nearestSite, scanTime, siteImageUrl } from '@/lib/weather/ecccSites'
import { RadarSitePanel } from './RadarSitePanel'

// Exercise the select contract in Node without mounting the Radix popover.
vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual<typeof import('@/components/ui/styled-select')>()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

const now = Date.UTC(2026, 11, 29, 0, 2)
const mapTime = Date.UTC(2026, 11, 14, 18, 53)
let view: ReactTestRenderer
function render(time: number | null = mapTime, map: MapLibre | null = null) {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  act(() => {
    view = create(<RadarSitePanel map={map} time={time} />)
  })
  return view.root
}
function press(label: string) {
  const button = view.root
    .findAllByType('button')
    .find((item) => item.children.includes(label) || item.props['aria-label'] === label)
  expect(button?.props.disabled).not.toBe(true)
  act(() => button!.props.onClick())
}

afterEach(() => {
  act(() => view?.unmount())
  vi.useRealTimers()
})

describe('Canadian radar site images', () => {
  it('identifies the nearest of all 32 Canadian sites across repeated map worlds', () => {
    expect(new Set(ECCC_RADAR_SITES.map((site) => site.id)).size).toBe(32)
    expect(nearestSite(ECCC_RADAR_SITES, 53.91, -122.78)?.id).toBe('CASPG')
    expect(nearestSite(ECCC_RADAR_SITES, 49.28, 360 - 123.12)?.id).toBe('CASAG')
  })

  it('uses six-minute UTC scans, the appropriate product height and only the supported accessible palettes', () => {
    expect(scanTime(mapTime).toISOString()).toBe('2026-12-14T18:48:00.000Z')
    expect(siteImageUrl('CASPG', 'dpqpeSnow', mapTime, true)).toBe(
      'https://dd.weather.gc.ca/20261214/WXO-DD/radar/DPQPE/GIF/CASPG/20261214T1848Z_MSC_Radar-DPQPE_CASPG_Snow.gif',
    )
    expect(siteImageUrl('CASPG', 'cappiRain', now, true)).toBe(
      'https://dd.weather.gc.ca/20261229/WXO-DD/radar/CAPPI/GIF/CASPG/202612290000_CASPG_CAPPI_1.5_RAIN_A11Y.gif',
    )
    expect(siteImageUrl('CASPG', 'cappiSnow', now)).toMatch(/_CASPG_CAPPI_1\.0_SNOW\.gif$/)
  })

  it('requires a click per image, handles midnight and stays fixed during playback', () => {
    const root = render()
    expect(root.findAllByType('img')).toEqual([])
    press('Recent scan')
    const image = root.findByType('img')
    expect(image.props.crossOrigin).toBeUndefined()
    expect(image.props.src).toBe(
      'https://dd.weather.gc.ca/20261228/WXO-DD/radar/DPQPE/GIF/CASPG/20261228T2354Z_MSC_Radar-DPQPE_CASPG_Rain.gif',
    )
    act(() => image.props.onLoad())
    act(() => view.update(<RadarSitePanel map={null} time={mapTime - SCAN_STEP_MS} />))
    act(() => {
      vi.advanceTimersByTime(2 * SCAN_STEP_MS)
    })
    expect(root.findByType('img')).toBe(image)
    expect(root.findByType('time').props.dateTime).toBe('2026-12-28T23:54:00.000Z')
    press('Use map time')
    expect(root.findByType('time').props.dateTime).toBe('2026-12-14T18:42:00.000Z')
    press('Next six-minute scan')
    expect(root.findByType('time').props.dateTime).toBe('2026-12-14T18:48:00.000Z')
  })

  it('picks a site near the map, clears old product images and ignores stale errors', () => {
    const map = { getCenter: () => ({ lng: -123.12, lat: 49.28 }), easeTo: vi.fn() }
    const root = render(mapTime, map as unknown as MapLibre)
    press('Nearest to centre')
    press('Centre on site')
    expect(map.easeTo).toHaveBeenCalledWith(expect.objectContaining({ center: [-122.487, 49.016] }))
    expect(root.findAllByType('img')).toEqual([])
    press('Use map time')
    const oldError = root.findByType('img').props.onError
    act(() => root.findAllByType('select')[1].props.onChange({ target: { value: 'cappiSnow' } }))
    act(() => root.findByType(ToggleRow).props.onClick())
    expect(root.findAllByType('img')).toEqual([])
    press('Use map time')
    act(() => oldError())
    expect(root.findByType('img').props.src).toMatch(/_CASAG_CAPPI_1\.0_SNOW_A11Y\.gif$/)
    act(() => root.findAllByType('select')[0].props.onChange({ target: { value: 'CASPG' } }))
    expect(root.findAllByType('img')).toEqual([])
  })

  it('avoids Datamart requests for replay and forecast times outside the retained dates', () => {
    const root = render(Date.UTC(2024, 10, 20))
    for (const time of [Date.UTC(2024, 10, 20), now + SCAN_STEP_MS]) {
      act(() => view.update(<RadarSitePanel map={null} time={time} />))
      press('Use map time')
      expect(root.findAllByType('img')).toEqual([])
      expect(root.findAllByType('a').map((a) => a.props.href)).toContain(
        'https://climate.weather.gc.ca/radar/index_e.html',
      )
    }
  })

  it.each(['error', 'timeout'])('shows an official outages link on %s until an explicit new request', (reason) => {
    const root = render(null)
    press('Recent scan')
    act(() => {
      if (reason === 'error') root.findByType('img').props.onError()
      else vi.advanceTimersByTime(20_000)
    })
    act(() => {
      vi.advanceTimersByTime(3 * SCAN_STEP_MS)
    })
    expect(root.findAllByType('img')).toEqual([])
    expect(root.findAllByType('a').some((a) => a.props.href.endsWith('outages-maintenance.html'))).toBe(true)
    press('Previous six-minute scan')
    expect(root.findByType('img').props.src).toContain('20261228T2348Z')
  })
})
