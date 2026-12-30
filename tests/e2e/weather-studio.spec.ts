import { choose } from './styled-select'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({
  launchOptions: {
    executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-gpu-sandbox',
      '--disable-gpu-compositing',
    ],
  },
  viewport: { width: 1366, height: 860 },
  contextOptions: { reducedMotion: 'reduce' },
  serviceWorkers: 'block',
  timezoneId: 'America/Vancouver',
})
test.setTimeout(160_000)
test.use({ actionTimeout: 25000 })

const studio = '/dev/weather-studio'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })
const time = (page: Page) => page.getByTestId('studio-time')
const timeline = (page: Page) => page.getByRole('slider', { name: 'Timeline' })
const wind = (page: Page) => page.locator('canvas[data-weather-overlay="wind"]')

// Check pixels as well as text. A reported valid time is not proof that a
// shader, 2D cross-section or barb layer has actually rendered anything.
async function painted(canvas: Locator) {
  return canvas.evaluate((element: HTMLCanvasElement) => {
    const probe = document.createElement('canvas')
    probe.width = 98
    probe.height = 74
    const ctx = probe.getContext('2d')!
    ctx.drawImage(element, 0, 0, probe.width, probe.height)
    const samples = ctx.getImageData(0, 0, probe.width, probe.height).data
    return new Set(new Uint32Array(samples.buffer)).size
  })
}

test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('**/*', () => {})
  // Local NOAA replays must work even when every remote provider is offline.
  // Register at context level so a test can supply a more specific worker response.
  await page.context().route('https://**/*', (route) => route.abort())
})

test('forecast map updates on seek and clears old data on a failed model switch', async ({ page }) => {
  await page.goto(studio)
  await expect(time(page)).toHaveText('20 Nov 2024 00:00', { timeout: 60_000 })
  await expect(timeline(page)).toHaveValue('7')
  await expect(wind(page)).toHaveAttribute('data-valid-time', String(Date.UTC(2024, 10, 20)))
  await expect.poll(() => painted(wind(page))).toBeGreaterThan(20)
  await button(page, 'Next frame').click()
  await expect(wind(page)).toHaveAttribute('data-valid-time', String(Date.UTC(2024, 10, 20, 3)))
  await choose(page.getByRole('combobox', { name: 'Wind level', exact: true }), { value: '250' })
  await expect(button(page, 'Active layers and times')).toContainText('250 hPa')
  await button(page, 'Barbs').click()
  await expect(wind(page)).toHaveCount(0)
  const annotations = page.locator('canvas[data-weather-overlay="annotations"]')
  await expect.poll(() => painted(annotations)).toBeGreaterThan(20)
  await button(page, 'Particles').click()
  await expect(wind(page)).toHaveCount(1)
  await button(page, 'UTC').click()
  await expect(time(page)).toHaveText('19 Nov 2024 19:00')
  await choose(page.getByRole('combobox', { name: 'Forecast model', exact: true }), { value: 'gem_seamless' })
  await expect(button(page, 'Retry')).toBeVisible()
  await expect(wind(page)).toHaveCount(0)
  await expect(timeline(page)).toHaveCount(0)
  await choose(page.getByRole('combobox', { name: 'Forecast model', exact: true }), { value: 'replay' })
  await expect(wind(page)).toHaveAttribute('data-valid-time', String(Date.UTC(2024, 10, 20)))
})

