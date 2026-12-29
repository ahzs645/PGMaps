import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CCISS_PREPARED_MAP_PRODUCTS } from '@/pages/cciss/mapSources'
import { GALLERY_LAYERS, GALLERY_PROBLEMS, galleryLayer, layersByTheme, matchesSearch } from './catalogue'
import { belowAnchorMoves, firstSymbolLayerId } from './order'
import { CATEGORICAL_PALETTES } from './palettes'
import { identifyFieldAllowed, parseGalleryLayer } from './parse'
import {
  MAX_GALLERY_LAYERS,
  addChoice,
  defaultChoice,
  moveChoice,
  parseGalleryChoices,
  removeChoice,
  updateChoice,
} from './selection'
import type { GalleryLayer, WmsAccess } from './types'
import { formatValue, readIdentify, readLegend, wmsIdentifyUrl, wmsLegendUrl, wmsTileUrl } from './wms'

const bec = galleryLayer('bec') as GalleryLayer
const becAccess = bec.access as WmsAccess

describe('the gallery catalogue', () => {
  it('reads every file', () => {
    expect(GALLERY_PROBLEMS).toEqual({})
    expect(GALLERY_LAYERS.length).toBeGreaterThanOrEqual(60)
    expect(new Set(GALLERY_LAYERS.map((l) => l.id)).size).toBe(GALLERY_LAYERS.length)
  })

  it('offers every layer the ground catalogue reads', () => {
    const ground = JSON.parse(readFileSync('packages/legal-rules/ground/instruments.json', 'utf8')) as {
      layers: { typeName: string }[]
    }
    const offered = new Set(GALLERY_LAYERS.flatMap((l) => (l.access.kind === 'wms' ? [l.access.layer] : [])))
    // None today. The water licences' `…_SV` view stood here until 14 December 2026, when DataBC's WFS answered
    // "Feature type unknown" for it and every ground read listed the layer as not read; the catalogue now reads the
    // `…_SP` layer the gallery already drew, which holds the same fields.
    const notOffered: string[] = []
    const missing = ground.layers
      .map((layer) => layer.typeName.replace(/^pub:/, ''))
      .filter((name) => !offered.has(name) && !notOffered.includes(name))
    expect(missing).toEqual([])
  })

  it('draws CCISS from the CCISS page’s own prepared maps', () => {
    const cciss = galleryLayer('cciss-suitability')
    expect(cciss?.access.kind).toBe('categorical-blocks')
    const manifests = cciss?.access.kind === 'categorical-blocks' ? cciss.access.styles.map((s) => s.manifest) : []
    const product = CCISS_PREPARED_MAP_PRODUCTS[0]
    expect(manifests).toEqual([product.gridTraceManifest, product.vectorManifest])
  })

  it('never lists a field naming a person or holder', () => {
    for (const layer of GALLERY_LAYERS)
      if (layer.access.kind === 'wms')
        for (const f of layer.access.identify) expect(identifyFieldAllowed(f.field)).toBe(true)
    for (const field of [
      'CLIENT_NAME',
      'OWNER_NAME',
      'PRIMARY_LICENSEE_NAME',
      'PERMITTEE_NAME',
      'PERMITTEE_FIRST_NAME',
      'HOLDER_NAME',
      'IS_APPLICANT_IND_OR_CO',
      'CREW_MEMBERS',
      'ROAD_SECTION_NAME',
      'OWNER',
    ])
      expect(identifyFieldAllowed(field)).toBe(false)
    expect(identifyFieldAllowed('ROAD_NAME_FULL')).toBe(true)
    expect(identifyFieldAllowed('OWNER_TYPE')).toBe(true)
  })

  it('refuses a file that asks for a holder’s name, a bad style or an unknown key', () => {
    const raw = JSON.parse(readFileSync('src/lib/layerGallery/sources/range-tenures.json', 'utf8'))
    expect(parseGalleryLayer(raw).problems).toEqual([])
    const named = structuredClone(raw)
    named.access.identify.push({ field: 'CLIENT_NAME', label: 'Holder' })
    expect(parseGalleryLayer(named).problems[0]).toMatch(/CLIENT_NAME names a person/)
    const style = structuredClone(raw)
    style.access.styles[0].id = 'a b'
    expect(parseGalleryLayer(style).problems[0]).toMatch(/style name/)
    expect(parseGalleryLayer({ ...raw, colour: 'red' }).problems[0]).toMatch(/unknown key: colour/)
  })

  it('pictures every layer that has something to draw, no further out than it draws', () => {
    expect(GALLERY_LAYERS.filter((l) => !l.preview).map((l) => l.id)).toEqual(['special-purpose-areas'])
    for (const { id, preview, access } of GALLERY_LAYERS)
      if (preview && access.kind !== 'categorical-blocks')
        expect(preview.zoom, id).toBeGreaterThanOrEqual(access.minZoom)
    const raw = JSON.parse(readFileSync('src/lib/layerGallery/sources/bec.json', 'utf8'))
    raw.preview.at = [53.92, -122.75]
    expect(parseGalleryLayer(raw).problems[0]).toMatch(/longitude and latitude/)
  })

  it('groups by theme and searches names, keywords and object names', () => {
    const groups = layersByTheme()
    expect(groups[0].theme).toBe('ecology')
    expect(groups.flatMap((g) => g.layers).length).toBe(GALLERY_LAYERS.length)
    expect(matchesSearch(bec, 'biogeo')).toBe(true)
    expect(matchesSearch(bec, 'BEC_BIOGEOCLIMATIC')).toBe(true)
    expect(matchesSearch(bec, 'zone caribou')).toBe(false)
    expect(GALLERY_LAYERS.filter((l) => matchesSearch(l, 'winter range')).map((l) => l.id)).toContain(
      'ungulate-winter-range',
    )
  })

  it('has a palette for every CCISS value it draws', () => {
    expect(CATEGORICAL_PALETTES['cciss-trace'].label(40)).toBe('EX · Unsuitable')
    expect(CATEGORICAL_PALETTES['cciss-suitability'].color(10)).toEqual([0, 100, 0, 255])
    expect(CATEGORICAL_PALETTES['cciss-suitability'].legend).toHaveLength(3)
  })
})

