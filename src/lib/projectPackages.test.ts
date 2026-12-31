import { readFileSync, readdirSync } from 'node:fs'
import { localizeStory } from '@pgmaps/geo-toolkit/stories/storyLanguage'
import { describe, expect, it } from 'vitest'

import { createInitialScoreBuilderState } from '@/maps/scorebuilder/hooks/scoreBuilderReducer'
import type { ScoreBuilderShareState } from '@/maps/scorebuilder/lib/shareState'
import { isReportFidelityTuning } from '@/maps/scorebuilder/lib/walkabilitySurface'
import {
  buildProjectLabParams,
  buildProjectPackageFromShareState,
  normalizeProjectPackage,
  projectPackageCodec,
  projectLabWeights,
  type ProjectPackage,
} from './projectPackages'

const ieaProject = JSON.parse(readFileSync('public/data/projects/iea-data-centres.json', 'utf8')) as {
  workspace: { data: Record<string, unknown>; features: Array<{ type: string; layers?: Record<string, unknown>[] }> }
}

const HEAT_PACKAGE: ProjectPackage = {
  version: 1,
  slug: 'heat-shade-priority',
  title: 'Heat + Shade Relief Priority',
  kind: 'index-preset',
  theme: 'amber',
  owner: 'PGMaps',
  updated: 'Current',
  region: 'Prince George DA',
  status: 'Ready',
  summary: 'Heat relief recipe.',
  sourceNote: 'Test package.',
  catalogMetrics: [],
  layers: [],
  legend: [],
  scenes: [],
  files: [],
  lab: {
    presetKey: 'heatReliefPriority',
    boundarySource: 'census',
    boundaryLevel: 'da',
    weights: {
      shadeGap: 28,
      canopyProxyRatio: 18,
      coolingWalk15Access: 16,
      buildingAge: 14,
      cimdSituationalVulnerability: 14,
      cimdComposite: 10,
      populationDensity: 10,
    },
    normalization: 'percentile',
    aggregation: 'cumulativeBurden',
  },
}

it('retains numeric vector manifests and rejects invalid vector sources in portal recipes', () => {
  const portalMap = {
    endpoint: 'https://example.test/wms',
    defaultMapPath: '/map.qgs',
    bounds: [-139, 52, -118, 60],
    center: [-128, 56],
    zoom: 4,
    rasterLayers: [{ id: 'heat', layerName: 'Days >29°C', vectorManifest: '/data/heat/manifest.json' }],
    contextLayers: [],
  }
  expect(normalizeProjectPackage({ ...HEAT_PACKAGE, portalMap })?.portalMap?.rasterLayers[0].vectorManifest).toBe(
    '/data/heat/manifest.json',
  )
  expect(
    normalizeProjectPackage({
      ...HEAT_PACKAGE,
      portalMap: { ...portalMap, rasterLayers: [{ id: 'heat', layerName: 'Heat', vectorManifest: 123 }] },
    })?.portalMap,
  ).toBeUndefined()
})

/** Fixtures stand in for untrusted JSON, so their fields stay loosely typed. */
type RawStoryPackage = {
  scenes: Array<Record<string, unknown>>
  workspace: {
    map: Record<string, unknown>
    layers: Array<Record<string, unknown>>
  } & Record<string, unknown>
} & Record<string, unknown>

function storyPackage(data = '/data/example.geojson'): RawStoryPackage {
  return {
    version: 1,
    slug: 'example-story',
    title: 'Example story',
    kind: 'map-story',
    theme: 'emerald',
    layers: [{ id: 'areas', label: 'Areas', type: 'boundary', checked: true }],
    scenes: [
      {
        label: 'Start',
        title: 'Start here',
        text: 'A story card.',
        focus: 'B.C.',
        visibleLayerIds: ['areas'],
        camera: { center: [-125, 54], zoom: 5 },
        placeIds: ['place'],
      },
    ],
    workspace: {
      type: 'story-map',
      schema: 'story-map-v1',
      map: { center: [-125, 54], zoom: 5, minZoom: 3, maxZoom: 12 },
      places: [{ id: 'place', label: 'Place', coordinates: [-122.7, 53.9] }],
      layers: [
        {
          id: 'areas',
          data,
          idProperty: 'id',
          labelProperty: 'name',
          fillColor: '#047857',
          fillOpacity: 0.4,
          lineColor: '#0f172a',
          lineOpacity: 0.9,
          lineWidth: 1,
        },
      ],
    },
  }
}