test('Level II scans drive a real 3D volume, section, animation and map', async ({ page }) => {
  await page.goto(studio + '?scene=storm')
  const volume = page.getByLabel('Interactive 3D storm volume')
  await expect(time(page)).toHaveText('31 May 2013 23:32', { timeout: 60_000 })
  await expect.poll(() => painted(volume), { timeout: 40_000 }).toBeGreaterThan(180)
  await button(page, 'Wind').click()
  const sources = button(page, 'Active layers and times')
  await expect(sources).toContainText('NOAA RTMA')
  await expect(sources).toContainText('1 Jun, 00:00 UTC')
  await button(page, 'Previous frame').click()
  await expect(sources).toContainText('31 May, 23:00 UTC')
  await button(page, 'Next frame').click()
  await expect(sources).toContainText('1 Jun, 00:00 UTC')
  await button(page, 'Wind').click()
  await button(page, 'W–E').click()
  const section = page.getByRole('button', { name: /^Reflectivity slice at/ })
  const slice = section.locator('canvas')
  await expect.poll(() => painted(slice)).toBeGreaterThan(20)
  await section.press('Enter')
  await expect(page.getByRole('figure').locator('output')).toContainText(/Ground ≈ \d+ m ASL/)
  await section.press('Escape')
  await expect(page.getByRole('figure').locator('output')).toHaveCount(0)
  const capture = () => slice.evaluate((el: HTMLCanvasElement) => el.toDataURL())
  const first = await capture()
  await button(page, 'Next frame').click()
  await expect(time(page)).toHaveText('31 May 2013 23:37')
  await expect.poll(async () => (await capture()) !== first).toBe(true)
  await button(page, 'Play').click()
  await expect.poll(async () => timeline(page).inputValue()).not.toBe('5')
  await button(page, 'Pause').click()
  const selected = await timeline(page).inputValue()
  await button(page, 'Flight view').click()
  await expect(button(page, 'Flight view')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Show on map').click()
  await expect(page.locator('.maplibregl-canvas')).toBeVisible()
  await expect(timeline(page)).toHaveValue(selected)
  await expect.poll(() => painted(page.locator('.maplibregl-canvas'))).toBeGreaterThan(90)
  await button(page, 'Velocity').click()
  await expect(page.locator('.ws-legend')).toContainText('Radial velocity')
  await expect(button(page, 'Active layers and times')).toContainText('° sweep')
  await expect.poll(() => painted(page.locator('.maplibregl-canvas'))).toBeGreaterThan(90)
  await expect(page.getByRole('slider', { name: 'Minimum reflectivity' })).toHaveCount(0)
  await button(page, 'Column max').click()
  await expect(page.locator('.ws-legend')).toContainText('Column maximum')
  await button(page, 'Open 3D storm').click()
  await expect(button(page, 'Flight view')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Flight view').click()
  await expect(timeline(page)).toHaveValue(selected)
  await expect.poll(() => painted(volume)).toBeGreaterThan(180)
})

test('switch from a saved scene to presentation and save an image offline', async ({ page }) => {
  await page.goto(studio)
  await expect(time(page)).toHaveText('20 Nov 2024 00:00', { timeout: 60_000 })
  await button(page, 'Scenes').click()
  await page.getByRole('button', { name: /Pacific jet stream/ }).click()
  await expect(page).toHaveURL(/scene=jet/)
  await expect(button(page, 'Active layers and times')).toContainText('250 hPa')
  await button(page, 'Present').click()
  await expect(page.getByRole('navigation', { name: 'Studio tools' })).toHaveCount(0)
  await button(page, 'Exit presentation').click()
  await tab(page, 'Export').click()
  const downloading = page.waitForEvent('download', { timeout: 40_000 })
  await button(page, 'Save PNG').click()
  const download = await downloading
  const bytes = await readFile(await download.path())
  expect(bytes.toString('ascii', 1, 4)).toBe('PNG')
  expect(bytes.readUInt32BE(16)).toBeGreaterThan(500)
  expect(bytes.byteLength).toBeGreaterThan(20000)
})

test('mobile playback and controls stay inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(studio + '?scene=storm')
  await expect(time(page)).toHaveText('31 May 2013 23:32', { timeout: 60_000 })
  await tab(page, 'Volume').click()
  await button(page, 'Clouds').click()
  await button(page, 'Collapse panel').click()
  await expect(timeline(page)).toBeInViewport()
  await expect(button(page, 'Play')).toBeInViewport()
  await expect(tab(page, 'Volume')).toBeFocused()
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(button(page, 'Loop playback')).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.setViewportSize({ width: 390, height: 844 })
  const labels = page.locator('.ws-track-labels button')
  await expect(labels.first()).toBeVisible()
  const gaps = await labels.evaluateAll((items) => {
    const bounds = items.map((item) => item.getBoundingClientRect())
    return bounds.slice(1).map((item, i) => item.left - bounds[i].right)
  })
  expect(Math.min(...gaps)).toBeGreaterThan(0)
  await button(page, 'Weather map').click()
  await expect(wind(page)).toHaveCount(1)
  await tab(page, 'Forecast').click()
  await expect(page.getByRole('combobox', { name: 'Forecast model', exact: true })).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(page.locator('.ws-rail-right')).toBeVisible()
  await tab(page, 'Forecast').press('End')
  await expect(tab(page, 'Export')).toBeFocused()
  await expect(tab(page, 'Export')).toBeInViewport({ ratio: 0.98 })
  await expect(page.locator('.ws-rail-left')).toBeVisible()
  await expect(page.locator('.ws-rail-right')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('the same clock drives the CAMS surface grid and archived GEM wind', async ({ page }) => {
  const remote: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('open-meteo.com/')) remote.push(request.url())
  })
  await page.goto(studio + '?scene=smoke-replay')
  const info = button(page, 'Active layers and times')
  await expect(time(page)).toHaveText('29 Dec 2026 19:00', { timeout: 60_000 })
  await expect(timeline(page)).toHaveValue('24')
  await expect(timeline(page)).toHaveAttribute('max', '71')
  await expect(wind(page)).toHaveAttribute('data-valid-time', String(Date.UTC(2026, 11, 29, 19)), { timeout: 25_000 })
  await expect(info).toContainText('Replay')
  await expect(info).toContainText('CAMS PM2.5 · 29 Dec, 19:00 UTC')
  await expect(info).toContainText('GEM replay · 29 Dec, 19:00 UTC')
  await button(page, 'Previous frame').click()
  await expect(wind(page)).toHaveAttribute('data-valid-time', String(Date.UTC(2026, 11, 29, 18)))
  await expect(info).toContainText('CAMS PM2.5 · 29 Dec, 18:00 UTC')
  await expect(info).toContainText('GEM replay · 29 Dec, 18:00 UTC')
  await tab(page, 'Forecast').click()
  await button(page, 'Temperature').click()
  await expect(page.locator('.ws-legend .ws-ramp')).toHaveCount(2)
  await expect(page.locator('.ws-legend')).toContainText('CAMS PM2.5')
  await expect(page.locator('.ws-legend')).toContainText('Temperature')
  await expect.poll(() => painted(page.locator('.maplibregl-canvas'))).toBeGreaterThan(100)
  expect(remote).toEqual([])
})

test('GOES replays update the 3D grid on seek, flight and event change', async ({ page }) => {
  await page.goto(studio + '?scene=clouds')
  const volume = page.getByLabel('Interactive 3D storm volume')
  const epoch = (iso: string) => expect(volume).toHaveAttribute('data-volume-time', iso, { timeout: 35_000 })
  await expect(time(page)).toHaveText('20 Nov 2024 00:00', { timeout: 60_000 })
  await expect(timeline(page)).toHaveAttribute('max', '5')
  await epoch('2024-11-20T00:00:00.000Z')
  await expect.poll(() => painted(volume), { timeout: 40_000 }).toBeGreaterThan(140)
  await button(page, 'Next frame').click()
  await epoch('2024-11-20T00:10:00.000Z')
  await button(page, 'Wind').click()
  const sources = button(page, 'Active layers and times')
  await expect(sources).toContainText('NCEP GFS 0.5°')
  await expect(sources).toContainText('20 Nov, 00:00 UTC')
  await button(page, 'Flight view').click()
  await expect(button(page, 'Flight view')).toHaveAttribute('aria-pressed', 'true')
  await expect(sources).toContainText('Flight wind')
  await expect(sources).toContainText('Issued 19 Nov, 00:00 UTC')
  await expect(volume).toHaveAttribute('aria-keyshortcuts', 'R')
  await volume.press('r')
  const flightReading = volume.locator('..').getByRole('status')
  await expect(flightReading).toContainText('above sea level')
  await expect(flightReading).toContainText('GFS wind')
  await expect(flightReading).toContainText('hPa')
  await choose(page.getByRole('combobox', { name: 'Cloud-top source', exact: true }), { value: 'milton-tops' })
  await expect(time(page)).toHaveText('9 Oct 2024 19:10')
  await expect(timeline(page)).toHaveAttribute('max', '2')
  await epoch('2024-10-09T19:10:00.000Z')
  await expect(sources).toContainText('NCEP GFS 0.25°')
  await expect(sources).toContainText('9 Oct, 19:00 UTC')
  await expect(sources).not.toContainText('20 Nov')
  await expect(button(page, 'Flight view')).toHaveAttribute('aria-pressed', 'false')
  await expect(button(page, 'Active layers and times')).toContainText('Hurricane Milton')
  await expect.poll(() => painted(volume), { timeout: 30_000 }).toBeGreaterThan(140)
  await button(page, 'Next frame').click()
  await epoch('2024-10-09T19:20:00.000Z')
})

test('offers the software storm viewer if the map cannot start', async ({ page }) => {
  await page.addInitScript(() => {
    const canvas = HTMLCanvasElement.prototype
    canvas.getContext = new Proxy(canvas.getContext, {
      apply(target, element, args) {
        if (String(args[0]).includes('webgl')) return null
        return Reflect.apply(target, element, args)
      },
    })
  })
  await page.goto(studio)
  await expect(button(page, 'View storm')).toBeVisible({ timeout: 60_000 })
  await button(page, 'View storm').click()
  const canvas = page.getByLabel('Interactive 3D storm volume')
  await expect(canvas).toHaveAttribute('data-renderer', 'software', { timeout: 40_000 })
  // The scale is in the legend every map uses, not only in the picture.
  await expect(page.locator('.ws-legend')).toContainText('dBZ')
  await expect(page.locator('.ws-legend .ws-ramp')).toHaveCount(1)
  await expect.poll(() => painted(canvas), { timeout: 40_000 }).toBeGreaterThan(100)
  await button(page, 'Next frame').click()
  await expect(time(page)).toHaveText('31 May 2013 23:37')
})

test('a named scene restores the saved scan, view and flight controls after navigation', async ({ page }) => {
  await page.goto(studio + '?scene=storm')
  await expect(time(page)).toHaveText('31 May 2013 23:32', { timeout: 60_000 })
  await button(page, 'Next frame').click()
  await expect(time(page)).toHaveText('31 May 2013 23:37')
  await button(page, 'Flight view').click()
  await expect(button(page, 'Flight view')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Scenes').click()
  await button(page, 'My scenes').click()
  const name = page.getByRole('textbox', { name: 'Scene name' })
  await name.fill('Evening Doppler flight')
  await button(page, 'Save view').click()
  await expect(button(page, 'Evening Doppler flight')).toBeVisible()
  await page.goto(studio)
  await expect(time(page)).toHaveText('20 Nov 2024 00:00', { timeout: 60_000 })
  await button(page, 'Scenes').click()
  await button(page, 'My scenes (1)').click()
  await button(page, 'Evening Doppler flight').click()
  await expect(time(page)).toHaveText('31 May 2013 23:37')
  await expect(button(page, 'Flight view')).toHaveAttribute('aria-pressed', 'true', { timeout: 35_000 })
  await button(page, 'Scenes').click()
  await button(page, 'My scenes (1)').click()
  const sceneFile = page.waitForEvent('download')
  await button(page, 'Download Evening Doppler flight').click()
  const filePath = await (await sceneFile).path()
  const decoded = JSON.parse(await readFile(filePath, 'utf-8'))
  expect(decoded.scenes).toHaveLength(1)
  expect(decoded.scenes[0].state).not.toHaveProperty('radar')
  await button(page, 'Remove Evening Doppler flight').click()
  await button(page, 'Remove').click()
  await expect(button(page, 'Evening Doppler flight')).toHaveCount(0)
  await page.getByLabel('Weather Studio scene file').setInputFiles(filePath)
  await expect(button(page, 'Evening Doppler flight')).toBeVisible()
})

test('a keyboard map selection probes an archived pressure departure without calling a live provider', async ({
  page,
}) => {
  const remote: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('open-meteo.com/')) remote.push(request.url())
  })
  await page.goto(studio)
  await expect(time(page)).toHaveText('20 Nov 2024 00:00', { timeout: 60_000 })
  await page.getByRole('button', { name: /^Pressure anomaly/ }).click()
  await expect(button(page, 'Active layers and times')).toContainText('ERA5 reference')
  await expect(page.locator('.ws-legend')).toContainText('Pressure anomaly')
  await page.locator('canvas.maplibregl-canvas').press('Enter')
  const point = page.getByRole('region', { name: 'Point inspector' })
  await expect(point).toBeVisible()
  await expect(point).toContainText('ERA5')
  await expect(page.locator('.ws-point')).toBeVisible()
  await expect(page.locator('.ws-legend')).toContainText(/-?\d+([.]\d+)? hPa/)
  await button(page, 'Collapse panel').click()
  await expect(tab(page, 'Inspect')).toBeFocused()
  expect(remote).toEqual([])
})

