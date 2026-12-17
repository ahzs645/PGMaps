import { openWorkbench } from './road-workbench'
import fs from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { createDemoProject } from '../../src/pages/dev-forestry-roads/terrain'
import { chooseExport } from './road-files'

test.use({ serviceWorkers: 'block', actionTimeout: 15_000, viewport: { width: 1512, height: 982 } })
test.setTimeout(120_000)
const streamGeometry = createDemoProject().context.find((f) => f.kind === 'stream')!.geometry
const onStream = streamGeometry.coordinates[1] as number[]
/** PSCIS assessments, served by DataBC's WFS view (`loadPscis`). */
const pscisFixture = [
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: onStream },
    properties: {
      OBJECTID: 9,
      STREAM_CROSSING_ID: 19,
      ASSESSMENT_DATE: '2010-09-24Z',
      LOCATION_CONFIDENCE_IND: 'Y',
      DOWNSTREAM_CHANNEL_WIDTH: 0.8,
      FISH_OBSERVED_IND: 'N',
    },
  },
]
const fixtures = {
  '0': [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: onStream },
      properties: {
        OBJECTID: 10,
        STREAM_SAMPLE_SITE_ID: 20,
        SURVEY_DATE: 1032739200000,
        CHANNEL_WIDTH: 2.2,
        GRADIENT: 3.5,
        VISIBLE_CHANNEL_IND: 'Yes',
        INTERMITTENT_IND: 'No',
      },
    },
  ],
  '56': [
    {
      type: 'Feature',
      geometry: streamGeometry,
      properties: {
        OBJECTID: 42,
        GNIS_NAME: 'Fixture FWA reach',
        EDGE_TYPE: 1000,
        STREAM_ORDER: 2,
        BLUE_LINE_KEY: 100,
        DOWNSTREAM_ROUTE_MEASURE: 1000,
        WATERSHED_GROUP_CODE: 'TEST',
      },
    },
  ],
  '20': [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-122.7117, 53.892] },
      properties: {
        OBJECTID: 7,
        FISH_OBSERVATION_POINT_ID: 17,
        SPECIES_NAME: 'Rainbow trout',
        OBSERVATION_DATE: 1304985600000,
      },
    },
  ],
  '35': [
    {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-122.715, 53.89],
            [-122.706, 53.89],
            [-122.706, 53.896],
            [-122.715, 53.896],
            [-122.715, 53.89],
          ],
        ],
      },
      properties: {
        OBJECTID: 8,
        WLS_CW_SYSID: 18,
        CW_NAME: 'Fixture community watershed',
        CW_CODE: 'TEST',
        CW_LEGISLATION: 'FRPA',
      },
    },
  ],
}

async function open(page: Page, failFish = false, streamEdgeType?: number) {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.route('https://delivery.maps.gov.bc.ca/arcgis/rest/services/**', (route) => {
    const url = new URL(route.request().url())
    const id = url.pathname.match(/MapServer\/(\d+)\/query$/)?.[1] as keyof typeof fixtures | undefined
    if (!id || !fixtures[id]) return route.continue()
    if (failFish && id === '20') return route.fulfill({ status: 503, body: 'source unavailable' })
    const records =
      id === '56' && streamEdgeType !== undefined
        ? fixtures[id].map((f) => ({ ...f, properties: { ...f.properties, EDGE_TYPE: streamEdgeType } }))
        : fixtures[id]
    return route.fulfill({
      json: url.searchParams.has('returnIdsOnly')
        ? { objectIdFieldName: 'OBJECTID', objectIds: records.map((f) => f.properties.OBJECTID) }
        : { type: 'FeatureCollection', features: records },
    })
  })
  await page.route('https://openmaps.gov.bc.ca/geo/pub/wfs**', (route) => {
    const body = new URLSearchParams(route.request().postData() ?? '')
    if (!body.get('typeNames')?.endsWith('PSCIS_ASSESSMENT_SVW')) return route.fallback()
    return route.fulfill({
      json: { type: 'FeatureCollection', features: body.get('startIndex') === '0' ? pscisFixture : [] },
    })
  })
  await openWorkbench(page, '/dev/forestry/road-design?example=training')
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
  if (page.viewportSize()!.width < 768)
    await page.getByRole('button', { name: 'Show road controls', exact: true }).click()
  await page.getByRole('tab', { name: 'Terrain', exact: true }).click()
}

