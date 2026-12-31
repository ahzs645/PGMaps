import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { AreaSymbol, LineSymbol, PointSymbol } from '@/lib/mapSheet/symbols'
import { checkedSheetSymbol } from '../checkedSymbol'
import { documentProblems, ruleFor, STYLE_EXCHANGE_SCHEMA, type StyledLayer } from '../model'
import { POINTS_PER_MM } from '../qgis/qgisXml'
import { readStyleFile } from '../readStyleFile'
import { isGqRegistry, readGqRegistry } from './registry'

const fixture = (name: string) => readFileSync(new URL(`./testdata/${name}`, import.meta.url), 'utf8')
const pt = (mm: number) => Math.round(mm * POINTS_PER_MM * 10000) / 10000
const layerOf = (layers: StyledLayer[], id: string) => layers.find((l) => l.id === id)!

describe('gq registry reader', () => {
  const mini = readGqRegistry(fixture('mini_registry.json'))
  const main = readGqRegistry(fixture('reg_main_excerpt.json'))

  it('recognises a registry and nothing else', () => {
    expect(isGqRegistry(JSON.parse(fixture('mini_registry.json')))).toBe(true)
    expect(isGqRegistry({ version: 8, layers: [] })).toBe(false)
    expect(isGqRegistry({ name: 'x', version: '1', layers: {} })).toBe(false)
    expect(() => readGqRegistry('{"version":8,"layers":[]}')).toThrow(/not a gq style registry/)
  })

  it("reads gq's own example registry in millimetres, as gq_symbol.R defines them", () => {
    expect(mini.layers.map((l) => l.id)).toEqual(['lake', 'stream', 'crossing', 'road'])
    const lake = layerOf(mini.layers, 'lake').rules[0].symbol as AreaSymbol
    expect(lake).toMatchObject({ kind: 'area', fill: '#c6ddf0', fillOpacity: 0.85 })
    expect(lake.outline).toEqual([{ color: '#7ba7cc', width: pt(0.5) }])
    const stream = layerOf(mini.layers, 'stream').rules[0].symbol as LineSymbol
    expect(stream.layers).toEqual([{ color: '#7ba7cc', width: pt(0.4), opacity: 0.8 }])
    // A mark's radius is its diameter in mm; a point's fill colour wins, as gq_mapgl_style() paints it.
    const crossing = layerOf(mini.layers, 'crossing').rules[0].symbol as PointSymbol
    expect(crossing).toMatchObject({ kind: 'point', icon: 'dot', size: pt(4), color: '#e74c3c' })
    expect(mini.diagnostics.filter((d) => d.subject === 'crossing').map((d) => d.message)).toEqual([
      'The "circle" marker was drawn with the PGMaps "dot" icon.',
      'A marker opacity is not kept.',
    ])
  })

  it('turns classes into first-match rules with __empty__ as everything else, last', () => {
    const road = layerOf(mini.layers, 'road')
    expect(road.fields).toEqual([{ name: 'road_type', type: 'string' }])
    expect(road.rules.map((r) => [r.label, r.filter])).toEqual([
      ['Highway', { field: 'road_type', op: 'eq', value: 'highway' }],
      ['Arterial', { field: 'road_type', op: 'eq', value: 'arterial' }],
      ['Other', null],
    ])
    expect((road.rules[1].symbol as LineSymbol).layers[0].dash).toEqual([pt(0.66), pt(2)])
    expect(ruleFor(road, { road_type: 'gravel' })?.label).toBe('Other')
  })

  it('groups classes that share a legend entry and symbol, as the streams and FTEN roads do', () => {
    const streams = layerOf(main.layers, 'streams_all')
    expect(streams.rules.map((r) => r.label)).toEqual(['Stream', 'Stream - intermittent'])
    expect(streams.rules[0].filter).toMatchObject({ op: 'in' })
    expect((streams.rules[0].filter as { values: string[] }).values).toHaveLength(12)
    expect((streams.rules[1].symbol as LineSymbol).layers[0]).toEqual({
      color: '#a9e0ff',
      width: pt(0.3),
      dash: [pt(2.5), pt(3.5)],
    })
    const roads = layerOf(main.layers, 'roads_ften')
    expect(roads.rules.map((r) => r.label)).toEqual(['Forest Service Road', 'Road Permit / Special Use Permit'])
    expect(ruleFor(roads, { file_type_description: 'Special Use Permit, Forest' })?.label).toBe(
      'Road Permit / Special Use Permit',
    )
  })

  it('stacks casings under and overlays over the line', () => {
    const rail = (layerOf(main.layers, 'railway').rules[0].symbol as LineSymbol).layers
    expect(rail).toEqual([
      { color: '#000000', width: pt(0.4) },
      { color: '#000000', width: pt(2.4), dash: [pt(0.2), pt(2.8)] },
    ])
    const bridge = (layerOf(main.layers, 'moti_major_structures').rules[0].symbol as LineSymbol).layers
    expect(bridge.map((l) => [l.color, l.width])).toEqual([
      ['#000000', pt(2.06)],
      ['#ff6011', pt(1.46)],
    ])
  })

  it('leaves out a transparent fill and a hidden outline, and defaults a class outline', () => {
    expect((layerOf(main.layers, 'utm_zones').rules[0].symbol as AreaSymbol).fill).toBeUndefined()
    expect((layerOf(main.layers, 'wetland').rules[0].symbol as AreaSymbol).outline).toEqual([])
    const parcels = layerOf(main.layers, 'land_ownership').rules[0].symbol as AreaSymbol
    expect(parcels.outline[0]).toEqual({ color: '#232323', width: pt(0.26) })
  })

  it('reports every part it cannot draw instead of dropping it', () => {
    const messages = (subject: string) => main.diagnostics.filter((d) => d.subject === subject).map((d) => d.message)
    expect(messages('bcfishobs_fiss_fish_observations')).toContain(
      'The "triangle" marker shape has no PGMaps icon; it was drawn as a dot.',
    )
    expect(messages('fiss_obstacles')).toContain('The "square" marker was drawn with the PGMaps "tower" icon.')
    expect(messages('crossings_pscis_assessment').some((m) => m.startsWith('Labels from the expression'))).toBe(true)
    expect(messages('habitat_lateral')).toEqual(["A raster layer's style is not read; only vector layers are."])
    expect(messages('crossings_pscis_modelled_dams')).toContain('The layer has no symbology to read.')
    expect(main.layers.some((l) => l.id === 'habitat_lateral' || l.id === 'crossings_pscis_modelled_dams')).toBe(false)
  })

  it('gives the writers a sound document and every symbol passes the library check', () => {
    for (const read of [mini, main]) {
      expect(documentProblems({ schema: STYLE_EXCHANGE_SCHEMA, name: 'gq', layers: read.layers })).toEqual([])
      for (const rule of read.layers.flatMap((l) => l.rules))
        expect(() => checkedSheetSymbol(rule.symbol)).not.toThrow()
    }
    expect(main.layers).toHaveLength(13)
    // A colour name from gq's hand-curated layers is read as hex, so the library check accepts it.
    expect(layerOf(main.layers, 'dam').rules[0].symbol).toMatchObject({ color: '#c0392b', secondary: '#ffffff' })
  })

  it('is read through the shared style file reader as format gq', () => {
    const [read] = readStyleFile('reg_main.json', new TextEncoder().encode(fixture('reg_main_excerpt.json')))
    expect(read.error).toBeUndefined()
    expect(read.result?.format).toBe('gq')
    expect(read.result?.layers.find((l) => l.id === 'lake')?.label).toMatchObject({ field: 'gnis_name_1', size: 10 })
  })
})