describe('story project packages', () => {
  const climate = {
    product: 'txgt_29',
    horizon: '2071-2100',
    percentile: 'p50',
    season: 'annual',
    measure: 'absolute',
    baseline: null,
    domain: [0, 100],
    colors: ['#ffffff', '#000000'],
    units: 'days',
    minZoom: 7,
  }
  it('preserves exact native-climate selections and validates imported display metadata', () => {
    const raw = storyPackage('https://data.example.com/manifest.json')
    Object.assign(raw.workspace.layers[0], { format: 'climate-grid', climate })
    expect(normalizeProjectPackage(raw)?.workspace).toMatchObject({ layers: [{ format: 'climate-grid', climate }] })
    for (const invalid of [
      undefined,
      { ...climate, domain: [10, 0] },
      { ...climate, breaks: [5, 10] },
      { ...climate, breaks: [NaN] },
      { ...climate, colors: ['red'] },
      { ...climate, percentile: 'p80' },
      { ...climate, season: 'fall' },
      { ...climate, baseline: '1971-2000' },
      { ...climate, measure: 'source-delta' },
      { ...climate, minZoom: -1 },
      { ...climate, units: '' },
    ]) {
      raw.workspace.layers[0].climate = invalid
      expect(normalizeProjectPackage(raw)?.workspace).toBeUndefined()
    }
    raw.workspace.layers[0].climate = { ...climate, product: 'PAS', percentile: null }
    expect(normalizeProjectPackage(raw)?.workspace).toBeDefined()
    raw.workspace.layers[0].climate = { ...climate, measure: 'source-delta', baseline: '1971-2000' }
    expect(normalizeProjectPackage(raw)?.workspace).toBeDefined()
  })
  it('normalizes a JSON-driven story workspace', () => {
    const project = normalizeProjectPackage(storyPackage())
    expect(project?.kind).toBe('map-story')
    expect(project?.workspace?.type).toBe('story-map')
    expect(project?.scenes[0].camera).toEqual({ center: [-125, 54], zoom: 5 })
  })

  it('allows HTTPS GeoJSON while rejecting insecure and protocol-relative sources', () => {
    expect(normalizeProjectPackage(storyPackage('https://example.com/areas.geojson'))?.workspace).toBeDefined()
    expect(normalizeProjectPackage(storyPackage('http://example.com/areas.geojson'))?.workspace).toBeUndefined()
    expect(normalizeProjectPackage(storyPackage('//example.com/areas.geojson'))?.workspace).toBeUndefined()
  })

  it('accepts PMTiles only when a vector source layer is declared', () => {
    const raw = storyPackage('https://data.example.com/areas.pmtiles')
    raw.workspace.layers[0].format = 'pmtiles'
    raw.workspace.layers[0].sourceLayer = 'areas'
    expect(normalizeProjectPackage(raw)?.workspace).toMatchObject({
      layers: [{ format: 'pmtiles', sourceLayer: 'areas' }],
    })

    const missingSourceLayer = storyPackage('https://data.example.com/areas.pmtiles')
    missingSourceLayer.workspace.layers[0].format = 'pmtiles'
    expect(normalizeProjectPackage(missingSourceLayer)?.workspace).toBeUndefined()
  })

  it('drops malformed optional camera data without losing the scene', () => {
    const raw = storyPackage()
    raw.scenes[0].camera = { center: [999] as unknown as [number, number], zoom: 5 }
    const project = normalizeProjectPackage(raw)
    expect(project?.scenes).toHaveLength(1)
    expect(project?.scenes[0].camera).toBeUndefined()
  })

  it('defaults the basemap and accent when a package omits them', () => {
    const workspace = normalizeProjectPackage(storyPackage())?.workspace
    expect(workspace).toMatchObject({ accent: '#0e7490', map: { basemap: 'auto' } })
  })

  it('keeps an explicit basemap override', () => {
    const raw = storyPackage()
    raw.workspace.map = { ...raw.workspace.map, basemap: 'dark' }
    expect(normalizeProjectPackage(raw)?.workspace).toMatchObject({ map: { basemap: 'dark' } })
  })

  it('defaults the story options when a package omits them', () => {
    const workspace = normalizeProjectPackage(storyPackage())?.workspace
    expect(workspace).toMatchObject({
      options: {
        layout: 'panel',
        sidecarVariant: 'docked',
        storyTheme: 'paper',
        storyCover: true,
        chapterNavigation: true,
        sectionUrl: false,
        narrativeSide: 'left',
        narrativeWidth: 'medium',
        sceneTransition: 'ease',
        sceneTransitionMs: 1150,
        mobileSheet: 'half',
        mobilePeekSceneText: false,
        mobilePeekTicker: false,
        legendCollapsed: 'auto',
        mapControls: 'auto',
        cameraFit: 'auto',
        slidesSwipeHint: 'off',
      },
    })
  })

  it('keeps valid story options and clamps the transition duration', () => {
    const raw = storyPackage()
    raw.workspace.options = {
      layout: 'slides',
      sidecarVariant: 'floating',
      storyTheme: 'ink',
      storyCover: false,
      chapterNavigation: false,
      sectionUrl: true,
      narrativeSide: 'right',
      narrativeWidth: 'large',
      sceneTransition: 'fly',
      sceneTransitionMs: 99999,
      mobileSheet: 'collapsed',
      mobilePeekSceneText: true,
      mobilePeekTicker: true,
      legendCollapsed: 'never',
      mapControls: 'hidden',
      cameraFit: 'off',
      slidesSwipeHint: 'pane',
    }
    expect(normalizeProjectPackage(raw)?.workspace).toMatchObject({
      options: {
        layout: 'slides',
        sidecarVariant: 'floating',
        storyTheme: 'ink',
        storyCover: false,
        chapterNavigation: false,
        sectionUrl: true,
        narrativeSide: 'right',
        narrativeWidth: 'large',
        sceneTransition: 'fly',
        sceneTransitionMs: 5000,
        mobileSheet: 'collapsed',
        mobilePeekSceneText: true,
        mobilePeekTicker: true,
        legendCollapsed: 'never',
        mapControls: 'hidden',
        cameraFit: 'off',
        slidesSwipeHint: 'pane',
      },
    })

    // Boolean true predates the scoped variants and keeps meaning fullscreen.
    const legacy = storyPackage()
    legacy.workspace.options = { slidesSwipeHint: true }
    expect(normalizeProjectPackage(legacy)?.workspace).toMatchObject({
      options: { slidesSwipeHint: 'fullscreen' },
    })
  })

  it('falls back to option defaults on unknown values', () => {
    const raw = storyPackage()
    raw.workspace.options = {
      layout: 'carousel',
      sidecarVariant: 'carousel',
      storyTheme: 'rainbow',
      storyCover: 'false',
      chapterNavigation: 0,
      sectionUrl: 'yes',
      narrativeSide: 'bottom',
      narrativeWidth: 'huge',
      sceneTransition: 'teleport',
      mobileSheet: 'giant',
      mobilePeekSceneText: 'yes',
      legendCollapsed: 'sometimes',
      mapControls: 'invisible',
      cameraFit: 'maybe',
      slidesSwipeHint: 'always',
    }
    expect(normalizeProjectPackage(raw)?.workspace).toMatchObject({
      options: {
        layout: 'panel',
        sidecarVariant: 'docked',
        storyTheme: 'paper',
        storyCover: true,
        chapterNavigation: true,
        sectionUrl: false,
        narrativeSide: 'left',
        narrativeWidth: 'medium',
        sceneTransition: 'ease',
        sceneTransitionMs: 1150,
        mobileSheet: 'half',
        mobilePeekSceneText: false,
        legendCollapsed: 'auto',
        mapControls: 'auto',
        cameraFit: 'auto',
        slidesSwipeHint: 'off',
      },
    })
  })

  it('accepts every sidecar chapter presentation and retains editorial content', () => {
    for (const presentation of ['docked', 'floating', 'slideshow']) {
      const raw = storyPackage()
      raw.workspace.options = { layout: 'sidecar', sidecarVariant: presentation }
      raw.scenes[0].presentation = presentation
      raw.scenes[0].paragraphs = ['First paragraph.', 'Second paragraph.']
      const pkg = normalizeProjectPackage(raw)!
      expect(pkg.workspace).toMatchObject({ options: { layout: 'sidecar', sidecarVariant: presentation } })
      expect(pkg.scenes[0]).toMatchObject({
        presentation,
        text: 'A story card.',
        paragraphs: ['First paragraph.', 'Second paragraph.'],
      })
    }
  })

  it('normalizes in-chapter map actions without changing scene identity or defaults', () => {
    const raw = storyPackage()
    raw.scenes[0].presentation = 'invalid'
    raw.scenes[0].paragraphs = [null, 17, '', '  ', 'Valid prose.']
    raw.scenes[0].mapActions = [
      null,
      { label: 'Missing layers' },
      { label: ' ', visibleLayerIds: ['areas'] },
      { label: 'Outline', visibleLayerIds: ['areas', 'areas', 17] },
      { label: 'Basemap', visibleLayerIds: [], camera: { center: [-125, 54], zoom: 99, pitch: 99, bearing: 45 } },
      { label: 'Invalid camera', visibleLayerIds: ['areas'], camera: { center: ['bad', 54], zoom: 5 } },
    ]
    const scene = normalizeProjectPackage(raw)!.scenes[0]
    expect(scene.label).toBe('Start')
    expect(scene.camera).toMatchObject({ center: [-125, 54], zoom: 5 })
    expect(scene.presentation).toBeUndefined()
    expect(scene.paragraphs).toEqual(['Valid prose.'])
    expect(scene.mapActions).toEqual([
      { label: 'Outline', visibleLayerIds: ['areas'], camera: undefined },
      { label: 'Basemap', visibleLayerIds: [], camera: { center: [-125, 54], zoom: 22, pitch: 85, bearing: 45 } },
      { label: 'Invalid camera', visibleLayerIds: ['areas'], camera: undefined },
    ])
    raw.scenes[0].mapActions = [{ label: 'bad' }]
    expect(normalizeProjectPackage(raw)!.scenes[0].mapActions).toBeUndefined()
  })

  it('keeps usable comparison definitions and drops incomplete comparisons', () => {
    const raw = storyPackage()
    raw.scenes[0].comparison = {
      leftLabel: 'Economic',
      rightLabel: 'Health',
      leftLayerIds: ['areas', 'areas', 19, ''],
      rightLayerIds: ['health'],
    }
    expect(normalizeProjectPackage(raw)!.scenes[0].comparison).toEqual({
      leftLabel: 'Economic',
      rightLabel: 'Health',
      leftLayerIds: ['areas'],
      rightLayerIds: ['health'],
    })
    for (const comparison of [
      null,
      'invalid',
      { leftLabel: 'Economic', rightLabel: 'Health', leftLayerIds: [], rightLayerIds: ['health'] },
      { leftLabel: 'Economic', rightLabel: ' ', leftLayerIds: ['areas'], rightLayerIds: ['health'] },
      { leftLabel: 'Economic', rightLabel: 'Health', leftLayerIds: ['areas'], rightLayerIds: [null] },
    ]) {
      raw.scenes[0].comparison = comparison
      expect(normalizeProjectPackage(raw)!.scenes[0].comparison).toBeUndefined()
    }
  })

  it('normalizes scene highlights and clamps their dim opacity', () => {
    const raw = storyPackage()
    raw.scenes[0].highlights = [
      { layerId: 'areas', property: 'name', values: ['North', 42], dimOpacity: 5, label: 'North' },
      { layerId: 'areas', property: 'name', values: [] },
      { property: 'name', values: ['North'] },
    ]
    const scene = normalizeProjectPackage(raw)?.scenes[0]
    expect(scene?.highlights).toEqual([
      { layerId: 'areas', property: 'name', values: ['North'], color: undefined, dimOpacity: 1, label: 'North' },
    ])
  })

  it('keeps only usable scene layer overrides', () => {
    const raw = storyPackage()
    raw.scenes[0].layerOverrides = {
      areas: {
        fillOpacity: 0,
        lineWidth: -4,
        category: { property: 'status', colors: { Current: '#047857', bad: 42 }, fallback: '#94a3b8' },
      },
      ignored: { fillOpacity: 'thick' },
    }
    const scene = normalizeProjectPackage(raw)?.scenes[0]
    expect(scene?.layerOverrides).toEqual({
      areas: {
        fillOpacity: 0,
        lineOpacity: undefined,
        lineWidth: 0,
        category: { property: 'status', colors: { Current: '#047857' }, fallback: '#94a3b8' },
      },
    })
  })

  it('accepts a scene legend and callout, and drops an incomplete callout', () => {
    const raw = storyPackage()
    raw.scenes[0].legend = [
      { label: 'North', color: '#2563eb' },
      { label: 'bad' },
      { label: 'Zones', color: '#16a34a', layerId: 'zones' },
      { label: 'Odd', color: '#000000', layerId: 7 },
    ]
    raw.scenes[0].callout = { label: 'Zone', value: 'South West' }
    const scene = normalizeProjectPackage(raw)?.scenes[0]
    expect(scene?.legend).toEqual([
      { label: 'North', color: '#2563eb' },
      { label: 'Zones', color: '#16a34a', layerId: 'zones' },
      { label: 'Odd', color: '#000000' },
    ])
    expect(scene?.callout).toEqual({ label: 'Zone', value: 'South West', detail: undefined })

    const withoutValue = storyPackage()
    withoutValue.scenes[0].callout = { label: 'Zone' }
    expect(normalizeProjectPackage(withoutValue)?.scenes[0].callout).toBeUndefined()
  })
})

