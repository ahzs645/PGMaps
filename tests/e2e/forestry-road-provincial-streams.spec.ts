import { choose } from './styled-select'
import { openWorkbench } from './road-workbench'
import fs from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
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

async function open(
  page: Page,
  {
    failFish = false,
    streamEdgeType,
    ribbon = false,
  }: {
    failFish?: boolean
    streamEdgeType?: number
    ribbon?: boolean
  } = {},
) {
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
  if (ribbon) {
    await page.goto('/dev/forestry/road-design?interface=ribbon&example=training')
    await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
    const commands = page.getByRole('region', { name: 'Command ribbon' })
    await commands.getByRole('tab', { name: 'Terrain', exact: true }).click()
    await commands.getByRole('button', { name: 'All settings' }).click()
    return
  }
  await openWorkbench(page, '/dev/forestry/road-design?example=training')
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
  // Narrower screens show the plan first: the controls open from the header, on a phone from its More.
  const terrain = page.getByRole('tab', { name: 'Terrain', exact: true })
  const show = page.getByRole('button', { name: 'Show road controls', exact: true })
  const more = page.getByRole('button', { name: 'More workspace commands', exact: true })
  await expect
    .poll(async () => {
      if (await terrain.isVisible()) return true
      if (await show.isVisible()) await show.click()
      else if (await more.isVisible()) await more.click()
      return terrain.isVisible()
    })
    .toBe(true)
  await terrain.click()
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
  const source = page.getByTestId('stream-source-evidence')
  const sourceToggle = source.getByRole('button', { name: /^FWA source/ })
  await expect(sourceToggle).toHaveAttribute('aria-expanded', 'false')
  await expect(source.getByRole('link')).toBeHidden()
  await sourceToggle.press('Enter')
  await expect(source.getByRole('link')).toBeVisible()
  await expect(source).toContainText('FWA source record 42')
  await sourceToggle.press('Space')
  await expect(page.getByRole('combobox', { name: 'Fish stream', exact: true })).toHaveAttribute(
    'data-value',
    'unresolved',
  )
  // Crew-measured widths are listed with the class each gives; none is written until Use.
  const widths = page.getByTestId('road-stream-field-widths')
  await expect(widths.getByText(/Widths suggest S3 or S4/)).toBeVisible()
  await expect(widths.getByRole('button', { name: /^Nearby widths/ })).toContainText('0.8–2.2 m')
  await widths.getByRole('button', { name: /^Nearby widths/ }).click()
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
  const downloadReport = await chooseExport(page, 'Report HTML')
  const [reportDownload] = await Promise.all([page.waitForEvent('download'), downloadReport.click()])
  const report = fs.readFileSync((await reportDownload.path())!, 'utf8')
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
  await expect(panel).toContainText('bcfishpass')
  await panel.getByRole('button', { name: 'Read fish access', exact: true }).click()
  await expect(panel.locator('[data-fish-group="co"]')).toHaveAttribute('data-fish-access', 'observed')
  await expect(panel.locator('[data-fish-group="sk"]')).toHaveAttribute('data-fish-access', 'barrier-downstream')
  await expect(panel).toContainText('Downstream: 2 human-made barriers (crossings or dams).')
  const details = panel.getByRole('button', { name: /^Fish details/ })
  await expect(details).toContainText('BCFISHPASS (ODbL)')
  await expect(panel.getByText(/Open Database License/)).toBeHidden()
  await details.click()
  await expect(panel.getByText(/Upstream observations · CO, RB. Downstream species · CH, CO, RB./)).toBeVisible()
  await expect(panel.getByText(/Open Database License/)).toBeVisible()
  await details.click()
  await expect(page.getByRole('combobox', { name: 'Fish stream', exact: true })).toHaveAttribute(
    'data-value',
    'unresolved',
  )
  await expect(page.getByRole('spinbutton', { name: 'Channel width (m)' })).toHaveValue('')
  await panel.screenshot({ path: test.info().outputPath('fish-access-panel.png') })
  await panel.getByRole('button', { name: 'Use estimate of 2.4 m as channel width', exact: true }).click()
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
  await panel.getByRole('button', { name: /^Fish details/ }).click()
  await expect(panel.getByText(/Open Government Licence/)).toBeVisible()
  // A provincial reading can still sit next to a bcfishpass width.
  await expect(panel.getByText(/Open Database License/)).toBeVisible()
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
  const tip = panel.getByRole('button', { name: 'About the crossing read' })
  await tip.hover()
  await expect(page.getByRole('tooltip')).toContainText('Freshwater Atlas')
  await page.mouse.move(0, 0)
  await expect(page.getByRole('tooltip')).toBeHidden()
  await tip.focus()
  await expect(page.getByRole('tooltip')).toContainText('Freshwater Atlas')
  await tip.press('Escape')
  await expect(page.getByRole('tooltip')).toBeHidden()
  expect(asked).toEqual([])
  await panel.getByRole('button', { name: 'Read at the crossing', exact: true }).click()
  await expect(panel.getByTestId('road-stream-fwa-watershed')).toContainText('413 ha')
  const gradients = panel.getByTestId('road-stream-fwa-gradient')
  await expect(gradients.locator('dt')).toHaveText(['First 100 m', 'Full 200 m', 'Steepest 100 m'])
  await expect(gradients.locator('dd')).toHaveText(['4.0 %', '13.0 %', '22.0 %'])
  await expect(gradients.getByText(/20 % or more/)).toBeVisible()
  await expect(panel.getByTestId('road-stream-likely-structure')).toHaveAttribute('data-structure', 'bridge')
  await expect(panel).toContainText('PSCIS crossing 19 · 0 m away, assessed as open-bottom (bridge).')
  await expect(panel.getByText(/Bridge records incomplete/)).toBeVisible()
  const details = panel.getByRole('button', { name: /^Crossing details/ })
  await expect(details).toContainText('BCFISHPASS (ODbL)')
  const outline = panel.getByRole('link', { name: /Watershed outline/ })
  await expect(outline).toBeHidden()
  await details.click()
  await expect(outline).toHaveAttribute('href', /fwa_watershedatmeasure/)
  await expect(panel.getByText(/Ministry of Transportation structures: DataBC answered 503/)).toBeVisible()
  await expect(panel.getByTestId('road-stream-recorded-crossing')).toHaveText(
    'No bcfishpass crossing within 50 m on this stream.',
  )
  await expect(panel.getByText(/Open Database License/)).toBeVisible()
  await details.click()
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
  await open(page, { streamEdgeType: 1400 })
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
  await expect(panel.getByTestId('road-stream-structure-note')).toBeVisible()
  await expect(panel.getByTestId('road-stream-structure-note')).toHaveText(
    'This 0.13 ha lake counts as a pond (under 1 ha), so it doesn’t trigger the bridge rule.',
  )
  const terrain = page.getByTestId('road-stream-natural-channel')
  const sections = terrain.getByRole('button', { name: /^Terrain sections/ })
  await expect(sections).toContainText('No width found')
  await expect(terrain.getByTestId('road-stream-channel-reading').first()).toBeHidden()
  await sections.click()
  await expect(terrain.getByTestId('road-stream-channel-reading').first()).toContainText('Not read')
  expect(asked).toHaveLength(1)
  expect(asked[0]).toMatch(
    /^BLUE_LINE_KEY=100 AND DOWNSTREAM_ROUTE_MEASURE<=[\d.]+ AND DOWNSTREAM_ROUTE_MEASURE\+LENGTH_METRE>=[\d.]+$/,
  )
})

