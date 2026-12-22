import { test, expect, type Page, type Route } from '@playwright/test'
import { choose, expectSelected } from './styled-select'
import type { Plan } from '../../src/pages/block-planning/plan'
import { openAllRules, openReviewView } from './review-views'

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

  const review = await openAllRules(page)
  await expect(review.getByRole('region', { name: 'BC land status of a block' })).toBeVisible()
  await expect(review.getByTestId('review-date-gaps')).toHaveCount(0)

  // A permit's issue date before any stored version of the law: every rule is not assessed, never "does not apply".
  const assessmentDate = review.getByLabel('Legal assessment date', { exact: true })
  await assessmentDate.fill('2003-06-01')
  await expect(review.getByTestId('review-date-gaps')).toContainText('cover the legal assessment date 2003-06-01')
  const land = review.getByRole('region', { name: 'BC land status of a block' })
  await expect(land.getByTestId('release-date-gap')).toContainText('law as it stood then')
  await expect(land).toContainText('0 do not apply · 12 not assessed on this date')

  // A date a dated release covers: land status is reviewed under the law as it stood then, with no gap.
  await assessmentDate.fill('2016-06-01')
  await expect(land.getByTestId('release-date-gap')).toHaveCount(0)
  await expect(land).not.toContainText('not assessed on this date')

  // One checked historical date selects all four newly dated packs, not today's versions.
  const selectedRelease = (id: string, version: string) => review.locator(`section[data-release="${id}@${version}"]`)
  await assessmentDate.fill('2022-12-20')
  const oldGrowthBefore = selectedRelease('bc.omineca.old-growth', '1.4.20180101')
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
  await expect(selectedRelease('bc.omineca.old-growth', '1.4.20221221')).toBeVisible()

  // The whole June 2018 regulation closes only its printed window.
  await assessmentDate.fill('2018-06-24')
  const priorFppr = selectedRelease('bc.fppr', '1.3.20180101')
  await expect(priorFppr).toBeVisible()
  await expect(priorFppr.getByTestId('release-date-gap')).toHaveCount(0)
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
  // Its notice is under Land, beside the calculator it replaces.
  await expect(page.getByText('Historical records needed', { exact: true })).toHaveCount(1)
  await assessmentDate.fill('2010-10-07')
  await expect(selectedRelease('bc.mackenzie.biodiversity', '1.2.20101007')).toBeVisible()
  await expect(page.getByText('Historical records needed', { exact: true })).toHaveCount(0)

  // A permit-specific gap must not silently use a nearby version or hide the other packs.
  await assessmentDate.fill('2024-04-01')
  await expect(selectedRelease('bc.forest-permits', '1.5.0').getByTestId('release-date-gap')).toBeVisible()
  await expect(selectedRelease('bc.mackenzie.biodiversity', '1.2.20101007')).toBeVisible()
  await assessmentDate.fill('2024-07-15')
  const permits = selectedRelease('bc.forest-permits', '1.5.20240715')
  const historicalPractices = selectedRelease('bc.fppr', '1.4.20240715')
  await expect(permits).toBeVisible()
  await expect(permits.getByTestId('release-date-gap')).toHaveCount(0)
  await expect(historicalPractices).toBeVisible()
  await assessmentDate.fill('2025-10-31')
  await expect(historicalPractices.getByTestId('release-date-gap')).toHaveCount(0)
  await expect(historicalPractices).toBeVisible()
  await assessmentDate.fill('2025-12-31')
  await expect(historicalPractices).toBeVisible()

  await assessmentDate.fill('2026-01-01')
  await expect(historicalPractices).toHaveCount(0)
  await expect(selectedRelease('bc.fppr', '1.5.0')).toBeVisible()
  await expect(selectedRelease('bc.forest-permits', '1.5.20260101')).toBeVisible()
  await assessmentDate.fill('2026-05-20')
  await expect(selectedRelease('bc.forest-permits', '1.5.20260101')).toBeVisible()
  await assessmentDate.fill('2026-05-21')
  const contractLogging = selectedRelease('bc.forest-permits', '1.5.20260521')
  await expect(contractLogging).toBeVisible()
  await expect(contractLogging.getByTestId('release-date-gap')).toHaveCount(0)

  // Back to a covered date, the notice goes.
  await assessmentDate.fill('2026-11-27')
  await expect(review.getByTestId('review-date-gaps')).toHaveCount(0)
  // The day of the first current-law check: every current release's sources were found unchanged.
  await assessmentDate.fill('2026-11-28')
  await expect(review.getByTestId('review-date-gaps')).toHaveCount(0)

  // Tenure records: nothing is read until the click; the signal is counted, and no client field is shown.
  await openReviewView(page, 'Land')
  await page.getByRole('button', { name: /^Tenure records/ }).click()
  const tenure = page.getByTestId('block-planning-tenure-records')
  await tenure.getByRole('button', { name: 'Read the tenure records' }).click()
  await expect(tenure.getByTestId('tenure-records')).toContainText('A99999 · CP 7')
  await expect(tenure.getByTestId('tenure-signal-count')).toContainText('2 entries bear on an exception')
  await expect(tenure).not.toContainText('Never shown')
})