describe('normalizeProjectPackage', () => {
  it.each(['bc-power', 'fallout', 'msp', 'climate-vulnerability', 'wait-times'])(
    'retains the built-in %s research map on import',
    (slug) => {
      const source = JSON.parse(readFileSync(`public/data/projects/${slug}.json`, 'utf8'))
      expect(projectPackageCodec.parse(source)).toMatchObject({ slug, kind: 'research-pack', researchMap: slug })
      expect(normalizeProjectPackage({ ...source, researchMap: 'other' })).toBeNull()
      expect(normalizeProjectPackage({ ...source, kind: 'map-story' })).toBeNull()
    },
  )

  it('rejects values that are not packages', () => {
    expect(normalizeProjectPackage(null)).toBeNull()
    expect(normalizeProjectPackage('nope')).toBeNull()
    expect(normalizeProjectPackage({ title: 'No slug' })).toBeNull()
  })

  it('fills defaults and keeps a valid lab recipe', () => {
    const pkg = normalizeProjectPackage({
      slug: 'x',
      title: 'X',
      created: '2026-07-05',
      angledLegendLabels: true,
      lab: { boundarySource: 'census', boundaryLevel: 'da', weights: { populationDensity: 10 } },
    })
    expect(pkg).not.toBeNull()
    expect(pkg!.kind).toBe('index-preset')
    expect(pkg!.created).toBe('2026-07-05')
    expect(pkg!.angledLegendLabels).toBe(true)
    expect(pkg!.layers).toEqual([])
    expect(pkg!.lab?.weights.populationDensity).toBe(10)
  })

  it('drops malformed lab recipes instead of the whole package', () => {
    const pkg = normalizeProjectPackage({ slug: 'x', title: 'X', lab: { weights: 'bad' } })
    expect(pkg).not.toBeNull()
    expect(pkg!.lab).toBeUndefined()
  })

  it('normalizes a reusable map-explorer workspace with composable features', () => {
    const pkg = normalizeProjectPackage({
      slug: 'research-project',
      title: 'Research project',
      workspace: {
        type: 'map-explorer',
        schema: 'map-explorer-v1',
        data: {
          adapter: 'research-records-v1',
          baseUrl: 'https://projects.example.com/map/data',
          files: {
            overview: 'summary.json',
            records: 'records.json',
            locations: 'places.json',
            timeline: 'periods.json',
          },
          categories: [{ id: 'report', label: 'Reports', color: '#f59e0b' }],
          aggregateLocationIds: ['whole_region'],
        },
        map: { center: [-124.2, 54.1], zoom: 6.2 },
        labels: { recordPlural: 'publications' },
        features: [
          {
            type: 'summary-stats',
            items: [{ metric: 'records', label: 'Publications', icon: 'book-open' }],
          },
          { type: 'timeline', title: 'Timeline' },
          { type: 'ranked-list', title: 'Places', limit: 20 },
          {
            type: 'aggregate-boundary',
            title: 'Region',
            data: '/data/boundary.geojson.gz',
            idProperty: 'boundaryCode',
            featureId: '8886',
            description: 'Regional tags only',
          },
          { type: 'map-legend', title: 'Resource types', description: 'Circle size is count.' },
        ],
      },
    })

    expect(pkg?.workspace).toEqual({
      type: 'map-explorer',
      schema: 'map-explorer-v1',
      data: {
        adapter: 'research-records-v1',
        baseUrl: 'https://projects.example.com/map/data/',
        files: {
          overview: 'summary.json',
          records: 'records.json',
          locations: 'places.json',
          timeline: 'periods.json',
        },
        categories: [{ id: 'report', label: 'Reports', color: '#f59e0b' }],
        aggregateLocationIds: ['whole_region'],
      },
      map: { center: [-124.2, 54.1], zoom: 6.2, minZoom: 4, maxZoom: 15 },
      labels: {
        recordSingular: 'record',
        recordPlural: 'publications',
        locationSingular: 'location',
        locationPlural: 'locations',
        yearPlural: 'years',
        loading: 'Loading data…',
        unavailable: 'Data unavailable',
      },
      features: [
        {
          type: 'summary-stats',
          items: [{ metric: 'records', label: 'Publications', icon: 'book-open' }],
        },
        {
          type: 'timeline',
          title: 'Timeline',
          granularity: 'decade',
          showLabel: 'Show Timeline',
          hideLabel: 'Hide Timeline',
        },
        { type: 'ranked-list', title: 'Places', limit: 20 },
        {
          type: 'aggregate-boundary',
          title: 'Region',
          data: '/data/boundary.geojson.gz',
          idProperty: 'boundaryCode',
          featureId: '8886',
          description: 'Regional tags only',
        },
        { type: 'map-legend', title: 'Resource types', description: 'Circle size is count.' },
      ],
    })
  })

  it('preserves the native IEA project with all line sources and the measured point table', () => {
    const workspace = normalizeProjectPackage(ieaProject)?.workspace
    expect(workspace).toMatchObject(ieaProject.workspace)
    if (workspace?.type !== 'map-explorer') throw new Error('missing IEA workspace')
    expect(workspace.features.find((f) => f.type === 'line-overlays')?.layers.map((layer) => layer.id)).toEqual([
      'grid',
      'terrestrial',
      'submarine',
    ])
    expect(workspace.features.find((f) => f.type === 'point-table')).toMatchObject({ groupLabel: 'Market', limit: 15 })
  })

  it('rejects unsafe hub paths, duplicate networks and malformed line sources', () => {
    const { workspace } = ieaProject
    const parse = (changes: Record<string, unknown>) =>
      normalizeProjectPackage({ ...ieaProject, workspace: { ...workspace, ...changes } })?.workspace
    for (const baseUrl of ['http://example.org/', '//example.org/', '/other/']) {
      expect(parse({ data: { ...workspace.data, baseUrl } })).toBeUndefined()
    }
    expect(parse({ data: { ...workspace.data, files: { records: '../hubs.json' } } })).toBeUndefined()
    const overlay = workspace.features.find((f) => f.type === 'line-overlays')!
    const [grid, land] = overlay.layers!
    for (const layers of [
      [land, land],
      [{ ...land, data: 'http://example.org/' }],
      [{ ...grid, tiles: 'https://example.org/tile' }],
      [{ ...grid, minimum: {} }],
      [{ ...grid, visible: 'yes' }],
    ]) {
      expect(parse({ features: [{ ...overlay, layers }] })).toBeUndefined()
    }
  })

  it('drops map-explorer workspaces with a non-HTTPS data URL', () => {
    const pkg = normalizeProjectPackage({
      slug: 'unsafe-research-project',
      title: 'Unsafe research project',
      workspace: {
        type: 'map-explorer',
        schema: 'map-explorer-v1',
        data: {
          adapter: 'research-records-v1',
          baseUrl: 'http://projects.example.com/map/data/',
          categories: [{ id: 'report', label: 'Reports', color: '#f59e0b' }],
        },
        map: { center: [-124.2, 54.1], zoom: 6.2 },
        features: [{ type: 'category-filter', title: 'Types' }],
      },
    })

    expect(pkg?.workspace).toBeUndefined()
  })
})

