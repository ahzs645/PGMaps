import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { decodeFindingsReport } from '@ahzs645/legalkit/rules'
import type { Feature } from 'geojson'
import type { ReviewFile } from '../../src/pages/legal-review/reviewFile'

const path = '/dev/forestry/legal-review'
const asOf = '2026-12-09'
const parcel = 'pub:WHSE_CADASTRE.PMBC_PARCEL_FABRIC_POLY_SVW'
const claims = 'pub:WHSE_MINERAL_TENURE.MTA_ACQUIRED_TENURE_SVW'
const streams = 'pub:WHSE_BASEMAPPING.FWA_STREAM_NETWORKS_SP'

function mappedBox(west: number, east: number, properties: Record<string, string | number>): Feature {
  const south = 53.103,
    north = 53.106
  return {
    type: 'Feature',
    properties,
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ],
    },
  }
}

function mappedLine(coordinates: number[][], properties: Record<string, string | number>): Feature {
  return { type: 'Feature', geometry: { type: 'LineString', coordinates }, properties }
}

// The service returns the same synthetic features for either footprint. The app must clip them before reporting.
const features: Record<string, Feature[]> = {
  [parcel]: [
    mappedBox(-121.5766, -121.5759, { PARCEL_FABRIC_POLY_ID: 1, PID_FORMATTED: '000-001-001', OWNER_TYPE: 'Private' }),
    mappedBox(-121.5745, -121.572, {
      PARCEL_FABRIC_POLY_ID: 2,
      PID_FORMATTED: '000-002-002',
      OWNER_TYPE: 'Mixed Ownership',
    }),
    mappedBox(-121.5768, -121.576395, {
      PARCEL_FABRIC_POLY_ID: 3,
      PID_FORMATTED: '000-003-003',
      OWNER_TYPE: 'Unknown',
    }),
  ],
  [claims]: [
    mappedBox(-121.574, -121.573, {
      TENURE_NUMBER_ID: 111,
      TENURE_TYPE_DESCRIPTION: 'Mineral',
      TENURE_SUB_TYPE_DESCRIPTION: 'Claim',
    }),
  ],
  'pub:WHSE_LEGAL_ADMIN_BOUNDARIES.ABMS_MUNICIPALITIES_SP': [
    mappedBox(-121.58, -121.57, { LGL_ADMIN_AREA_ID: 21, ADMIN_AREA_NAME: 'District of Wells' }),
  ],
  'pub:WHSE_TANTALIS.TA_CROWN_TENURES_SVW': [
    mappedBox(-121.5766, -121.5759, {
      INTRID_SID: 7,
      CROWN_LANDS_FILE: 'TEST-7',
      TENURE_PURPOSE: 'QUARRYING',
      TENURE_STAGE: 'APPLICATION',
    }),
  ],
  'pub:WHSE_LEGAL_ADMIN_BOUNDARIES.OATS_ALR_POLYS': [],
  [streams]: [
    mappedLine(
      [
        [-121.5762, 53.10555],
        [-121.5756, 53.10555],
      ],
      { LINEAR_FEATURE_ID: 81, GNIS_NAME: 'Nearby test reach' },
    ),
    mappedLine(
      [
        [-121.573, 53.1035],
        [-121.573, 53.105],
      ],
      { LINEAR_FEATURE_ID: 82, GNIS_NAME: 'Corridor test reach' },
    ),
  ],
  'pub:WHSE_BASEMAPPING.DRA_DGTL_ROAD_ATLAS_MPAR_SP': [
    mappedLine(
      [
        [-121.5732, 53.1035],
        [-121.5732, 53.105],
      ],
      { DIGITAL_ROAD_ATLAS_LINE_ID: 23, ROAD_NAME_FULL: 'Test Lane', ROAD_CLASS: 'local' },
    ),
  ],
  'pub:WHSE_MINERAL_TENURE.HSP_NOTICE_OF_WORK_PA_POLY_SV': [
    mappedBox(-121.5766, -121.5759, {
      OBJECTID: 45,
      PERMIT_NO: 'TEST-45',
      NOW_NUMBER: 'TEST-NOW',
      NOW_APPLICATION_TYPE_DESC: 'Sand and Gravel',
    }),
  ],
  'pub:WHSE_MINERAL_TENURE.HSP_MJR_MINES_PERMTTD_AREAS_SP': [],
}

