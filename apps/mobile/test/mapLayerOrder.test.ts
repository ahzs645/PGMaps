import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { icbcDensity, icbcWeightStops } from '@/maps/pgdata/icbcData'
import { DEFAULT_WARS_HEATMAP, warsDensity } from '@/maps/pgdata/warsDensity'
import { StoryPins } from '../src/projects/StoryPins'
import type { Frame } from '../src/projects/sources'
import { MapLayers } from '../src/maps/MapLayers'
import { transitCamera } from '../src/maps/TransitLayers'
import type { FieldTransit } from '../src/maps/transitDiagram'
import { SelectionOverlay } from '../src/maps/SelectionOverlay'
import { countStyle } from '../src/basemap/styles'
import type { Workspace } from '../src/maps/useMapWorkspace'

const layers = vi.hoisted(() => new Map<string, string | undefined>())
const visibility = vi.hoisted(() => new Map<string, string | undefined>())
const zoomRange = vi.hoisted(() => new Map<string, (number | undefined)[]>())
const interactive = vi.hoisted(() => new Set<string>())
const nativeIds = vi.hoisted(() => new Set<string>())
/** A dataset's ids end in how its source clusters; the order below is the same for each. */
const plain = vi.hoisted(
  () => (id: string) =>
    /^(map-point|explorer-heat|result)/.test(id)
      ? id.replace(/-(points|(network-|food-)?clusters|category-[#\w]+)$/, '')
      : id,
)
vi.mock('@expo/ui', () => ({}))
vi.mock('../src/components/native/RowIcon', () => ({ RowIcon: () => null, ROW_ICONS: {} }))
vi.mock('../src/maps/Legend', () => ({ Swatch: () => null }))
vi.mock('react-native', () => ({
  Alert: {},
  Platform: { OS: 'ios', select: (options: { ios: unknown }) => options.ios },
  PlatformColor: (name: string) => name,
  useColorScheme: () => 'light',
  View: ({ children }: { children: ReactNode }) => children,
  Text: ({ children }: { children: ReactNode }) => children,
  StyleSheet: { create: (styles: unknown) => styles },
}))
vi.mock('@maplibre/maplibre-react-native', () => {
  const source = ({ children, id, onPress }: { children: ReactNode; id: string; onPress?: unknown }) => {
    nativeIds.add(id)
    if (onPress) interactive.add(plain(id))
    return children
  }
  return {
    Marker: source,
    Images: () => null,
    GeoJSONSource: source,
    VectorSource: source,
    RasterSource: source,
    Layer({
      id: nativeId,
      beforeId,
      layout,
      minzoom,
      maxzoom,
      paint,
    }: {
      id: string
      beforeId?: string
      layout?: { visibility?: string }
      minzoom?: number
      maxzoom?: number
      paint?: unknown
    }) {
      nativeIds.add(nativeId)
      const id = plain(nativeId)
      // MapLibre React Native rejects null in BridgeValue arrays, including expressions.
      if (paint)
        expect(
          JSON.parse(JSON.stringify(paint), (_key, value) => {
            if (value === null) throw Error('Null in map paint: ' + id)
            return value
          }),
        ).toBeDefined()
      zoomRange.set(id, [minzoom, maxzoom])
      visibility.set(id, layout?.visibility)
      layers.set(id, beforeId)
      return null
    },
  }
})

function mount(
  project: boolean,
  labels = true,
  inField = false,
  shown = 'transit',
  drawing = false,
  transit?: FieldTransit,
  extras?: Partial<Workspace['extras']>,
  canueGrid?: Workspace['canueGrid'],
  palette: string[] = [],
) {
  nativeIds.clear()
  zoomRange.clear()
  visibility.clear()
  interactive.clear()
  layers.clear()
  const data = { type: 'FeatureCollection', features: [] }
  const workspace = {
    shown,
    inField,
    extras,
    canueGrid,
    features: {
      transit,
      explorer: shown === 'explorer',
      palette,
      shapes: data,
      groups: [{ id: shown === 'explorer' ? 'Food' : 'stops', data }],
    },
    boundary: {
      reference: {
        overlay: { data, max: 5 },
        counted: shown === 'ev' || shown === 'water' ? { areas: [], paint: { fill: 'blue', opacity: 0.2 } } : undefined,
      },
    },
    projectFrame: project
      ? {
          pins: { features: [{}] },
          layers: ['point', 'polygon'].map((geometry) => ({
            source: data,
            style: { layer: { geometry }, lineOpacity: 1 },
          })),
        }
      : undefined,
    app: { id: shown },
  } as unknown as Workspace
  renderToStaticMarkup(
    createElement(MapLayers, {
      workspace,
      counts: countStyle({}, false),
      labels,
      drawing,
      styleRevision: 1,
      transitView: transitCamera(12.6),
    }),
  )
  // Native MapLibre appends newly mounted layers. Recreate the order with
  // actual native props and make the reference source arrive last.
  const order = [...layers.keys()].filter((id) => !layers.get(id))
  const pending = [...layers].filter(([, before]) => before)
  for (const [id, before] of pending.sort(
    ([a], [b]) => Number(a.startsWith('map-reference')) - Number(b.startsWith('map-reference')),
  )) {
    expect(order, id).toContain(before)
    order.splice(order.indexOf(before!), 0, id)
  }
  return order
}

it('leaves taps to the drawing tool even over a selected park, project feature or story pin', () => {
  const w = {
    app: { id: 'parks' },
    highlight: {
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
          ],
        ],
      },
    },
  } as unknown as Workspace
  for (const drawing of [false, true, false]) {
    for (const project of [true, false]) {
      mount(project, true, false, 'parks', drawing)
      renderToStaticMarkup(createElement(SelectionOverlay, { w, reduced: true, drawing }))
      expect(layers.has('selection-area')).toBe(true)
      expect(interactive.has('selected-result')).toBe(!drawing)
      expect(interactive.has(project ? 'chapter-places' : 'map-results')).toBe(!drawing)
      if (drawing) expect(interactive.size).toBe(0)
    }
  }
})

