import { expect, test, type Page, type Route } from '@playwright/test'

/**
 * A case with a shape reads the ground under it with the block planner's reader and is offered
 * answers, each taken only by Use. ParcelMap BC is stubbed with nothing on the block and every other
 * layer holds nothing, so the land is offered as Crown land.
 */
const SHAPE = {
  type: 'Polygon',
  coordinates: [
    [
      [-122.7701, 53.99],
      [-122.7611, 53.99],
      [-122.7611, 53.995],
      [-122.7701, 53.995],
      [-122.7701, 53.99],
    ],
  ],
}

async function stubDataBc(page: Page) {
  let reads = 0
  await page.route('https://openmaps.gov.bc.ca/geo/pub/wfs*', async (route: Route) => {
    reads++
    await route.fulfill({ contentType: 'application/json', body: '{"type":"FeatureCollection","features":[]}' })
  })
  // Anything else the read asks of another host answers empty, never the live service.
  await page.route('https://services6.arcgis.com/**', (route) =>
    route.fulfill({ contentType: 'application/json', body: '{"features":[]}' }),
  )
  return () => reads
}

test('a case with a shape reads the ground, is offered answers it takes only on Use, and prints a summary', async ({
  page,
}) => {
  const reads = await stubDataBc(page)
  await page.goto('/dev/forestry/legal-review')
  // Imported as a block case, which starts on the releases the profile lists for today.
  await page.getByLabel('Import a GeoJSON file of shapes').setInputFiles({
    name: 'shaped.geojson',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ type: 'Feature', geometry: SHAPE, properties: { name: 'Shaped block' } })),
  })
  await page
    .getByRole('tab', { name: /Evidence/ })
    .first()
    .click()
  const ground = page.getByTestId('case-ground')
  await expect(ground.getByTestId('case-ground-read')).toHaveText('Read the ground')
  await ground.getByTestId('case-ground-read').click()
  await expect(ground.getByTestId('case-ground-offers')).toBeVisible({ timeout: 30_000 })
  expect(reads()).toBeGreaterThan(0)

  // The land is offered, and nothing is answered until Use.
  const land = ground.getByTestId('case-offer-land')
  const parcelUrl = 'https://catalogue.data.gov.bc.ca/dataset/4cf233c2-f020-4f7a-9b87-1923252fbc24'
  await expect(land).toContainText('Crown land')
  // What the answer rests on, with the layers it was read from, is behind the row's (i); a click pins it.
  await land.getByRole('button', { name: 'What the mapped answer rests on' }).click()
  await expect(page.getByRole('link', { name: /ParcelMap BC/ })).toHaveAttribute('href', parcelUrl)
  await page.keyboard.press('Escape')
  const caseReview = page.getByTestId('legal-review-case')
  await expect(caseReview.getByTestId('review-outcome')).toHaveAttribute('data-outcome', 'unanswered')
  await land.getByRole('button', { name: 'Use' }).click()
  await expect(land).toContainText('Used')
  // FRPA reaching Crown land is a law that applies, never a rule raised to check.
  await expect(caseReview.locator('[data-worklist="applies"] [data-applies="frpa-reach"]')).toBeVisible()
  await expect(caseReview.locator('[data-raised="frpa-reach"]')).toHaveCount(0)

  // The summary prints where the case stands and the answer with what it rests on.
  await page
    .getByRole('button', { name: /Save & export/ })
    .first()
    .click()
  const summary = page.getByTestId('legal-review-summary')
  const frame = summary.frameLocator('iframe')
  await expect(frame.locator('body')).toContainText(parcelUrl)
  // The standing is the paragraph the summary's document styles as its status (document-kit's class for the style).
  await expect(frame.locator('.dk-ps-SummaryStatus')).toContainText(/Not finished|Finished/)
  await expect(frame.getByText(/Mapped on \d{4}-\d{2}-\d{2}/).first()).toBeVisible()
})
