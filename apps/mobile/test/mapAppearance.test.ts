import { accents, basemaps, imagery, mapActions, mapPreferences, reference, topographic } from '@/lib/mapApps/controls'
import { countStyle, mapImageCredit, ONLINE_STYLE_CREDIT, onlineStyle } from '../src/basemap/styles'
import { transition } from '../src/navigation/routes'
import { measureMapScale, scaleClearance } from '../src/maps/mapScale'

import { describe, expect, it } from 'vitest'
import { localStyle } from '@/lib/fieldNotes/streetStyle'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { paletteContrast } from '@/lib/paletteScale'
import { DARK_STREETS } from '../src/basemap/darkStreets'
import { ONLINE_STYLE_URL, onlineStreets, usesDarkMap } from '../src/basemap/styles'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'

describe('map appearance', () => {
  it('remembers the Maps layout and defaults to icons for older or invalid preferences', () => {
    expect(parseAppState(serializeAppState({ ...EMPTY_STATE, mapList: true })).mapList).toBe(true)
    for (const mapList of [false, undefined, 'true', 1]) {
      expect(parseAppState(JSON.stringify({ ...EMPTY_STATE, mapList })).mapList).toBeUndefined()
    }
  })

  it('keeps the scale across launches and safely reads old settings', () => {
    const scale = { unit: 'nautical', style: 'blocks' } as const
    expect(parseAppState(serializeAppState({ ...EMPTY_STATE, scale })).scale).toEqual(scale)
    expect(parseAppState(JSON.stringify({ ...EMPTY_STATE, scale: { unit: 'bad', style: 'blocks' } })).scale).toEqual({
      unit: 'metric',
      style: 'blocks',
    })
    expect(parseAppState(serializeAppState(EMPTY_STATE)).scale).toBeUndefined()
  })

  it('remembers the legend preference and a bounded list of known destinations', () => {
    for (const legendMode of ['compact', 'expanded'] as const) {
      const prefs = parseAppState(
        serializeAppState({
          ...EMPTY_STATE,
          legendMode,
          recentMaps: ['food', 'food', 'transit', 'parks', 'ev', 'crime', 'canue'],
        }),
      )
      expect(prefs.legendMode).toBe(legendMode)
      expect(prefs.recentMaps).toEqual(['food', 'transit', 'parks', 'ev', 'crime'])
    }
    expect(parseAppState(JSON.stringify({ ...EMPTY_STATE, legendMode: 'collapsed' })).legendMode).toBe('compact')
    const legacy = parseAppState(
      JSON.stringify({ ...EMPTY_STATE, legendMode: 'bad', recentMaps: ['', 42, 'food', 'bad'] }),
    )
    expect(legacy.legendMode).toBeUndefined()
    expect(legacy.recentMaps).toEqual(['food'])
  })
  it('follows a table drag, stops at the tabs and returns to the resting height on cancellation', () => {
    const clearance = (y?: number) => scaleClearance(844, 82, 394, y)
    expect([undefined, 410, 510, 700, 770, 855, 600, 394, 45].map(clearance)).toEqual([
      450, 434, 334, 144, 82, 82, 244, 450, 450,
    ])
    expect(scaleClearance(390, 92, 390)).toBe(92)
  })
  it('uses the map midline and latitude for metric scale, hiding it at steep pitch', async () => {
    const project = (lat: number) => ({
      async unproject([x, y]: [number, number]): Promise<[number, number]> {
        expect(y).toBe(195)
        return [-123 + x / 10000, lat]
      },
    })
    const equator = await measureMapScale(project(0), 390, 0)
    const north = await measureMapScale(project(54), 390, 0)
    expect(equator?.label).toBe('1 km')
    expect(north?.label).toBe('500 m')
    expect(north?.pixels).toBeCloseTo(76.5, 0)
    expect(await measureMapScale(project(54), 390, 61)).toBeNull()
  })

  it('selects centred bold counts for each street style while preserving local glyphs', () => {
    for (const dark of [false, true]) {
      const online = countStyle(onlineStyle('streets', dark), dark)
      expect(online.font).toEqual(['Noto Sans Bold'])
      expect(onlineStreets(dark)).toBe(dark ? DARK_STREETS : 'https://tiles.openfreemap.org/styles/positron')
      expect(online.ring).toEqual(
        dark ? { center: '#20252e', text: '#f8fafc' } : { center: '#ffffff', text: '#0f172a' },
      )
      const local = countStyle(localStyle('test', 'file:///tiles/', dark), dark)
      expect(local.ring).toEqual(online.ring)
      expect(local.font).toEqual(['Noto Sans Regular'])
      expect(local.weightHalo).toBeGreaterThan(0)
      expect(countStyle(onlineStyle('hybrid', dark), dark)).toEqual(local)
    }
  })
  it.each([
    ['system', false, false],
    ['system', true, true],
    ['light', false, false],
    ['light', true, false],
    ['dark', false, true],
    ['dark', true, true],
  ] as const)('restores %s with system dark = %s across street maps', (mapAppearance, systemDark, expected) => {
    const saved = parseAppState(serializeAppState({ ...EMPTY_STATE, mapAppearance }))
    expect(saved.mapAppearance).toBe(mapAppearance)
    const dark = usesDarkMap(saved.mapAppearance, systemDark)
    expect(onlineStreets(dark)).toBe(expected ? DARK_STREETS : ONLINE_STYLE_URL)
    const offline = localStyle('file:///streets.pmtiles', 'file:///tiles/', dark)
    expect(offline.layers[0]).toMatchObject({ paint: { 'background-color': expected ? '#20282e' : '#f2efe7' } })
    expect(JSON.stringify(offline)).not.toContain('http')
  })

  it.each([undefined, null, 'auto', 'LIGHT', 1])(
    'falls back to the phone for %j without losing the basemap',
    (value) => {
      const basemap = { kind: 'pmtiles', file: 'area.pmtiles', tileType: 'png' }
      const saved = parseAppState(
        JSON.stringify({ ...EMPTY_STATE, basemap, basemaps: [basemap], mapAppearance: value }),
      )
      expect(saved.basemap).toEqual(basemap)
      expect(saved.mapAppearance).toBeUndefined()
      expect(usesDarkMap(saved.mapAppearance, false)).toBe(false)
      expect(usesDarkMap(saved.mapAppearance, true)).toBe(true)
    },
  )
})

