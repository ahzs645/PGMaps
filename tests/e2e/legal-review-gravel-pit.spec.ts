import { test, expect } from '@playwright/test'

function mappedBox(west: number, east: number, properties: Record<string, string | number>) {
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

test('checks each disturbance footprint, keeps uncertain ownership open and exports its record requests', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const filters = new Set<string>()
  let failMinerals = false
  await page.route('https://openmaps.gov.bc.ca/geo/pub/wfs*', async (route) => {
    const query = new URLSearchParams(route.request().postData()!)
    filters.add(query.get('CQL_FILTER')!)
    const parcel = query.get('typeNames')!.includes('PMBC_PARCEL')
    if (!parcel && failMinerals) return route.fulfill({ status: 503, body: '' })
    // Both features are returned regardless of footprint. Only the actual clipped overlaps count.
    const features = parcel
      ? [
          mappedBox(-121.5766, -121.5759, {
            PARCEL_FABRIC_POLY_ID: 1,
            PID_FORMATTED: '000-001-001',
            OWNER_TYPE: 'Private',
          }),
          mappedBox(-121.5745, -121.572, {
            PARCEL_FABRIC_POLY_ID: 2,
            PID_FORMATTED: '000-002-002',
            OWNER_TYPE: 'Mixed Ownership',
          }),
        ]
      : [
          mappedBox(-121.574, -121.573, {
            TENURE_NUMBER_ID: 111,
            TENURE_TYPE_DESCRIPTION: 'Mineral',
            TENURE_SUB_TYPE_DESCRIPTION: 'Claim',
          }),
        ]
    await route.fulfill({ json: { type: 'FeatureCollection', features } })
  })
  await page.goto('/dev/forestry/legal-review')
  await page.getByRole('button', { name: 'Add gravel pit and access road example' }).click()
  const records = page.getByTestId('pit-records')
  const check = page.getByRole('button', { name: 'Check this footprint' })
  await check.click()
  await expect(records).toContainText('PID 000-001-001')
  await expect(records).not.toContainText('000-002-002')
  await expect(records).toContainText('No mapped overlap')
  await expect(records).toContainText('unresolved footprint')
  await expect(records).toContainText('Ownership requires title evidence')
  await records
    .getByLabel(/survey plan for PID 000-001-001/)
    .fill('Illustrative title search A, covers western part only')
  await page.getByRole('button', { name: 'Next case' }).click()
  failMinerals = true
  await check.click()
  await expect(records).toContainText('503')
  await expect(records).toContainText('Mineral Titles Online search covering the whole footprint')
  failMinerals = false
  await check.click()
  await expect(records).toContainText('Tenure 111')
  await expect(records).toContainText('PID 000-002-002')
  await expect(records).not.toContainText('000-001-001')
  await expect(records).toContainText('Road access authorization')
  expect(filters.size).toBe(4)
  await page
    .getByRole('button', { name: /Save & export/ })
    .first()
    .click()
  const summary = page.getByTestId('legal-review-summary')
  await summary.getByText('Every case (2)', { exact: true }).click()
  const frame = summary.frameLocator('iframe')
  const pit = frame
    .locator('section.case')
    .filter({ has: frame.getByRole('heading', { name: 'Gravel pit', exact: true }) })
  const road = frame
    .locator('section.case')
    .filter({ has: frame.getByRole('heading', { name: 'Access road', exact: true }) })
  await expect(pit).toContainText('Reference recorded: Illustrative title search A')
  await expect(pit).toContainText(
    'Mines Act permit and approved pit plan, or the documented basis for an exemption · Still needed',
  )
  await expect(road).toContainText('surface-access terms for Tenure 111 · Still needed')
  await expect(road).not.toContainText('title search A')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download review file' }).click()
  const stream = await (await download).createReadStream()
  const chunks = []
  for await (const chunk of stream!) chunks.push(chunk)
  const saved = JSON.parse(Buffer.concat(chunks).toString())
  expect(saved.cases.map((c: { pitPart: string }) => c.pitPart)).toEqual(['pit', 'access'])
  expect(Object.values(saved.cases[0].recordReferences)).toContain(
    'Illustrative title search A, covers western part only',
  )
  const reopened = await page.context().browser()!.newPage()
  try {
    await reopened.goto(new URL('/dev/forestry/legal-review', page.url()).href)
    await reopened
      .getByLabel('Open a review file')
      .setInputFiles({ name: 'pit.json', mimeType: 'application/json', buffer: Buffer.concat(chunks) })
    await reopened
      .getByRole('tab', { name: /Review/ })
      .first()
      .click()
    const restored = reopened.getByTestId('pit-records')
    await expect(restored.getByLabel(/survey plan for PID 000-001-001/)).toHaveValue(
      'Illustrative title search A, covers western part only',
    )
    await reopened.getByRole('button', { name: 'Next case' }).click()
    await expect(restored).toContainText('Tenure 111')
  } finally {
    await reopened.close()
  }
})