async function mapEvidenceCounts(page: Page) {
  return page.evaluate(() => {
    const element = document.querySelector('[data-testid="road-plan-view"] .maplibregl-map')
    const key = element && Object.keys(element).find((name) => name.startsWith('__reactFiber$'))
    if (!element || !key) return null
    type Map = import('maplibre-gl').Map
    type Hook = { memoizedState?: { current?: Map } | Map; next?: Hook }
    type Fiber = { memoizedState?: Hook; return?: Fiber }
    let fiber = (element as unknown as Record<string, Fiber>)[key]
    for (let n = 0; fiber && n < 200; n++, fiber = fiber.return!) {
      for (let hook = fiber.memoizedState, k = 0; hook && k < 40; hook = hook.next, k++) {
        const value = hook.memoizedState
        const map =
          value && typeof value === 'object' && 'current' in value ? value.current : (value as Map | undefined)
        if (typeof map?.getSource !== 'function') continue
        const count = (id: string) => {
          const source = map.getSource(id)
          return source?.type === 'geojson'
            ? (source.serialize().data as GeoJSON.FeatureCollection).features.length
            : null
        }
        return {
          fish: count('circle-shared-road-provincial-fish'),
          watersheds: count('fill-shared-road-provincial-watersheds'),
          widths: count('circle-shared-road-provincial-widths'),
        }
      }
    }
    return null
  })
}

test('provincial sources render, retain separate assessment evidence, and travel in saved files and reports', async ({
  page,
}) => {
  await open(page)
  await page.getByRole('button', { name: 'Load BC streams & evidence', exact: true }).click()
  const row = page.locator('[data-stream-row="bc-fwa-42-0"]')
  await expect(row).toContainText('No class · unassessed')
  await expect.poll(() => mapEvidenceCounts(page)).toEqual({ fish: 1, watersheds: 1, widths: 2 })
  await row.click()
  await expect(page.getByTestId('stream-source-evidence')).toContainText('FWA source record 42')
  await expect(page.getByRole('combobox', { name: 'Fish stream', exact: true })).toHaveAttribute(
    'data-value',
    'unresolved',
  )
  // Crew-measured widths are listed with the class each gives; none is written until Use.
  const widths = page.getByTestId('road-stream-field-widths')
  await expect(widths).toContainText('PSCIS culvert assessment 2010-09-24 · 0.8 m downstream of the culvert')
  await expect(widths).toContainText('S4 if fish-bearing or in a community watershed, otherwise S6')
  await expect(widths).toContainText('S3 if fish-bearing or in a community watershed, otherwise S6')
  await expect(page.getByRole('spinbutton', { name: 'Channel width (m)' })).toHaveValue('')
  await widths.getByRole('button', { name: 'Use 2.2 m as channel width', exact: true }).click()
  await expect(page.getByRole('spinbutton', { name: 'Channel width (m)' })).toHaveValue('2.2')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save project JSON', exact: true }).click()
  const file = await (await pending).path()
  const project = JSON.parse(fs.readFileSync(file!, 'utf8'))
  expect(project.provincialStreamData.sourceCounts).toEqual({ streams: 1, fish: 1, watersheds: 1, pscis: 1, fdis: 1 })
  expect(project.provincialStreamData.fieldWidths).toHaveLength(2)
  expect(project.context.find((f: { id: string }) => f.id === 'bc-fwa-42-0').streamSource.sourceId).toBe('42')
  const reportDownload = page.waitForEvent('download')
  await (await chooseExport(page, 'Report HTML')).click()
  const report = fs.readFileSync((await (await reportDownload).path())!, 'utf8')
  expect(report).toContain('Fixture FWA reach')
  expect(report).toContain('Fixture community watershed')
  expect(report).toContain('does not support fish absence')
})

/** A bcfishpass segment on the fixture stream (properties as `bcfishpass.streams_vw` serves them). */
const bcfishpassSegment = {
  type: 'Feature',
  geometry: streamGeometry,
  properties: {
    linear_feature_id: 1,
    blue_line_key: 100,
    downstream_route_measure: 1000,
    watershed_group_code: 'TEST',
    gradient: 0.031,
    channel_width: 2.4,
    access_salmon: 1,
    access_ch: 1,
    access_co: 2,
    access_sk: 0,
    access_cm: -9,
    access_pk: -9,
    access_st: 1,
    access_bt: 1,
    access_wct: -9,
    barriers_anthropogenic_dnstr: '11;12',
    dam_dnstr_ind: false,
    dam_hydro_dnstr_ind: false,
    remediated_dnstr_ind: false,
    obsrvtn_species_codes_upstr: 'CO;RB',
    species_codes_dnstr: 'CH;CO;RB',
  },
}

