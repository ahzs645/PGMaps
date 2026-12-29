import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8, strToU8 } from 'fflate'
import { storedZipParts } from '../../src/lib/storedZip'

const fixture = 'tests/fixtures/example.pgmaps.zip'
const link = 'https://packages.example.org/trails.zip'

test.beforeEach(async ({ page }) => {
  // Real local vector tiles over an empty style. Tests require no tile server.
  await page.route(/^https:\/\//, (route) =>
    route.request().url().endsWith('/style.json')
      ? route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'base', type: 'background' }] } })
      : route.abort(),
  )
})

async function mapRevision(revision: number, source = fixture) {
  const files = unzipSync(await readFile(source))
  const manifest = JSON.parse(strFromU8(files['manifest.json']))
  files['manifest.json'] = strToU8(JSON.stringify({ ...manifest, revision }))
  return {
    name: 'renamed.zip',
    mimeType: 'application/zip',
    buffer: Buffer.concat(storedZipParts(files, 1000000, 'Too large')),
  }
}

test('reviews a link against a local ZIP, updates in place and protects newer or identical copies', async ({
  page,
}) => {
  test.setTimeout(60000)
  await page.setViewportSize({ width: 390, height: 844 })
  const original = await mapRevision(1)
  const next = await mapRevision(2, 'tests/fixtures/indexed.pgmaps.zip')
  let downloads = 0
  await page.route(link, (route) => {
    downloads++
    return route.fulfill({ body: next.buffer, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.goto('/mini-maps')
  const upload = page.getByLabel('Mini map ZIP files')
  const back = page.getByRole('button', { name: 'Back to Mini maps' })
  const saved = page.getByRole('button', { name: /^Trail sample/ })
  const dialog = page.getByRole('dialog')
  const openLink = page.getByRole('button', { name: 'Open link' })
  await upload.setInputFiles(original)
  await back.click()
  await page.getByRole('button', { name: /Make default.*Trail sample/ }).click()
  await page.getByLabel('Package link').fill(link)
  await openLink.click()
  await expect(dialog).toContainText('Revision 1 · Default')
  await expect(dialog).toContainText('Revision 2')
  await expect(dialog).toContainText('Added search and table')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(saved).toContainText('Rev. 1')
  await openLink.click()
  await dialog.getByRole('button', { name: 'Update existing' }).click()
  await expect(page.getByRole('button', { name: 'Search this map' })).toBeVisible()
  await back.click()
  await page.reload()
  await expect(saved).toHaveCount(1)
  await expect(saved).toContainText('Rev. 2')
  await expect(page.getByRole('button', { name: /Clear default.*Trail sample/ })).toBeVisible()
  await upload.setInputFiles(original)
  await expect(dialog).toContainText('You have a newer map')
  await expect(dialog.getByRole('button', { name: /Update|Replace/ })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Keep both' }).click()
  await back.click()
  await expect(saved).toHaveCount(2)
  await upload.setInputFiles(next)
  await expect(dialog).toContainText('Already saved')
  await expect(dialog.getByRole('button', { name: 'Keep both' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Open saved map' }).click()
  await back.click()
  await expect(saved).toHaveCount(2)
  await upload.setInputFiles(await mapRevision(3))
  await dialog.getByRole('button', { name: /Copy .*Revision 1/ }).click()
  await dialog.getByRole('button', { name: 'Update existing' }).click()
  await back.click()
  await expect(saved).toHaveCount(2)
  await expect(saved.filter({ hasText: 'Rev. 3' })).toHaveCount(1)
  await expect(saved.filter({ hasText: 'Rev. 2' })).toHaveCount(1)
  expect(downloads).toBe(2)
})

test('a second tab cannot replace a map that changed during review', async ({ page, context }) => {
  test.setTimeout(60000)
  await page.goto('/mini-maps')
  const upload = page.getByLabel('Mini map ZIP files')
  const back = page.getByRole('button', { name: 'Back to Mini maps' })
  await upload.setInputFiles(await mapRevision(1))
  await back.click()
  await upload.setInputFiles(await mapRevision(2))
  const confirm = page.getByRole('button', { name: 'Update existing' })
  await expect(confirm).toBeVisible()
  const other = await context.newPage()
  await other.route(/^https:\/\//, (route) => route.abort())
  await other.goto('/mini-maps')
  await other.getByLabel('Mini map ZIP files').setInputFiles(await mapRevision(3))
  await other.getByRole('button', { name: 'Update existing' }).click()
  await expect(other.getByRole('button', { name: 'Back to Mini maps' })).toBeVisible()
  await confirm.click()
  await expect(page.getByText(/Saved map changed/)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: /^Trail sample/ })).toContainText('Rev. 3')
})

test('switch the map from its title and keep the library and search separate', async ({ page }) => {
  test.setTimeout(60000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/mini-maps')
  const upload = page.getByLabel('Mini map ZIP files')
  const back = page.getByRole('button', { name: 'Back to Mini maps' })
  const picker = page.getByRole('combobox', { name: 'Switch mini map' })
  await upload.setInputFiles('tests/fixtures/indexed.pgmaps.zip')
  await expect(back).toBeVisible()
  await expect(picker).toHaveCount(0)
  await back.click()
  await upload.setInputFiles('tests/fixtures/trail.pgmaps.zip')
  await expect(picker).toContainText('Example trail profile')
  await picker.click()
  await page.getByRole('option', { name: 'Trail sample' }).click()
  await expect(picker).toContainText('Trail sample')
  await page.getByRole('button', { name: 'Search this map' }).click()
  await page.getByRole('combobox', { name: 'Search this map' }).fill('Creek Walk')
  await expect(page.getByRole('option', { name: /Creek Walk/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await picker.click()
  await page.getByRole('option', { name: 'Example trail profile' }).click()
  await expect(picker).toContainText('Example trail profile')
  await back.click()
  await expect(page.getByRole('button', { name: /^Trail sample/ })).toHaveCount(1)
})

test('a ZIP draws pickable layers, downloads intact and reopens from this browser', async ({ page }) => {
  test.setTimeout(60000)
  await page.setViewportSize({ width: 1180, height: 780 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/mini-maps')
  await page.getByLabel('Mini map ZIP files').setInputFiles(fixture)
  await expect(page.getByRole('heading', { name: 'Trail sample' })).toBeVisible()
  const walks = page.getByRole('button', { name: /Walking trails 1/ })
  await expect(walks).toHaveAttribute('aria-pressed', 'true')
  const canvas = page.locator('canvas.maplibregl-canvas')
  // The bend of Creek Walk at -122.78, 53.918 on the fixture's fitted map.
  const creek = { position: { x: 540, y: 313 } }
  await expect(async () => {
    await canvas.click(creek)
    await expect(page.getByText('Creek Walk')).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15000 })
  await expect(page.getByText('Source · Example')).toBeVisible()
  await expect(page.getByText('Quality · sample')).toBeVisible()
  await walks.click()
  await expect(walks).toHaveAttribute('aria-pressed', 'false')
  await canvas.click(creek)
  await expect(page.getByText('Creek Walk')).toBeHidden()
  await walks.click()
  await expect(walks).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Map information and credits' }).click()
  await expect(page.getByText('PGMaps example')).toBeHidden()
  await page.getByText('Sources and credits').click()
  await expect(page.getByText('PGMaps example')).toBeVisible()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: /Download ZIP/ }).click()
  expect(await readFile(await (await pending).path())).toEqual(await readFile(fixture))
  await page.keyboard.press('Escape')
  const back = page.getByRole('button', { name: 'Back to Mini maps' })
  await back.click()
  const reopen = page.getByRole('button', { name: /^Trail sample/ })
  await expect(reopen).toBeVisible()
  await page.reload()
  await reopen.click()
  await expect(walks).toBeVisible()
  await back.click()
  await page.getByRole('button', { name: 'Remove Trail sample' }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(reopen).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a shared link waits for confirmation on a phone and offers the same legend', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let downloads = 0
  await page.route(link, (route) => {
    downloads++
    return route.fulfill({ path: fixture, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) => {
          document.documentElement.dataset.copied = value
        },
      },
    })
  })
  await page.goto('/mini-apps/?url=' + encodeURIComponent(link))
  await expect(page.getByRole('dialog', { name: 'Import mini map?' })).toBeVisible()
  await expect(page.getByText('trails.zip')).toBeVisible()
  await expect(page.getByLabel('Package link')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open link' })).toHaveCount(0)
  await expect(page.getByText('packages.example.org')).toBeVisible()
  const canonical = new URL('/mini-maps?url=' + encodeURIComponent(link), page.url()).href
  await expect(page).toHaveURL(canonical)
  await page.getByRole('button', { name: 'Copy map link' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-copied', canonical)
  await expect(page.getByRole('link', { name: 'Open in Field' })).toHaveAttribute(
    'href',
    'pgmaps-field-dev://mini-map?url=' + encodeURIComponent(link),
  )
  expect(downloads).toBe(0)
  await page.getByRole('button', { name: 'Import map' }).click()
  await expect(page.getByRole('heading', { name: 'Trail sample' })).toBeVisible()
  await page.getByRole('button', { name: 'Legend', exact: true }).click()
  const bikes = page.getByRole('button', { name: /Cycling trails 1/ })
  await expect(bikes).toBeInViewport({ ratio: 1 })
  await bikes.click()
  await expect(bikes).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('button', { name: 'Map layers and appearance' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Map scale/ })).toBeVisible()
  expect(downloads).toBe(1)
})

test('an incoming package offers to compare a saved map and only fetches on confirmation', async ({ page }) => {
  test.setTimeout(60000)
  await page.setViewportSize({ width: 390, height: 844 })
  const shared = '/mini-maps?url=' + encodeURIComponent(link) + '&id=trail-sample'
  const next = await mapRevision(2)
  let downloads = 0
  await page.route(link, (route) => {
    downloads++
    return route.fulfill({ body: next.buffer, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.goto('/mini-maps')
  await page.getByLabel('Mini map ZIP files').setInputFiles(await mapRevision(1))
  await page.getByRole('button', { name: 'Back to Mini maps' }).click()
  await page.goto(shared)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Update mini map?')
  await expect(dialog).toContainText('Trail sample')
  await expect(dialog.getByRole('link', { name: 'Open in Field' })).toHaveAttribute(
    'href',
    'pgmaps-field-dev://mini-map?url=' + encodeURIComponent(link) + '&id=trail-sample',
  )
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByLabel('Package link')).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Open link' })).toHaveCount(0)
  expect(downloads).toBe(0)
  await page.goto(shared)
  await dialog.getByRole('button', { name: 'Check for update' }).click()
  await expect(dialog).toContainText('Revision 2')
  await dialog.getByRole('button', { name: 'Update existing' }).click()
  await page.getByRole('button', { name: 'Back to Mini maps' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Trail sample/ })).toContainText('Rev. 2')
  expect(downloads).toBe(1)
  await page.goto(shared.replace('id=trail-sample', 'id=other-map'))
  await dialog.getByRole('button', { name: 'Import map' }).click()
  await expect(dialog.getByRole('alert')).toContainText('does not match')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: /^Trail sample/ })).toHaveCount(1)
  await page.getByLabel('Package link').fill(link)
  await expect(page.getByRole('button', { name: 'Open link' })).toBeVisible()
  expect(downloads).toBe(2)
})

test('invalid ZIPs, unsafe links and unavailable downloads do not enter the library', async ({ page }) => {
  await page.goto('/mini-maps')
  const failed = page.getByRole('alert')
  await page
    .getByLabel('Mini map ZIP files')
    .setInputFiles({ name: 'bad.zip', mimeType: 'application/zip', buffer: Buffer.from('not a ZIP') })
  await expect(failed).toBeVisible()
  const field = page.getByLabel('Package link')
  await field.fill('http://packages.example.org/insecure.zip')
  const open = page.getByRole('button', { name: 'Open link' })
  await open.click()
  await expect(failed).toContainText('HTTPS')
  await field.fill(link)
  await open.click()
  await expect(failed).toContainText('Could not download')
  await page.route(link, (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*', 'content-length': '209715201' },
      body: 'x',
    }),
  )
  await open.click()
  await expect(failed).toContainText('200 MB')
  await expect(page.getByRole('heading', { name: 'Saved in this browser' })).toHaveCount(0)
})

test('Home opens a saved Mini map and remembers a single local or built-in default', async ({ page }) => {
  test.setTimeout(60000)
  const home = page.getByRole('link', { name: 'Home', exact: true })
  const preferred = page.getByRole('link', { name: /Open default map/ })
  const view = page.getByRole('heading', { name: 'Trail sample' })
  const back = page.getByRole('button', { name: 'Back to Mini maps' })
  const choose = page.getByRole('button', { name: /Make default.*Trail sample/ })
  const clear = page.getByRole('button', { name: /Clear default.*Trail sample/ })
  await page.goto('/mini-maps')
  await page.getByLabel('Mini map ZIP files').setInputFiles(fixture)
  await expect(view).toBeVisible()
  await back.click()
  await choose.click()
  await expect(clear).toBeVisible()
  await home.click()
  await expect(preferred).toContainText('Trail sample')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('link', { name: /Trail sample.*[\d.]+ KB.*Open map/ })).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 780 })
  await page.reload()
  await preferred.click()
  await expect(view).toBeVisible()
  await expect(page).toHaveURL(/\/mini-maps$/)
  await back.click()
  await clear.click()
  await expect(choose).toBeVisible()
  await home.click()
  await expect(page.getByRole('link', { name: /Trail sample.*Open map/ })).toBeVisible()
  await expect(preferred).toHaveCount(0)
  await page.getByRole('button', { name: /Make default.*Air Quality/ }).click()
  await expect(preferred).toHaveAttribute('href', '/airquality')
  await choose.click()
  await expect(preferred).toContainText('Trail sample')
  await page.getByRole('link', { name: /Trail sample.*Open map/ }).click()
  await expect(view).toBeVisible()
  await home.click()
  await page.getByRole('button', { name: 'Open search' }).click()
  await page.getByPlaceholder('Search projects, restaurants, parks, maps...').fill('Cycling trails')
  await page.getByRole('option', { name: /Trail sample/ }).click()
  await expect(view).toBeVisible()
  await back.click()
  await page.getByRole('button', { name: 'Remove Trail sample' }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(clear).toHaveCount(0)
  await home.click()
  await expect(page.getByRole('link', { name: /Trail sample/ })).toHaveCount(0)
  await expect(preferred).toHaveCount(0)
})

test('Mini maps use a previously granted location only inside the map and still allow Fit', async ({
  page,
  context,
}) => {
  test.setTimeout(60000)
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 53.911, longitude: -122.784, accuracy: 12 })
  await page.goto('/mini-maps')
  await page.getByLabel('Mini map ZIP files').setInputFiles(fixture)
  const dot = page.getByRole('img', { name: 'Location at open' })
  await expect(dot).toBeVisible()
  const canvas = page.locator('canvas.maplibregl-canvas')
  const bounds = await canvas.boundingBox(),
    marker = await dot.boundingBox()
  expect(Math.abs(marker!.x + marker!.width / 2 - bounds!.x - bounds!.width / 2)).toBeLessThan(2)
  await page.getByRole('button', { name: 'Fit map' }).click()
  await expect.poll(async () => Math.abs((await dot.boundingBox())!.x - marker!.x)).toBeGreaterThan(10)
  await page.getByRole('button', { name: 'Back to Mini maps' }).click()
  await context.setGeolocation({ latitude: 37.3, longitude: -121.5 })
  await page.getByRole('button', { name: /^Trail sample/ }).click()
  await expect(page.getByRole('button', { name: /Walking trails 1/ })).toBeVisible()
  await expect(dot).toHaveCount(0)
})

const indexed = 'tests/fixtures/indexed.pgmaps.zip'

test('a trail tap keeps its profile offline, then retries weather for that trail', async ({ page }) => {
  test.setTimeout(60000)
  await page.setViewportSize({ width: 1180, height: 780 })
  await page.goto('/mini-maps')
  await page.getByLabel('Mini map ZIP files').setInputFiles('tests/fixtures/trail.pgmaps.zip')
  // A map with only estimates offers the difficulty systems too, and its key follows the choice.
  await expect(page.getByText('Hiking effort', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Trail colours' }).click()
  await expect(page.getByRole('menuitemradio')).toHaveCount(4)
  await page.getByRole('menuitemradio', { name: /^Steepness/ }).click()
  await expect(page.getByText('Steepness', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Trail colours' }).click()
  await page.getByRole('menuitemradio', { name: /^Hiking effort/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Test ridge' })
  // The fitted bounds are centred on the synthetic trail's midpoint.
  const canvas = page.locator('canvas.maplibregl-canvas')
  await expect(async () => {
    if (!(await sheet.isVisible())) await canvas.click()
    await expect(sheet).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15000 })
  await expect(sheet).toContainText('Forecast unavailable')
  const slider = sheet.getByRole('slider')
  const start = page.getByRole('img', { name: 'Trail start', exact: true })
  const finish = page.getByRole('img', { name: 'Trail finish', exact: true })
  const position = page.getByRole('img', { name: 'Trail profile position' })
  await expect(start).toBeVisible()
  await expect(finish).toBeVisible()
  const atMarker = async (marker: typeof start) => {
    const a = await marker.boundingBox()
    const b = await position.boundingBox()
    if (!a || !b) return false
    return Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2) < 3
  }
  await slider.press('Home')
  await expect.poll(() => atMarker(start)).toBe(true)
  await slider.press('End')
  await expect.poll(() => atMarker(finish)).toBe(true)
  await expect(slider).toHaveAttribute('aria-valuetext', '700 m · 808 m elevation')
  await page.route('https://api.open-meteo.com/**', (route) =>
    route.fulfill({
      json: {
        current: { temperature_2m: 4, weather_code: 3, time: '2026-12-14T09:15' },
        daily: { time: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'], sunset: ['2026-12-14T16:49'] },
      },
    }),
  )
  const requested = page.waitForRequest('https://api.open-meteo.com/**')
  await sheet.getByRole('button', { name: 'Retry' }).click()
  const url = new URL((await requested).url())
  expect(url.searchParams.get('latitude')).toBe('53.91')
  expect(url.searchParams.get('longitude')).toBe('-122.78')
  await expect(sheet).toContainText('4°C')
  await expect(sheet).toContainText('Overcast')
  await expect(sheet).toContainText('Sunset 4:49 pm')
  const reverse = sheet.getByRole('button', { name: 'Reverse profile' })
  const climbValue = sheet.locator('dt').filter({ hasText: 'Climb' }).locator('+ dd')
  await expect(climbValue).toHaveText('10 m')
  await reverse.click()
  await expect(reverse).toHaveAttribute('aria-pressed', 'true')
  await expect(position).toHaveCount(0)
  await expect(climbValue).toHaveText('3 m')
  await expect(sheet).toContainText('-1%')
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuetext', '700 m · 801 m elevation')
  await expect.poll(() => atMarker(finish)).toBe(true)
  await reverse.click()
  await expect(climbValue).toHaveText('10 m')
  await expect(sheet.getByText(/^(Tags|Source|Geometry|Activities|Details)$/)).toHaveCount(0)
  await expect(sheet.getByText('Est. hiking effort')).toBeVisible()
  await expect(sheet.getByText('Gravel', { exact: true })).toBeVisible()
  await expect(sheet.locator('dt, h3').filter({ hasText: /^(Avg grade|Local weather)$/ })).toHaveText([
    'Avg grade',
    'Local weather',
  ])
  await expect(sheet.getByText('Weather by Open-Meteo')).toHaveCount(0)
  const info = sheet.getByRole('button', { name: 'Weather information' })
  await info.click()
  const popover = page.getByRole('dialog', { name: 'Weather information' })
  await expect(popover.getByRole('link', { name: 'Weather by Open-Meteo' })).toHaveAttribute(
    'href',
    'https://open-meteo.com/',
  )
  await page.keyboard.press('Escape')
  await expect(popover).toBeHidden()
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(start).toHaveCount(0)
  await expect(finish).toHaveCount(0)
  await expect(position).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Search this map' }).click()
  await page.getByRole('combobox', { name: 'Search this map' }).fill('ridge profile')
  const match = page.getByRole('option', { name: /Test ridge/ })
  await expect(match).toContainText('700 m')
  await expect(match).not.toContainText(/Profile|Prince George|Example|Paths/)
  await match.click()
  await expect(sheet.getByRole('button', { name: 'Next trail' })).toHaveCount(0)
  await expect(sheet).toContainText('4°C')
  await expect(sheet).toContainText('Overcast')
  await expect(slider).toBeVisible()
  expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await sheet.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Open table' }).click()
  await page.getByText('Test ridge', { exact: true }).filter({ visible: true }).first().click()
  await expect(sheet).toContainText('4°C')
  await expect(sheet).toContainText('Overcast')
  await expect(slider).toBeVisible()
})

for (const viewport of [
  { width: 1180, height: 780 },
  { width: 390, height: 844 },
]) {
  test('a crossing cycles by tap, buttons and name at ' + viewport.width + 'px', async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/mini-maps')
    await page.getByLabel('Mini map ZIP files').setInputFiles('tests/fixtures/crossing.pgmaps.zip')
    await expect(page.getByRole('heading', { name: 'Crossing trails' })).toBeVisible()
    const canvas = page.locator('canvas.maplibregl-canvas')
    const sheet = page.getByRole('dialog')
    const choice = sheet.getByRole('combobox')
    await expect(async () => {
      if (!(await choice.isVisible())) await canvas.click()
      await expect(choice).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 15000 })
    const first = await sheet.getByRole('heading').first().innerText()
    const second = first === 'Test ridge' ? 'Creek path' : 'Test ridge'
    await expect(choice).toHaveAccessibleName(first + ', 1 of 2, choose trail')
    const reverse = sheet.getByRole('button', { name: 'Reverse profile' })
    await reverse.click()
    await expect(reverse).toHaveAttribute('aria-pressed', 'true')
    await sheet.getByRole('button', { name: 'Next trail' }).click()
    await expect(choice).toHaveAccessibleName(second + ', 2 of 2, choose trail')
    await expect(reverse).toHaveAttribute('aria-pressed', 'false')
    await expect(sheet.getByRole('slider')).toHaveAttribute(
      'aria-valuetext',
      second === 'Test ridge' ? '801 – 811 m' : '880 – 904 m',
    )
    await sheet.getByRole('button', { name: 'Previous trail' }).click()
    await expect(choice).toHaveAccessibleName(first + ', 1 of 2, choose trail')
    await choice.click()
    await expect(page.getByRole('option')).toHaveCount(2)
    await page.getByRole('option', { name: new RegExp(second) }).click()
    await expect(choice).toHaveAccessibleName(second + ', 2 of 2, choose trail')
    await canvas.click()
    await expect(choice).toHaveAccessibleName(first + ', 1 of 2, choose trail')
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
  })
}

test('a Mini map can switch highlights between a trail and its start point', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/mini-maps')
  await page.getByLabel('Mini map ZIP files').setInputFiles('tests/fixtures/mixed.pgmaps.zip')
  await page.getByRole('button', { name: 'Open table' }).click()
  const popup = page.locator('.maplibregl-popup')
  for (const name of ['Test ridge', 'Example start', 'Test ridge']) {
    await page.getByText(name, { exact: true }).first().click()
    await expect(popup).toContainText(name)
    // The new highlight renders over the previous tile while the camera moves.
    await page.waitForTimeout(600)
    expect(errors).toEqual([])
    await popup.getByRole('button', { name: 'Close' }).click()
  }
})

test('a Mini map searches hidden layers, fits the chosen feature and keeps the table in sync', async ({ page }) => {
  test.setTimeout(75000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/mini-maps')
  await page.getByLabel('Mini map ZIP files').setInputFiles(indexed)
  const bikes = page.getByRole('button', { name: /Cycling trails 1/ })
  await expect(bikes).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Open search' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Search this map' })).toBeVisible()
  const labels = page.getByRole('checkbox', { name: 'Line labels' })
  await labels.uncheck()
  await expect(labels).not.toBeChecked()
  await labels.check()
  await page.getByText('Difficulty', { exact: true }).click()
  await expect(page.getByText('Intermediate', { exact: true })).toBeVisible()
  await expect(page.getByText('Easy', { exact: true })).toHaveCount(0)
  await bikes.click()
  await expect(page.getByText('Intermediate', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Open table' }).click()
  await expect(page.getByText('1 row', { exact: true })).toBeVisible()
  await expect(page.getByText('Loop Trail', { exact: true })).toHaveCount(0)
  await page.keyboard.press('Control+k')
  const search = page.getByRole('combobox', { name: 'Search this map' })
  await search.fill('absent-trail-name')
  await expect(page.getByText('No matching features.')).toBeVisible()
  await search.fill('mountain biking')
  const result = page.getByRole('option', { name: /Loop Trail/ })
  await expect(result).toContainText('Hidden layer')
  await result.click()
  await expect(bikes).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('2 rows', { exact: true })).toBeVisible()
  const popup = page.locator('.maplibregl-popup')
  await expect(popup).toContainText('Loop Trail')
  await expect(popup).toContainText('Intermediate · 6.12 km · Mountain biking')
  await page.getByText('Creek Walk', { exact: true }).click()
  await expect(popup).toContainText('Creek Walk')
  await expect(popup).toContainText('5.7 km · Hiking')
  await page.getByRole('button', { name: 'Search table' }).click()
  await page.getByPlaceholder('Type to search…').fill('Intermediate')
  await expect(page.getByText('1 of 2', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Back to Mini maps' }).click()
  await page.getByRole('button', { name: 'Open search' }).click()
  await expect(page.getByPlaceholder('Search projects, restaurants, parks, maps...')).toBeVisible()
  expect(errors).toEqual([])
})

test('phone Mini map keeps table, search, and field drawing usable', async ({ page }) => {
  test.setTimeout(75000)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/mini-maps')
  await page.getByLabel('Mini map ZIP files').setInputFiles(indexed)
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await button('Open table').click()
  await expect(button('Open search')).toBeHidden()
  await page.getByText('Loop Trail', { exact: true }).filter({ visible: true }).first().click()
  await expect(button('Open table')).toBeVisible()
  const popup = page.locator('.maplibregl-popup')
  await expect(popup).toContainText('Loop Trail')
  await button('Search this map').click()
  await page.getByRole('combobox', { name: 'Search this map' }).fill('Creek Walk')
  await page.getByRole('option', { name: /Creek Walk/ }).click()
  await expect(popup).toContainText('Creek Walk')
  await popup.getByRole('button', { name: 'Close' }).click()
  await button('Add to map').click()
  const tools = page.getByRole('dialog', { name: 'Add to map' })
  await expect(tools.getByRole('button', { name: 'Polygon' })).toBeVisible()
  await tools.getByRole('button', { name: 'Line' }).click()
  const canvas = page.locator('canvas.maplibregl-canvas')
  await expect(canvas).toHaveCSS('cursor', 'crosshair')
  await canvas.click({ position: { x: 150, y: 430 } })
  await canvas.click({ position: { x: 220, y: 461 } })
  await expect(button('Save note')).toBeEnabled()
  await expect(popup).toHaveCount(0)
  await button('Cancel').click()
})

test('older Mini maps open without the optional index and explain how to enable search', async ({ page }) => {
  await page.goto('/mini-maps')
  await page.getByLabel('Mini map ZIP files').setInputFiles(fixture)
  await page.getByRole('button', { name: 'Search this map' }).click()
  await expect(page.getByText(/Open a newer ZIP/)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Open table' }).click()
  await expect(page.getByText(/Open a newer ZIP/)).toBeVisible()
})

test('a hiking Mini map plans a walk between places tapped on the map and never invents a connection', async ({
  page,
  context,
}) => {
  const files = unzipSync(await readFile('tests/fixtures/trail.pgmaps.zip'))
  const manifest = JSON.parse(strFromU8(files['manifest.json']))
  manifest.layers[0].hiking = true
  files['manifest.json'] = strToU8(JSON.stringify(manifest))
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 50, longitude: -120, accuracy: 12 })
  await page.goto('/mini-maps')
  await page.getByLabel('Mini map ZIP files').setInputFiles({
    name: 'single-trail.zip',
    mimeType: 'application/zip',
    buffer: Buffer.concat(storedZipParts(files, 1000000, 'Too large')),
  })
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await press('Plan a walk')
  // Changing the readout must never resize the slider underneath a drag.
  const goal = page.getByRole('slider', { name: 'Kilometres' })
  const readout = page.getByText(/^\d+(\.\d+)? (km|min)$/)
  await expect(readout).toHaveText('3.0 km')
  const width = () => readout.evaluate((node) => node.offsetWidth)
  const initialWidth = await width()
  for (const key of ['ArrowRight', 'End', 'ArrowLeft', 'Home']) {
    await goal.press(key)
    expect(await width()).toBe(initialWidth)
  }
  await expect(readout).toHaveText('0.5 km')
  await press('Find loop')
  await expect(page.getByText(/Start outside this map/)).toBeVisible()
  // Choosing a start puts the planner away until the map is tapped or the choice is cancelled.
  await press('Choose on map')
  await expect(page.getByText(/Tap the map or a parking symbol to set the start/)).toBeVisible()
  await expect(goal).toHaveCount(0)
  await press('Cancel')
  await press('Choose on map')
  const canvas = page.locator('canvas.maplibregl-canvas')
  const box = (await canvas.boundingBox())!
  const place = (dx: number) => canvas.click({ position: { x: box.width / 2 + dx, y: box.height / 2 } })
  await place(-40)
  await expect(page.getByRole('img', { name: 'Walk start' })).toBeVisible()
  await press('Time')
  const time = page.getByRole('slider', { name: 'Minutes' })
  await time.press('ArrowRight')
  await expect(time).toHaveAttribute('aria-valuenow', '50')
  await time.press('End')
  await expect(readout).toHaveText('180 min')
  expect(await width()).toBe(initialWidth)
  await time.press('Home')
  await expect(readout).toHaveText('10 min')
  expect(await width()).toBe(initialWidth)
  await press('Find loop')
  await expect(page.getByText(/No connected loop|No mapped hiking trail/)).toBeVisible()
  await expect(page.getByRole('img', { name: 'Loop start and finish' })).toHaveCount(0)
  await press('To a place')
  await expect(page.getByRole('button', { name: 'Find routes' })).toBeDisabled()
  await press('Choose destination')
  await place(40)
  await expect(page.getByRole('img', { name: 'Destination' })).toBeVisible()
  await press('Find routes')
  const routes = page.getByRole('group', { name: 'Routes', exact: true })
  await expect(routes.getByRole('button')).toHaveCount(1)
  await expect(routes.getByRole('button')).toHaveText(/(km|m) · \d+ min.*Test ridge/)
  await press('Clear')
  await expect(routes).toHaveCount(0)
})