describe('dark streets', () => {
  it('is a valid style from OpenFreeMap that keeps its credit', () => {
    expect(validateStyleMin(DARK_STREETS)).toEqual([])
    expect(DARK_STREETS.sources).toEqual({
      openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    })
    expect(mapImageCredit(DARK_STREETS)).toBe(ONLINE_STYLE_CREDIT)
  })
  it('draws every name so it can be read on the ground, the water and the roads', () => {
    const names = DARK_STREETS.layers.flatMap((l) => (l.type === 'symbol' && l.layout?.['text-field'] ? [l] : []))
    expect(names.length).toBeGreaterThan(10)
    for (const { id, paint } of names)
      for (const under of ['rgb(12,12,12)', 'rgb(27,27,29)', '#181818', '#2a2a2a', String(paint?.['text-halo-color'])])
        expect(paletteContrast(String(paint?.['text-color']), under), `${id} on ${under}`).toBeGreaterThan(4.5)
  })
})

describe('shared map controls', () => {
  it('keeps per-device choices independent of the mini-app and of the downloaded map', () => {
    for (const { value: baseLayer } of basemaps) {
      for (const { value: accent } of accents) {
        const settings = { baseLayer, accent, mapAppearance: 'light', appAppearance: 'dark' } as const
        const state = parseAppState(serializeAppState({ ...EMPTY_STATE, ...settings }))
        expect(mapPreferences(state)).toEqual(settings)
        expect(state.basemap).toEqual(EMPTY_STATE.basemap)
      }
    }
    expect(
      mapPreferences({ baseLayer: 'custom-url', appAppearance: 'broken', accent: 'red', mapAppearance: 'dark' }),
    ).toEqual({ mapAppearance: 'dark' })
    expect(mapPreferences({ timelineStyle: 'dial' })).toEqual({ timelineStyle: 'dial' })
    expect(mapPreferences({ timelineStyle: 'lens' })).toEqual({})
    expect(mapPreferences(null)).toEqual({})
  })
  it('shares the imagery source, and adds the reference overlay only for Hybrid', () => {
    expect(onlineStyle('streets', true)).toBe(DARK_STREETS)
    for (const [base, source] of [
      ['satellite', imagery],
      ['hybrid', imagery],
      ['terrain', topographic],
    ] as const) {
      const style = onlineStyle(base)
      if (typeof style === 'string') throw Error('Missing raster style')
      expect(style.sources.base).toMatchObject({
        tiles: [source.tiles],
        attribution: source.attribution,
        maxzoom: source.maxZoom,
      })
      expect(style.layers.map((l) => l.id)).toEqual(base === 'hybrid' ? ['base', 'reference'] : ['base'])
      expect(style.sources.reference).toEqual(
        base === 'hybrid' ? expect.objectContaining({ tiles: [reference.tiles] }) : undefined,
      )
    }
  })
  it('leaves a newly opened sheet in place if a command sheet dismisses late', () => {
    expect(mapActions.map((action) => action.id)).toEqual(['point', 'photo', 'line', 'polygon'])
    for (const sheet of ['add', 'layers'] as const) {
      const route = transition({ kind: 'field', sheet }, { kind: 'field', sheet: 'observations' })
      expect(transition(route, { kind: 'dismiss', owner: 'field', sheet })).toBe(route)
      expect(transition(route, { kind: 'dismiss', owner: 'field', sheet: 'observations' })).toBeNull()
    }
  })
})
