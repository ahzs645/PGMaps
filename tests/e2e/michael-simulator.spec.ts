import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
import { zipSync } from 'fflate'
import { choose } from './styled-select'

const url = '/dev/michael-simulator'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const time = (page: Page) => page.locator('input.ms-range')
const title = (page: Page) => page.locator('.mf-review h3')
const saveKey = 'pgmaps-michael-trip-v1'

test.use({ serviceWorkers: 'block', viewport: { width: 1380, height: 900 }, reducedMotion: 'reduce' })
test.beforeEach(async ({ page }) => {
  test.setTimeout(160000)
  await page.addInitScript(() => {
    localStorage.setItem('pgmaps-michael-renderer', 'own')
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined })
  })
})

// Generate a valid photo in memory. These tests never need the source footage.
async function chooseStills(page: Page, times = [1038, 1100]) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 360
    const c = canvas.getContext('2d')!
    c.fillStyle = '#8bd4ff'
    c.fillRect(0, 0, 640, 360)
    c.fillStyle = '#564334'
    c.beginPath()
    c.moveTo(0, 229)
    c.lineTo(407, 104)
    c.lineTo(640, 194)
    c.lineTo(640, 360)
    c.lineTo(0, 360)
    c.fill()
    return canvas.toDataURL('image/jpeg').split(',')[1]
  })
  const jpg = Buffer.from(data, 'base64')
  const files = Object.fromEntries(times.map((t) => ['frames/' + t + '.jpg', jpg]))
  const bytes = zipSync(files, { level: 0 })
  await page
    .getByLabel('Open matched stills')
    .setInputFiles({ name: 'frames.zip', mimeType: 'application/zip', buffer: Buffer.from(bytes) })
  await expect(page.locator('.mf-image canvas')).toBeVisible()
  await expect(page.locator('.mf-strip canvas')).toHaveCount(times.length)
}

test('a frame link opens its specified subject, saves a holdout and restores it on the same still', async ({
  page,
}) => {
  await page.goto(url + '?view=photos&t=1038&feature=ref-1038-playa', { waitUntil: 'domcontentloaded' })
  await expect(title(page)).toHaveText('Dry lake in the distance', { timeout: 60000 })
  await chooseStills(page)
  await expect(title(page)).toHaveText('Dry lake in the distance')
  await button(page, 'Add mark').click()
  await page.getByLabel('Mark a spot on the frame').click({ position: { x: 120, y: 94 } })
  await page.getByLabel('Detail name').fill('Distant peak')
  await page.getByLabel('Evidence or uncertainty').fill('Test only')
  await choose(page.getByLabel('Use in camera fit'), { value: 'check' })
  await page.getByLabel('Latitude and longitude').fill('37.215, -117.1001')
  await button(page, 'Use coordinates').click()
  await button(page, 'Keep link').click()
  await expect(title(page)).toHaveText('Distant peak')
  const pending = page.waitForEvent('download')
  await button(page, 'Save links').click()
  const path = await (await pending).path()
  const bytes = await readFile(path)
  const geo = JSON.parse(bytes.toString('utf8'))
  expect(geo.features.length).toBeGreaterThan(139)
  expect(geo.features.at(-1)).toMatchObject({
    properties: { time: 1038, use: 'check', title: 'Distant peak' },
    geometry: { coordinates: [-117.1001, 37.215] },
  })
  await button(page, 'Remove Distant peak').click()
  await button(page, 'Remove').click()
  await expect(page.locator('.mf-files')).toContainText('0 personal')
  await page
    .getByLabel('Open frame links')
    .setInputFiles({ name: 'points.geojson', mimeType: 'application/geo+json', buffer: bytes })
  await expect(page.locator('.mf-files')).toContainText('1 personal')
  await button(page, 'Next matched frame').click()
  await expect(page.getByLabel('Jump to film time')).toHaveValue('18:20')
  await button(page, 'Previous matched frame').click()
  await button(page, 'Match terrain').click()
  await expect(button(page, 'Keep camera')).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('dialog')).toContainText('All pairs are check points')
  await button(page, 'Edit pairs').click()
  await button(page, 'Show in replay').click()
  await expect(time(page)).toHaveValue('1038')
})