describe('buildProjectLabParams', () => {
  it('returns null without a lab recipe', () => {
    expect(buildProjectLabParams({ ...HEAT_PACKAGE, lab: undefined })).toBeNull()
  })

  it('produces params the lab hydrates back into the exact recipe', () => {
    const params = buildProjectLabParams(HEAT_PACKAGE)
    expect(params).not.toBeNull()
    expect(params!.get('project')).toBe('heat-shade-priority')

    const state = createInitialScoreBuilderState(params!)
    expect(state.boundarySource).toBe('census')
    expect(state.censusBoundaryLevel).toBe('da')
    expect(state.methodSettings.normalization).toBe('percentile')
    expect(state.methodSettings.aggregation).toBe('cumulativeBurden')
    expect(state.weights).toMatchObject(HEAT_PACKAGE.lab!.weights)
    expect(state.weights.parkWalk10Access).toBe(0)
    expect(state.enabledDataSources).toEqual(
      expect.arrayContaining(['heatShade', 'census', 'bcAssessment', 'deprivation']),
    )
  })

  it('opens a report walkability surface on the report-fidelity model and leaves others derived', () => {
    const reportPkg: ProjectPackage = {
      ...HEAT_PACKAGE,
      lab: { ...HEAT_PACKAGE.lab!, mapSurface: 'source', walkabilitySurface: 'report' },
    }
    const reportState = createInitialScoreBuilderState(buildProjectLabParams(reportPkg)!)
    expect(isReportFidelityTuning(reportState.walkabilitySurfaceTuning)).toBe(true)

    expect(buildProjectLabParams(HEAT_PACKAGE)!.has('wsurf')).toBe(false)
  })

  it('drops unknown metric keys instead of corrupting the weight vector', () => {
    const pkg: ProjectPackage = {
      ...HEAT_PACKAGE,
      lab: { ...HEAT_PACKAGE.lab!, weights: { populationDensity: 10, notARealMetric: 55 } },
    }
    const weights = projectLabWeights(pkg.lab!)
    expect(weights.populationDensity).toBe(10)
    expect('notARealMetric' in weights).toBe(false)
  })
})