test('Milton overlays keep the archived analysis, wind forecast and point sample in sync', async ({ page }) => {
  await page.goto(studio + '?scene=hurricane')
  await expect(time(page)).toHaveText('8 Oct 2024 15:00', { timeout: 60_000 })
  await page
    .getByRole('complementary', { name: 'Weather options' })
    .getByRole('button', { name: 'Wind convergence', exact: true })
    .click()
  await expect(page.locator('.ws-legend')).toContainText('Wind convergence')
  const observedTime = (day: number, hour: number) =>
    expect(wind(page)).toHaveAttribute('data-valid-time', String(Date.UTC(2024, 9, day, hour)))
  await observedTime(8, 15)
  await button(page, 'Wave motion').click()
  await button(page, 'Fit tropics').click()
  await expect.poll(() => painted(wind(page))).toBeGreaterThan(8)
  await button(page, 'Search locations').click()
  const input = page.getByRole('combobox', { name: 'Find a place or coordinates' })
  await input.fill('6, -29')
  await input.press('Enter')
  const reading = page.getByRole('region', { name: 'Milton marine wind' })
  await expect(reading).toContainText('15 km/h')
  await expect(reading).toContainText('+1.3')
  await button(page, 'Next frame').click()
  await observedTime(9, 0)
  await expect(reading.locator('time').last()).toHaveAttribute('datetime', '2024-10-09T00:00:00.000Z')
  await tab(page, 'Hazards').click()
  await page
    .getByRole('complementary', { name: 'Weather options' })
    .getByRole('button', { name: 'Wind convergence', exact: true })
    .click()
  await expect(wind(page)).toHaveCount(0)
  await expect(page.locator('.ws-legend')).toHaveCount(0)
})

