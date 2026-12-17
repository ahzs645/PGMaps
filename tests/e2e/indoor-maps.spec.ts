import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { choose } from './styled-select'

const root = resolve(process.env.OPENINDOORMAPS_DIR || '../openindoormaps', 'build/campus')
test.skip(!existsSync(resolve(root, 'campus.js')), 'Requires a local OpenIndoorMaps build:campus')
test.use({
  launchOptions: {
    executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
  },
})
test.setTimeout(90000)

async function checkMobileOverlay(page: Page, selector: string) {
  const canvas = page.locator(selector).first()
  await expect(canvas).toBeVisible()
  const toolbar = await page.locator('[data-map-mobile-toolbar="true"]').boundingBox()
  const modes = await page.getByRole('group', { name: 'Map view' }).boundingBox()
  expect(toolbar!.height).toBeGreaterThan(0)
  expect((await canvas.boundingBox())!.y).toBe(0)
  expect(modes!.y).toBeGreaterThanOrEqual(toolbar!.y + toolbar!.height)
}

test('UNBC uses one GeoToolkit scene, including cross-floor directions and the public hand-off', async ({
  page,
  request,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const files: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/__indoor/')) files.push(req.url())
  })
  await page.goto('/dev')
  await page.getByRole('link', { name: 'Open UNBC indoor map' }).click()
  const view = page.locator('.scene-viewport')
  await expect(view).toHaveAttribute('data-status', 'ready')
  await expect(view).toHaveAttribute('data-layer', 'outline')
  expect(files.filter((f) => f.endsWith('.bin'))).toHaveLength(2)
  expect(files.some((f) => f.includes('route.worker'))).toBe(false)
  expect((await request.get('/__indoor/assets/network.json')).status()).toBe(404)
  const canvas = await page.getByLabel('3D campus map').elementHandle()
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  await expect(view).toHaveAttribute('data-layer', 'interior')
  await page.getByRole('button', { name: '3D', exact: true }).click()
  await page.getByRole('button', { name: 'Tilt up' }).click()
  await page.getByRole('textbox', { name: 'Room number or name' }).fill('bookstore')
  await page
    .getByRole('button', { name: /07-240/ })
    .first()
    .click()
  const link = page.getByRole('link', { name: /Open in OpenIndoorMaps/ })
  await expect(link).toHaveAttribute('href', /campus\/3d\?profile=walk&place=rm-/)
  await page.getByRole('button', { name: 'Clear Room number or name' }).click()
  await page.getByRole('button', { name: 'Directions', exact: true }).click()
  for (const [field, name] of [
    ['Starting point', '10-1000'],
    ['Destination', '10-2000'],
  ]) {
    await page.getByRole('textbox', { name: field }).fill(name)
    await page
      .getByRole('button', { name: new RegExp(name) })
      .first()
      .click()
  }
  await choose(page.getByRole('combobox', { name: 'Route profile' }), 'nosteps')
  await page.getByRole('button', { name: 'Show route' }).click()
  await expect(page.getByText(/^12\.4 m/)).toBeVisible()
  await expect(link).toHaveAttribute('href', /campus\/3d\?profile=nosteps&from=rm-.+&to=rm-/)
  await page
    .getByRole('button', { name: /Arrive.*Floor 2/i })
    .last()
    .click()
  await expect(view).toHaveAttribute('data-floor', '2')
  await expect(view).toHaveAttribute('data-status', 'ready')
  expect(await canvas?.evaluate((node) => node.isConnected)).toBe(true)
  expect(errors).toEqual([])
})

