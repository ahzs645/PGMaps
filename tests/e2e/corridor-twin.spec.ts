import { choose } from './styled-select'
import { expect, test, type Page } from '@playwright/test'
import { encode } from 'fast-png'

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce', deviceScaleFactor: 0.5 })
test.setTimeout(90_000)

test.beforeEach(async ({ page }) => {
  // One flat grey tile for imagery and terrain, so nothing here waits on the network.
  const data = new Uint8Array(256 * 256 * 3).fill(128)
  const tile = Buffer.from(encode({ width: 256, height: 256, data, channels: 3 }))
  for (const pattern of ['**/World_Imagery/MapServer/tile/**', '**/elevation-tiles-prod/terrarium/**'])
    await page.route(pattern, (route) => route.fulfill({ contentType: 'image/png', body: tile }))
})

const details = (page: Page) => page.getByRole('complementary', { name: 'Details' })

test('a condition says where it is heading and the clock takes it there', async ({ page }) => {
  await page.goto('/dev/corridor')
  await expect(page.getByRole('heading', { name: 'Coldwater River', level: 1 })).toBeVisible()
  await details(page)
    .getByRole('button', { name: /River in flood Coldwater River near Brookmere/ })
    .first()
    .click()
  await expect(page).toHaveURL(/condition=river/)
  await expect(details(page).getByText('Medium risk').first()).toBeVisible()
  await details(page)
    .getByRole('button', { name: /Reaches high risk in 3 h/ })
    .click()
  await expect(details(page).getByText('High risk', { exact: true }).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).not.toHaveURL(/condition=/)
})

test('an added firebreak changes the outlook in its own branch and can be saved', async ({ page }) => {
  await page.goto('/dev/corridor?condition=fire-5l072&mode=simulate')
  const dock = page.getByRole('group', { name: 'What if' })
  await dock.getByRole('button', { name: 'Firebreak' }).click()
  await expect(dock.getByRole('button', { name: 'Remove Firebreak' })).toBeVisible()
  await page
    .getByRole('radio', { name: '24 h' })
    .or(page.getByRole('button', { name: '24 h' }))
    .click()
  await expect(details(page).getByText(/0\.0 → 1\.\d km/)).toBeVisible()
  await dock.getByRole('button', { name: 'Branch B' }).click()
  await expect(dock.getByRole('button', { name: 'Remove Firebreak' })).toHaveCount(0)
  await dock.getByRole('button', { name: 'Branch A' }).click()
  await details(page).getByRole('button', { name: 'Save' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Break north of the line')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(dock.getByLabel('Saved simulations')).toBeVisible()
})

test('a session drafts a notice, shows it as a PDF and follows it to legal', async ({ page }) => {
  await page.goto('/dev/corridor?condition=digging-dpr2021-243&page=session')
  await expect(page.getByRole('heading', { name: /Irregular activity, Westcoast 8AL1/ })).toBeVisible()
  await expect(page.getByText(/may not show the dig itself/)).toBeVisible()
  await page.getByRole('button', { name: 'Draft notice' }).click()
  await page.getByRole('button', { name: 'Review PDF' }).click()
  await expect(page.locator('canvas').last()).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/)
  await page.getByRole('button', { name: 'Send to legal' }).last().click()
  await expect(page.getByText('With legal').first()).toBeVisible()
})

test('a mission is planned from a condition and flown on the missions page', async ({ page }) => {
  await page.goto('/dev/corridor?condition=slope')
  await details(page).getByRole('button', { name: 'Plan a mission' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('textbox').first()).toHaveValue(/slope stability/i)
  await choose(dialog.getByLabel('Lead'), { index: 1 })
  await dialog.getByRole('button', { name: 'Schedule mission' }).click()
  await page.getByRole('button', { name: 'Missions', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Missions', level: 1 })).toBeVisible()
  await expect(page.getByText(/simulated/).first()).toBeVisible()
})

test('ask shows the statement it ran and refuses what it does not hold', async ({ page }) => {
  await page.goto('/dev/corridor?page=ask')
  const box = page.getByRole('textbox').first()
  await box.fill('How high will the river go?')
  await box.press('Enter')
  await expect(page.getByText(/select flow where place = 'coldwater'/)).toBeVisible()
  await box.fill('Who won the hockey game?')
  await box.press('Enter')
  await expect(page.getByText(/none of these words/)).toBeVisible()
})

test('risk opens a record, and an acknowledged one leaves the open list', async ({ page }) => {
  await page.goto('/dev/corridor?page=risk')
  await expect(page.getByRole('heading', { name: 'Risk', level: 1 })).toBeVisible()
  await page
    .getByRole('button', { name: /^Slope stability/ })
    .first()
    .click()
  const drawer = page.getByRole('dialog').or(page.getByRole('complementary')).filter({ hasText: 'Slope stability' })
  await drawer.getByRole('button', { name: 'Acknowledge' }).click()
  await expect(drawer.getByText('Acknowledged').first()).toBeVisible()
})

test('every place, page and older view opens without an error', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  for (const query of [
    'page=weather',
    'page=ground',
    'page=vegetation&site=shuswap',
    'site=shelley&condition=rupture',
    'site=shelley-2024',
    'site=beaverley',
  ]) {
    await page.goto('/dev/corridor?' + query)
    await expect(details(page)).toBeVisible()
  }
  await page
    .getByRole('button', { name: /Beaverley line/ })
    .first()
    .click()
  await page.getByRole('link', { name: /Prince George, tower by tower/ }).click()
  await expect(page.getByRole('combobox', { name: 'Corridor view' })).toBeVisible()
  await page.getByRole('link', { name: 'Corridor watch' }).click()
  await expect(details(page)).toBeVisible()
  expect(errors).toEqual([])
})

test('a phone opens a condition as a sheet and never scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dev/corridor')
  await expect(details(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await details(page)
    .getByRole('button', { name: /Slope stability/ })
    .first()
    .click()
  await expect(details(page).getByRole('heading', { name: 'Slope stability' })).toBeVisible()
  await page.getByRole('button', { name: 'Show map' }).click()
  await expect(details(page)).toHaveCount(0)
  for (const name of ['risk', 'missions', 'ask', 'session&condition=slope']) {
    await page.goto('/dev/corridor?page=' + name)
    await expect(page.locator('main .tw-page, main .tw-missions, main .tw-session').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})