async function routeFishAccess(page: Page, live: boolean) {
  await page.route('https://features.hillcrestgeo.ca/bcfishpass/**', (route) =>
    live ? route.fulfill({ json: { features: [bcfishpassSegment] } }) : route.fulfill({ status: 503, body: 'down' }),
  )
  await page.route('https://features.hillcrestgeo.ca/fwa/**', (route) =>
    route.fulfill({
      json: {
        features: [
          {
            type: 'Feature',
            geometry: streamGeometry,
            properties: {
              linear_feature_id: 1,
              blue_line_key: 100,
              stream_order: 2,
              gradient: 0.031,
              upstream_area_ha: 900,
              map_upstream: 650,
              channel_width: 2.4,
              channel_width_source: 'MODELLED',
            },
          },
        ],
      },
    }),
  )
  // The provincial copy: salmon accessible, steelhead behind a natural barrier, from the line's start.
  await page.route('**/data/fish-access/v1/groups/TEST.json', (route) =>
    route.fulfill({ json: { '100': [0, 2 | (1 << 2) | 16] } }),
  )
}

test('bcfishpass fish access and its modelled width are read on request and written only by Use', async ({ page }) => {
  await routeFishAccess(page, true)
  await open(page)
  await page.getByRole('button', { name: 'Load BC streams & evidence', exact: true }).click()
  await page.locator('[data-stream-row="bc-fwa-42-0"]').click()
  const panel = page.getByTestId('road-stream-fish-access')
  await expect(panel).toContainText('Fish access (bcfishpass)')
  await panel.getByRole('button', { name: 'Read fish access', exact: true }).click()
  await expect(panel.locator('[data-fish-group="co"]')).toHaveAttribute('data-fish-access', 'observed')
  await expect(panel.locator('[data-fish-group="sk"]')).toHaveAttribute('data-fish-access', 'barrier-downstream')
  await expect(panel).toContainText('Downstream: 2 human-made barriers (crossings or dams).')
  await expect(panel).toContainText('Observed upstream: CO, RB; downstream: CH, CO, RB.')
  await expect(panel).toContainText('Open Database License')
  await expect(page.getByRole('combobox', { name: 'Fish stream', exact: true })).toHaveAttribute(
    'data-value',
    'unresolved',
  )
  await expect(page.getByRole('spinbutton', { name: 'Channel width (m)' })).toHaveValue('')
  await panel.screenshot({ path: test.info().outputPath('fish-access-panel.png') })
  await panel.getByRole('button', { name: 'Use 2.4 m as an estimated channel width', exact: true }).click()
  await expect(page.getByRole('spinbutton', { name: 'Channel width (m)' })).toHaveValue('2.4')
})

test('the provincial copy answers for salmon and steelhead when bcfishpass does not', async ({ page }) => {
  await routeFishAccess(page, false)
  await open(page)
  await page.getByRole('button', { name: 'Load BC streams & evidence', exact: true }).click()
  await page.locator('[data-stream-row="bc-fwa-42-0"]').click()
  const panel = page.getByTestId('road-stream-fish-access')
  await panel.getByRole('button', { name: 'Read fish access', exact: true }).click()
  await expect(panel).toContainText('bcfishpass answered 503. Showing the provincial model')
  await expect(panel.locator('[data-fish-access-source="provincial-model"]')).toBeVisible()
  await expect(panel.locator('[data-fish-group="salmon"]')).toHaveAttribute('data-fish-access', 'accessible')
  await expect(panel.locator('[data-fish-group="st"]')).toHaveAttribute('data-fish-access', 'barrier-downstream')
  await expect(panel).toContainText('Downstream: a human-made barrier (a crossing or a dam).')
  await expect(panel).toContainText('Open Government Licence')
  await panel.screenshot({ path: test.info().outputPath('fish-access-fallback.png') })
})