describe('buildProjectPackageFromShareState', () => {
  it('round-trips the recipe from a share state back through the lab params', () => {
    const share = {
      version: 1,
      boundarySource: 'census',
      healthBoundaryLevel: 'chsa',
      censusBoundaryLevel: 'da',
      enabledDataSources: ['heatShade', 'census'],
      selectedNetworks: [],
      weights: { shadeGap: 28, populationDensity: 10 },
      methodSettings: {
        normalization: 'percentile',
        aggregation: 'cumulativeBurden',
        missingData: 'zero',
        sensitivity: true,
        normalizationScope: 'activeBoundaryLevel',
        visualOutput: 'interpolated',
        mapColorScale: 'relative',
        paletteOverride: null,
        healthyPlanPriority: { demographicMetric: 'cimdComposite', environmentMetric: 'canopyProxyRatio' },
        accessThreshold: { minimumAccess: 0.5, minimumHits: 4 },
        metricModuleOverrides: {},
      },
    } as unknown as ScoreBuilderShareState

    const pkg = buildProjectPackageFromShareState(share, 'My Heat Study', 'Custom description')
    expect(pkg.title).toBe('My Heat Study')
    expect(pkg.summary).toBe('Custom description')
    expect(pkg.slug).toMatch(/^my-heat-study-/)
    expect(pkg.lab?.weights).toEqual({ shadeGap: 28, populationDensity: 10 })
    expect(pkg.lab?.boundaryLevel).toBe('da')

    const state = createInitialScoreBuilderState(buildProjectLabParams(pkg)!)
    expect(state.weights.shadeGap).toBe(28)
    expect(state.weights.populationDensity).toBe(10)
    expect(state.methodSettings.aggregation).toBe('cumulativeBurden')
  })
})

