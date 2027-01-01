import { describe, expect, it } from 'vitest'
import {
  csvPreview,
  EXPORT_FORMAT_FAMILIES,
  EXPORT_ITEMS,
  exportFamilyOf,
  exportRoads,
  exportStampNote,
  exportUnavailable,
  fitGeometry,
  geoJsonPreview,
  INVALID_INPUT_RULES,
  invalidInputRefusal,
  MULTI_ROAD_EXPORTS,
  optimalHaulUnavailable,
  parseCsv,
  ROAD_FREE_EXPORTS,
  STYLE_LIBRARY_EXPORTS,
  textPreview,
  type ExportContext,
} from './exportCatalog'

const ready: ExportContext = {
  designPreview: false,
  hasResults: true,
  terrainProfile: false,
  hasTerrainGrid: true,
  hasProvincialEvidence: true,
  hasStreams: true,
  hasCulverts: true,
  hasNotes: true,
  dLineSheetUnavailable: null,
}

describe('export catalog', () => {
  it('lists every output once', () => {
    const kinds = EXPORT_ITEMS.map((item) => item.kind)
    expect(new Set(kinds).size).toBe(kinds.length)
  })

  it('always offers the project file, and says why anything else is unavailable', () => {
    const blocked = { ...ready, designPreview: true, hasResults: false }
    expect(exportUnavailable('project', blocked)).toBeNull()
    expect(exportUnavailable('csv', blocked)).toMatch(/design preview/)
    expect(exportUnavailable('csv', { ...ready, hasResults: false })).toMatch(/No calculated results/)
    expect(exportUnavailable('plotbook', { ...ready, terrainProfile: true })).toMatch(/Return to the road/)
    expect(exportUnavailable('report', { ...ready, terrainProfile: true })).toBeNull()
    expect(exportUnavailable('terrain-ascii', { ...ready, hasTerrainGrid: false })).toMatch(/terrain grid/)
    expect(exportUnavailable('provincial-evidence', { ...ready, hasProvincialEvidence: false })).toMatch(/provincial/)
    expect(exportUnavailable('streams-csv', { ...ready, hasStreams: false })).toMatch(/No streams/)
    expect(exportUnavailable('culvert-schedule-csv', { ...ready, hasCulverts: false })).toMatch(/No culverts/)
    expect(exportUnavailable('culvert-schedule-csv', { ...ready, terrainProfile: true })).toMatch(/Return to the road/)
    expect(exportUnavailable('plotbook-pdf', { ...ready, terrainProfile: true })).toMatch(/Return to the road/)
    expect(exportUnavailable('notes', { ...ready, designPreview: true, hasResults: false })).toBeNull()
    expect(exportUnavailable('notes', { ...ready, hasNotes: false })).toMatch(/Draw a note/)
    // A RoadEng terrain opened on its own goes back as a RoadEng project with no road to calculate.
    const terrainOnly = { ...ready, hasResults: false, terrainOnly: true }
    expect(exportUnavailable('roadeng-project', terrainOnly)).toBeNull()
    expect(exportUnavailable('roadeng', terrainOnly)).toMatch(/No calculated results/)
    for (const item of EXPORT_ITEMS) expect(exportUnavailable(item.kind, ready)).toBeNull()
  })

  it('offers the terrain and map files in a design with no road yet, and nothing calculated from a road', () => {
    const noRoad = { ...ready, hasResults: false, noRoad: true }
    for (const item of EXPORT_ITEMS)
      if (ROAD_FREE_EXPORTS.has(item.kind)) expect(exportUnavailable(item.kind, noRoad)).toBeNull()
      else if (item.kind !== 'project' && item.kind !== 'symbol-library' && item.kind !== 'notes')
        expect(exportUnavailable(item.kind, noRoad)).toMatch(/No calculated results/)
    // The terrain files still need a grid to write.
    for (const kind of ['terrain-landxml', 'terrain-ascii', 'softree-terrain-ascii'] as const)
      expect(exportUnavailable(kind, { ...noRoad, hasTerrainGrid: false })).toMatch(/terrain grid/)
  })

  it('offers the D-line sheet only for a D-line whose own inputs are valid', () => {
    expect(exportUnavailable('dline-sheet-pdf', { ...ready, dLineSheetUnavailable: undefined })).toMatch(
      /Draw a D-line/,
    )
    expect(exportUnavailable('dline-sheet-pdf', { ...ready, dLineSheetUnavailable: 'Correct the rigging.' })).toBe(
      'Correct the rigging.',
    )
    // A road's invalid input does not reach a D-line.
    expect(INVALID_INPUT_RULES['dline-sheet-pdf']).toBe('unaffected')
    expect(
      exportUnavailable('dline-sheet-pdf', {
        ...ready,
        invalidInput: () => ({ message: 'Road section: bad.', leftOut: 'input' }),
      }),
    ).toBeNull()
  })
})

