import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strToU8, zlibSync } from 'fflate'

type ShareEnvelope = { v: 1; kind: string; data: object }

/** The documented link form, written out here: Playwright cannot import the app's module (it reads JSON). */
const shareLink = (envelope: ShareEnvelope) =>
  'https://pgmaps.ahmadjalil.com/s#share=v1.' +
  Buffer.from(zlibSync(strToU8(JSON.stringify(envelope)), { level: 9 })).toString('base64url')

const trip = (stops: object[], extra = {}): ShareEnvelope => ({
  v: 1,
  kind: 'trip-plan',
  data: { id: 'demo-trip', name: 'City day', startDate: '2027-06-01', days: [{ id: 'day-1', stops }], ...extra },
})
const hall = { id: 'hall', name: 'City Hall', at: [-122.7497, 53.9129], time: '10:00' }
const park = { id: 'park', name: 'Fort George Park', at: [-122.734, 53.9135] }
const lunch = { id: 'lunch', name: 'Lunch', at: [-122.745, 53.916], note: 'Patio if it is sunny' }

/** The link as sent, on the site under test. */
const local = (envelope: ShareEnvelope) => '/s' + new URL(shareLink(envelope)).hash

const stops = (page: Page) => page.getByTestId('trip-stop')
const pins = (page: Page) => page.getByTestId('trip-pin')

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) =>
    route.request().url().endsWith('/style.json')
      ? route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'base', type: 'background' }] } })
      : route.abort(),
  )
})

test('opens a trip link as a preview, saves it, and adds what a newer copy brings', async ({ page }) => {
  await page.goto(local(trip([hall, park])))
  await expect(page).toHaveURL(/\/trips$/)
  await expect(page.getByTestId('shared-trip')).toBeVisible()
  await expect(pins(page)).toHaveCount(2)
  await expect(page.getByLabel('City Hall done')).toBeDisabled()

  await page.getByRole('button', { name: 'Save to my trips' }).click()
  await expect(page).toHaveURL(/trip=demo-trip/)
  await page.getByLabel('City Hall done').check()
  await page.reload()
  await expect(page.getByLabel('City Hall done')).toBeChecked()

  // The same trip back from someone who added a stop, opened while this page is up.
  await page.evaluate((hash) => (window.location.hash = hash), new URL(shareLink(trip([hall, park, lunch]))).hash)
  await expect(page.getByText('This copy adds 1 stop and marks 0 of yours done.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Add to my copy' }).click()
  await expect(stops(page)).toHaveCount(3)
  await expect(page.getByLabel('City Hall done')).toBeChecked()

  await page.goto(local(trip([hall])))
  await expect(page.getByText('Your copy has every stop in this one.')).toBeVisible()
  await page.getByRole('button', { name: 'Keep mine as it is' }).click()
  await expect(stops(page)).toHaveCount(3)
})

test('plans a trip from nothing and shares a link that opens the same trip', async ({ page, browser }) => {
  await page.goto('/trips')
  await page.getByLabel('Name of the new trip').fill('Weekend')
  await page.getByRole('button', { name: 'Start' }).click()

  const place = page.getByLabel('A BC address or place, a coordinate or a Google Maps link')
  await place.fill('37.56636, 126.97806')
  await place.press('Enter')
  await page.getByLabel('Name of the stop').fill('Seoul City Hall')
  await page.getByRole('button', { name: 'Add stop' }).click()
  await expect(pins(page)).toHaveCount(1)

  await page.getByRole('button', { name: 'Add a day' }).click()
  await page.getByRole('button', { name: 'Pick on the map' }).click()
  await page
    .locator('.maplibregl-canvas')
    .first()
    .click({ position: { x: 300, y: 200 } })
  await page.getByLabel('Name of the stop').fill('Picked')
  await page.getByRole('button', { name: 'Add stop' }).click()
  await expect(page.getByRole('region', { name: 'Day 2' }).getByTestId('trip-stop')).toHaveText(/Picked/)

  await page.getByRole('button', { name: '1. Picked' }).click()
  await page.getByLabel('Note').fill('Two words')
  await page.getByLabel('Time').fill('14:30')
  await page.getByRole('button', { name: 'Options for Picked' }).click()
  await page.getByRole('menuitem', { name: 'Move to day 1' }).click()
  await expect(page.getByRole('region', { name: 'Day 1' }).getByTestId('trip-stop')).toHaveCount(2)

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Share file' }).click(),
  ])
  const envelope = JSON.parse(await readFile(await download.path(), 'utf8')) as ShareEnvelope
  expect(JSON.stringify(envelope)).toContain('"note":"Two words"')

  const other = await browser.newPage()
  await other.goto(local(envelope))
  await expect(other.getByTestId('trip-stop')).toHaveCount(2)
  await expect(other.getByRole('button', { name: '2. Picked' })).toContainText('14:30')
  await other.close()
})

test('Mini maps takes a trip link, lists saved trips, and a bad link says so', async ({ page }) => {
  await page.goto('/mini-maps')
  await page.getByLabel('Package link').fill(shareLink(trip([hall, park])))
  await page.getByRole('button', { name: 'Open link' }).click()
  await page.getByRole('button', { name: 'Save to my trips' }).click()
  await page.goto('/mini-maps')
  await page.getByRole('link', { name: /City day/ }).click()
  await expect(stops(page)).toHaveCount(2)

  await page.goto('/trips')
  await page.getByLabel('Trip link').fill('https://example.org/s#share=v1.abc')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('This trip could not be opened')
})

test('a list link still opens the library', async ({ page }) => {
  await page.goto(local({ v: 1, kind: 'library-list', data: { id: 'abc', name: 'Lakes', items: [] } }))
  await expect(page).toHaveURL(/\/s$/)
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
})

test('on a phone, picking a place moves the sheet away and brings it back to name the stop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(local(trip([hall, park])))
  await page.getByRole('button', { name: 'Save to my trips' }).click()

  await pins(page).first().click()
  // Shown above the sheet, not behind it.
  await expect
    .poll(async () => (await pins(page).first().boundingBox())?.y ?? Infinity, { timeout: 15_000 })
    .toBeLessThan(260)

  await page.getByRole('button', { name: 'Pick on the map' }).click()
  await expect(page.getByText('Tap the map to place the stop')).toBeInViewport()
  await page.waitForTimeout(600) // the sheet's own slide
  await page
    .locator('.maplibregl-canvas')
    .first()
    .click({ position: { x: 200, y: 600 } })
  await page.getByLabel('Name of the stop').fill('Riverside')
  await expect(page.getByRole('button', { name: 'Add stop' })).toBeInViewport()
  await page.getByRole('button', { name: 'Add stop' }).click()
  await expect(stops(page)).toHaveCount(3)
})