async function stubDataBC(page: Page) {
  const requests: { layer: string; filter: string }[] = []
  const failures = new Set<string>()
  await page.route('https://openmaps.gov.bc.ca/geo/pub/wfs*', async (route) => {
    const query = new URLSearchParams(route.request().postData() ?? '')
    const layer = query.get('typeNames') ?? ''
    requests.push({ layer, filter: query.get('CQL_FILTER') ?? '' })
    if (failures.has(layer)) return route.fulfill({ status: 503, body: 'Service unavailable' })
    if (!(layer in features)) return route.fulfill({ status: 400, body: 'Unknown dataset' })
    return route.fulfill({ json: { type: 'FeatureCollection', features: features[layer] } })
  })
  return { requests, failures }
}

async function openReview(page: Page, contents: Buffer) {
  await page.goto(path)
  await page
    .getByLabel('Open a review file')
    .setInputFiles({ name: 'wells.json', mimeType: 'application/json', buffer: contents })
  await page
    .getByRole('tab', { name: /Evidence/ })
    .first()
    .click()
  return page.getByTestId('pit-records')
}

async function download(page: Page, button: string) {
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: button, exact: true }).click()
  const file = await pending
  const stream = await file.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream!) chunks.push(chunk)
  return Buffer.concat(chunks)
}

function openCheck(page: Page, id: string) {
  return page.getByTestId('pit-records').locator(`[data-pit-check="${id}"]`)
}

async function choose(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

const titleReference = 'Test survey A, western parcel only'
const ownershipReference = 'Test title and survey B, whole pit on 2026-12-09'
const ownershipField = 'Surface status shown by title or Crown land records'
const decisionRecord = 'Title or Crown land record supporting the stated ownership across this footprint'
const projectField = 'Which whole project is being proposed?'
const annualField = 'Highest excavated sand and gravel capacity in any operating year'
const shortPeriodField = 'Highest excavated sand and gravel capacity over any period shorter than four years'

// The BC assessment date and the date of the original checklist are fixed for reproducible source-window results.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-09T20:00:00Z'))
})