test('the block planner saves a BCTS expiry conflict and reopens the question after reload', async ({ page }) => {
  test.setTimeout(120_000)
  page.setDefaultTimeout(15_000)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await stubDataBc(page)
  await page.goto('/dev/forestry/block-planning?interface=guided')
  await page.getByTestId('block-planning-start').getByRole('button', { name: 'Open the sample' }).click()
  await page.getByRole('tab', { name: 'Review' }).click()

  const review = await openAllRules(page)
  const permits = review.getByRole('region', { name: 'BC cutting and road permits' })
  const operations = review.getByRole('region', { name: 'BC forest operations plans' })
  await choose(operations.getByRole('combobox', { name: /in a forest landscape area/ }), 'No')
  await choose(
    permits.getByRole('combobox', { name: /Under which agreement/ }),
    'BC Timber Sales, under a timber sale licence',
  )
  await choose(
    permits.getByRole('combobox', { name: /Did the timber sales manager make the forest operations map/ }),
    'Yes',
  )

  const expiry = review.getByRole('combobox', { name: /fall after its three-year operating period/ })
  const dates = review.getByRole('button', { name: /^Compare FOM expiry dates/ })
  const openDates = async () => {
    if ((await dates.getAttribute('aria-expanded')) !== 'true') await dates.click()
  }
  await openDates()
  await review.getByLabel('Review and comment closing date', { exact: true }).fill('2026-12-04')
  await review.getByLabel('Planned activity date', { exact: true }).fill('2029-12-05')
  await review.getByLabel('Portal expiry date (optional)', { exact: true }).fill('2029-12-04')
  await review
    .getByLabel('Source reference', { exact: true })
    .filter({ visible: true })
    .fill('FOM 3564 portal and November notice')
  await expect(expiry).toContainText('Not answered')
  await review.getByRole('button', { name: 'Use calculated answer', exact: true }).click()
  await expectSelected(expiry, 'true')

  await openDates()
  await review.getByLabel('Notice expiry date (optional)', { exact: true }).fill('2029-11-04')
  await review.getByRole('button', { name: 'Record date conflict', exact: true }).click()
  await expect(expiry).toContainText('Not answered')
  await openDates()
  const saved = review.getByText(/Notice expiry date 2029-11-04. Portal expiry date 2029-12-04/)
  await expect(saved).toContainText('FOM 3564 portal and November notice')

  // The planner batches writes. Wait for the conflict to reach the stored plan before reloading.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open('pgmaps-block-planning')
            open.onerror = () => reject(open.error)
            open.onsuccess = () => {
              const db = open.result
              const read = db.transaction('plans').objectStore('plans').get('current')
              read.onerror = () => {
                db.close()
                reject(read.error)
              }
              read.onsuccess = () => {
                db.close()
                const plan = read.result as Plan | undefined
                const block = plan?.blocks[0]
                const review = block && plan?.reviews[block.id]
                const facts = Object.values(review?.sets ?? {}).flatMap((set) => set.facts)
                resolve(facts.find((fact) => fact.id === 'bcts-fom-after-expiry'))
              }
            }
          }),
      ),
    )
    .toMatchObject({ value: null, evidence: expect.stringContaining('The expiry dates disagree') })
  await page.reload()
  await page.getByRole('tab', { name: 'Review' }).click()
  await openAllRules(page)
  await expect(expiry).toContainText('Not answered')
  await openDates()
  await expect(saved).toContainText('FOM 3564 portal and November notice')
  await expect(review.getByLabel('Portal expiry date (optional)', { exact: true })).toHaveValue('2029-12-04')
  await expect(review.getByLabel('Notice expiry date (optional)', { exact: true })).toHaveValue('2029-11-04')
})