test('GOES motion compares consecutive scans and clears a pair when returning to the first scan', async ({ page }) => {
  await page.goto(studio + '?scene=clouds')
  await expect(time(page)).toHaveText('20 Nov 2024 00:00', { timeout: 60_000 })
  await button(page, 'Next frame').click()
  await page.getByRole('button', { name: /^Cloud-top change/ }).click()
  await button(page, 'Pattern motion').click()
  const canvas = page.locator('canvas[aria-label^="Select a cloud pattern"]')
  await expect(canvas).toBeVisible({ timeout: 30000 })
  await expect.poll(() => painted(canvas)).toBeGreaterThan(35)
  await button(page, 'Next matched patch').click()
  await expect(page.getByText(/Patch 2 \/ /)).toBeVisible()
  const position = page.getByRole('slider', { name: 'Position', exact: true })
  await position.press('End')
  await expect(position).toHaveValue('100')
  const play = button(page, 'Play pattern motion')
  await expect(play).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await play.click()
  await expect(position).not.toHaveValue('100')
  await expect(position).toHaveValue('100')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(play).toHaveCount(0)
  await button(page, 'Previous frame').click()
  await expect(canvas).toHaveCount(0)
  await expect(page.getByText(/Advance one frame/)).toBeVisible()
})

test('changing the 3D source cancels a camera tour before its next flight', async ({ page }) => {
  await page.clock.install()
  await page.goto(studio + '?scene=storm')
  await expect(time(page)).toHaveText('31 May 2013 23:32', { timeout: 60_000 })
  const flight = button(page, 'Flight view')
  await tab(page, 'Export').click()
  await button(page, 'Save view').click()
  await flight.click()
  await expect(flight).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Save view').click()

  // Reduced motion applies the first pose immediately. Hold its five-second
  // timer while selecting a different grid, even on a slow software GPU.
  await page.clock.pauseAt(new Date(Date.now() + 10_000))
  await button(page, 'Play tour · 2 views').click()
  await expect(flight).toHaveAttribute('aria-pressed', 'false')
  await tab(page, 'Volume').click()
  await expect(button(page, 'Stop tour')).toBeVisible()
  await button(page, 'Satellite').click()
  await expect(button(page, 'Stop tour')).toHaveCount(0)
  await page.clock.fastForward(5_100)
  await page.clock.resume()
  await expect(page.getByLabel('Interactive 3D storm volume')).toHaveAttribute(
    'data-volume-time',
    '2024-11-20T00:00:00.000Z',
    { timeout: 35_000 },
  )
  await expect(flight).toHaveAttribute('aria-pressed', 'false')
})