test('a phone can open a sample route, collapse the panel and explore another floor', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dev/indoor-maps')
  const view = page.locator('.scene-viewport')
  await expect(view).toHaveAttribute('data-status', 'ready')
  await page.getByRole('button', { name: 'Show panel', exact: true }).click()
  await page.getByText('Try 08-155 → 10-1060').click()
  await expect(page.getByText(/^30\.1 m · 5 steps/)).toBeVisible()
  await expect(page.getByText(/verify access on site/i)).toHaveCount(0)
  await expect(page.getByText('Access', { exact: true })).toHaveCount(0)
  await expect(view).toHaveAttribute('data-layer', 'interior')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('group', { name: 'Campus floor' }).getByRole('button', { name: '4', exact: true }).click()
  await expect(view).toHaveAttribute('data-floor', '4')
  await expect(view).toHaveAttribute('data-status', 'ready')
  await expect(page.getByRole('button', { name: 'Show panel', exact: true })).toBeVisible()
  await expect(view.locator('.scene-lift')).toHaveCount(6)
})

test('a missing drawing has a working retry', async ({ page }) => {
  await page.route('**/__indoor/assets/1-*.bin', (route) => route.fulfill({ body: 'damaged' }), { times: 1 })
  await page.goto('/dev/indoor-maps?view=3d')
  await expect(page.getByText('Drawing unavailable')).toBeVisible()
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
})

test('a real threshold still appears when the general access reminder is off', async ({ page }) => {
  await page.goto('/dev/indoor-maps')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
  await page.getByRole('button', { name: 'Directions', exact: true }).click()
  for (const [field, name] of [
    ['Starting point', '04-126'],
    ['Destination', '09-200'],
  ]) {
    await page.getByRole('textbox', { name: field }).fill(name)
    await page
      .getByRole('button', { name: new RegExp(name) })
      .first()
      .click()
  }
  await choose(page.getByRole('combobox', { name: 'Route profile' }), 'nosteps')
  await page.getByRole('button', { name: 'Show route' }).click()
  await expect(page.getByText(/50 mm/).first()).toBeVisible()
  await expect(page.getByText(/verify access on site/i)).toHaveCount(0)
})

