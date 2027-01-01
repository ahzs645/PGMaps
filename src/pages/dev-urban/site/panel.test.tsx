import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { boundsCenter, polygonAreaMeters } from '@pgmaps/geo-toolkit/calculations'
import { siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { createStudy } from '../study'
import { MAX_GEOMETRY_BYTES, readSite } from '../validation'
import { SitePanel } from './index'

vi.mock('@/components/ui/map', () => ({ useMap: () => ({ map: null, isLoaded: false }) }))
vi.mock('@/components/ui/map-layers', () => ({ MapCircleLayer: () => null, MapLineLayer: () => null }))
vi.mock('@/pages/dev-flatten/routing', () => ({
  loadModel: async (buildStreets: boolean, city: string) => {
    if (!buildStreets || city !== 'pg') throw Error('Use the existing PG street model.')
    return {
      city: { searchPlaceholder: 'Place or intersection' },
      index: {
        search: (query: string) =>
          query === 'unb' ? [{ name: 'UNBC', kind: 'campus', lon: -122.814, lat: 53.893 }] : [],
      },
    }
  },
}))

let app: ReactTestRenderer
const site = siteRectangle([-122.77, 53.916], 200, 100)
const study = createStudy({ site, baseline: [], proposed: [], corridor: null, floorHeightM: 3 })

async function setup() {
  const apply = vi.fn((polygon: GeoJSON.Polygon) => readSite(polygon))
  await act(async () => {
    app = create(
      <SitePanel study={study} onDraw={vi.fn()} onMapCenter={() => [-122.75, 53.92]} onFit={vi.fn()} onSite={apply} />,
    )
    await vi.dynamicImportSettled()
  })
  return apply
}

function press(text: string) {
  const button = app.root.findAllByType('button').find((item) => item.children.includes(text))!
  act(() => {
    button.props.onClick()
  })
}

afterEach(() =>
  act(() => {
    app.unmount()
  }),
)

describe('urban study area editor', () => {
  it('prefills the local search result without changing the site, then applies the chosen dimensions', async () => {
    const apply = await setup()
    const search = app.root.findByType('input')
    expect(search.props.disabled).toBe(false)
    act(() => {
      search.props.onFocus({ currentTarget: { select: vi.fn() } })
      search.props.onChange({ target: { value: 'unb' } })
    })
    act(() => {
      search.props.onKeyDown({
        key: 'Enter',
        nativeEvent: { isComposing: false },
        preventDefault: vi.fn(),
        currentTarget: { blur: vi.fn() },
      })
    })
    expect(apply).not.toHaveBeenCalled()
    press('Apply area')
    expect(apply).toHaveBeenCalledExactlyOnceWith(siteRectangle([-122.814, 53.893], 200, 100))
  })

  it('applies numeric circles at the visible map centre', async () => {
    const apply = await setup()
    press('Size')
    press('Circle')
    press('Use map centre')
    press('Apply area')
    const polygon = apply.mock.calls[0][0]
    expect(boundsCenter(polygon)?.[0]).toBeCloseTo(-122.75, 6)
    expect(boundsCenter(polygon)?.[1]).toBeCloseTo(53.92, 6)
    expect(polygonAreaMeters(polygon)).toBeCloseTo(Math.PI * 50 * 50, -2)
  })

  it('rejects oversized files before reading and imports one valid polygon after confirmation', async () => {
    const apply = await setup()
    press('Import')
    const input = app.root.findByProps({ type: 'file' })
    const text = vi.fn()
    await act(async () => {
      input.props.onChange({ target: { files: [{ name: 'big.geojson', size: MAX_GEOMETRY_BYTES + 1, text }] } })
    })
    expect(text).not.toHaveBeenCalled()
    expect(app.root.findByProps({ role: 'alert' }).children).toContain('Choose a file of 10 MB or less.')
    await act(async () => {
      input.props.onChange({ target: { files: [new File([JSON.stringify(site)], 'site.geojson')] } })
    })
    expect(apply).not.toHaveBeenCalled()
    press('Apply polygon')
    expect(apply).toHaveBeenCalledExactlyOnceWith(site)
  })
})