describe('WMS requests', () => {
  it('asks for 512 px Web Mercator tiles in the chosen style', () => {
    const url = wmsTileUrl(becAccess, '1410')
    expect(url).toContain('LAYERS=pub%3AWHSE_FOREST_VEGETATION.BEC_BIOGEOCLIMATIC_POLY')
    expect(url).toContain('STYLES=1410')
    expect(url).toContain('WIDTH=512&HEIGHT=512')
    expect(url.endsWith('&BBOX={bbox-epsg-3857}')).toBe(true)
    expect(wmsLegendUrl(becAccess, '')).not.toContain('STYLE=')
  })

  it('asks what is under a point for the listed fields only', () => {
    const url = new URL(wmsIdentifyUrl(becAccess, '1410', [-122.75, 53.92], 12))
    expect(url.searchParams.get('PROPERTYNAME')).toBe(
      'MAP_LABEL,ZONE_NAME,SUBZONE_NAME,VARIANT_NAME,NATURAL_DISTURBANCE_NAME',
    )
    const [x0, y0, x1, y1] = (url.searchParams.get('BBOX') as string).split(',').map(Number)
    expect(x1 - x0).toBeCloseTo(101 * (40075016.69 / (512 * 4096)), 0)
    expect((x0 + x1) / 2).toBeCloseTo(-13664467.5, 0)
    expect(y1 - y0).toBeCloseTo(x1 - x0, 3)
  })

  it('reads features back as their listed fields, dropping what was not asked for', () => {
    const features = readIdentify(
      {
        features: [
          { properties: { MAP_LABEL: 'SBSmk1', ZONE_NAME: 'Sub-Boreal Spruce', VARIANT_NAME: null, CLIENT_NAME: 'X' } },
        ],
      },
      becAccess.identify,
    )
    expect(features).toEqual([
      {
        rows: [
          { label: 'BEC unit', value: 'SBSmk1' },
          { label: 'Zone', value: 'Sub-Boreal Spruce' },
        ],
      },
    ])
    expect(() => readIdentify({ type: 'error' }, becAccess.identify)).toThrow(/features/)
    expect(formatValue('2019-04-01Z')).toBe('2019-04-01')
    expect(formatValue(12.3456789)).toBe('12.346')
  })

  it('reads a JSON legend into rows', () => {
    const { rows, more } = readLegend(
      {
        Legend: [
          {
            rules: [
              { title: 'Preservation (P)', symbolizers: [{ Polygon: { fill: '#267300', stroke: '#6e6e6e' } }] },
              { title: '', symbolizers: [{ Line: { stroke: '#38a800', 'stroke-width': 1 } }] },
              { title: '', symbolizers: [{ Text: { label: '[MAP_LABEL]' } }] },
              {
                title: 'Fires',
                symbolizers: [
                  { Polygon: { stroke: '#894465', 'graphic-fill': { graphics: [{ stroke: '#894465' }] } } },
                ],
              },
              {
                title: 'Outline',
                symbolizers: [{ Polygon: { stroke: '#734c00', fill: '#000000', 'fill-opacity': '0.01' } }],
              },
              {
                title: 'Barrier',
                symbolizers: [
                  {
                    Point: {
                      graphics: [{ 'external-graphic-url': 'https://openmaps.gov.bc.ca/geo/styles/symbols/a.png' }],
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
      'Roads',
      4,
    )
    expect(rows.map((r) => [r.label, r.swatch.kind])).toEqual([
      ['Preservation (P)', 'area'],
      ['Roads', 'line'],
      ['Fires', 'area'],
      ['Outline', 'outline'],
    ])
    expect(rows[2].swatch).toEqual({ kind: 'area', fill: '#894465', stroke: '#894465', hatch: true })
    expect(more).toBe(1)
  })
})

describe('the stored choice', () => {
  const find = (id: string) => galleryLayer(id)

  it('reads back tolerantly', () => {
    expect(
      parseGalleryChoices(
        [
          { id: 'bec', visible: false, opacity: 3, style: '1409' },
          { id: 'bec' },
          { id: 'gone' },
          { id: 'vri', style: 'nope' },
          'junk',
        ],
        find,
      ),
    ).toEqual([
      { id: 'bec', visible: false, opacity: 1, style: '1409' },
      { ...defaultChoice(find('vri') as GalleryLayer) },
    ])
    expect(parseGalleryChoices({}, find)).toEqual([])
  })

  it('adds on top, once, up to the limit, and moves and edits', () => {
    let choices = addChoice([], bec)
    choices = addChoice(choices, find('vri') as GalleryLayer)
    expect(choices.map((c) => c.id)).toEqual(['vri', 'bec'])
    expect(addChoice(choices, bec)).toEqual(choices)
    expect(moveChoice(choices, 'bec', -1).map((c) => c.id)).toEqual(['bec', 'vri'])
    expect(moveChoice(choices, 'bec', 1)).toEqual(choices)
    expect(updateChoice(choices, 'bec', { opacity: 0 })[1].opacity).toBe(0.05)
    expect(removeChoice(choices, 'vri').map((c) => c.id)).toEqual(['bec'])
    const full = GALLERY_LAYERS.slice(0, MAX_GALLERY_LAYERS).reduce(addChoice, [] as ReturnType<typeof addChoice>)
    expect(addChoice(full, GALLERY_LAYERS[MAX_GALLERY_LAYERS])).toHaveLength(MAX_GALLERY_LAYERS)
  })
})

describe('layer order', () => {
  const style = (ids: string[]) => ids.map((id) => ({ id }))

  it('puts gallery layers directly under the anchor, first on top', () => {
    expect(belowAnchorMoves(style(['bg', 'g-a', 'g-b', 'roads']), ['g-a', 'g-b'], 'roads')).toEqual([
      ['g-a', 'roads'],
      ['g-b', 'g-a'],
    ])
    expect(belowAnchorMoves(style(['bg', 'g-b', 'g-a', 'roads']), ['g-a', 'g-b'], 'roads')).toEqual([])
    expect(belowAnchorMoves(style(['bg', 'g-b', 'canopy', 'g-a', 'roads']), ['g-a', 'g-b'], 'roads')).toEqual([
      ['g-a', 'roads'],
      ['g-b', 'g-a'],
    ])
    expect(belowAnchorMoves(style(['g-a', 'roads']), ['g-a', 'g-missing'], 'roads')).toEqual([])
    expect(belowAnchorMoves(style(['g-a']), ['g-a'], 'roads')).toEqual([])
    expect(belowAnchorMoves(style(['roads', 'g-a']), ['g-a'], 'roads')).toEqual([['g-a', 'roads']])
  })

  it('finds the first label layer', () => {
    expect(
      firstSymbolLayerId([
        { id: 'bg', type: 'background' },
        { id: 'place', type: 'symbol' },
      ]),
    ).toBe('place')
    expect(firstSymbolLayerId([{ id: 'bg', type: 'background' }])).toBeUndefined()
  })
})
