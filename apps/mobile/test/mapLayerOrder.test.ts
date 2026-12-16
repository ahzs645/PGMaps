import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { MapLayers } from '../src/maps/MapLayers'
import { transitCamera } from '../src/maps/TransitLayers'
import type { FieldTransit } from '../src/maps/transitDiagram'
import { SelectionOverlay } from '../src/maps/SelectionOverlay'
import { countStyle } from '../src/basemap/styles'
import type { Workspace } from '../src/maps/useMapWorkspace'
import { chapterBodyHeight, chapterPeekLayout } from '../src/projects/reading'

const layers = vi.hoisted(() => new Map<string, string | undefined>())
const visibility = vi.hoisted(() => new Map<string, string | undefined>())
const zoomRange = vi.hoisted(() => new Map<string, (number | undefined)[]>())
const interactive = vi.hoisted(() => new Set<string>())
vi.mock('react-native', () => ({ Alert: {}, StyleSheet: { create: (styles: unknown) => styles } }))
vi.mock('@maplibre/maplibre-react-native', () => {
  const source = ({ children, id, onPress }: { children: ReactNode; id: string; onPress?: unknown }) => {
    if (onPress) interactive.add(id)
    return children
  }
  return {
    GeoJSONSource: source,
    VectorSource: source,
    RasterSource: source,
    Layer({
      id,
      beforeId,
      layout,
      minzoom,
      maxzoom,
    }: {
      id: string
      beforeId?: string
      layout?: { visibility?: string }
      minzoom?: number
      maxzoom?: number
    }) {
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
) {
  zoomRange.clear()
  visibility.clear()
  interactive.clear()
  layers.clear()
  const data = { type: 'FeatureCollection', features: [] }
  const workspace = {
    shown,
    inField,
    features: { transit, shapes: data, groups: [{ id: 'stops', data }] },
    boundary: { reference: { overlay: { data, max: 5 } } },
    projectFrame: project
      ? {
          pins: { features: [{}] },
          layers: ['point', 'polygon'].map((geometry) => ({
            source: data,
            style: { layer: { geometry }, lineOpacity: 1 },
          })),
        }
      : undefined,
    app: { id: 'transit' },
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
it('gives a taller half sheet to the chapter and reserves space for scaled controls', () => {
  expect(chapterBodyHeight(450, 1)).toBeGreaterThanOrEqual(300)
  expect(chapterBodyHeight(450, 1) - chapterBodyHeight(380, 1)).toBe(70)
  expect(chapterBodyHeight(450, 2.5)).toBeLessThan(chapterBodyHeight(450, 1))
  expect(chapterBodyHeight(210, 3.5)).toBeGreaterThan(0)
})
it('leaves more room for larger text without shrinking the chapter controls', () => {
  const normal = chapterPeekLayout(1, 0, 760)
  expect(chapterPeekLayout(0.8, 0, 760).height).toBe(normal.height)
  expect(chapterPeekLayout(1.5, 0, 760).height).toBeGreaterThan(normal.height)
  const short = chapterPeekLayout(1, 56, 760)
  const wrapped = chapterPeekLayout(1, 80, 760)
  expect(wrapped.height - short.height).toBe(24)
  expect(wrapped.controlsFirst).toBe(false)
  const tall = chapterPeekLayout(2, 560, 600)
  expect(tall.height).toBeLessThan(300)
  expect(tall.controlsFirst).toBe(true)
  expect(chapterPeekLayout(2, 56, 600).controlsFirst).toBe(true)
  expect(wrapped.overflow).toBe(false)
  expect(wrapped.viewport).toBe(80)
  expect(tall.overflow).toBe(true)
  expect(tall.viewport).toBeLessThan(560)
  const largest = chapterPeekLayout(3.571, 440, 760)
  expect(largest.viewport).toBe(Math.ceil(2 * largest.line + 8))
  expect(largest.height - largest.viewport).toBeGreaterThan(wrapped.height - wrapped.viewport)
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
