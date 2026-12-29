import { describe, expect, it } from 'vitest'
import {
  sample,
  serializeEditorMap,
  parseDesign,
  newMarker,
  newArea,
  newPath,
  markerStyle,
  areaTypes,
  pathTypes,
  markersList,
  legacyDesign,
  removeItems,
  type LngLat,
} from './document'
import { encodeDesign, decodeDesign, history } from './storage'
import { themes, preset, palettes, recolor } from './colors'
import { Fonts, Brushes, Materials, Patterns, PaletteRecipes } from './catalog'
import { validShape, areaOutline } from './geometry'
import { fromGeoJSON, defaults } from './import'
import { labStyle } from './basemap'

const ring: LngLat[] = [
  [0, 0],
  [3, 0],
  [3, 3],
  [0, 3],
]
const hole: LngLat[] = [
  [1, 1],
  [2, 1],
  [2, 2],
]
describe('Design Lab documents', () => {
  it('keeps all valid marker, path and area choices through links and exported files', () => {
    const d = sample()
    d.meta = { ...d.meta, template: 'cards', storySizePercent: 52, title: '臺北 • Terrace ⛰' }
    d.studio.markers.push(
      ...markersList.map(([type]) =>
        newMarker([1, 1], { type, finish: 'Stamp', label: type, note: 'A bold **note**' }),
      ),
    )
    for (const type of Object.keys(pathTypes) as (keyof typeof pathTypes)[])
      d.studio.paths.push(newPath(ring, { type, brush: 'Charcoal', fillColors: ['#af1212', '#000000'] }))
    for (const type of Object.keys(areaTypes) as (keyof typeof areaTypes)[])
      d.studio.areas.push(
        newArea(type.startsWith('polygon') ? ring : ring.slice(0, 2), {
          type,
          holes: type === 'polygon-hole' ? [hole] : [],
          pattern: 'Seigaiha',
          material: 'Linen',
        }),
      )
    d.studio.articles[0].links.push(d.studio.areas[0].id)
    d.studio.styles.push({
      id: 'red',
      kind: 'markers',
      name: 'My style',
      style: markerStyle.parse({ color1: '#aa000077' }),
    })
    d.theme = preset('legacy-cartographer')
    const restored = parseDesign(JSON.parse(JSON.stringify(serializeEditorMap(d))))
    expect(restored).toEqual(d)
    expect(decodeDesign(encodeDesign(d)!)).toEqual(d)
    expect(markersList).toHaveLength(24)
  })
  it('reads the old format and keeps zero edits distinct from the sample', () => {
    const old = {
      meta: { template: 'classic', storySizePercent: 40 },
      theme: { backgroundColor: '#fafaee' },
      studio: {
        markers: [{ id: 'm', type: 'icon_fill', label: 'Old', lngLat: [3, 5] }],
        paths: [
          {
            id: 'p',
            type: 'curve',
            points: [
              { lng: 2, lat: 4 },
              { lng: 3, lat: 5 },
            ],
          },
        ],
      },
    }
    const d = parseDesign(old)
    expect(d.studio.markers[0].type).toBe('badge')
    expect(d.studio.paths[0].points[0]).toEqual([2, 4])
    const cleared = removeItems(d.studio, new Set(['m', 'p']))
    expect(decodeDesign(encodeDesign({ ...d, studio: cleared })!).studio.markers).toHaveLength(0)
    expect(
      legacyDesign(btoa(encodeURIComponent(JSON.stringify({ title: 'Old map', roadColor: '#aaaabb' })))).meta.title,
    ).toBe('Old map')
  })
  it('rejects untrusted coordinates, broken references and unsafe images', () => {
    const d = sample()
    expect(() => newMarker([2, 120], {})).toThrow()
    expect(() => newMarker([2, 1], { imageUrl: 'javascript:alert(1)' })).toThrow()
    expect(() => decodeDesign('!@#')).toThrow()
    expect(() => parseDesign({ ...d, studio: { ...d.studio, markers: [] } })).toThrow()
    expect(removeItems(d.studio, new Set(['start'])).articles[0].links).not.toContain('start')
  })
  it('undo and redo act on whole documents and coalesce article keystrokes', () => {
    const d = sample()
    const a = history(
      { doc: d, past: [], future: [] },
      { type: 'edit', at: 0, group: 'title', change: (v) => ({ ...v, meta: { ...v.meta, title: 'A' } }) },
    )
    const b = history(a, {
      type: 'edit',
      at: 30,
      group: 'title',
      change: (v) => ({ ...v, meta: { ...v.meta, title: 'Ab' } }),
    })
    expect(b.past).toHaveLength(1)
    const c = history(b, { type: 'undo' })
    expect(c.doc).toEqual(d)
    expect(history(c, { type: 'redo' }).doc).toEqual(b.doc)
  })
  it('imports valid GeoJSON and checks separate rings', () => {
    const shape = { type: 'polygon-hole' as const, points: ring, holes: [hole] }
    expect(validShape(shape)).toBe(true)
    expect(
      validShape({
        ...shape,
        holes: [
          [
            [2, 1],
            [1, 1],
            [4, 4],
          ],
        ],
      }),
    ).toBe(false)
    expect(areaOutline({ type: 'circle', points: ring.slice(0, 2) })).toHaveLength(80)
    const items = fromGeoJSON(
      {
        type: 'Polygon',
        coordinates: [
          [...ring, ring[0]],
          [...hole, hole[0]],
        ],
      },
      defaults({ name: '', rows: [] }),
    )
    expect(items[0]).toMatchObject(shape)
  })
})
describe('color catalog', () => {
  it('retains all roles and opacity for every swatch', () => {
    expect(themes).toHaveLength(65)
    for (const entry of themes) {
      const t = preset(entry.key)
      expect(parseDesign({ ...sample(), theme: t }).theme).toEqual(t)
      if (entry.category !== 'Original')
        expect([t.backgroundColor, t.waterColor, t.roadColor, t.landcoverColor]).toEqual(
          entry.colors.map((c) => c.toLowerCase()),
        )
    }
    expect(preset('legacy-cartographer')).toMatchObject({
      roadColor: '#09558c',
      landcoverColor: '#cdd9db',
      layers: { 'Land use.Sports': { color: '#9d9981' } },
    })
    expect(preset('legacy-vivid')).toMatchObject({ roadColor: '#130012', landcoverColor: '#f6ad48' })
    expect(preset('legacy-amber-noir').roadColor).toBe('#eeaa2b73')
    expect(preset('legacy-navy-stone').roadColor).toBe('#728291a6')
    expect(preset('legacy-mauve-sand').landcoverColor).toBe('#918e9f40')
  })
  it('generates 24 distinct sets and recolors all element kinds', () => {
    const d = sample()
    const ids = new Set<string>()
    for (const k of Object.keys(PaletteRecipes) as (keyof typeof PaletteRecipes)[]) {
      for (const recipe of palettes(k, d.theme)) {
        ids.add(recipe.colors.join(''))
        const s = recolor({ ...d.studio, areas: [newArea(ring, {})] }, recipe.colors)
        expect(s.areas[0].fill).toBe(recipe.colors[3])
        expect(s.paths[0].fillColors[0]).toBe(recipe.colors[2])
        expect(s.markers[0].color1).toBe(recipe.colors[0])
      }
    }
    expect(ids.size).toBe(24)
    expect([Fonts, Brushes, Materials, Patterns].map((o) => Object.values(o).flat().length)).toEqual([26, 11, 80, 47])
  })
  it('applies the road role on Protomaps and hides unwanted layers', () => {
    const style = labStyle(
      {
        version: 8,
        sources: {},
        layers: [
          { id: 'road_pri_fill', source: 'carto', 'source-layer': 'roads', type: 'line' },
          { id: 'building', source: 'carto', 'source-layer': 'buildings', type: 'fill' },
        ],
      },
      preset('legacy-cartographer'),
      [],
    )
    expect(style.layers[0].paint).toMatchObject({ 'line-color': '#09558c' })
    expect(style.layers[1].paint).toMatchObject({ 'fill-color': '#09558c' })
  })
})
