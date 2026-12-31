import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import { sampleTrip } from '../../src/lib/tripOptions/sample'

const GUIDES = [
  { id: 'lakes', title: 'The lakes', file: 'pages/Lakes.html' },
  { id: 'notes', title: 'Notes', file: 'Notes.md' },
]

test('a place, an hour and a line are found on the map from their rows', async ({ page }) => {
  test.setTimeout(60000)
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).click()
  const marked = page.getByTestId('marked')

  await page.getByRole('tab', { name: 'Places' }).click()
  await page.getByLabel('Area').click()
  await page.getByRole('option', { name: 'Barkerville and Bowron' }).click()
  const place = page.getByTestId('place-barkerville')
  await place.click()
  await expect(place).toHaveAttribute('aria-pressed', 'true')
  await expect(marked).toContainText('Barkerville')
  await expect(page.getByRole('button', { name: /^Day 2/ })).toBeVisible()
  // A second click lets go of it. The pointer is still on the row, so the ring stays without its name.
  await place.click()
  await expect(place).toHaveAttribute('aria-pressed', 'false')
  await expect(marked).not.toContainText('Barkerville')

  await place.click()
  await page.getByRole('button', { name: /^Day 2/ }).click()
  await expect(page).toHaveURL(/view=days&day=2/)
  // The legend names what this day draws, and follows to the next view.
  const legend = page.getByRole('group', { name: 'Legend' })
  await expect(legend).toContainText('Place, in the order of the day')
  const hour = page.getByRole('button', { name: /Walk the historic town/ })
  await hour.click()
  await expect(hour).toHaveAttribute('aria-pressed', 'true')
  await expect(marked).toContainText('Barkerville')

  await page.getByRole('tab', { name: 'Travel' }).click()
  await page.getByRole('button', { name: 'Shuttle bus', exact: true }).first().click()
  await expect(page).toHaveURL(/line=Shuttle/)
  await expect(legend).toContainText('Shuttle bus')
  await expect(legend).not.toContainText('in the order of the day')
  await page.getByTestId('line').getByRole('button', { name: 'Wells bus stop' }).click()
  await expect(page.getByTestId('station')).toBeVisible()

  await page.getByRole('button', { name: 'Total: open the receipt' }).click()
  await page.getByRole('button', { name: 'Lodging', exact: true }).click()
  await page
    .getByRole('button', { name: /Two nights/ })
    .first()
    .click()
  await expect(page).toHaveURL(/decision=stay/)
})

test('the settings lie over the page and the trip goes out from the head', async ({ page }) => {
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).click()
  await page.getByRole('tab', { name: 'Days' }).click()

  await page.getByRole('button', { name: 'Trip settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Trip settings' })
  const party = settings.getByTestId('party')
  const before = await party.innerText()
  await settings.getByRole('button', { name: 'One person more' }).click()
  await expect(party).not.toHaveText(before)
  await settings.getByRole('tab', { name: 'Currency' }).click()
  await expect(settings.getByRole('region', { name: 'Exchange rates' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  // What was open under it still is.
  await expect(page.getByRole('tab', { name: 'Days' })).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('button', { name: 'Take it with you' }).click()
  const saved = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /JSON only/ }).click()
  expect((await saved).suggestedFilename()).toMatch(/\.json$/)
})

test('every guide, comparison and option can be read in one window', async ({ page }) => {
  test.setTimeout(60000)
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).waitFor()
  // The example again, as a package with two guide pages.
  const trip = { ...sampleTrip(), id: 'guides-test', guides: GUIDES }
  const packed = zipSync({
    'trip/trip-options.json': strToU8(JSON.stringify(trip)),
    'trip/pages/Lakes.html': strToU8(
      `<h1>Lakes</h1><a href="../Notes.md">Notes</a><p id="kept"></p>
       <script>try { localStorage.length; kept.textContent = 'reached' } catch { kept.textContent = 'kept out' }</script>`,
    ),
    'trip/Notes.md': strToU8('# Packing\n\nBring a [map](pages/Lakes.html).'),
  })
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'trip.zip', mimeType: 'application/zip', buffer: Buffer.from(packed) })

  await page.getByRole('button', { name: 'See everything' }).click()
  const window = page.getByRole('dialog')
  await window.getByTestId('library-guide-lakes').click()
  const frame = page.frameLocator('iframe')
  await expect(frame.getByRole('heading', { name: 'Lakes' })).toBeVisible()
  await expect(frame.locator('#kept')).toHaveText('kept out')
  // A click in the first moments of a new frame can be lost by the browser, so it is made until the page answers.
  await expect(async () => {
    await frame.getByRole('link', { name: 'Notes' }).click({ timeout: 1000 })
    await expect(window.getByRole('heading', { name: 'Packing' })).toBeVisible({ timeout: 2000 })
  }).toPass({ timeout: 15000 })

  await window.getByRole('button', { name: 'All guides and options' }).click()
  await window.getByRole('textbox', { name: 'Search guides and options' }).fill('cold water')
  await window.getByRole('button', { name: /^Bowron Lake/ }).click()
  await expect(window.getByRole('article', { name: 'Bowron Lake' })).toBeVisible()
  await page.goBack()
  await expect(window.getByRole('textbox', { name: 'Search guides and options' })).toHaveValue('cold water')
})

test('a guide is drawn from its parts, and all of it can be reached', async ({ page }) => {
  await page.goto('/dev/trip-options/')
  await page.getByRole('button', { name: 'Try the example' }).waitFor()
  const card = (n: number) => ({
    title: `Lake ${n}`,
    text: 'Cold and clear.',
    price: { amount: 10 },
    facts: [['Shore', n % 2 ? 'Sand' : 'Stones']],
    ...(n === 1 ? { steps: [{ title: 'Walk down', by: 'walk' }] } : {}),
  })
  const parts = [
    { type: 'sum', title: 'Rides', label: 'Bus', price: { amount: 20 }, choices: [{ label: 'Walk back', change: -5 }] },
    {
      type: 'cards',
      id: 'lakes',
      title: 'Lakes',
      filters: ['Shore'],
      cards: Array.from({ length: 18 }, (_, n) => card(n)),
    },
    { type: 'text', id: 'last', title: 'Tickets', text: 'Buy them at the gate.', fold: true },
  ]
  const trip = { ...sampleTrip(), id: 'parts-test', guides: [{ id: 'made', title: 'Made of parts', parts }] }
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'trip-options.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(trip)),
    })
  await page.getByRole('button', { name: 'See everything' }).click()
  const window = page.getByRole('dialog')
  await window.getByTestId('library-guide-made').click()

  await expect(window.getByTestId('guide-sum')).toContainText('$20')
  await window.getByText('Walk back').click()
  await expect(window.getByTestId('guide-sum')).toContainText('$15')

  // The window scrolls, not the page behind it, and the contents stay beside what is read.
  const fold = window.getByRole('button', { name: 'Tickets' }).last()
  await expect(fold).not.toBeInViewport()
  await window.getByTestId('guide-card').first().hover()
  await page.mouse.wheel(0, 9000)
  await expect(fold).toBeInViewport()
  await expect(window.getByRole('navigation', { name: 'In this guide' })).toBeInViewport()
  await fold.click()
  await expect(window.getByText('Buy them at the gate.')).toBeVisible()

  await window.getByRole('combobox', { name: 'Shore' }).click()
  await page.getByRole('option', { name: 'Sand' }).click()
  await expect(window.getByTestId('guide-card')).toHaveCount(9)
  await window.getByRole('button', { name: 'Show 1 step' }).click()
  await expect(window.getByText('Walk down')).toBeVisible()
})
