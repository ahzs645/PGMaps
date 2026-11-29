import { test, expect, type Page, type Route } from '@playwright/test'

/** Made-up records over the sample's Block 1 (-122.7701 to -122.7611, 53.99 to 53.995). */
const AROUND_BLOCK = {
  type: 'Polygon',
  coordinates: [
    [
      [-122.78, 53.985],
      [-122.75, 53.985],
      [-122.75, 54.0],
      [-122.78, 54.0],
      [-122.78, 53.985],
    ],
  ],
}
const AUTHORITY = {
  type: 'Feature',
  properties: {
    OBJECTID: 1,
    FOREST_FILE_ID: 'A99999',
    CUTTING_PERMIT_ID: '7',
    CATASTROPHIC_IND: 'Y',
    ISSUE_DATE: '2019-03-04Z',
    CLIENT_NAME: 'Never shown',
  },
  geometry: AROUND_BLOCK,
}

async function stubDataBc(page: Page) {
  await page.route('https://openmaps.gov.bc.ca/geo/pub/wfs*', async (route: Route) => {
    const body = new URLSearchParams(route.request().postData() ?? new URL(route.request().url()).search)
    const layer = body.get('typeNames') ?? ''
    const features =
      layer === 'pub:WHSE_FOREST_TENURE.FTEN_HARVEST_AUTH_POLY_SVW' && !Number(body.get('startIndex'))
        ? [AUTHORITY]
        : []
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ type: 'FeatureCollection', features }),
    })
  })
}

test('a review date a release does not cover is said plainly, and the tenure records are read only on a click', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await stubDataBc(page)
  await page.goto('/dev/forestry/block-planning?interface=guided')
  await page.getByTestId('block-planning-start').getByRole('button', { name: 'Open the sample' }).click()
  await page.getByRole('tab', { name: 'Review' }).click()

  const review = page.getByTestId('block-planning-block-review')
  await expect(review.getByRole('region', { name: 'BC land status of a block' })).toBeVisible()
  await expect(review.getByTestId('review-date-gaps')).toHaveCount(0)

  // A permit's issue date before any stored version of the law: every rule is not assessed, never "does not apply".
  await review.getByLabel('Legal assessment date').fill('2003-06-01')
  await expect(review.getByTestId('review-date-gaps')).toContainText('cover the legal assessment date 2003-06-01')
  const land = review.getByRole('region', { name: 'BC land status of a block' })
  await expect(land.getByTestId('release-date-gap')).toContainText('law as it stood then')
  await expect(land).toContainText('0 do not apply · 12 not assessed on this date')

  // A date a dated release covers: land status is reviewed under the law as it stood then, with no gap.
  await review.getByLabel('Legal assessment date').fill('2016-06-01')
  await expect(land.getByTestId('release-date-gap')).toHaveCount(0)
  await expect(land).not.toContainText('not assessed on this date')

  // One checked historical date selects all four newly dated packs, not today's versions.
  const assessmentDate = review.getByLabel('Legal assessment date')
  const selectedRelease = (id: string, version: string) => review.locator(`section[data-release="${id}@${version}"]`)
  await assessmentDate.fill('2022-12-20')
  const oldGrowthBefore = selectedRelease('bc.omineca.old-growth', '1.3.20180101')
  for (const release of [
    selectedRelease('bc.forest-permits', '1.4.20210311'),
    selectedRelease('bc.mackenzie.biodiversity', '1.2.20101007'),
    selectedRelease('bc.block-crossings', '1.1.20160907'),
    oldGrowthBefore,
  ]) {
    await expect(release).toBeVisible()
    await expect(release.getByTestId('release-date-gap')).toHaveCount(0)
  }
  await assessmentDate.fill('2022-12-21')
  await expect(oldGrowthBefore).toHaveCount(0)
  await expect(selectedRelease('bc.omineca.old-growth', '1.3.20221221')).toBeVisible()

  // The whole June 2018 regulation closes only its printed window.
  await assessmentDate.fill('2018-06-24')
  await expect(selectedRelease('bc.fppr', '1.3.0').getByTestId('release-date-gap')).toBeVisible()
  await assessmentDate.fill('2018-06-25')
  await expect(selectedRelease('bc.fppr', '1.3.20180625')).toBeVisible()
  await expect(selectedRelease('bc.land-status', '1.1.20180625')).toBeVisible()

  await assessmentDate.fill('2018-12-10')
  await expect(selectedRelease('bc.fppr', '1.3.20181210')).toBeVisible()
  await expect(selectedRelease('bc.land-status', '1.1.20181210')).toBeVisible()
  await assessmentDate.fill('2018-12-31')
  await expect(selectedRelease('bc.fppr', '1.3.20181231')).toBeVisible()

  // The original Mackenzie Map #1 and Table 2 never offer the 2010 calculator in a dated review.
  await assessmentDate.fill('2010-10-06')
  await expect(selectedRelease('bc.mackenzie.biodiversity', '1.2.20080501')).toBeVisible()
  await expect(page.getByText('Historical records needed', { exact: true })).toBeVisible()
  await assessmentDate.fill('2010-10-07')
  await expect(selectedRelease('bc.mackenzie.biodiversity', '1.2.20101007')).toBeVisible()
  await expect(page.getByText('Historical records needed', { exact: true })).toHaveCount(0)

  // A permit-specific gap must not silently use a nearby version or hide the other packs.
  await assessmentDate.fill('2024-04-01')
  await expect(selectedRelease('bc.forest-permits', '1.4.0').getByTestId('release-date-gap')).toBeVisible()
  await expect(selectedRelease('bc.mackenzie.biodiversity', '1.2.20101007')).toBeVisible()
  await assessmentDate.fill('2024-07-15')
  const permits = selectedRelease('bc.forest-permits', '1.4.20240715')
  await expect(permits).toBeVisible()
  await expect(permits.getByTestId('release-date-gap')).toHaveCount(0)

  await assessmentDate.fill('2026-01-01')
  await expect(selectedRelease('bc.forest-permits', '1.4.20260101')).toBeVisible()
  await assessmentDate.fill('2026-05-20')
  await expect(selectedRelease('bc.forest-permits', '1.4.20260101')).toBeVisible()
  await assessmentDate.fill('2026-05-21')
  const contractLogging = selectedRelease('bc.forest-permits', '1.4.20260521')
  await expect(contractLogging).toBeVisible()
  await expect(contractLogging.getByTestId('release-date-gap')).toHaveCount(0)

  // Back to a covered date, the notice goes.
  await review.getByLabel('Legal assessment date').fill('2026-11-27')
  await expect(review.getByTestId('review-date-gaps')).toHaveCount(0)
  // The day of the first current-law check: every current release's sources were found unchanged.
  await review.getByLabel('Legal assessment date').fill('2026-11-28')
  await expect(review.getByTestId('review-date-gaps')).toHaveCount(0)

  // Tenure records: nothing is read until the click; the signal is counted, and no client field is shown.
  await page.getByRole('button', { name: /^Tenure records/ }).click()
  const tenure = page.getByTestId('block-planning-tenure-records')
  await tenure.getByRole('button', { name: 'Read the tenure records' }).click()
  await expect(tenure.getByTestId('tenure-records')).toContainText('A99999 · CP 7')
  await expect(tenure.getByTestId('tenure-signal-count')).toContainText('2 entries bear on an exception')
  await expect(tenure).not.toContainText('Never shown')
})
