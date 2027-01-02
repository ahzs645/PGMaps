import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { choose, selectTriggers } from './styled-select'

test.use({ serviceWorkers: 'block', actionTimeout: 25000, navigationTimeout: 100000 })
test.setTimeout(120000)
const path = '/dev/forestry/road-radio'
test.beforeEach(async ({ page }) => {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({
      json: { version: 8, sources: {}, layers: [], glyphs: 'https://road-radio.invalid/{fontstack}/{range}.pbf' },
    }),
  )
  await page.route('https://road-radio.invalid/**', (route) => route.fulfill({ body: Buffer.alloc(0) }))
})

test('radio catalogue keeps disagreements and exports the filtered map positions', async ({ page }) => {
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  await page.getByLabel('Find a road or label').fill('Kluskus 500')
  await expect(page.getByText('Names · 1', { exact: true })).toBeVisible()
  await page.getByText('Kluskus 500 Road', { exact: true }).click()
  await expect(page.getByText(/District copy · RR-18/)).toBeVisible()
  await page.getByText('Show printed label M15-007').click()
  await expect(page.getByText(/Dot marks printed map text/)).toBeVisible()
  await page
    .getByRole('button', { name: /Open table/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Table options' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /Download CSV/ }).click()
  const csv = await readFile(await (await download).path(), 'utf8')
  expect(csv).toContain('M15-007')
  expect(csv).toContain('RR-24')
  expect(csv).toContain('RR-18')
  expect(csv).not.toContain('Marilla')
})

test('field observations can be saved, transferred and removed independently', async ({ page }) => {
  await page.goto(path + '?district=DPG', { waitUntil: 'domcontentloaded' })
  const notes = page.getByRole('tab', { name: 'My notes' })
  await notes.click()
  await page.getByRole('button', { name: 'Add observation' }).click()
  await page.getByLabel('Road or location').fill('Example road')
  await choose(selectTriggers(page).nth(1), 'RR-12')
  await page.getByLabel('Source or sign details').fill('Test observation at km 1')
  await page.locator('#radio-0').fill('-122.7')
  await page.locator('#radio-1').fill('53.9')
  await page.locator('#rr-fromKm').fill('1')
  await page.locator('#rr-toKm').fill('2.5')
  await choose(selectTriggers(page).nth(2), 'Different channel')
  await choose(selectTriggers(page).nth(3), 'other')
  const photo = await page.locator('#radio-road').screenshot()
  await page
    .locator('input[type=file][accept*="image/jpeg"]')
    .setInputFiles({ name: 'sign.png', mimeType: 'image/png', buffer: photo })
  await expect(page.getByAltText('Saved observation')).toBeVisible()
  await page.getByRole('button', { name: 'Save observation' }).click()
  await expect(page.getByText('1 saved in this browser')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export notes' }).click()
  const backup = await readFile(await (await download).path())
  expect(JSON.parse(backup.toString()).notes[0]).toMatchObject({
    district: 'DPG',
    channel: 'RR-12',
    point: [-122.7, 53.9],
    sign: 'other',
    finding: 'Different channel',
    fromKm: 1,
    toKm: 2.5,
    photo: expect.stringMatching(/^data:image\/jpeg/),
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Example road')).toHaveCount(0)
  await notes.click()
  await page.getByText('Example road', { exact: true }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm remove' }).click()
  await expect(page.getByText('0 saved in this browser')).toBeVisible()
  await page
    .locator('input[type=file][accept=".json"]')
    .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backup })
  await expect(page.getByText('1 saved in this browser')).toBeVisible()
  await expect(page.getByText('Test observation at km 1')).toBeVisible()
  expect(page.url()).not.toContain('note-')
})

test('phone layout can switch from the channel list to the planning maps and archive', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  await page.getByRole('tab', { name: 'Channels' }).click()
  await expect(page.getByLabel('Search federal channels')).toBeInViewport()
  await page.getByLabel('Search federal channels').fill('rr12')
  await expect(page.getByText(/1 of 49 channels/)).toBeVisible()
  await page.getByRole('button', { name: 'Find on maps' }).click()
  await expect(page).toHaveURL(/channel=RR-12/)
  await page.getByRole('tab', { name: 'Guide' }).click()
  await page.getByText('Quesnel archive', { exact: true }).click()
  await page.getByLabel('Search historical records').fill('Weldwood 2')
  await expect(page.getByText(/Garner Road/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('layers show marker provenance and restore a local pack without publishing it', async ({ page }) => {
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  const layers = page.getByRole('tab', { name: 'Layers' })
  await layers.click()
  for (const name of ['Kilometre markers', 'Radio signs', 'Historical assignments', 'Field verification']) {
    const toggle = page.getByRole('checkbox', { name: new RegExp(name) })
    await toggle.check()
    await expect(toggle).toBeChecked()
  }
  await expect(page.getByText('Zoom to Kootenay Lake')).toBeVisible()
  await expect(page.getByLabel('Comparison year')).toBeVisible()
  const file = process.env.RADIO_GEOMETRY ?? {
    name: 'sample.geojson',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        type: 'FeatureCollection',
        version: 1,
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [-123, 54],
                [-122.7, 53.9],
              ],
            },
            properties: {
              kind: 'road',
              sheet: 12,
              id: '12-road-1',
              channel: 'RR-01',
              date: '2022-03-03',
              status: 'Candidate',
              labels: [],
              method: 'Test',
            },
          },
        ],
      }),
    ),
  }
  await page.locator('input[type=file][accept*=".geojson"]').setInputFiles(file)
  await expect(page.getByText(/shapes loaded/)).toBeVisible({ timeout: 40000 })
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export GeoJSON' }).click()
  const parsed = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(parsed.features.length).toBeGreaterThan(0)
  const [x, y] = parsed.features.find((f: { properties: { kind: string } }) => f.properties.kind === 'road').geometry
    .coordinates[0]
  await page.locator('#lookup-0').fill(String(x))
  await page.locator('#lookup-1').fill(String(y))
  await page.getByRole('button', { name: 'Look up', exact: true }).click()
  await expect(page.getByText(/ · 0 m · /).first()).toBeVisible()
  const kml = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export KML' }).click()
  expect((await readFile(await (await kml).path(), 'utf8')).includes('<LineString>')).toBeTruthy()
  if (process.env.RADIO_GEOMETRY)
    expect(parsed.features.some((f: { properties: { kind: string } }) => f.properties.kind === 'zone')).toBeTruthy()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await layers.click()
  await expect(page.getByText(/shapes loaded/)).toBeVisible({ timeout: 40000 })
  await page.getByRole('button', { name: 'Remove local geometry' }).click()
  await expect(page.getByText('Open geometry pack')).toBeVisible()
})