test('the map distinguishes a shot from the mower, and seeks from elevation by keyboard', async ({ page }) => {
  await page.goto(url + '?t=1100&map=1', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.ms-picked')).toHaveText('Clown Motel', { timeout: 60000 })
  await button(page, 'View linked frames').click()
  await expect(page.getByLabel('Jump to film time')).toHaveValue('18:20')
  await expect(page.locator('.mf-review')).toContainText(/cemetery/i)
  await page.keyboard.press('Escape')
  await button(page, 'Elevation profile').click()
  const chart = page.getByLabel('Elevation on the reconstructed ride')
  await chart.hover({ position: { x: 97, y: 29 } })
  await expect(page.locator('.ms-height-pin')).toBeAttached()
  await expect(time(page)).toHaveValue('1100')
  await chart.press('End')
  await chart.press('Enter')
  await expect(time(page)).toHaveValue('2263')
  await chart.press('Home')
  await chart.press('Enter')
  await expect(time(page)).toHaveValue('132')
  await choose(page.getByLabel('Find a stop'), { label: /Snow camp/i })
  await expect(page.locator('.ms-journal')).toContainText('Approximate area')
  await button(page, 'View linked frames').click()
  await expect(page.locator('.mf-review')).toContainText(/snow|fir|tent|camp/i)
})

test('on a phone, pitching a practice tent leaves the drive checkpoint unchanged', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 })
  const task = page.getByLabel('Current task')
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await expect(task).toContainText('Start in neutral', { timeout: 60000 })
  await task.getByRole('button', { name: /Start engine/ }).click()
  await task.getByRole('button', { name: /Low gear/ }).click()
  await expect(task).toBeHidden()
  const saved = () => page.evaluate((key) => localStorage.getItem(key), saveKey)
  await expect.poll(saved).toBeTruthy()
  await page.goto(url + '?practice=epoxy&task=1', { waitUntil: 'domcontentloaded' })
  await expect(task).toContainText('Behind the mower', { timeout: 60000 })
  const original = await saved()
  await task.getByRole('button', { name: /Behind the mower/ }).click()
  for (let i = 0; i < 4; i++) await task.locator('.ms-footprint [data-state="next"]').click()
  await expect(task.locator('.ms-footprint')).toBeHidden()
  await expect(task).toBeVisible()
  expect(await saved()).toBe(original)
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.ms-gear')).toBeVisible({ timeout: 60000 })
  await expect(task).toBeHidden()
})

test('the same pin opens both visits and keeps the correct still beside a mobile replay', async ({ page }) => {
  await page.goto(url + '?view=photos&t=2317&feature=ref-2317-luxor', { waitUntil: 'domcontentloaded' })
  await expect(title(page)).toHaveText('Luxor pyramid', { timeout: 60000 })
  await expect(button(page, 'Map or caption · 7')).toBeEnabled()
  await chooseStills(page, [2317, 2400])
  await expect(button(page, 'Map or caption · 0')).toBeDisabled()
  await button(page, 'By place').click()
  const crops = page.locator('.mf-spot-row button')
  await expect(crops).toHaveCount(2)
  await expect(crops.locator('canvas')).toHaveCount(2)
  await expect(crops.first()).toContainText('38:37')
  await expect(crops.last()).toContainText('40:00')
  await crops.last().click()
  await expect(title(page)).toHaveText('Luxor in the epilogue')
  await button(page, 'Show in replay').click()
  await expect(time(page)).toHaveValue('2400')
  await page.setViewportSize({ width: 390, height: 844 })
  const still = page.locator('.ms-still canvas')
  await expect(still).toBeVisible()
  await page.keyboard.press('m')
  await expect(button(page, 'Show matched still')).toBeVisible()
  await button(page, 'Show matched still').click()
  await expect(still).toBeVisible()
  await button(page, 'Hide matched still').click()
  await button(page, 'Close route map').click()
  await expect(still).toBeVisible()
  await button(page, 'Open matched frame at 40:00').click()
  await expect(title(page)).toHaveText('Luxor in the epilogue')
})