it('keeps the loaded map ready in Field without drawing, catching taps or requesting ParcelMap tiles', () => {
  const hidden = mount(false, true, true)
  expect(hidden).toContain('map-points-stops')
  expect(hidden).not.toContain('map-reference')
  for (const id of ['map-areas', 'map-lines', 'result-clusters-stops', 'map-points-stops', 'result-counts-stops'])
    expect(visibility.get(id), id).toBe('none')
  expect(interactive.size).toBe(0)
  mount(false)
  expect(visibility.get('map-areas')).toBe('visible')
  expect(interactive.has('map-results')).toBe(true)
  expect(interactive.has('map-point-stops')).toBe(true)
  expect(mount(false, true, true, 'parcelmap')).not.toContain('candidates-fill')
})

it('keeps point and count layers above late boundaries across the mini apps', () => {
  const ids = mount(false)
  const ordered = [
    'map-areas',
    'map-lines',
    'map-reference-counts',
    'map-reference-halo',
    'map-reference',
    'result-clusters-stops',
    'map-points-stops',
    'result-counts-stops',
  ]
  expect(ids.filter((id) => ordered.includes(id))).toEqual(ordered)
})
it('keeps story pins above project points even with a polygon later in the chapter', () => {
  const ids = mount(true)
  const ordered = [
    'story-1-areas',
    'story-1-lines',
    'map-reference',
    'story-0-points',
    'chapter-place-dots',
    'chapter-place-labels',
  ]
  expect(ids.filter((id) => ordered.includes(id))).toEqual(ordered)
  const offline = mount(true, false)
  expect(offline).toContain('chapter-place-dots')
  expect(offline).not.toContain('chapter-place-labels')
})

it('keeps the native transit strokes and exchanges mounted when switching to Field', () => {
  const draw = vi.fn(() => ({ type: 'FeatureCollection' as const, features: [] }))
  const transit = { draw, rows: new Map(), hits: () => [] }
  const ids = mount(false, true, false, 'transit', false, transit)
  expect(draw).toHaveBeenCalledWith(12.5)
  expect(zoomRange.get('transit-stops')).toEqual([13, 15])
  expect(zoomRange.get('map-points-stops')).toEqual([15, undefined])
  expect(ids.indexOf('transit-stops')).toBeGreaterThan(ids.indexOf('transit-lanes'))
  expect(ids.indexOf('transit-stops')).toBeLessThan(ids.indexOf('transit-transfer'))
  expect(ids.indexOf('transit-outline')).toBeLessThan(ids.indexOf('transit-lanes'))
  expect(ids.indexOf('transit-transfer')).toBeGreaterThan(ids.indexOf('transit-lanes'))
  expect(interactive.has('transit-network')).toBe(true)
  mount(false, false, false, 'transit', true, transit)
  expect(visibility.get('transit-numbers')).toBe('none')
  expect(visibility.get('transit-lanes')).toBe('visible')
  expect(interactive.has('transit-network')).toBe(false)
  mount(false, true, true, 'transit', false, transit)
  expect(visibility.get('transit-lanes')).toBe('none')
  expect(visibility.get('transit-transfer')).toBe('none')
  expect(visibility.get('transit-stops')).toBe('none')
  expect(interactive.has('transit-network')).toBe(false)
})