describe('Softree files', () => {
  const softree = [
    'mass-haul-csv',
    'optimal-haul-csv',
    'optimal-areas-csv',
    'optimal-inputs',
    'softree-location-ascii',
    'softree-terrain-ascii',
  ] as const

  it('are survey files written from the road, so a terrain profile returns to the road first', () => {
    for (const kind of softree) {
      expect(EXPORT_ITEMS.find((item) => item.kind === kind)?.group).toBe('survey')
      expect(exportUnavailable(kind, { ...ready, terrainProfile: true })).toMatch(/Return to the road/)
    }
  })

  it('offer the Optimal Haul export only for a solved material plan', () => {
    expect(optimalHaulUnavailable(undefined)).toBe('Turn on haul allocation first.')
    expect(optimalHaulUnavailable({ enabled: false, optimizationStatus: 'not-requested' })).toMatch(/Turn on haul/)
    expect(optimalHaulUnavailable({ enabled: true, optimizationStatus: 'infeasible' })).toMatch(/not calculated/)
    const reason = 'The material plan was not calculated.'
    expect(exportUnavailable('optimal-haul-csv', { ...ready, optimalHaulUnavailable: reason })).toBe(reason)
    expect(exportUnavailable('mass-haul-csv', { ...ready, optimalHaulUnavailable: reason })).toBeNull()
  })

  it('refuse while an input is invalid, except the terrain file, which holds no design result', () => {
    const context: ExportContext = { ...ready, invalidInput: () => ({ message: 'Bad.', leftOut: 'input' }) }
    for (const kind of softree)
      if (kind === 'softree-terrain-ascii') expect(exportUnavailable(kind, context)).toBeNull()
      else expect(exportUnavailable(kind, context)).toMatch(/^Correct the invalid input first/)
  })
})

describe('exports while an input is invalid', () => {
  const invalid = { message: 'Road section: left half-width (m) must be 0.1 to 50.', leftOut: 'input' as const }
  const context: ExportContext = { ...ready, invalidInput: () => invalid }

  it('gives every output a rule', () => {
    for (const item of EXPORT_ITEMS) expect(INVALID_INPUT_RULES[item.kind]).toBeDefined()
  })

  it('refuses the files a contractor or another program reads, and names the input', () => {
    for (const kind of [
      'landxml',
      'stakeout',
      'plotbook',
      'plotbook-pdf',
      'csv',
      'geojson',
      'shapefile',
      'geopackage',
      'kmz',
      'design-model',
    ] as const)
      expect(exportUnavailable(kind, context)).toBe(
        'Correct the invalid input first. Road section: left half-width (m) must be 0.1 to 50.',
      )
    expect(invalidInputRefusal('LandXML alignment', invalid)).toBe(
      'LandXML alignment was not exported: an input is invalid, and this file would leave it out without saying so. Road section: left half-width (m) must be 0.1 to 50. Correct it and export again.',
    )
    expect(
      invalidInputRefusal('Stakeout', { ...invalid, others: ['Road section: cut batter (H:V) must be 0.1 to 10.'] }),
    ).toMatch(
      /^Stakeout was not exported: 2 inputs are invalid, and this file would leave them out .* Correct them and/,
    )
  })

  it('writes the documents a person reads, stamped', () => {
    for (const kind of ['report', 'report-pdf', 'map-pdf', 'block-sheet-pdf'] as const) {
      expect(exportUnavailable(kind, context)).toBeNull()
      expect(exportStampNote(kind, context)).toBe(
        'Stamped: leaves out an invalid input. Road section: left half-width (m) must be 0.1 to 50.',
      )
    }
    expect(exportStampNote('report', ready)).toBeNull()
    expect(exportStampNote('landxml', context)).toBeNull()
  })

  it('leaves alone the files that hold no calculated design result', () => {
    for (const kind of ['project', 'notes', 'terrain-landxml', 'terrain-ascii', 'streams-csv'] as const) {
      expect(exportUnavailable(kind, context)).toBeNull()
      expect(exportStampNote(kind, context)).toBeNull()
    }
  })
})