test('a failed companion source keeps validated streams and marks missing evidence', async ({ page }) => {
  await open(page, { failFish: true })
  await page.getByRole('button', { name: 'Load BC streams & evidence', exact: true }).click()
  await expect(page.getByTestId('provincial-stream-context')).toContainText('failed (503)')
  await expect(page.locator('[data-stream-row="bc-fwa-42-0"]')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retry missing sources' })).toBeVisible()
  await expect(page.locator('[data-stream-row="demo-stream"]')).toBeVisible()
})

test('the map and crossing stay usable during a slow source and only the failed source retries', async ({ page }) => {
  await open(page)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let fail = true,
    inventories = 0
  await page.route('**/MapServer/56/query**', async (route) => {
    inventories++
    await route.fallback()
  })
  await page.route('**/MapServer/20/query**', async (route) => {
    if (!fail) return route.fallback()
    await gate
    return route.fulfill({ status: 503, body: 'source unavailable' })
  })
  const panel = page.getByTestId('provincial-stream-context')
  await panel.getByRole('button', { name: 'Load BC streams & evidence' }).click()
  const row = page.locator('[data-stream-row="bc-fwa-42-0"]')
  await expect(row).toBeVisible()
  await expect(panel).toContainText(/Pending .*Fish observations/)
  await row.click()
  await expect(page.getByTestId('road-stream-details')).toBeVisible()
  await expect(panel).toContainText('Fish observations')
  release()
  await expect(panel).toContainText('failed (503)')
  const before = inventories
  expect(before).toBeGreaterThan(0)
  fail = false
  await panel.getByRole('button', { name: 'Retry missing sources' }).click()
  await expect.poll(() => mapEvidenceCounts(page)).toEqual({ fish: 1, watersheds: 1, widths: 2 })
  expect(inventories).toBe(before)
  await expect(panel).toBeHidden()
  await expect(page.getByTestId('road-stream-details')).toBeVisible()
})

test('Compare roads checks just the chosen site before estimating a small stream', async ({ page }) => {
  await open(page, { ribbon: true })
  const asked = await routeCrossingContext(page)
  await page.getByRole('button', { name: 'Load BC streams & evidence' }).click()
  await expect(page.locator('[data-stream-row="bc-fwa-42-0"]')).toBeVisible()
  const commands = page.getByRole('region', { name: 'Command ribbon' })
  const compare = async () => {
    await commands.getByRole('tab', { name: 'Review', exact: true }).click()
    await commands.getByRole('button', { name: 'Compare roads', exact: true }).click()
  }
  await compare()
  const table = page.getByTestId('road-compare')
  const first = table.getByRole('button', { name: /^Check structure on Hillside/ })
  const other = table.getByRole('button', { name: /^Check structure on Contour/ })
  await expect(first).toBeVisible()
  await expect(other).toBeVisible()
  expect(asked).toEqual([])
  await first.click()
  await expect(page.getByTestId('road-stream-likely-structure')).toHaveAttribute('data-structure', 'bridge')
  await compare()
  await expect(table.locator('td[data-metric="crossings"]').first()).toContainText('bridge (partial)')
  await expect(other).toBeVisible()
  await expect(first).toHaveCount(0)
})

test('the tablet ribbon keeps the watershed bound and a failed pond check visible', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1024 })
  await open(page, { streamEdgeType: 1400, ribbon: true })
  const settings = page.getByRole('complementary', { name: 'Terrain settings' })
  await expect(settings).toBeVisible()
  await expect(settings.getByRole('button', { name: 'Load BC streams & evidence' })).toBeVisible()
  await routeCrossingContext(page)
  await page.route('https://openmaps.gov.bc.ca/geo/pub/wfs**', (route) => {
    const body = new URLSearchParams(route.request().postData() ?? '')
    if (body.get('typeNames')?.endsWith('FWA_STREAM_NETWORKS_SP')) return route.fulfill({ status: 503, body: 'down' })
    if (body.get('propertyName')?.includes('CURRENT_CROSSING_TYPE_CODE'))
      return route.fulfill({ json: { type: 'FeatureCollection', features: [] } })
    return route.fallback()
  })
  await page.route('**/functions/postgisftw.fwa_watershedatmeasure**', (route) =>
    new URL(route.request().url()).searchParams.get('downstream_route_measure') === '1.0'
      ? route.fallback()
      : route.fulfill({ json: { features: [] } }),
  )
  await page.getByRole('button', { name: 'Load BC streams & evidence' }).click()
  await page.locator('[data-stream-row="bc-fwa-42-0"]').click()
  const panel = page.getByTestId('road-stream-crossing-context')
  await panel.getByRole('button', { name: 'Read at the crossing' }).click()
  await expect(panel.getByTestId('road-stream-likely-structure')).toHaveAttribute('data-structure', 'bridge')
  await expect(panel.getByText(/Waterbody size unavailable/)).toBeVisible()
  await expect(panel.getByText('At most 413 ha')).toBeVisible()
  await expect(panel.getByText(/whole watershed at the stream mouth/)).toBeVisible()
  await panel.getByRole('button', { name: /^Crossing details/ }).click()
  await expect(panel.getByText(/Waterbody lookup failed.*503/)).toBeVisible()
  await expect(panel.getByRole('link', { name: /Watershed outline/ })).toHaveAttribute(
    'href',
    /downstream_route_measure=1.0/,
  )
})