it('only updates the transit source when the camera changes zoom bands', () => {
  const camera = transitCamera(13.78)
  const redraw = vi.fn()
  const stop = camera.subscribe(redraw)
  camera.update(13.99)
  expect(redraw).not.toHaveBeenCalled()
  camera.update(14)
  expect(camera.snapshot()).toBe(14)
  expect(redraw).toHaveBeenCalledOnce()
  stop()
  camera.update(15)
  expect(redraw).toHaveBeenCalledOnce()
})

it('places LTE and 5G behind cell sites and disables hidden technologies and drawing taps', () => {
  const overlay = {
    json: '{}',
    technologies: [
      { tech: 'LTE' as const, year: 2024 },
      { tech: '5G' as const, year: 2024 },
    ],
    hiddenTech: ['LTE'],
  }
  const order = mount(false, true, false, 'network', false, undefined, { overlay })
  expect(order).toContain('crtc-LTE')
  const rings = order.filter((id) => id.startsWith('result-ring-'))
  expect(rings.length).toBeGreaterThan(1)
  // The first colour goes on last, over the longer wedges of the colours after it.
  expect(rings.at(-1)).toBe('result-ring-0-stops')
  expect(order.indexOf('result-ring-0-stops')).toBeLessThan(order.indexOf('result-counts-stops'))
  expect(order.indexOf('crtc-LTE')).toBeLessThan(order.indexOf('crtc-5G'))
  expect(order.indexOf('crtc-5G')).toBeLessThan(order.indexOf('map-points-stops'))
  expect(visibility.get('crtc-LTE')).toBe('none')
  expect(visibility.get('crtc-5G')).toBe('visible')
  expect(interactive.has('crtc-coverage')).toBe(true)
  mount(false, true, false, 'network', true, undefined, { overlay })
  expect(interactive.has('crtc-coverage')).toBe(false)
  expect(mount(false, true, true, 'network', false, undefined, { overlay })).not.toContain('crtc-LTE')
})

it('gives a source that counts other colours ids of its own, as Android keeps the old source under a shared one', () => {
  const ids = [
    [], // plain circles
    ['#111111', '#222222'],
    ['#111111', '#333333'],
  ].map((palette) => {
    mount(false, true, false, 'openLitterMap', false, undefined, undefined, undefined, palette)
    return [...nativeIds].filter((id) => plain(id).endsWith('-stops') && plain(id) !== 'transit-stops')
  })
  mount(false, true, false, 'network')
  ids.push([...nativeIds].filter((id) => plain(id).endsWith('-stops') && plain(id) !== 'transit-stops'))
  for (const list of ids)
    expect(list.map(plain)).toEqual(expect.arrayContaining(['map-point-stops', 'result-clusters-stops']))
  const all = ids.flat()
  expect(new Set(all).size).toBe(all.length)
})

it('uses unclustered Explorer points for density and restores normal clusters when toggled off', () => {
  const order = mount(false, true, false, 'explorer', false, undefined, { heat: true })
  expect(order).toContain('explorer-heat-Food')
  expect(order.indexOf('explorer-heat-Food')).toBeLessThan(order.indexOf('map-points-Food'))
  expect(order).not.toContain('result-counts-Food')
  const reset = mount(false, true, false, 'explorer', false, undefined, { heat: false })
  expect(reset).not.toContain('explorer-heat-Food')
  expect(reset).toContain('result-counts-Food')
})

it('draws the density of litter and air monitors from unclustered sources under tap targets', () => {
  for (const [app, density] of [
    ['openLitterMap', 'litter-density'],
    ['air', 'monitor-density'],
  ]) {
    const ids = mount(false, true, false, app, false, undefined, { heat: true })
    expect(ids).toContain(density)
    expect(ids.indexOf(density)).toBeLessThan(ids.indexOf('map-points-stops'))
    expect(ids).not.toContain('result-counts-stops')
    expect(mount(false, true, false, app, false, undefined, { heat: false })).not.toContain(density)
  }
})