test('the map locates the campus, compares City geometry and saves paired points locally', async ({ page }) => {
  test.setTimeout(130_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1440, height: 970 })
  await page.goto('/dev/indoor-maps')
  await expect(page.getByRole('button', { name: 'Map', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const map = page.getByTestId('unbc-city-map')
  await expect(map.getByText('3333 University Way')).toBeVisible()
  await expect(map.getByRole('link', { name: /187676/ })).toHaveAttribute('href', /2f515830cc0843cc857ae2dea9ad5e5b_7/)
  await expect(map.getByRole('button', { name: /Enter building/ })).toHaveCount(8)
  await map.getByRole('button', { name: 'City outline' }).click()
  await expect(map.getByRole('button', { name: /Enter building/ })).toHaveCount(0)
  await map.getByRole('button', { name: 'Match points' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/6 controls · 0.66 m RMS · 6 checks · 0.81 m RMS/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Select map point 1', exact: true }).click()
  await dialog.getByRole('button', { name: 'Use as check' }).click()
  await expect(dialog.getByText(/5 controls .*7 checks/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Save alignment' }).click()
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: 'Map', exact: true }).click()
  await map.getByRole('button', { name: 'Match points' }).click()
  await expect(dialog.getByText(/5 controls .*7 checks/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Reset to original' }).click()
  await expect(dialog.getByText(/6 controls .*6 checks/)).toBeVisible()
  await dialog.getByTestId('georeference-source').click()
  await expect(dialog.getByRole('button', { name: 'Cancel new pair' })).toBeVisible()
  await dialog
    .getByTestId('georeference-reference')
    .locator('canvas.maplibregl-canvas')
    .click({ position: { x: 210, y: 240 } })
  await expect(dialog.getByText(/7 controls .*6 checks/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Reset to original' }).click()
  await dialog.getByRole('button', { name: 'Save alignment' }).click()
  await page.getByRole('textbox', { name: 'Room number or name' }).fill('bookstore')
  await page
    .getByRole('button', { name: /07-240/ })
    .first()
    .click()
  await map.getByRole('button', { name: /Go inside .*07-240/ }).click()
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-layer', 'interior')
  await expect(map).toHaveCount(0)
  expect(errors).toEqual([])
})

test('phone city view leaves all eight building buttons usable and enters the 3D scene', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 })
  await page.goto('/dev/indoor-maps?view=map')
  const map = page.getByTestId('unbc-city-map')
  await expect(map.getByRole('button', { name: /Enter building/ })).toHaveCount(8)
  await expect(map.getByText('3333 University Way')).toBeVisible()
  await expect(map.getByText('Loading map data')).toHaveCount(0, { timeout: 20000 })
  await checkMobileOverlay(page, 'canvas.maplibregl-canvas')
  await map.getByRole('button', { name: 'Explore Building 14' }).click({ trial: true })
  for (const button of await map.getByRole('button', { name: /Enter building/ }).all())
    await button.click({ trial: true, timeout: 7000 })
  await map.getByRole('button', { name: 'Enter building 03' }).click()
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-layer', 'interior')
  await expect(map).toHaveCount(0)
})

test('UNBC trails retain the raw traces and review decisions beside the connected walk', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/indoor-maps?view=trails')
  await button('Bus shelter').click()
  await choose(page.getByRole('combobox', { name: 'Walk to' }), 'L12')
  await expect(page.getByText('559.9 m', { exact: true })).toBeVisible()
  await button('Swap walking stops').click()
  await expect(page.getByRole('combobox', { name: 'Walk to' })).toHaveAttribute('data-value', 'P01')
  await page.getByText('Bus shelter → EFL to Building 4').click()
  await expect(page.getByText('Indoor connection required', { exact: true })).toBeVisible()
  await expect(page.getByText(/The 35.7 m gap/)).toBeVisible()
  await button('Review').click()
  await page.getByText('Inspect the Building 4 gap').click()
  await expect(page.getByText('35.68 m gap')).toBeVisible()
  await button('Original').click()
  await expect(page.getByText(/19 paths · 4.41 km · 1 bus shelter/)).toBeVisible()
  await choose(page.getByRole('combobox', { name: 'Original trace' }), 'L12')
  await expect(page.getByText(/original points/)).toBeVisible()
  await button('Walk').click()
  await expect(page.getByText('Indoor connection required', { exact: true })).toBeVisible()
})

test('a single trip follows indoor steps, the exterior walk and the second indoor approach', async ({ page }) => {
  test.setTimeout(135000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/indoor-maps')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
  await page.getByText('Try Bookstore → 10-1060 via outdoors').click()
  await expect(page.getByText(/^594.1 m · 26 steps/)).toBeVisible({ timeout: 25000 })
  await expect(page.getByText(/324.4 m outside/)).toBeVisible()
  await expect(page.getByText(/Dashed entrance links are estimated/)).toBeVisible()
  const map = page.getByTestId('unbc-city-map')
  await expect(map.getByRole('button', { name: /View indoor approach/ })).toHaveCount(2)
  await button('View indoor approach at 06-201').click()
  await expect(map).toHaveCount(0)
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-floor', '2')
  const steps = page.getByRole('group', { name: 'Journey steps' })
  await button('Next step').click()
  await expect(steps).toContainText('Provisional exit · Exit Conference Centre via 06-201 · Floor 2')
  await expect(map).toBeVisible()
  await button('Next step').click()
  await expect(steps).toContainText('Follow Building 8')
  await button('Indoor finish').click()
  await expect(steps).toContainText('07-211')
  await expect(map).toHaveCount(0)
  await button('Previous step').click()
  await expect(steps).toContainText('Provisional entry · Enter Agora Courtyard via 07-211 · Floor 1')
  await expect(map).toBeVisible()
  await button('Return to entire route').click()
  await expect(button('Fit entire route')).toBeVisible()
  await button('Swap endpoints').click()
  await button('Show route').click()
  await expect(page.getByText(/324.4 m outside/)).toBeVisible({ timeout: 20000 })
  expect(errors).toEqual([])
})

test('a trail stop can be paired with a room without promising a step-free route', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=trails')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Bus shelter').click()
  await button('Use in campus directions').click()
  await page.getByRole('textbox', { name: 'Destination' }).fill('bookstore')
  await page
    .getByRole('button', { name: /07-240/ })
    .first()
    .click()
  const profile = page.getByRole('combobox', { name: 'Route profile' })
  await choose(profile, 'nosteps')
  await button('Show route').click()
  await expect(page.getByText(/Choose Walking to preview/)).toBeVisible()
  await choose(profile, 'walk')
  await expect(page.getByText(/^108.2 m · 10 steps/)).toBeVisible({ timeout: 20000 })
  await expect(page.getByText(/81.8 m outside/)).toBeVisible()
  await expect(button('View indoor approach at 06-201')).toBeVisible()
  await button('Swap endpoints').click()
  await button('Show route').click()
  await expect(page.getByText(/81.8 m outside/)).toBeVisible({ timeout: 20000 })
  await button('Clear Destination').click()
  await page.getByRole('textbox', { name: 'Destination' }).fill('shelter')
  await page
    .getByRole('button', { name: /Bus shelter.*(Outdoors|Campus path)/ })
    .first()
    .click()
  await expect(button('Show route')).toBeEnabled()
})

test('guide draws both vector sheets, exports the directory and opens a matched room for directions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1380, height: 920 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/indoor-maps?view=guide')
  const sheet = page.getByRole('region', { name: 'UNBC campus guide picture' })
  await expect(sheet.locator('[role="button"][data-guide-id]')).toHaveCount(51)
  // All 12 explicit matches must still resolve in the actual visitor directory.
  for (const [marker, room] of Object.entries({
    p2: '03-1079',
    p15: '07-204',
    pA: '06-213',
    pB: '07-238',
    pC: '07-212',
    pD: '07-150',
    pE: '07-152',
    pF: '07-158',
    pG: '09-200',
    pH: '08-164',
    pI: '08-166',
  })) {
    await sheet.locator('[role="button"][data-guide-id="' + marker + '"]').click()
    await expect(page.getByText(new RegExp(room + ' · Floor'))).toBeVisible()
  }
  await sheet.locator('[role="button"][data-guide-id="p6"]').click()
  await expect(page.getByText(/07-240 · Floor 1 · Bookstore/)).toBeVisible()
  await button('Focus').click()
  await expect(sheet.getByText('UNBC / PRINCE GEORGE')).toHaveCount(0)
  const download = page.waitForEvent('download')
  await button('SVG').click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/directory\.svg$/)
  const svg = await readFile(await file.path(), 'utf8')
  expect(svg).toContain('Bookstore &amp; Parking Office')
  expect(svg).toContain('viewBox="0 0 1008 612"')
  expect(svg).not.toContain('data-guide-id')
  await button('Site plan').click()
  await expect(sheet.locator('[role="button"][data-guide-id]')).toHaveCount(9)
  await expect(sheet.getByText('Parking Lot C', { exact: true })).toBeVisible()
  await sheet.locator('[role="button"][data-guide-id="b14"]').click()
  await expect(page.getByText(/LiDAR exterior/)).toBeVisible()
  await expect(button('Open 3D')).toBeEnabled()
  await button('Directory').click()
  const search = page.getByRole('textbox', { name: 'Search campus guide' })
  await search.fill('07-238')
  await search.press('Enter')
  await button('Directions').click()
  await expect(page.getByRole('textbox', { name: 'Starting point' })).toBeVisible()
  await expect(button('Clear Destination')).toBeVisible()
  await expect(page.getByText('07-238 · Floor 1')).toBeVisible()
})
test('phone guide lets visitors select a marker, enlarge it and return to the indoor view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dev/indoor-maps?view=directory')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const sheet = page.getByRole('region', { name: 'UNBC campus guide picture' })
  await expect(sheet.locator('g[transform*="rotate(-90)"]')).toHaveCount(1)
  await sheet.locator('[role="button"][data-guide-id="pB"]').click()
  await expect(btn('Show all')).toBeVisible()
  await btn('Open 3D').click()
  await expect(btn('3D')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-floor', '1')
  await btn('Guide').click()
  await btn('Site plan').click()
  await sheet.locator('[role="button"][data-guide-id="b5"]').click()
  await btn('Open 3D').click()
  await expect(btn('3D')).toHaveAttribute('aria-pressed', 'true')
})