test.describe('phone stream assessment', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: 'dark' })
  test('help is tappable and both reads follow the selected crossing', async ({ page }) => {
    const fishBoxes = new Set<string>()
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (url.pathname.includes('bcfishpass.streams_vw')) fishBoxes.add(url.searchParams.get('bbox')!)
    })
    await routeFishAccess(page, true)
    await open(page)
    const asked = await routeCrossingContext(page)
    await page.getByRole('button', { name: 'Load BC streams & evidence' }).tap()
    await page.locator('[data-stream-row="bc-fwa-42-0"]').tap()
    const details = page.getByTestId('road-stream-details')
    const selector = details.getByRole('combobox', { name: 'Crossing for stream evidence' })
    const tip = details.getByRole('button', { name: 'About fish access' })
    await tip.tap()
    const bubble = page.getByRole('tooltip')
    await expect(bubble).toContainText('Resident fish')
    await expect(bubble).toBeInViewport({ ratio: 1 })
    await tip.tap()
    await expect(bubble).toBeHidden()
    expect(asked).toEqual([])
    expect(fishBoxes.size).toBe(0)
    await details.getByRole('button', { name: 'Read at the crossing' }).tap()
    const crossing = details.getByTestId('road-stream-crossing-context')
    const fish = details.getByTestId('road-stream-fish-access')
    await expect(crossing.getByText('413 ha')).toBeVisible()
    expect(fishBoxes.size).toBe(0)
    await fish.getByRole('button', { name: 'Read fish access' }).tap()
    const station = /^\d+\+\d+\.\d$/
    const firstStation = await crossing.getByText(station).innerText()
    await expect(fish.getByText(station)).toHaveText(firstStation)
    await choose(selector, { index: 1 })
    await expect(selector).toHaveAttribute('data-value', '1')
    await expect(details.getByRole('button', { name: /^Stream assessment/ })).toHaveAttribute('aria-expanded', 'true')
    await expect(crossing.getByText(station)).not.toHaveText(firstStation)
    await expect(fish.getByText(station)).toHaveText(await crossing.getByText(station).innerText())
    await expect(fish.getByTestId('road-stream-modelled-width')).toBeVisible()
    expect(fishBoxes.size).toBe(2)
    const watershedReads = asked.filter((url) => url.includes('fwa_watershedatmeasure'))
    expect(new Set(watershedReads).size).toBe(2)
    await crossing.getByRole('button', { name: /^Crossing details/ }).tap()
    await expect(crossing.getByRole('link', { name: /Watershed outline/ })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    expect(
      await details.evaluate((el) =>
        Array.from(el.querySelectorAll('button,a,dd')).every((child) => {
          const box = child.getBoundingClientRect()
          return (
            !box.width ||
            (box.left >= el.getBoundingClientRect().left - 1 && box.right <= el.getBoundingClientRect().right + 1)
          )
        }),
      ),
    ).toBe(true)

    // At the narrowest phone width the fields stack so their values stay legible.
    await page.setViewportSize({ width: 320, height: 650 })
    const width = details.getByRole('spinbutton', { name: 'Channel width (m)' })
    const basis = details.getByRole('combobox', { name: 'Measured from' })
    await expect.poll(async () => (await basis.boundingBox())!.y > (await width.boundingBox())!.y + 20).toBe(true)
    await width.scrollIntoViewIfNeeded()
    await page.screenshot({ path: test.info().outputPath('narrow-phone.png') })
  })
})