test('checks both Wells footprints, retries failed layers and carries the evidence through its four exports and reopening', async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000)
  const { requests, failures } = await stubDataBC(page)
  await page.goto(path)
  await page.getByRole('button', { name: 'Add gravel pit and access road example' }).click()
  const records = page.getByTestId('pit-records')
  const check = page.getByRole('button', { name: 'Check this footprint' })
  const mapped = records.getByRole('region', { name: 'Mapped evidence' })
  const layer = (name: string) =>
    mapped.locator('[data-layer-url]').filter({ has: page.getByRole('button', { name: new RegExp(name) }) })
  const checkAllLayers = async () => {
    const before = requests.length
    await check.click()
    await expect(check).toBeEnabled()
    const reads = requests.slice(before)
    expect(reads.map((r) => r.layer).sort()).toEqual(Object.keys(features).sort())
    const filter = reads.find((r) => r.layer === parcel)!.filter
    expect(filter).toContain('INTERSECTS')
    return filter
  }

  await expect(mapped.locator('[data-layer-status="Not checked"]')).toHaveCount(9)
  const pitFilter = await checkAllLayers()
  const parcels = layer('Parcels by owner type')
  await parcels.getByRole('button').click()
  await expect(parcels).toContainText('PID 000-001-001')
  await expect(parcels).toContainText(/PID 000-003-003.*boundary overlap/)
  await expect(parcels).not.toContainText('000-002-002')
  await expect(layer('Mineral and placer tenures')).toHaveAttribute('data-layer-status', 'No mapped overlap')
  await expect(layer('Agricultural Land Reserve')).toHaveAttribute('data-layer-status', 'No mapped overlap')
  await layer('municipal boundaries').getByRole('button').click()
  await expect(layer('municipal boundaries')).toContainText('District of Wells')
  await layer('Tantalis').getByRole('button').click()
  await expect(layer('Tantalis')).toContainText('Crown lands file TEST-7')
  await layer('Regional permitted mine areas').getByRole('button').click()
  await expect(layer('Regional permitted mine areas')).toContainText('Permit TEST-45')
  await layer('Freshwater Atlas').getByRole('button').click()
  await expect(layer('Freshwater Atlas')).toContainText('Stream segment 81')
  await expect(layer('Freshwater Atlas')).toContainText(/0 m inside the footprint · [1-9]\d* m within 50 m/)
  await expect(records).toContainText('unresolved footprint')
  await expect(records).toContainText('Ownership requires title evidence')

  await records.getByLabel(/survey plan for PID 000-001-001/).fill(titleReference)
  const owner = openCheck(page, 'surface-status')
  await owner.getByRole('button').first().click()
  await choose(page, ownershipField, 'Private land')
  await expect(owner).toHaveAttribute('data-status', 'unknown')
  await expect(owner).toContainText('Ownership remains open')
  await records.getByLabel(decisionRecord).fill(ownershipReference)
  await expect(owner).toHaveAttribute('data-status', 'review')
  await expect(owner).toContainText('supplied a land status reference')

  const capacity = openCheck(page, 'pit-ea-capacity')
  await capacity.getByRole('button').first().click()
  await choose(page, projectField, 'New sand and gravel pit')
  await page.getByRole('spinbutton', { name: annualField, exact: true }).fill('500000')
  await page.getByRole('spinbutton', { name: shortPeriodField, exact: true }).fill('750000')
  await expect(capacity).toHaveAttribute('data-status', 'review')
  await expect(capacity).toContainText('meets the Table 6 production criterion')

  await page.getByRole('button', { name: 'Next case' }).click()
  await expect(records).toContainText('Ownership requires title evidence')
  await expect(openCheck(page, 'pit-ea-capacity')).toHaveCount(0)
  failures.add(claims)
  failures.add(streams)
  const roadFilter = await checkAllLayers()
  expect(roadFilter).not.toEqual(pitFilter)
  await expect(layer('Mineral and placer tenures')).toHaveAttribute('data-layer-status', 'Lookup incomplete')
  await expect(layer('Freshwater Atlas')).toHaveAttribute('data-layer-status', 'Lookup failed')
  await expect(layer('municipal boundaries')).toHaveAttribute('data-layer-status', 'Mapped overlaps')
  await expect(records.getByLabel('Mineral Titles Online search covering the whole footprint')).toBeVisible()
  failures.clear()
  expect(await checkAllLayers()).toEqual(roadFilter)
  await expect(layer('Mineral and placer tenures')).toHaveAttribute('data-layer-status', 'Mapped overlaps')
  await expect(records).toContainText('Tenure 111')
  await expect(records).toContainText('PID 000-002-002')
  await expect(records).not.toContainText('000-001-001')
  await expect(records).toContainText('Road access authorization')
  await layer('Digital Road Atlas').getByRole('button').click()
  await expect(layer('Digital Road Atlas')).toContainText(/Road segment 23.*Test Lane.*[1-9]\d* m inside/)
  await openCheck(page, 'stream-works').getByRole('button').first().click()
  await expect(openCheck(page, 'stream-works')).toContainText('stream intersects the footprint')

  await page
    .getByRole('button', { name: /Save & export/ })
    .first()
    .click()
  const summary = page.getByTestId('legal-review-summary')
  await summary.getByText('Every case (2)', { exact: true }).click()
  const frame = summary.frameLocator('iframe')
  // The summary is a document-kit page: each case is a section of the document, and so a sheet of the page.
  const pit = frame
    .locator('section.dk-sheet')
    .filter({ has: frame.getByRole('heading', { name: 'Gravel pit', exact: true }) })
  const road = frame
    .locator('section.dk-sheet')
    .filter({ has: frame.getByRole('heading', { name: 'Access road', exact: true }) })
  await expect(pit).toContainText(titleReference)
  await expect(pit).toContainText(ownershipReference)
  await expect(pit).toContainText(
    'Mines Act permit and approved pit plan, or the documented basis for an exemption · Still needed',
  )
  // Under the check's own heading: the kit's blocks carry no attribute of this tool's to find the check by.
  await expect(
    pit.getByRole('heading', { name: 'Environmental assessment of sand and gravel production' }),
  ).toBeVisible()
  await expect(pit).toContainText('500000 t/year')
  await expect(road).toContainText('surface-access terms for Tenure 111 · Still needed')
  await expect(road).toContainText('Ownership requires title evidence')
  await expect(road).not.toContainText(titleReference)
  const html = (await download(page, 'Download summary')).toString()
  expect(html).toContain('PID 000-003-003')
  expect(html).toContain('boundary overlap')
  expect(html).toContain('500000 t/year')
  expect(html).toContain('Road segment 23')
  const record = JSON.parse((await download(page, 'Download record')).toString())
  expect(record.cases[0].evidenceReview).toMatchObject({
    sourceReviewDate: asOf,
    answers: { 'ea-peak-annual-tonnes': '500000', 'surface-ownership': 'private' },
  })
  expect(record.cases[0].evidenceReview.layers).toHaveLength(9)
  expect(record.cases[1].evidenceReview.records).toContainEqual(
    expect.objectContaining({ id: 'tenure/Tenure 111', reference: '' }),
  )
  const report = decodeFindingsReport((await download(page, 'Download case findings')).toString())
  const production = report.entries.find((e) => e.subject === 'Gravel pit' && e.finding.ruleId === 'pit-ea-capacity')
  expect(production?.finding).toMatchObject({
    assessmentDate: asOf,
    status: 'review_required',
    evidence: {
      supplied: expect.arrayContaining([
        expect.objectContaining({ factId: 'ea-peak-annual-tonnes', value: '500000 t/year' }),
      ]),
    },
  })
  const roadRecords = report.entries.find(
    (e) => e.subject === 'Access road' && e.finding.ruleId === 'footprint-records',
  )
  expect(roadRecords?.finding.evidence.missing).toContainEqual(
    expect.objectContaining({ factId: 'tenure/Tenure 111', value: null }),
  )
  const saved = await download(page, 'Download review file')
  const file: ReviewFile = JSON.parse(saved.toString())
  expect(file.cases.map((c) => c.pitPart)).toEqual(['pit', 'access'])
  expect(Object.values(file.cases[0].recordReferences!)).toContain(ownershipReference)

  const reopened = await browser.newPage({ baseURL: new URL(page.url()).origin })
  try {
    const restored = await openReview(reopened, saved)
    await expect(restored.getByLabel(/survey plan for PID 000-001-001/)).toHaveValue(titleReference)
    await expect(openCheck(reopened, 'surface-status')).toHaveAttribute('data-status', 'review')
    await openCheck(reopened, 'pit-ea-capacity').getByRole('button').first().click()
    await expect(reopened.getByRole('spinbutton', { name: annualField, exact: true })).toHaveValue('500000')
    await reopened.getByRole('button', { name: 'Next case' }).click()
    await expect(restored).toContainText('Tenure 111')
    await expect(restored).toContainText('Ownership requires title evidence')
  } finally {
    await reopened.close()
  }
})