test('city renders both local sites, blocks roof readings and preserves the simulation clock on a light change', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1120, height: 770 })
  const remote: string[] = []
  page.on('request', (req) => {
    if (req.url().startsWith('https://')) remote.push(req.url())
  })
  await page.goto(studio + '?scene=city')
  const canvas = page.locator('.ws-city-canvas')
  const caption = page.locator('.ws-city-title')
  const ready = async (name: string) => {
    await expect(caption).toContainText(name, { timeout: 70000 })
    await expect(page.locator('.ws-city-stage')).toHaveAttribute('data-plan', 'false')
    await expect.poll(() => painted(canvas), { timeout: 30000 }).toBeGreaterThan(200)
  }
  await ready('Vancouver')
  await button(page, 'Inspect centre').click()
  const pick = page.getByRole('region', { name: 'Selected city point' })
  await expect(pick).toBeVisible()
  if ((await pick.innerText()).includes('above ground')) await expect(pick).toContainText('No street wind reading')
  await button(page, 'Clear city reading').click()
  await tab(page, 'Rain').click()
  const clock = page.getByRole('slider', { name: 'Simulation time' })
  await expect(clock).toBeEnabled({ timeout: 30000 })
  await clock.press('End')
  await expect(page.locator('.ws-city-time')).toContainText('Minute 60 of 60')
  await expect(page.locator('.ws-city-metrics')).toContainText('70,000 m³')
  await button(page, 'Night').click()
  await expect(clock).toHaveValue('60')
  await tab(page, 'Location').click()
  await button(page, 'Prince George').click()
  await ready('Prince George')
  await expect(page.locator('.ws-city-credit')).toContainText('City of Prince George')
  await tab(page, 'Quake').click()
  await expect(caption).toContainText('S wave toward')
  await button(page, 'Step forward').click()
  await expect(clock).toHaveValue('1.9')
  expect(remote).toEqual([])
})

test('Pacific moisture transport follows the forecast and hides incomplete candidate outlines on demand', async ({
  page,
}) => {
  await page.goto(studio)
  await expect(time(page)).toHaveText('20 Nov 2024 00:00', { timeout: 60_000 })
  await page.getByRole('button', { name: /^Vapour transport/ }).click()
  const sources = button(page, 'Active layers and times')
  await expect(sources).toContainText('Integrated water vapour transport')
  await expect(sources).toContainText('3,423 km')
  await expect(sources).toContainText('incomplete boundary')
  await expect(page.locator('.ws-legend')).toContainText('kg/(m·s)')
  // Brown on a light map, yellow on a dark one. None should remain under a new time or after disabling the screen.
  const inks = { light: [138, 67, 0], dark: [255, 223, 144] }
  const pixelsOf = (ink: number[]) => () =>
    page.locator('canvas[data-weather-overlay="annotations"]').evaluate((canvas: HTMLCanvasElement, ink) => {
      const rgba = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
      let pixels = 0
      for (let i = 0; i < rgba.length; i += 4)
        if (rgba[i + 3] > 240 && ink.every((value, channel) => Math.abs(rgba[i + channel] - value) < 6)) pixels++
      return pixels
    }, ink)
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(pixelsOf(inks.dark)).toBeGreaterThan(20)
  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(pixelsOf(inks.dark)).toBe(0)
  const outline = pixelsOf(inks.light)
  await expect.poll(outline).toBeGreaterThan(20)
  const toggle = button(page, 'Atmospheric river candidates')
  await toggle.click()
  await expect.poll(outline).toBe(0)
  await expect(sources).not.toContainText('incomplete boundary')
  await toggle.click()
  await expect.poll(outline).toBeGreaterThan(20)
  await button(page, 'Next frame').click()
  await expect(sources).toContainText('No connected band')
  await expect.poll(outline).toBe(0)
})