/** The FWA segment the crossing's stream is answered as: the Bulkley River at Quick, or a small KISP creek. */
const wetSegments = {
  bulkley: { linear_feature_id: 17057325, watershed_group_code: 'BULK', fwa_watershed_code: '400-431358-000000' },
  creek: { linear_feature_id: 82000010, watershed_group_code: 'KISP', fwa_watershed_code: '400-000000-000000' },
}

/**
 * Serves wet's published discharge (real rows round the Bulkley River at Quick and a few KISP creeks,
 * scripts/wet/make-wet-fixture.py) and opens the crossing's modelled flow, read.
 */
async function readWetFlow(page: Page, segment: keyof typeof wetSegments, { narrowest = false } = {}) {
  const parts = {
    wet_balance: fs.readFileSync('src/lib/watershed/fixtures/wet-balance-400-subset.parquet'),
    pcic_routed: fs.readFileSync('src/lib/watershed/fixtures/wet-routed-400-subset.parquet'),
  }
  const base = 'https://fresh-bc.s3.us-west-2.amazonaws.com/discharge/fwa/v1'
  const part = (source: keyof typeof parts, forcing: string) => ({
    key: `segment_monthly/scenario=historical/forcing=${forcing}/source=${source}/part-400.parquet`,
    dataset: 'discharge/fwa/v1/segment_monthly',
    scenario: 'historical',
    source,
    code: '400',
    drainage: 'Skeena River',
    bytes: parts[source].length,
  })
  await open(page)
  if (narrowest) {
    // The road controls at their minimum width (240 px), from the keyboard.
    const grip = page.getByRole('separator', { name: /^Resize road controls and / })
    for (let i = 0; i < 12; i++) await grip.press('Shift+ArrowLeft')
    await expect
      .poll(async () => (await page.getByRole('tablist', { name: 'Road workflow' }).boundingBox())!.width)
      .toBeLessThan(250)
  }
  await routeCrossingContext(page)
  const segmentAsks: string[] = []
  await page.route(
    'https://features.hillcrestgeo.ca/fwa/collections/whse_basemapping.fwa_stream_networks_sp/**',
    (route) => {
      segmentAsks.push(route.request().url())
      return route.fulfill({ json: { features: [{ properties: wetSegments[segment] }] } })
    },
  )
  await page.route(`${base}/manifest.json`, (route) =>
    route.fulfill({
      json: {
        built: '2026-12-05T01:46:19Z',
        parts: [part('wet_balance', 'climr'), part('pcic_routed', 'PNWNAmet')],
        sources: [],
      },
      headers: { 'access-control-allow-origin': '*' },
    }),
  )
  const ranges: string[] = []
  await page.route(`${base}/segment_monthly/**`, (route) => {
    const range = route.request().headers().range
    ranges.push(range)
    const bytes = route.request().url().includes('wet_balance') ? parts.wet_balance : parts.pcic_routed
    const [, s, e] = /bytes=(\d+)-(\d+)/.exec(range)!
    return route.fulfill({
      status: 206,
      body: bytes.subarray(Number(s), Number(e) + 1),
      headers: { 'access-control-allow-origin': '*', 'content-range': `bytes ${s}-${e}/${bytes.length}` },
    })
  })
  await page.getByRole('button', { name: 'Load BC streams & evidence', exact: true }).click()
  await page.locator('[data-stream-row="bc-fwa-42-0"]').click()
  const panel = page.getByTestId('road-stream-crossing-context')
  await panel.getByRole('button', { name: 'Read at the crossing', exact: true }).click()
  const flow = panel.getByTestId('road-stream-wet-flow')
  await expect(flow).toBeVisible()
  // Nothing is read until asked.
  expect(segmentAsks).toEqual([])
  await flow.getByRole('button', { name: 'Read modelled flow' }).click()
  await expect(flow.getByTestId('road-stream-wet-flow-table')).toBeVisible()
  return { flow, segmentAsks, ranges }
}

