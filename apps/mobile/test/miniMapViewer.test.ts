import { Children, cloneElement, createElement, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { readMiniApp } from '@/lib/mapApps/miniApp'
import { loopLimits } from '@/lib/mapApps/loopSuggestion'
import { LoopGoal } from '../src/miniapps/LoopPlan'
import { MiniAppViewer } from '../src/miniapps/MiniAppViewer'
import type { MapEntryProps } from '../src/components/native/MapEntry.types'

type Container = { children?: ReactNode }
const mock = vi.hoisted(() => ({
  wrapper: ({ children }: Container) => children ?? null,
  column: vi.fn(({ children }: Container & { style?: { width?: number }; alignment?: string }) => children ?? null),
  dimensions: { width: 393, height: 852, fontScale: 1 },
  nil: () => null,
  layers: new Map<string, { layout?: Record<string, unknown>; paint?: Record<string, unknown> }>(),
  sources: new Map<string, { onPress?: unknown; data?: GeoJSON.FeatureCollection }>(),
  press: vi.fn(),
  switchMap: vi.fn(),
  menu: vi.fn<(props: MapEntryProps) => void>(),
  view: { center: [-122.83451, 53.89401], zoom: 15.65, bearing: 33, pitch: 18 },
  tap: (event: { nativeEvent: { lngLat: number[] } }) => {
    void event
  },
}))
vi.mock('react-native', () => ({
  StyleSheet: { absoluteFill: {} },
  Text: mock.wrapper,
  View: mock.wrapper,
  Pressable: mock.wrapper,
  useWindowDimensions: () => mock.dimensions,
}))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 58, bottom: 20, right: 0, left: 0 }),
}))
vi.mock('expo-symbols', () => ({ SymbolView: mock.nil }))
vi.mock('expo', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('@expo/ui', () => ({
  Column: mock.column,
  Row: mock.wrapper,
  Spacer: mock.nil,
  Slider: () => '[slider]',
  Button: mock.nil,
  Host: mock.wrapper,
  RNHostView: mock.wrapper,
  FieldGroup: { Section: mock.wrapper, SectionFooter: mock.wrapper },
  Text: mock.wrapper,
  ListItem: mock.nil,
}))
vi.mock('../src/components/Glass', () => ({ Glass: mock.wrapper, MapSurface: mock.wrapper }))
vi.mock('../src/components/theme', () => ({
  useTheme: () => ({}),
  useMapTheme: () => ({}),
  useSurfaceTheme: () => ({}),
  ornamentsRespectSafeArea: true,
}))
vi.mock('../src/components/native/FullScreen', () => ({ FullScreen: mock.wrapper }))
vi.mock('../src/components/native/Sheet', () => ({ Sheet: mock.nil }))
vi.mock('../src/components/native/MapEntry', () => ({
  MapEntry: (props: MapEntryProps) => {
    mock.menu(props)
    return props.children
  },
}))
vi.mock('../src/components/MapChrome', () => ({
  RoundButton: ({ label }: { label: string }) => label,
  mapControlInset: 12,
  mapControlSize: 48,
  mapHeader: { top: 4, gap: 8, row: {} },
  MapBar: ({ title }: { title: string }) => title,
}))
vi.mock('../src/components/MapScale', () => ({ MapScale: mock.nil }))
vi.mock('../src/components/PositionLayer', () => ({ PositionLayer: mock.nil }))
vi.mock('../src/components/haptics', () => ({ haptic: {} }))
vi.mock('../src/components/useMapMotion', () => ({ useReduceMotion: () => true }))
vi.mock('../src/maps/Legend', () => ({
  CompactLegend: ({ footer }: { footer: ReactNode }) => footer,
  Swatch: mock.nil,
}))
vi.mock('../src/features/map/ResultGrid', () => ({ ResultGrid: mock.nil }))
vi.mock('../src/features/map/TableSources', () => ({ TableSources: mock.nil }))
vi.mock('../src/components/native/SegmentedPicker', () => ({ SegmentedPicker: mock.nil }))
vi.mock('../src/components/native/BareRow', () => ({ BareRow: mock.wrapper }))
vi.mock('../src/components/native/Supporting', () => ({ Supporting: mock.nil }))
vi.mock('../src/miniapps/files', () => ({ readMiniMapIndex: mock.nil }))
vi.mock('../src/miniapps/TrailSheet', () => ({ TrailSheet: mock.nil }))
vi.mock('@maplibre/maplibre-react-native', () => {
  function source(props: Container & { id: string; onPress?: unknown; data?: GeoJSON.FeatureCollection }) {
    mock.sources.set(props.id, props)
    // MapLibre 11 removes empty direct children, then clones every layer
    // React visits, including entries inside nested arrays.
    const children = Array.isArray(props.children) ? props.children : [props.children]
    return Children.map(children.filter(Boolean), (child) =>
      cloneElement(child as ReactElement<{ source: string }>, { source: props.id }),
    )
  }
  return {
    Map: (props: Container & { onPress: typeof mock.tap; ref: { current: unknown } }) => {
      props.ref.current = { getViewState: async () => mock.view }
      mock.tap = props.onPress
      return props.children
    },
    Camera: mock.nil,
    Images: mock.nil,
    VectorSource: source,
    GeoJSONSource: source,
    Layer: (p: { id: string; paint?: Record<string, unknown> }) => {
      mock.layers.set(p.id, p)
      return null
    },
  }
})

async function render(
  kind?: 'polygon' | 'line',
  multiple = false,
  rated = false,
  parking = false,
  field?: ComponentProps<typeof MiniAppViewer>['field'],
  library: ComponentProps<typeof MiniAppViewer>['library'] = null,
) {
  const data = readFileSync(new URL('../../../tests/fixtures/indexed.pgmaps.zip', import.meta.url))
  const { manifest } = await readMiniApp({ size: data.length, read: (start, n) => data.subarray(start, start + n) })
  manifest.layers[0].visible = false
  if (parking)
    manifest.layers.push({
      id: 'parking',
      label: 'Parking',
      geometry: 'point',
      color: '#159FD5',
      visible: true,
      count: 1,
    })
  if (rated) {
    manifest.layers[1].hiking = true
    manifest.layers[1].palette = [
      { label: 'Intermediate', color: '#148CF0' },
      { label: 'Very difficult', color: '#000000' },
    ]
  }
  mock.layers.clear()
  mock.sources.clear()
  mock.press.mockClear()
  mock.switchMap.mockClear()
  mock.menu.mockClear()
  const app = { manifest, bytes: data.length, key: 'test', uri: 'file:///map.pmtiles' }
  const props: ComponentProps<typeof MiniAppViewer> = {
    app,
    field,
    library,
    maps: multiple ? [app, { ...app, key: 'osm', manifest: { ...manifest, title: 'OSM' } }] : [app],
    onSwitch: mock.switchMap,
    fix: null,
    dark: false,
    defaultKey: undefined,
    measureMenu: 'Measurements',
    sketchActions: 'Save drawing',
    onMapPress: mock.press,
    onCancel: vi.fn(),
    fitRef: null,
    close: vi.fn(),
    chooseDefault: vi.fn(),
    tabHeight: 80,
    scale: { unit: 'metric', style: 'line' },
    setScale: vi.fn(),
    measurements: {
      draft: kind
        ? {
            kind,
            at: new Date().toISOString(),
            points: [
              [-122.78, 53.9],
              [-122.8, 53.92],
              [-122.75, 53.89],
            ],
          }
        : undefined,
    },
  }
  return renderToStaticMarkup(createElement(MiniAppViewer, props))
}

it('keeps the native loop slider allocation independent of every distance and time step', () => {
  const widths = new Set<number | undefined>()
  for (const limits of Object.values(loopLimits)) {
    for (let value = limits.min; value <= limits.max; value += limits.step) {
      const valueLabel = value.toFixed(limits.step < 1 ? 1 : 0) + ' ' + limits.unit
      mock.column.mockClear()
      const html = renderToStaticMarkup(createElement(LoopGoal, { value, valueLabel, limits, change: mock.nil }))
      expect(html).toBe('[slider]' + valueLabel)
      const label = mock.column.mock.calls[0]?.[0]
      expect(label?.alignment).toBe('end')
      expect(label?.style?.width).toBeGreaterThan(0)
      widths.add(label.style?.width)
    }
  }
  expect(widths.size).toBe(1)
})

it('moves the value above the slider when accessibility text needs more space', () => {
  mock.dimensions.fontScale = 2.4
  try {
    const html = renderToStaticMarkup(
      createElement(LoopGoal, { value: 180, valueLabel: '180 min', limits: loopLimits.time, change: mock.nil }),
    )
    expect(html).toBe('180 min[slider]')
  } finally {
    mock.dimensions.fontScale = 1
  }
})

it('renders parking alongside rated trails without cloning an empty edge layer', async () => {
  expect(await render(undefined, false, true, true)).toContain('Plan a walk')
  expect(mock.layers.get('edge:bikes')).toMatchObject({ source: 'mini-app', type: 'line' })
  expect(mock.layers.has('edge:parking')).toBe(false)
  expect(mock.layers.get('mini-parking')).toMatchObject({
    source: 'mini-app',
    type: 'symbol',
    minzoom: 10,
    layout: { 'icon-image': 'pgmaps-parking', visibility: 'visible' },
  })
})

it('offers the other saved maps in the title and switches with the current native camera', async () => {
  await render()
  expect(mock.menu).not.toHaveBeenCalled()
  await render(undefined, true)
  const [{ actions, id }] = mock.menu.mock.calls[0]
  expect(id).toBe('switch-mini-map')
  expect(actions.map((item) => [item.label, item.selected])).toEqual([
    ['Trail sample', true],
    ['OSM', false],
  ])
  actions[0].onPress()
  expect(mock.switchMap).not.toHaveBeenCalled()
  actions[1].onPress()
  await vi.waitFor(() =>
    expect(mock.switchMap).toHaveBeenCalledWith(expect.objectContaining({ key: 'osm' }), mock.view, false),
  )
})

it('keeps the same Mini map layers under Field tools and sends taps to point placement', async () => {
  await render()
  const visible = mock.layers.get('mini-bikes')
  const view = await render(undefined, true, false, false, {
    controls: 'Record here',
    notes: 'Field notes',
    footerHeight: 165,
  })
  expect(view).toContain('Record here')
  expect(view).toContain('Field notes')
  expect(view).not.toMatch(/Search this map|Map table|Close mini map/)
  expect(mock.sources.has('mini-app')).toBe(true)
  expect(mock.sources.get('mini-app')?.onPress).toBeUndefined()
  expect(mock.layers.get('mini-bikes')).toEqual(visible)
  mock.tap({ nativeEvent: { lngLat: [-122.74, 53.93] } })
  expect(mock.press).toHaveBeenCalledWith([-122.74, 53.93])
})

it('composes the Explorer controls, matching label colours and layer visibility in Field', async () => {
  const view = await render()
  for (const label of ['Search this map', 'Map table', 'Measurements', 'Line labels', 'Mini map information'])
    expect(view).toContain(label)
  expect(mock.layers.get('label:walks')?.layout?.visibility).toBe('none')
  expect(mock.layers.get('label:bikes')?.layout?.visibility).toBe('visible')
  expect(mock.layers.get('label:bikes')?.paint?.['text-color']).toEqual(
    mock.layers.get('mini-bikes')?.paint?.['line-color'],
  )
  expect(mock.sources.get('mini-app')?.onPress).toBeTypeOf('function')
})
it('starts a rated trail map in source colours with a zoom-aware stroke and a readable black line', async () => {
  const view = await render(undefined, true, true)
  const menu = mock.menu.mock.calls.find(([entry]) => entry.id === 'mini-map-ratings')?.[0]
  expect(menu?.actions.map((item) => [item.label, item.selected])).toEqual([
    ['Source ratings', true],
    ['Hiking effort', false],
    ['Hiking time', false],
    ['BC mountain clubs', false],
    ['Steepness', false],
  ])
  expect(view).toContain('Source ratings')
  expect(view).not.toContain('Hiking effort')
  // Nothing has been rendered on the map yet. The manifest alone cannot populate the key.
  expect(view).not.toContain('Intermediate')
  const paint = mock.layers.get('mini-bikes')?.paint
  expect(paint?.['line-color']).toContain('#148CF0')
  expect(paint?.['line-color']).not.toContain('case')
  expect(paint?.['line-width']).toContainEqual(['zoom'])
  expect(mock.layers.get('label:bikes')?.paint?.['text-color']).toEqual(paint?.['line-color'])
  expect(mock.layers.get('edge:bikes')?.layout?.visibility).toBe('visible')
})

it.each(['line', 'polygon'] as const)(
  'routes taps to the shared %s sketch without opening trail details',
  async (kind) => {
    const view = await render(kind)
    expect(view).toContain('Save drawing')
    expect(view).not.toContain('Map table')
    expect(mock.sources.get('mini-app')?.onPress).toBeUndefined()
    expect(
      mock.sources
        .get('measurements')
        ?.data?.features.some((f) => f.geometry.type === (kind === 'line' ? 'LineString' : 'Polygon')),
    ).toBe(true)
    mock.tap({ nativeEvent: { lngLat: [-122.74, 53.93] } })
    expect(mock.press).toHaveBeenCalledWith([-122.74, 53.93])
  },
)

it('shows the same saved points and routes on Explore and Field mini maps', async () => {
  const feature = { type: 'Feature', properties: { color: '#1971c2' } } as const
  const library: ComponentProps<typeof MiniAppViewer>['library'] = {
    title: 'Trip',
    bounds: null,
    points: {
      type: 'FeatureCollection',
      features: [{ ...feature, geometry: { type: 'Point', coordinates: [-122.8, 53.91] } }],
    },
    shapes: {
      type: 'FeatureCollection',
      features: [
        {
          ...feature,
          geometry: {
            type: 'LineString',
            coordinates: [
              [-122.8, 53.91],
              [-122.81, 53.93],
            ],
          },
        },
      ],
    },
  }
  for (const field of [undefined, { controls: null, notes: null, footerHeight: 0 }]) {
    await render(undefined, false, false, false, field, library)
    expect(mock.sources.get('library-points')?.data).toBe(JSON.stringify(library.points))
    expect(mock.sources.get('library-shapes')?.data).toBe(JSON.stringify(library.shapes))
    expect(mock.layers.has('library-line')).toBe(true)
  }
})