test('reopens a two-layer review, distinguishes unqueried layers and keeps records scoped to the assessment date', async ({
  page,
}) => {
  test.setTimeout(100_000)
  const { requests } = await stubDataBC(page)
  const records = await openReview(page, readFileSync(new URL('./fixtures/wells-legacy-review.json', import.meta.url)))
  const mapped = records.getByRole('region', { name: 'Mapped evidence' })
  await expect(mapped.locator('[data-layer-status="Not checked"]')).toHaveCount(7)
  await expect(mapped.locator('[data-layer-status="No mapped overlap"]')).toHaveCount(1)
  await expect(records.getByLabel(/survey plan for PID 000-008-888/)).toHaveValue('Earlier survey A')
  const atlas = mapped
    .locator('[data-layer-url]')
    .filter({ has: page.getByRole('button', { name: /Freshwater Atlas/ }) })
  await atlas.getByRole('button').click()
  await expect(atlas).toContainText('This saved read has no result for this layer')
  expect(requests).toHaveLength(0)
  const water = openCheck(page, 'surface-groundwater')
  await water.getByRole('button').first().click()
  await choose(page, 'Will these works divert water from a stream or aquifer?', 'Yes')
  await expect(water).toHaveAttribute('data-status', 'review')

  const setDate = async (day: string) => {
    await page
      .getByRole('tab', { name: /Releases/ })
      .first()
      .click()
    await page.getByLabel('Legal assessment date').first().fill(day)
    await page
      .getByRole('tab', { name: /Evidence/ })
      .first()
      .click()
  }
  await setDate('2024-06-01')
  await expect(page.getByText(/this review is dated 2024-06-01/)).toBeVisible()
  await expect(mapped.locator('[data-layer-status="Not checked"]')).toHaveCount(9)
  await expect(records.getByLabel(/survey plan for PID 000-008-888/)).toHaveCount(0)
  await expect(water).toHaveAttribute('data-status', 'unknown')
  await expect(records).toContainText('in force on 2024-06-01')
  await setDate(asOf)
  await expect(records.getByLabel(/survey plan for PID 000-008-888/)).toHaveValue('Earlier survey A')
  await expect(water).toHaveAttribute('data-status', 'review')
  await page.getByRole('button', { name: 'Check this footprint' }).click()
  await expect(mapped.locator('[data-layer-status="Not checked"]')).toHaveCount(0)
  expect(requests.map((r) => r.layer).sort()).toEqual(Object.keys(features).sort())
  await expect(records.getByLabel(/survey plan for PID 000-001-001/)).toBeVisible()
  await expect(records.getByLabel(/survey plan for PID 000-008-888/)).toHaveCount(0)
})