test('entrance review maps the four estimated gaps and honours exclusions without certifying access', async ({
  page,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/indoor-maps')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
  await button('Review entrances').click()
  await expect(page.getByTestId('unbc-city-map').getByText('Unverified gap · 11.4 m')).toBeVisible()
  const file = page.waitForEvent('download')
  await button('Field checklist · GeoJSON').click()
  const survey = JSON.parse(await readFile(await (await file).path(), 'utf8'))
  expect(survey.features.map((f: { properties: { gap_m: number } }) => f.properties.gap_m)).toEqual([
    11.4, 1.8, 6, 10.9,
  ])
  for (const { properties: p } of survey.features) {
    expect(p.step_free).toBe('Unknown')
    expect(p.path_elev_m).toBeNull()
    expect(p.door_lon).toBeNull()
    const choice = page.getByRole('button', { name: new RegExp('^' + p.room + ' · Floor . · L') })
    await expect(choice).toContainText(p.building)
    await expect(choice).toContainText(p.gap_m.toFixed(1) + ' m')
    await choice.click()
    await expect(
      page.getByTestId('unbc-city-map').getByText('Unverified gap · ' + p.gap_m.toFixed(1) + ' m'),
    ).toBeVisible()
    await button('Exclude ' + p.room + ' from routes').click()
  }
  await expect(page.getByText(/Model level 1.25/)).toBeVisible()
  await button('Back to campus').click()
  await page.getByText('Try Bus shelter → Bookstore').click()
  await expect(page.getByText(/All proposed entrances are excluded/)).toBeVisible()
  await button('Review entrances · 4 excluded').click()
  await button('Exclude 06-201 from routes').click()
  await button('Back to campus').click()
  await button('Show route').click()
  await expect(button('View indoor approach at 06-201')).toBeVisible({ timeout: 20000 })
  await button('Review entrances · 3 excluded').click()
  await button('Inspect 06-201 indoors').click()
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-floor', '2')
  await expect(page.getByTestId('unbc-city-map')).toHaveCount(0)
})

test('phone entrance panel keeps the selected trail visible and permits exclusions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 860 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/indoor-maps')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
  await button('Show panel').click()
  await button('Review entrances').click()
  const choice = page.getByRole('button', { name: /^07-211 · Floor 1 · L18/ })
  await expect(choice).toContainText('L18 · 1.8 m')
  await choice.click()
  await expect(page.getByTestId('unbc-city-map').getByText('Trail L18', { exact: true })).toBeVisible()
  await button('Show panel').click()
  await button('Exclude 07-211 from routes').click()
  await expect(choice).toContainText('L18 · Excluded')
})