/** The crossing read's services: the FWA functions, the road atlas, MOT structures and PSCIS (registered after `open`). */
async function routeCrossingContext(page: Page) {
  const asked: string[] = []
  await page.route('https://features.hillcrestgeo.ca/fwa/functions/**', (route) => {
    const url = route.request().url()
    asked.push(url)
    if (url.includes('fwa_watershedatmeasure'))
      return route.fulfill({
        json: {
          features: [
            {
              type: 'Feature',
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [-122.72, 53.88],
                    [-122.7, 53.88],
                    [-122.7, 53.9],
                    [-122.72, 53.88],
                  ],
                ],
              },
              properties: { area_ha: 412.6, refine_method: 'DEM' },
            },
          ],
        },
      })
    if (url.includes('fwa_slopealonginterval'))
      return route.fulfill({
        json: [
          { downstream_measure: 1000, upstream_measure: 1100, downstream_z: 600, upstream_z: 604, gradient: 0.04 },
          { downstream_measure: 1100, upstream_measure: 1200, downstream_z: 604, upstream_z: 626, gradient: 0.22 },
        ],
      })
    return route.fulfill({ status: 404, body: 'unexpected' })
  })
  await page.route(
    'https://features.hillcrestgeo.ca/bcfishpass/collections/whse_basemapping.transport_line/**',
    (route) => {
      asked.push(route.request().url())
      return route.fulfill({ json: { features: [] } })
    },
  )
  await page.route('https://openmaps.gov.bc.ca/geo/pub/wfs**', (route) => {
    const body = new URLSearchParams(route.request().postData() ?? '')
    const layer = body.get('typeNames') ?? ''
    if (layer.endsWith('GBA_RAILWAY_STRUCTURE_LINES_SP')) {
      asked.push('rail')
      return route.fulfill({ json: { type: 'FeatureCollection', features: [] } })
    }
    if (layer.endsWith('MOT_ROAD_STRUCTURE_SP')) {
      asked.push('mot')
      return route.fulfill({ status: 503, body: 'down' })
    }
    // The stream loader's PSCIS read (`open`) asks for widths; the crossing read for crossing types.
    if (!layer.endsWith('PSCIS_ASSESSMENT_SVW') || !body.get('propertyName')?.includes('CURRENT_CROSSING_TYPE_CODE'))
      return route.fallback()
    asked.push('pscis')
    // The box's middle: the crossing the read was asked at.
    const [w, s, e, n] = body
      .get('CQL_FILTER')!
      .match(/BBOX\(GEOMETRY,([^']+),'/)![1]
      .split(',')
      .map(Number)
    return route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [(w + e) / 2, (s + n) / 2] },
            properties: {
              OBJECTID: 1,
              STREAM_CROSSING_ID: 19,
              CURRENT_CROSSING_TYPE_CODE: 'OBS',
              CURRENT_CROSSING_SUBTYPE_CODE: 'BRIDGE',
            },
          },
        ],
      },
    })
  })
  // The crossings snapshot's group file: one crossing on the stream, far from the road.
  await page.route('**/data/fish-passage-crossings/v1/groups/TEST.json', (route) => {
    asked.push('crossings')
    return route.fulfill({
      json: {
        fields: [
          'id',
          'lon',
          'lat',
          'crossing_source',
          'crossing_feature_type',
          'crossing_type_code',
          'crossing_subtype_code',
          'modelled_crossing_type_source',
          'barrier_status',
          'pscis_status',
          'blue_line_key',
          'downstream_route_measure',
          'stream_order',
          'gradient',
          'channel_width',
        ],
        codes: { crossing_source: ['MODELLED CROSSINGS'], crossing_type_code: ['CBS'], barrier_status: ['POTENTIAL'] },
        rows: [['1000000001', -122.5, 53.5, 0, null, 0, null, null, 0, null, 100, 5000, 2, 0.03, null]],
      },
    })
  })
  return asked
}