describe('imported editorial story document', () => {
  it('accepts a document in place of ordinary layer sources', () => {
    const raw = storyPackage()
    raw.workspace.layers = []
    raw.workspace.document = { schema: 'arcgis-story-document-v1', data: '/data/projects/example/prague/story.json' }
    const workspace = normalizeProjectPackage(raw)?.workspace
    expect(workspace?.type).toBe('story-map')
    if (workspace?.type === 'story-map')
      expect(workspace.document?.data).toBe('/data/projects/example/prague/story.json')
  })
  it.each(['pgmaps', 'pgmaps-dark', 'source', 'unsupported'])('normalizes imported basemap %s', (basemap) => {
    const raw = storyPackage()
    raw.workspace.document = { schema: 'arcgis-story-document-v1', data: '/data/story.json', basemap }
    const workspace = normalizeProjectPackage(raw)?.workspace
    expect(workspace?.type === 'story-map' && workspace.document?.basemap).toBe(
      basemap === 'pgmaps' || basemap === 'pgmaps-dark' ? basemap : 'source',
    )
  })
  it.each([
    { schema: 'arbitrary-html', data: '/data/story.json' },
    { schema: 'arcgis-story-document-v1', data: 'javascript:alert(1)' },
    { schema: 'arcgis-story-document-v1', data: 'http://example.org/story.json' },
  ])('rejects an unsupported or unsafe document: %j', (document) => {
    const raw = storyPackage()
    raw.workspace.document = document
    expect(normalizeProjectPackage(raw)?.workspace).toBeUndefined()
  })
})