describe('previews', () => {
  it('reads quoted CSV fields, doubled quotes and CRLF line ends', () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\r\n').rows).toEqual([
      ['a', 'b, c', 'say "hi"'],
      ['1', '2', '3'],
    ])
  })

  it('keeps the header and counts every data row, though it shows only the first ones', () => {
    const csv = ['station,ground', ...Array.from({ length: 100 }, (_, i) => `${i},${800 + i}`)].join('\n')
    const preview = csvPreview(csv)
    expect(preview).toMatchObject({ type: 'table', header: ['station', 'ground'], total: 100 })
    if (preview.type === 'table') expect(preview.rows.length).toBe(40)
  })

  it('shows the start of a long text file and reports its full size', () => {
    const text = Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n')
    const preview = textPreview(text)
    expect(preview).toMatchObject({ type: 'text', lines: 200, bytes: text.length })
    if (preview.type === 'text') expect(preview.text.split('\n').length).toBe(80)
  })

  it('groups GeoJSON geometry by feature kind', () => {
    const preview = geoJsonPreview({
      features: [
        {
          geometry: {
            type: 'LineString',
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
          properties: { kind: 'road' },
        },
        { geometry: { type: 'Point', coordinates: [0, 0] }, properties: { kind: 'station' } },
        {
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [1, 0],
                [0, 1],
                [0, 0],
              ],
            ],
          },
          properties: null,
        },
      ],
    })
    expect(preview.type === 'geometry' && preview.layers.map((l) => [l.name, l.points.length, l.lines.length])).toEqual(
      [
        ['road', 0, 1],
        ['station', 1, 0],
        ['Polygon', 0, 1],
      ],
    )
  })

  it('fits geometry inside the box with north up', () => {
    const project = fitGeometry(
      [
        {
          name: 'road',
          points: [],
          lines: [
            [
              [-122, 54],
              [-121.99, 54.01],
            ],
          ],
        },
      ],
      200,
      100,
    )!
    const [a, b] = [project([-122, 54]), project([-121.99, 54.01])]
    for (const [x, y] of [a, b]) {
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThanOrEqual(200)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(100)
    }
    expect(b[1]).toBeLessThan(a[1])
  })
})

describe('exportRoads', () => {
  const roads = [{ id: 'starter' }, { id: 'spur' }, { id: 'spur-optimized' }]
  it('writes the road on screen unless every road is asked for', () => {
    expect(exportRoads(roads, 'spur-optimized', 'active')).toEqual([{ id: 'spur-optimized' }])
    expect(exportRoads(roads, 'spur-optimized', 'all')).toEqual(roads)
    // An id that names no road keeps the file whole rather than empty.
    expect(exportRoads(roads, 'missing', 'active')).toEqual(roads)
  })
})

describe('GeoPackage, KMZ and the 3D surface model', () => {
  it('are GIS data and a survey file', () => {
    const group = (kind: string) => EXPORT_ITEMS.find((item) => item.kind === kind)?.group
    expect(group('geopackage')).toBe('gis')
    expect(group('kmz')).toBe('gis')
    expect(group('design-model')).toBe('survey')
  })

  it('hold one road or every road, drawn with the style library, as the shapefile does', () => {
    for (const kind of ['geopackage', 'kmz'] as const) {
      expect(MULTI_ROAD_EXPORTS).toContain(kind)
      expect(STYLE_LIBRARY_EXPORTS).toContain(kind)
    }
    // The model is the road on screen's surfaces, as the LandXML surfaces are.
    expect(MULTI_ROAD_EXPORTS).not.toContain('design-model')
    expect(STYLE_LIBRARY_EXPORTS).not.toContain('design-model')
  })

  it('need the road for the model, not for the map layers', () => {
    expect(exportUnavailable('design-model', { ...ready, terrainProfile: true })).toMatch(/Return to the road/)
    expect(exportUnavailable('geopackage', { ...ready, terrainProfile: true })).toBeNull()
    expect(exportUnavailable('kmz', { ...ready, hasResults: false })).toMatch(/No calculated results/)
  })

  it('tell the model apart from a machine-control file', () => {
    expect(EXPORT_ITEMS.find((item) => item.kind === 'design-model')?.description).toMatch(
      /not a machine-control file: build from the LandXML surfaces/,
    )
  })
})

describe('format families', () => {
  it('lists each document in more than one format once, under its own name, opening on PDF', () => {
    for (const family of EXPORT_FORMAT_FAMILIES) {
      expect(family.members[0].format).toBe('PDF')
      for (const member of family.members) {
        expect(EXPORT_ITEMS.some((item) => item.kind === member.kind)).toBe(true)
        expect(exportFamilyOf(member.kind)).toBe(family)
      }
    }
    // No output belongs to two families, and an output with one format belongs to none.
    const members = EXPORT_FORMAT_FAMILIES.flatMap((family) => family.members.map((member) => member.kind))
    expect(new Set(members).size).toBe(members.length)
    expect(exportFamilyOf('project')).toBeNull()
    expect(exportFamilyOf('report')?.label).toBe('Report')
    expect(exportFamilyOf('plotbook-pdf')?.label).toBe('Plot book')
  })
})