/** The flow table never scrolls sideways in the panel: every column is in view. */
async function expectWetTableFits(flow: Locator) {
  const table = flow.getByTestId('road-stream-wet-flow-table')
  const fit = await table.evaluate((el) => {
    const frame = el.closest('[data-table-frame]')!
    const section = el.closest('[data-testid="road-stream-wet-flow"]')!.getBoundingClientRect()
    const last = el.querySelector('thead th:last-child')!.getBoundingClientRect()
    return { scroll: frame.scrollWidth, client: frame.clientWidth, lastRight: last.right, panelRight: section.right }
  })
  expect(fit.scroll, 'the table is no wider than its frame').toBeLessThanOrEqual(fit.client)
  expect(fit.lastRight, 'the last column ends inside the section').toBeLessThanOrEqual(fit.panelRight + 0.5)
}

test("wet's modelled monthly flow is read at a crossing on request, by byte ranges", async ({ page }) => {
  const { flow, segmentAsks, ranges } = await readWetFlow(page, 'bulkley', { narrowest: true })
  // wet's README: routed is the default on this segment, 118 m³/s mean annual; June the high month.
  await expect(flow.getByTestId('road-stream-wet-flow-summary')).toHaveAttribute('data-mean-annual', '117.7')
  await expect(flow.getByText('PCIC routed (VIC-GL), wet’s default here')).toBeVisible()
  await flow.scrollIntoViewIfNeeded()
  await flow.screenshot({ path: test.info().outputPath('wet-flow-section.png') })
  await expectWetTableFits(flow)
  const table = flow.getByTestId('road-stream-wet-flow-table')
  // A river's flow stays in m³/s, as the summary gives it.
  await expect(table.locator('thead th')).toHaveText(['Month', 'Routed *m³/s', 'Balancem³/s'])
  await expect(table.locator('tbody tr').nth(6).locator('td')).toHaveText(['299', '334'])
  await expect(flow.getByTestId('road-stream-wet-flow-legend')).toHaveText(
    '* wet’s default here. Routed: PCIC routed (VIC-GL). Balance: wet water balance.',
  )
  await expect(flow.getByText(/not a design flood/)).toBeVisible()
  expect(segmentAsks[0]).toContain('client=pgmaps')
  expect(ranges.length).toBeGreaterThan(2)
  expect(ranges.every((r) => /^bytes=\d+-\d+$/.test(r))).toBe(true)
})