describe('Flight paths project', () => {
  const airports = [
    { code: 'LHR', city: 'London', location: [51.47, -0.45] },
    { code: 'HND', city: 'Tokyo', location: [35.55, 139.78] },
  ]
  const parse = (rows: unknown[]) =>
    normalizeProjectPackage({
      slug: 'flight-paths',
      title: 'Flight paths',
      kind: 'map-story',
      globeMap: { airports: rows },
    })
  it('preserves latitude-first coordinates through project imports', () => {
    expect(parse(airports)?.globeMap?.airports).toEqual(airports)
  })
  it('rejects missing destinations, duplicate anchors and invalid locations', () => {
    expect(parse(airports.slice(0, 1))).toBeNull()
    expect(parse([...airports, airports[0]])).toBeNull()
    expect(parse([airports[0], { ...airports[1], code: 'bad id' }])).toBeNull()
    expect(parse([airports[0], { ...airports[1], location: [139, 35] }])).toBeNull()
  })
})

describe('linked map workspaces', () => {
  const workspace = {
    type: 'linked-maps',
    schema: 'linked-maps-v1',
    data: '/data/linked-maps/prince-george.json.gz',
    initial: ['income', 'age'],
  }
  const parse = (options: Partial<typeof workspace>) =>
    normalizeProjectPackage({
      ...HEAT_PACKAGE,
      kind: 'research-pack',
      lab: undefined,
      workspace: { ...workspace, ...options },
    })?.workspace

  it('preserves the project-defined dataset order and allows 1 to 16 maps', () => {
    expect(parse({})).toEqual(workspace)
    for (const n of [1, 16]) {
      const initial = Array.from({ length: n }, (_, i) => 'data-' + i)
      expect(parse({ initial })).toMatchObject({ initial })
    }
  })
  it('rejects invalid sources, malformed IDs and unsupported map counts', () => {
    for (const options of [
      { data: 'https://example.com/example.json' },
      { data: '/data/linked-maps/../example.json' },
      { schema: 'linked-maps-v2' },
      { initial: [] },
      { initial: ['a', 'a'] },
      { initial: ['a,b'] },
      { initial: Array.from({ length: 17 }, (_, i) => String(i)) },
    ])
      expect(parse(options)).toBeUndefined()
  })
})