test('HRDPS clears an upper-air replay and only contacts the mirror after a download click', async ({ page }) => {
  const files: string[] = []
  await page.context().route('**/dynamical/eccc-hrdps-grib/**', async (route) => {
    files.push(route.request().method())
    await route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' } })
  })
  await page.goto(studio + '?scene=jet')
  const status = button(page, 'Active layers and times')
  await expect(status).toContainText('250 hPa', { timeout: 60_000 })
  await expect(wind(page)).toHaveCount(1)
  await choose(page.getByRole('combobox', { name: 'Forecast model', exact: true }), { value: 'hrdps_native' })
  await expect(status).toContainText('Grid not loaded')
  await expect(wind(page)).toHaveCount(0)
  await expect(button(page, 'Temperature')).toBeDisabled()
  await expect(button(page, 'Pressure')).toBeEnabled()
  await expect(timeline(page)).toHaveCount(0)
  expect(files).toEqual([])
  await button(page, 'Load HRDPS for this area').click()
  await expect(button(page, 'Retry')).toBeVisible({ timeout: 35_000 })
  expect(files).toEqual(['HEAD'])
  await expect(status).toContainText('HRDPS 2.5 km unavailable')
  await expect(status).toContainText('HTTP 503')
  await expect(wind(page)).toHaveCount(0)
  await choose(page.getByRole('combobox', { name: 'Forecast model', exact: true }), { value: 'replay' })
  await expect(status).toContainText('Wind at 10 m')
  await expect(wind(page)).toHaveCount(1)
})

test('retrying a missing optional replay layer keeps the selected time', async ({ page }) => {
  await page.route('**/weather-replays/ivt-pacific-20241119.bin.gz', (route) => route.abort(), { times: 1 })
  await page.goto(studio)
  const vapour = page.getByRole('button', { name: /^Vapour transport/ })
  const retry = button(page, 'Retry replay fields')
  await expect(retry).toBeVisible({ timeout: 60_000 })
  await expect(vapour).toBeDisabled()
  await expect(wind(page)).toHaveCount(1)
  await button(page, 'Next frame').click()
  await expect(time(page)).toHaveText('20 Nov 2024 03:00')
  await retry.click()
  await expect(wind(page)).toHaveCount(1)
  await expect(time(page)).toHaveText('20 Nov 2024 03:00')
  await expect(retry).toHaveCount(0)
  await expect(vapour).toBeEnabled()
  await vapour.click()
  await expect(button(page, 'Active layers and times')).toContainText('No connected band')
})

test('forecast sections distinguish cloud cover from an estimated precipitation echo', async ({ page }) => {
  await page.goto(studio)
  await expect(time(page)).toHaveText('20 Nov 2024 00:00', { timeout: 60_000 })
  await button(page, 'View forecast clouds in 3D').click()
  await button(page, 'W–E').click()
  const plot = page.getByRole('button', { name: /^Forecast cloud and echo slice at/ })
  const reading = page.getByRole('figure').locator('output')
  await plot.press('Enter')
  await expect(reading).toContainText('Low 0.4% · Mid 100% · High 100%')
  await expect(reading).toContainText('No estimated echo')
  const cover = () =>
    page
      .getByRole('figure')
      .locator('canvas')
      .evaluate((canvas: HTMLCanvasElement) => {
        const x = Math.floor(canvas.width / 2)
        const pixels = canvas.getContext('2d')!.getImageData(x, 0, 1, canvas.height).data
        return pixels.some((v, i) => i % 4 === 3 && v > 0)
      })
  await expect.poll(cover).toBe(true)
  await plot.press('ArrowRight')
  await expect(reading).toContainText('Low 0%')
  await button(page, 'Reflectivity').click()
  await expect.poll(cover).toBe(false)
  await button(page, 'Clouds').click()
  await expect.poll(cover).toBe(true)
})

test('Fraser Valley samples native MRMS heights over terrain and disables Doppler on the map', async ({ page }) => {
  await page.goto(studio + '?scene=fraser')
  const volume = page.getByLabel('Interactive 3D storm volume')
  await expect(time(page)).toHaveText('15 Nov 2021 16:00', { timeout: 60_000 })
  await expect(timeline(page)).toHaveAttribute('max', '5')
  await expect(volume).toHaveAttribute('data-terrain', 'elevated', { timeout: 40_000 })
  await expect.poll(() => painted(volume)).toBeGreaterThan(180)
  await button(page, 'W–E').click()
  const figure = page.getByRole('figure')
  await figure.getByRole('button').first().press('Enter')
  const sample = figure.locator('output')
  await expect(sample).toContainText('49.145°, -122.395°')
  await expect(sample).toContainText('Column peak 36.5 dBZ · 1.0 km ASL')
  await expect(sample).toContainText('Ground ≈ 15 m ASL')
  await button(page, 'Next frame').click()
  await expect(volume).toHaveAttribute('data-volume-time', '2021-11-15T16:20:33.000Z')
  await button(page, 'Weather map').click()
  await expect(button(page, 'Velocity')).toBeDisabled()
  await expect.poll(() => painted(page.locator('canvas.maplibregl-canvas')), { timeout: 40_000 }).toBeGreaterThan(80)
  await choose(page.getByRole('combobox', { name: 'Radar replay', exact: true }), { value: 'KTBW' })
  await expect(button(page, 'Velocity')).toBeEnabled()
  await expect(time(page)).toHaveText('9 Oct 2024 19:15')
  await expect(button(page, 'Active layers and times')).toContainText('KTBW')
})