it('renders the Mobility Index under interactive community polygons', () => {
  const order = mount(false, true, false, 'walkability', false, undefined, {
    walkability: { data: { type: 'FeatureCollection', features: [] } },
  } as unknown as Partial<Workspace['extras']>)
  expect(order).toContain('walkability-bands')
  expect(order.indexOf('walkability-bands')).toBeLessThan(order.indexOf('map-areas'))
  expect(interactive).toContain('map-results')
  expect(interactive).not.toContain('walkability-grid')
})

it('keeps winter ranges behind collision density and switches between density alone and points', () => {
  const wars = mount(false, true, false, 'wars', false, undefined, {
    heat: true,
    wars: {
      density: { ...warsDensity({ ...DEFAULT_WARS_HEATMAP, scale: 'fixed' }), weighting: 'animals', points: true },
      winter: { overlay: { show: true, uri: 'file:///tmp/uwr.geojson' } },
    },
  } as unknown as Partial<Workspace['extras']>)
  expect(wars).toContain('wars-range-fill')
  expect(wars.indexOf('wars-range-fill')).toBeLessThan(wars.indexOf('collision-density'))
  expect(wars.indexOf('collision-density')).toBeLessThan(wars.indexOf('map-points-stops'))
  expect(visibility.get('map-points-stops')).toBe('visible')
  const icbc = mount(false, true, false, 'icbc', false, undefined, {
    heat: true,
    icbc: { density: { ...icbcDensity, stops: icbcWeightStops(23), points: false } },
  } as unknown as Partial<Workspace['extras']>)
  expect(icbc).not.toContain('result-counts-stops')
  expect(icbc).toContain('collision-density')
  expect(visibility.get('map-points-stops')).toBe('none')
  const typed = mount(false, true, false, 'icbc', false, undefined, { icbc: { points: true } } as unknown as Partial<
    Workspace['extras']
  >)
  expect(typed).toContain('icbc-locations')
  expect(typed).toContain('icbc-cyclist_crashes')
  expect(typed).not.toContain('collision-density')
  expect(typed).not.toContain('result-counts-stops')
  expect(visibility.get('map-points-stops')).toBe('none')
})

it('draws the requested CANUE grid over the previous year, keeping only visible cells tappable', () => {
  const frames = [0, 1].map((slot) => ({
    key: 'https://example.org/grid' + slot + '.pmtiles',
    slot,
    role: slot ? 'incoming' : 'shown',
    value: { grid: { selection: { property: 'pm25' }, scale: { low: 0, high: 10 } } },
  })) as Workspace['canueGrid']
  const rendered = mount(false, true, false, 'canue', false, undefined, undefined, frames)
  expect(rendered).toContain('canue-grid-0-cells')
  expect(rendered).toContain('canue-grid-1-cells')
  expect(rendered).not.toContain('map-areas')
  expect(interactive).toContain('canue-grid-0')
  expect(interactive).not.toContain('canue-grid-1')
  mount(false, true, false, 'canue', true, undefined, undefined, frames)
  expect(interactive).not.toContain('canue-grid-0')
  expect(mount(false, true, true, 'canue', false, undefined, undefined, frames)).not.toContain('canue-grid-0-cells')
})

it.each(['ev', 'water'])('makes the counted areas of %s inspectable only while browsing', (app) => {
  expect(mount(false, true, false, app)).toContain('map-reference-counts')
  expect(interactive).toContain('map-reference-areas')
  mount(false, true, false, app, true)
  expect(interactive).not.toContain('map-reference-areas')
})

it('replaces named story pins with the active tour, including saved coordinates', () => {
  const frame: Frame = {
    chapter: 1,
    layers: [],
    pins: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [-122, 54] },
          properties: { label: 'Prince George', color: '#008877' },
        },
      ],
    },
  }
  interactive.clear()
  const labels = renderToStaticMarkup(createElement(StoryPins, { frame, palette: 'ink', interactive: true }))
  expect(labels).toContain('Prince George')
  expect(interactive.has('story-place-1-0')).toBe(true)
  const tour = {
    chapter: 1,
    choice: 3,
    jump: vi.fn(),
    stops: [
      { choice: 3, label: 'First', tourId: 'a', number: 1, point: [14, 50] as [number, number] },
      { choice: 5, label: 'Next', tourId: 'a', number: 2, point: [15, 50] as [number, number] },
    ],
  }
  for (const enabled of [true, false]) {
    interactive.clear()
    const stops = renderToStaticMarkup(createElement(StoryPins, { frame, tour, interactive: enabled }))
    expect(stops).not.toContain('Prince George')
    expect(stops).toContain('1')
    expect(stops).toContain('2')
    expect(interactive.has('tour-1-5')).toBe(enabled)
  }
})