for (const [device, viewport, narrowest] of [
  ['desktop', { width: 1512, height: 982 }, false],
  ['desktop, controls at their narrowest', { width: 1512, height: 982 }, true],
  ['phone', { width: 390, height: 844 }, false],
] as const)
  test.describe(`wet flow on a ${device}`, () => {
    const phone = viewport.width < 768
    test.use({ viewport, isMobile: phone, hasTouch: phone })
    test("a creek's flow table is in L/s, like its summary, and fits the side panel", async ({ page }) => {
      const { flow } = await readWetFlow(page, 'creek', { narrowest })
      const shot = device.replace(/\W+/g, '-')
      await flow.scrollIntoViewIfNeeded()
      await flow.screenshot({ path: test.info().outputPath(`wet-flow-creek-${shot}.png`) })
      await expectWetTableFits(flow)
      // The balance read with pyarrow from the same file (wetFlow.test.ts): 5.90 L/s a year, 14.7 L/s in July.
      await expect(flow.getByTestId('road-stream-wet-flow-summary')).toContainText('L/s')
      const table = flow.getByTestId('road-stream-wet-flow-table')
      await expect(table.locator('thead th').nth(1)).toContainText('L/s')
      await expect(table.locator('tbody tr').nth(0).locator('td').nth(1)).toHaveText('5.9')
      await expect(table.locator('tbody tr').nth(7).locator('td').nth(1)).toHaveText('14.7')
    })
  })