test('Sport Centre from the guide, private plans, reverse walk and route replay', async ({ page, request }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/indoor-maps?view=site')
  await page.locator('[role="button"][data-guide-id="b14"]').click()
  await button('Open 3D').click()
  await expect(button('14-200 · Estimate')).toBeVisible()
  await expect(page.getByText(/14-200 · Estimated approach · 9.6 m/)).toBeVisible()
  expect((await request.get('/__indoor/sport-plans.json')).status()).toBe(404)
  expect(
    (await request.get('/__indoor/sport-plans.json', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status(),
  ).toBe(404)
  await button('Review floor plans').click()
  if (existsSync(resolve('../UNBC-private/sport-plans.json'))) {
    for (const [floor, n] of [
      ['Main', 55],
      ['Upper', 13],
      ['Lower', 47],
    ] as const) {
      await button(floor).click()
      await expect(page.getByRole('img', { name: floor + ' level · all rooms' }).locator('text')).toHaveCount(n)
    }
    await button('Main').click()
    await choose(page.getByRole('combobox', { name: 'Room on this level' }), '14-200')
    await expect(page.getByRole('img', { name: 'Main level · Vestibule' })).toBeVisible()
  } else await expect(page.getByText('Local drawings unavailable')).toBeVisible()
  await button('Exterior').click()
  await button('Exclude 14-200 from routes').click()
  await expect(button('From Bookstore')).toBeDisabled()
  await button('Exclude 14-200 from routes').click()
  await button('From Bookstore').click()
  await expect(page.getByText(/^476.3 m · 14 steps/)).toBeVisible({ timeout: 25000 })
  await page.getByRole('button', { name: /From L02 to the Sport Centre/ }).click()
  const steps = page.getByRole('group', { name: 'Journey steps' })
  await expect(steps).toContainText('14 / 14')
  await expect(page).toHaveURL(/instruction=14/)
  await page.reload()
  await expect(steps).toContainText('14-200 · 9.6 m estimated', { timeout: 25000 })
  await button('Swap endpoints').click()
  await button('Show route').click()
  await button('Follow steps').click()
  await expect(steps).toContainText('From the Sport Centre entrance 14-200 to L02')
  await choose(page.getByRole('combobox', { name: 'Route profile' }), 'nosteps')
  await expect(page.getByText(/Choose Walking to preview/)).toBeVisible()
  await expect(steps).toHaveCount(0)
  expect(errors).toEqual([])
})

test('phone can restore an indoor instruction, continue, then return to overview', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const steps = page.getByRole('group', { name: 'Journey steps' })
  await page.goto('/dev/indoor-maps?from=08-155&to=10-1060&instruction=2')
  await expect(steps).toContainText('2 / 5', { timeout: 25000 })
  await checkMobileOverlay(page, '.scene-viewport canvas')
  const controls = await page.getByRole('group', { name: 'Map view' }).boundingBox()
  expect((await steps.boundingBox())!.y).toBeGreaterThanOrEqual(controls!.y + controls!.height)
  await button('Next step').click()
  await expect(page).toHaveURL(/instruction=3/)
  await page.reload()
  await expect(steps).toContainText('3 / 5', { timeout: 25000 })
  await button('Previous step').click()
  await expect(steps).toContainText('2 / 5')
  await button('Return to entire route').click()
  await expect(page).not.toHaveURL(/instruction=/)
  await button('Follow steps').click()
  await expect(steps).toContainText('1 / 5')
})

test('UNBC winter priorities and vehicle references stay independent of the walking route', async ({ page }) => {
  const requests: string[] = []
  const errors: string[] = []
  page.on('response', (r) => {
    if (r.ok() && /unbc-(winter|roads)\.geojson/.test(r.url()) && !r.url().includes('import')) requests.push(r.url())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/dev/indoor-maps?view=trails')
  await choose(page.getByRole('combobox', { name: 'Walk from' }), 'P01')
  await choose(page.getByRole('combobox', { name: 'Walk to' }), 'W01')
  await expect(page.getByText('391.7 m', { exact: true })).toBeVisible()
  await page.getByText('Roads and parking aisles', { exact: true }).click()
  await page.getByText('Flag walking and road overlaps', { exact: true }).click()
  await expect(page.getByText(/19 red points/)).toBeVisible()
  const winter = page.getByRole('combobox', { name: 'Snow clearing priority' })
  await choose(winter, 'all')
  await expect(page.getByText('P4', { exact: true })).toBeVisible()
  await expect(page.getByText(/OpenStreetMap contributors · ODbL/)).toBeVisible()
  await expect.poll(() => requests.filter((s) => s.includes('unbc-roads')).length).toBeGreaterThan(0)
  await expect.poll(() => requests.filter((s) => s.includes('unbc-winter')).length).toBeGreaterThan(0)
  await choose(winter, '2')
  await expect(page.getByText('P4', { exact: true })).toHaveCount(0)
  await expect(page.getByText('P2', { exact: true })).toBeVisible()
  await expect(page.getByText('391.7 m', { exact: true })).toBeVisible()
  expect(errors).toEqual([])
})
test('EFL through Building 4 uses two allowed entrances and the indoor worker in both directions', async ({ page }) => {
  test.setTimeout(135000)
  await page.goto('/dev/indoor-maps?from=P01&to=L16')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(page.getByText(/170.2 m indoors · 109.1 m outside · 17.4 m estimated/)).toBeVisible({ timeout: 30000 })
  await expect(button('View indoor approach at 04-238')).toBeVisible()
  await button('Through building').click()
  await expect(page.getByTestId('unbc-city-map')).toHaveCount(0)
  await button('Last walk').click()
  await expect(page.getByTestId('unbc-city-map')).toBeVisible()
  await button('Swap endpoints').click()
  await button('Show route').click()
  await expect(page.getByText(/296.8 m · 29 steps/)).toBeVisible({ timeout: 25000 })
  await page.goto('/dev/indoor-maps?from=P01&to=L16&exclude=04-238')
  await expect(page.getByText(/No supported indoor approach/)).toBeVisible({ timeout: 25000 })
  await expect(button('Through building')).toHaveCount(0)
})

test('local interior review keeps drawing labels out of directions and supports both buildings', async ({
  page,
  request,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  for (const headers of [
    {},
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-origin', 'x-forwarded-host': 'external.example' },
  ]) {
    expect((await request.get('/__indoor/campus-interiors.json', { headers })).status()).toBe(404)
  }
  await page.goto('/dev/indoor-maps?view=nsc&review=1')
  if (!existsSync(resolve('../UNBC-private/campus-interiors.json'))) {
    await expect(page.getByText('Local interior unavailable')).toBeVisible()
    await button('Exterior').click()
    await expect(button('Review floor plans')).toBeVisible()
    return
  }
  await expect(page.locator('[data-room]')).toHaveCount(55)
  await expect(page.locator('canvas[aria-label="Main · interior drawing"]')).toBeVisible()
  const links = page.getByRole('combobox', { name: 'Stairs and elevators' })
  if (await links.count()) {
    await choose(links, 'lift-upper')
    await button('Go to Upper').click()
    await expect(page.locator('[data-room]')).toHaveCount(13)
    await expect(page.getByText(/Assumed elevator/)).toBeVisible()
    await button('Go to Main').click()
    await choose(links, 'central-lower')
    await button('Go to Lower').click()
    await expect(page.getByText(/Assumed stairs/)).toBeVisible()
    await button('Go to Main').click()
  }
  await button('Check-in sketch').click()
  await expect(page.getByText(/Proposed entrance to reception/)).toBeVisible()
  await button('Upper').click()
  await expect(page.locator('[data-room]')).toHaveCount(13)
  await button('Lower').click()
  await expect(page.locator('[data-room]')).toHaveCount(47)
  await button('Plan').click()
  await button('Directions').click()
  await expect(button('Swap endpoints')).toBeVisible()
  await page.goto('/dev/indoor-maps?view=efl&review=1')
  await expect(page.locator('[data-room]')).toHaveCount(31)
  await button('From Bookstore').click()
  await expect(button('Review destination interior')).toBeVisible({ timeout: 25000 })
  await expect(page).toHaveURL(/to=n0295/)
  await button('Review destination interior').click()
  await page.setViewportSize({ width: 390, height: 844 })
  if (await links.count()) {
    await choose(links, 'lab-stair')
    await button('Go to Level 2').click()
    await expect(page.getByText(/Assumed stairs/)).toBeVisible()
    await button('Go to Level 1').click()
  }
  await button('Level 2').click()
  await expect(page.locator('[data-room]')).toHaveCount(8)
  await button('Plan').click()
  const combo = page.getByRole('combobox', { name: 'Find a room' })
  await choose(combo, { index: 1 })
  const selected = page.locator('[data-room][aria-pressed=true]')
  await expect(selected).toBeVisible()
  const label = await selected.getAttribute('data-room')
  expect(page.url()).not.toContain(label)
  await button('3D').click()
  await expect(selected).toBeVisible()
  await button('Fit level').click()
  await expect(selected).toHaveCount(0)
  expect(errors).toEqual([])
})