test('Milton radar and cloud heights use overlapping scans and keep the paired step on source changes', async ({
  page,
}) => {
  await page.goto(studio + '?scene=milton-radar')
  const volume = page.getByLabel('Interactive 3D storm volume')
  await expect(volume).toHaveAttribute('data-volume-time', '2024-10-09T19:15:36.692Z', { timeout: 60_000 })
  const caption = button(page, 'Active layers and times')
  await expect(caption).toContainText('GOES-16 · Cloud tops · 9 Oct, 19:10 UTC')
  await expect(caption).toContainText('KTBW · Level II')
  await button(page, 'W–E').click()
  const chart = page.getByRole('figure')
  await chart.getByRole('button').first().press('Enter')
  await expect(chart.locator('output')).toContainText('Column peak 42 dBZ')
  await expect(chart.locator('output')).toContainText('GOES-16 top · 16.25 km ASL')
  const slice = chart.locator('canvas').first()
  const capture = () => slice.evaluate((el: HTMLCanvasElement) => el.toDataURL())
  const both = await capture()
  await button(page, 'GOES tops').click()
  await expect(caption).not.toContainText('GOES-16')
  await expect.poll(async () => (await capture()) !== both).toBe(true)
  await expect(chart.locator('output')).toContainText('Column peak 42 dBZ')
  await button(page, 'GOES tops').click()
  await button(page, 'Next frame').click()
  await expect(volume).toHaveAttribute('data-volume-time', '2024-10-09T19:22:56.341Z')
  await button(page, 'Satellite').click()
  await expect(volume).toHaveAttribute('data-volume-time', '2024-10-09T19:20:00.000Z')
  await button(page, 'Next frame').click()
  await expect(volume).toHaveAttribute('data-volume-time', '2024-10-09T19:30:00.000Z')
  await button(page, 'Radar scans').click()
  await expect(volume).toHaveAttribute('data-volume-time', '2024-10-09T19:37:32.795Z')
  await expect(caption).toContainText('9 Oct, 19:30 UTC')
})

test('Prince George humidity, wind and terrain stay aligned through a section, flight and point inspection', async ({
  page,
}) => {
  await page.goto(studio + '?scene=interior')
  const volume = page.getByLabel('Interactive 3D storm volume')
  await expect(time(page)).toHaveText('29 Dec 2026 06:00', { timeout: 60_000 })
  await expect(volume).toHaveAttribute('data-terrain', 'elevated', { timeout: 40_000 })
  await expect.poll(() => painted(volume)).toBeGreaterThan(160)
  await expect(button(page, 'Active layers and times')).toContainText('14 pressure levels')
  await button(page, 'W–E').click()
  const chart = page.getByRole('figure')
  await chart.getByRole('button').first().press('Enter')
  await expect(chart.locator('output')).toContainText('52.5% RH · 5.5 km ASL')
  await expect(chart.locator('output')).toContainText('Model terrain ≈ 606 m ASL')
  await expect(chart.locator('output')).toContainText('Column peak 77% RH')
  await button(page, 'Off').click()
  await button(page, 'Flight view').click()
  await expect(button(page, 'Flight view')).toHaveAttribute('aria-pressed', 'true')
  await volume.press('r')
  const status = volume.locator('..').getByRole('status')
  await expect(status).toContainText('above model terrain')
  await expect(status).toContainText('HRDPS wind')
  await button(page, 'Weather map').click()
  await expect(wind(page)).toHaveAttribute('data-valid-time', String(Date.UTC(2026, 11, 29, 6)), { timeout: 35_000 })
  await expect(button(page, 'Active layers and times')).toContainText('Relative humidity · 700 hPa')
  await page.locator('canvas.maplibregl-canvas').press('Enter')
  const point = page.getByRole('region', { name: 'Point inspector' })
  await expect(point.getByRole('table', { name: /sampled HRDPS model level/ }).locator('tbody tr')).toHaveCount(15)
  await button(page, 'Use 500 hPa on the map').click()
  await expect(button(page, 'Active layers and times')).toContainText('500 hPa')
  await expect(button(page, 'Use 500 hPa on the map')).toHaveAttribute('aria-pressed', 'true')
})

test('a missing Prince George archive offers an in-place retry without fabricated humidity', async ({ page }) => {
  await page.route('**/weather-replays/hrdps-interior.bin.gz*', (route) => route.abort())
  await page.goto(studio + '?scene=interior')
  const caption = button(page, 'Active layers and times')
  await expect(caption).toContainText('HRDPS unavailable', { timeout: 60_000 })
  await expect(caption).not.toContainText('Loading humidity profile')
  await page.unroute('**/weather-replays/hrdps-interior.bin.gz*')
  await button(page, 'Retry').click()
  await expect(page.getByLabel('Interactive 3D storm volume')).toHaveAttribute('data-terrain', 'elevated', {
    timeout: 40_000,
  })
  await expect(caption).toContainText('14 pressure levels')
})

// Keep the browser and provider on the same UTC hour, including when a run crosses the hour.
const hourMs = 3_600_000
const currentHour = Math.floor(Date.now() / hourMs) * hourMs

function hourlyGrid(
  params: URLSearchParams,
  fields: Record<string, [unit: string, value: (lead: number) => number]>,
  available = Infinity,
) {
  const past = Number(params.get('past_hours'))
  const length = past + Number(params.get('forecast_hours'))
  const leads = Array.from({ length }, (_, i) => i - past)
  const hourly: Record<string, (number | null)[]> = {
    time: leads.map((lead) => (currentHour + lead * hourMs) / 1000),
  }
  const hourly_units: Record<string, string> = { time: 'unixtime' }
  for (const [name, [unit, value]] of Object.entries(fields)) {
    hourly_units[name] = unit
    hourly[name] = leads.map((lead) => (lead < available ? value(lead) : null))
  }
  const lng = params.get('longitude')!.split(',')
  return params
    .get('latitude')!
    .split(',')
    .map((lat, i) => ({
      location_id: i,
      latitude: Number(lat),
      longitude: Number(lng[i]),
      hourly_units,
      hourly,
    }))
}

