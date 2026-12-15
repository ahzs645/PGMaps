import { createElement, type ComponentProps, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { readMiniApp } from '@/lib/mapApps/miniApp'
import { MiniAppViewer } from '../src/miniapps/MiniAppViewer'
import type { MapEntryProps } from '../src/components/native/MapEntry.types'

type Container = { children?: ReactNode }
const mock = vi.hoisted(() => ({
  wrapper: ({ children }: Container) => children ?? null,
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
  useWindowDimensions: () => ({ width: 393, height: 852, fontScale: 1 }),
}))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 58, bottom: 20, right: 0, left: 0 }),
}))
vi.mock('expo-symbols', () => ({ SymbolView: mock.nil }))
vi.mock('@expo/ui', () => ({
  Host: mock.wrapper,
  Row: mock.wrapper,
  FieldGroup: { Section: mock.wrapper, SectionFooter: mock.wrapper },
  Text: mock.wrapper,
  ListItem: mock.nil,
}))
vi.mock('../src/components/Glass', () => ({ Glass: mock.wrapper, MapSurface: mock.wrapper }))
vi.mock('../src/components/theme', () => ({ useTheme: () => ({}), ornamentsRespectSafeArea: true }))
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
vi.mock('../src/components/native/Supporting', () => ({ Supporting: mock.nil }))
vi.mock('../src/miniapps/files', () => ({ readMiniMapIndex: mock.nil }))
vi.mock('../src/miniapps/TrailSheet', () => ({ TrailSheet: mock.nil }))
vi.mock('@maplibre/maplibre-react-native', () => {
  function source(props: Container & { id: string; onPress?: unknown; data?: GeoJSON.FeatureCollection }) {
    mock.sources.set(props.id, props)
    return props.children
  }
  return {
    Map: (props: Container & { onPress: typeof mock.tap; ref: { current: unknown } }) => {
      props.ref.current = { getViewState: async () => mock.view }
      mock.tap = props.onPress
      return props.children
    },
    Camera: mock.nil,
    VectorSource: source,
    GeoJSONSource: source,
    Layer: (p: { id: string; paint?: Record<string, unknown> }) => {
      mock.layers.set(p.id, p)
      return null
    },
  }
})

async function render(kind?: 'polygon' | 'line', multiple = false) {
  const data = readFileSync(new URL('../../../tests/fixtures/indexed.pgmaps.zip', import.meta.url))
  const { manifest } = await readMiniApp({ size: data.length, read: (start, n) => data.subarray(start, start + n) })
  manifest.layers[0].visible = false
  mock.layers.clear()
  mock.sources.clear()
  mock.press.mockClear()
  mock.switchMap.mockClear()
  mock.menu.mockClear()
  const app = { manifest, bytes: data.length, key: 'test', uri: 'file:///map.pmtiles' }
  const props: ComponentProps<typeof MiniAppViewer> = {
    app,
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

it('composes the Explorer controls, matching label colours and layer visibility in Field', async () => {
  const view = await render()
  for (const label of [
    'Search this map',
    'Map table',
    'Measurements',
    'Line labels',
    'Difficulty',
    'Mini map information',
  ])
    expect(view).toContain(label)
  expect(mock.layers.get('label:walks')?.layout?.visibility).toBe('none')
  expect(mock.layers.get('label:bikes')?.layout?.visibility).toBe('visible')
  expect(mock.layers.get('label:bikes')?.paint?.['text-color']).toEqual(
    mock.layers.get('mini-bikes')?.paint?.['line-color'],
  )
  expect(mock.sources.get('mini-app')?.onPress).toBeTypeOf('function')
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