describe('multilingual story packages', () => {
  it('keeps the author text, preserves IDs on export and resolves legacy links before translation', () => {
    const story = storyPackage()
    story.scenes[0].id = 'start'
    story.scenes[0].interaction = { type: 'choices', title: 'Go', items: [{ label: 'Timber', sceneLabel: 'Volume' }] }
    story.scenes.push({ ...story.scenes[0], id: 'timber', label: 'Volume', interaction: undefined })
    story.defaultLocale = 'en'
    story.translations = { fr: { 'scenes/timber/label': 'Bois', 'workspace/layers/areas/labelProperty': 'nom' } }
    const original = projectPackageCodec.parse(story)
    const french = localizeStory(original, 'fr-CA')
    expect(french.scenes[1].label).toBe('Bois')
    expect(french.scenes[0].interaction?.items[0].sceneId).toBe('timber')
    expect(original.scenes[1].label).toBe('Volume')
    expect(
      projectPackageCodec.parse(JSON.parse(JSON.stringify(projectPackageCodec.prepareExport?.(original)))),
    ).toEqual(original)
  })
  it('fails the whole import with a property path instead of dropping a chapter', () => {
    const raw = storyPackage()
    raw.scenes.push({ ...raw.scenes[0], text: { fr: 'Chapitre' } })
    expect(() => projectPackageCodec.parse(raw)).toThrow('scenes[1].text')
    expect(normalizeProjectPackage(raw)).toBeNull()
    expect(() => projectPackageCodec.parse({ ...raw, title: { en: 'Title' } })).toThrow('title')
    expect(() =>
      projectPackageCodec.parse({
        ...storyPackage(),
        defaultLocale: 'en',
        translations: { fr: { 'workspace/layers/areas/data': 'url' } },
      }),
    ).toThrow('translations.fr.workspace/layers/areas/data')
  })
  it('preserves every shipped chapter and interaction target', () => {
    const directory = 'public/data/projects/'
    for (const file of readdirSync(directory, { recursive: true, encoding: 'utf8' }).filter((name) =>
      name.endsWith('.json'),
    )) {
      const raw = JSON.parse(readFileSync(directory + file, 'utf8'))
      if (raw.workspace?.type !== 'story-map') continue
      const pkg = projectPackageCodec.parse(raw)
      expect(pkg.scenes, file).toHaveLength(raw.scenes.length)
      pkg.scenes.forEach((scene, index) => {
        expect(scene.interaction?.items.length, file).toBe(raw.scenes[index].interaction?.items.length)
        for (const target of scene.interaction?.items ?? [])
          expect(pkg.scenes.some((chapter) => chapter.id === target.sceneId)).toBe(true)
      })
    }
  })
})