test('opt-in GFS map range clears an empty forecast and retries up to the last real hour', async ({ page }) => {
  const requests: number[] = []
  await page.clock.setFixedTime(new Date(currentHour))
  await page.route('https://api.open-meteo.com/v1/forecast?**', async (route) => {
    const params = new URL(route.request().url()).searchParams
    expect(params.get('models')).toBe('gfs_global')
    requests.push(Number(params.get('forecast_hours')))
    // The first extended response contains history only. Retry returns eight trailing null hours.
    const json = hourlyGrid(
      params,
      {
        temperature_2m: ['°C', () => 12],
        wind_speed_10m: ['m/s', () => 9],
        wind_direction_10m: ['°', () => 220],
      },
      requests.length === 2 ? 0 : 376,
    )
    await route.fulfill({ json })
  })
  await page.goto(studio)
  await expect(time(page)).toHaveText('20 Nov 2024 00:00', { timeout: 60_000 })
  await choose(page.getByRole('combobox', { name: 'Forecast model', exact: true }), { value: 'gfs_global' })
  const range = page.getByRole('group', { name: 'Forecast range', exact: true })
  const max = range.getByRole('button', { name: 'Max · 16 days' })
  const end = page.getByTestId('forecast-range-end')
  await expect(timeline(page)).toHaveAttribute('max', '71')
  await expect(wind(page)).toHaveAttribute('data-valid-time', String(currentHour))
  await expect(range.getByRole('button', { name: '48 h' })).toHaveAttribute('aria-pressed', 'true')
  await max.click()
  await expect(button(page, 'Load forecast range')).toBeEnabled()
  expect(requests).toEqual([48])
  await button(page, 'Load forecast range').click()
  await expect(button(page, 'Retry')).toBeVisible()
  await expect(button(page, 'Active layers and times')).toContainText('No forecast values were available')
  await expect(wind(page)).toHaveCount(0)
  await expect(timeline(page)).toHaveCount(0)
  await expect(end).toHaveCount(0)
  await button(page, 'Retry').click()
  await expect(timeline(page)).toHaveAttribute('max', String(24 + 376 - 1))
  await expect(max).toHaveAttribute('aria-pressed', 'true')
  await timeline(page).press('End')
  await expect(wind(page)).toHaveAttribute('data-valid-time', String(currentHour + 375 * hourMs))
  await expect(end).toHaveText(`Grid ends ${await timeline(page).getAttribute('aria-valuetext')}.`)
  await button(page, 'Next frame').click()
  await expect(wind(page)).toHaveAttribute('data-valid-time', String(currentHour - 24 * hourMs))
  expect(requests).toEqual([48, 384, 384])
})

test('CAMS field switches reuse a single grid with the correct values and units', async ({ page }) => {
  const requests: string[] = []
  await page.clock.setFixedTime(new Date(currentHour))
  await page.route('https://air-quality-api.open-meteo.com/v1/air-quality?**', async (route) => {
    const params = new URL(route.request().url()).searchParams
    requests.push(params.get('hourly')!)
    expect(params.get('domains')).toBe('cams_global')
    const json = hourlyGrid(params, {
      pm2_5: ['µg/m³', () => 12.5],
      dust: ['µg/m³', () => 43.5],
      aerosol_optical_depth: ['', (lead) => 0.342 + lead * 0.001],
    })
    expect(json).toHaveLength(63)
    await route.fulfill({ json })
  })
  await page.goto(studio)
  await expect(time(page)).toHaveText('20 Nov 2024 00:00', { timeout: 60_000 })
  await tab(page, 'Air').click()
  expect(requests).toEqual([])
  await page.getByRole('button', { name: /CAMS air forecast/ }).click()
  const fields = page.getByRole('group', { name: 'CAMS forecast field' })
  const legend = page.locator('.ws-legend')
  const probe = async (field: string, title: string, reading: string) => {
    await expect(fields.getByRole('button', { name: field, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(legend).toContainText(title)
    await page.locator('canvas.maplibregl-canvas').hover()
    await expect(legend).toContainText(reading)
  }
  await probe('PM2.5', 'CAMS PM2.5', '12.5 µg/m³')
  await fields.getByRole('button', { name: 'Dust' }).click()
  await probe('Dust', 'CAMS dust', '43.5 µg/m³')
  await fields.getByRole('button', { name: 'AOD' }).click()
  await probe('AOD', 'CAMS aerosol optical depth', '0.342 unitless')
  await button(page, 'Next frame').click()
  await probe('AOD', 'CAMS aerosol optical depth', '0.343 unitless')
  await fields.getByRole('button', { name: 'PM2.5', exact: true }).click()
  await probe('PM2.5', 'CAMS PM2.5', '12.5 µg/m³')
  expect(requests).toEqual(['pm2_5,dust,aerosol_optical_depth'])
})