test('the FWA watershed, gradient and likely structure are read at a crossing on request', async ({ page }) => {
  await open(page)
  const asked = await routeCrossingContext(page)
  await page.getByRole('button', { name: 'Load BC streams & evidence', exact: true }).click()
  await page.locator('[data-stream-row="bc-fwa-42-0"]').click()
  const panel = page.getByTestId('road-stream-crossing-context')
  await expect(panel).toContainText('At the crossing (FWA)')
  expect(asked).toEqual([])
  await panel.getByRole('button', { name: 'Read at the crossing', exact: true }).click()
  await expect(panel.getByTestId('road-stream-fwa-watershed')).toContainText('Watershed above: 413 ha')
  await expect(panel.getByTestId('road-stream-fwa-gradient')).toContainText('first 100 m 4.0 %')
  await expect(panel).toContainText('A reach of 20 % or more upstream')
  await expect(panel.getByTestId('road-stream-likely-structure')).toHaveAttribute('data-structure', 'bridge')
  await expect(panel).toContainText('PSCIS crossing 19 0 m away, assessed as open-bottom (bridge).')
  await expect(panel).toContainText('Ministry of Transportation structures: DataBC answered 503')
  await expect(panel.getByTestId('road-stream-recorded-crossing')).toHaveText(
    'bcfishpass records no crossing on this stream within 50 m.',
  )
  await expect(panel).toContainText('Open Database License')
  // The stream's own blue line and measure place the read: no index call, and every Hillcrest read is tagged.
  expect(asked.some((u) => u.includes('fwa_indexpoint'))).toBe(false)
  for (const u of asked.filter((x) => x.includes('hillcrestgeo'))) expect(u).toContain('client=pgmaps')
  await expect(page.getByRole('combobox', { name: 'Fish stream', exact: true })).toHaveAttribute(
    'data-value',
    'unresolved',
  )
  await panel.screenshot({ path: test.info().outputPath('crossing-context-panel.png') })
})

test('a stream mapped through a pond under 1 ha is not called a likely bridge', async ({ page }) => {
  // A construction line through a lake (edge type 1400), as at the training road's pond near Prince George.
  await open(page, false, 1400)
  await routeCrossingContext(page)
  const asked: string[] = []
  await page.route('https://openmaps.gov.bc.ca/geo/pub/wfs**', (route) => {
    const body = new URLSearchParams(route.request().postData() ?? '')
    const layer = body.get('typeNames') ?? ''
    const answer = (features: object[]) => route.fulfill({ json: { type: 'FeatureCollection', features } })
    if (layer.endsWith('FWA_STREAM_NETWORKS_SP')) {
      asked.push(body.get('CQL_FILTER')!)
      return answer([{ type: 'Feature', geometry: null, properties: { WATERBODY_KEY: 329549259 } }])
    }
    if (layer.endsWith('FWA_LAKES_POLY'))
      return answer([{ type: 'Feature', geometry: null, properties: { AREA_HA: 0.127610368551461 } }])
    if (/FWA_(WETLANDS|MANMADE_WATERBODIES|RIVERS)_POLY$/.test(layer)) return answer([])
    // No open-bottom PSCIS record here: only the pond could make it a bridge.
    if (layer.endsWith('PSCIS_ASSESSMENT_SVW') && body.get('propertyName')?.includes('CURRENT_CROSSING_TYPE_CODE'))
      return answer([])
    return route.fallback()
  })
  await page.getByRole('button', { name: 'Load BC streams & evidence', exact: true }).click()
  await page.locator('[data-stream-row="bc-fwa-42-0"]').click()
  const panel = page.getByTestId('road-stream-crossing-context')
  await panel.getByRole('button', { name: 'Read at the crossing', exact: true }).click()
  await expect(panel.getByTestId('road-stream-likely-structure')).toHaveAttribute('data-structure', 'culvert')
  await expect(panel.getByTestId('road-stream-structure-note')).toHaveText(
    'The FWA line runs through a 0.13 ha lake (edge type 1400), under 1 ha: the rule for lines through rivers and lakes is left out for a pond.',
  )
  expect(asked).toHaveLength(1)
  expect(asked[0]).toMatch(
    /^BLUE_LINE_KEY=100 AND DOWNSTREAM_ROUTE_MEASURE<=[\d.]+ AND DOWNSTREAM_ROUTE_MEASURE\+LENGTH_METRE>=[\d.]+$/,
  )
})

test('a failed companion source leaves the existing project untouched', async ({ page }) => {
  await open(page, true)
  await page.getByRole('button', { name: 'Load BC streams & evidence', exact: true }).click()
  await expect(page.getByTestId('provincial-stream-context')).toContainText('failed (503)')
  await expect(page.locator('[data-stream-row="bc-fwa-42-0"]')).toHaveCount(0)
  await expect(page.locator('[data-stream-row="demo-stream"]')).toBeVisible()
})

test('the provincial loading controls remain usable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await page.getByRole('button', { name: 'Load BC streams & evidence', exact: true }).click()
  await expect(page.locator('[data-stream-row="bc-fwa-42-0"]')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
