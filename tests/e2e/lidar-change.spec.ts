import { choose, expectSelected } from './styled-select'
import { expect, test, type Page } from '@playwright/test'
import { decode } from 'fast-png'

test.use({
  serviceWorkers: 'block',
  viewport: { width: 1360, height: 860 },
  launchOptions: {
    executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
  },
})
test.setTimeout(120000)
async function open(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/dev/lidar/change/')
  const map = page.getByTestId('survey-comparison')
  await expect(map).toHaveAttribute('data-ready', 'true', { timeout: 45000 })
  await expect(map.locator('canvas')).toHaveCount(2)
  return { map, errors }
}
test('real Plumas surveys stay aligned across the full swipe and support mixed surfaces', async ({ page }) => {
  const { map, errors } = await open(page)
  const slider = map.getByRole('slider')
  const box = (await map.boundingBox())!
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - box.width * 0.25, y, { steps: 5 })
  await page.mouse.up()
  await expect(slider).toHaveAttribute('aria-valuenow', '25')
  const clip = { x: Math.round(x) - 180, y: Math.round(y) - 140, width: 360, height: 280 }
  async function sample(key: string) {
    await slider.press(key)
    await expect(slider).toHaveAttribute('aria-valuenow', key === 'Home' ? '0' : '100')
    const { data: image, channels } = decode(await page.screenshot({ clip }))
    // Reject a comparison of two empty canvases.
    let green = 0
    for (let i = 0; i < image.length; i += channels) if (image[i + 1] > 100 && image[i + 1] > image[i] + 20) green++
    expect(green).toBeGreaterThan(100)
    return Buffer.from(image)
  }
  const earlier = await sample('End')
  expect(earlier.equals(await sample('Home'))).toBe(false)
  await choose(page.getByLabel('Right survey'), '0')
  await expect(slider).toHaveAttribute('aria-label', /25 Jul 2018.*25 Jul 2018/)
  await page.mouse.move(x - 100, y)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(x - 45, y + 12, { steps: 4 })
  await page.mouse.up({ button: 'right' })
  // Repeated screenshots until the inertial camera move finishes.
  await expect.poll(async () => (await sample('Home')).equals(await sample('End')), { timeout: 20000 }).toBe(true)
  await choose(page.getByLabel('Right layer'), 'trees')
  await expect(map.getByText('Modelled trees')).toBeVisible()
  expect((await sample('Home')).equals(await sample('End'))).toBe(false)
  await page.getByRole('button', { name: 'Lens', exact: true }).click()
  await page.mouse.move(x - 70, y)
  await expect(page.getByTestId('survey-comparison-reveal')).toHaveCSS('clip-path', /circle/)
  await page.getByRole('button', { name: 'Replay', exact: true }).click()
  await map.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(map.getByText('B · Modelled trees')).toBeVisible()
  await map.getByRole('button', { name: 'Pause', exact: true }).click()
  expect(errors).toEqual([])
})
test('opens the height difference grid, inspects a cell, downloads paired heights and changes tiles', async ({
  page,
}) => {
  const { map, errors } = await open(page)
  await choose(page.getByLabel('Right layer'), 'change')
  await expect(page.getByLabel('Right survey')).toBeDisabled()
  await map.getByRole('button', { name: 'Top view' }).click()
  await expect(map.getByRole('button', { name: '3D view' })).toBeVisible()
  const box = (await map.boundingBox())!
  await page.mouse.click(box.x + box.width / 2 + 80, box.y + box.height / 2)
  await expect(map.getByRole('status')).toContainText('Cell maximum')
  await expect(map.locator('.maplibregl-marker')).toHaveCount(2)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'CSV' }).click()
  expect((await pending).suggestedFilename()).toBe('plumas-forest-heights.csv')
  await choose(page.getByLabel(/Study tile/), 'hillside')
  await expect(page.getByText(/39,996 shared cells/)).toBeVisible()
  await page.getByRole('button', { name: 'Low', exact: true }).click()
  await expect(map.getByText('Low returns')).toHaveCount(2)
  await page.getByRole('button', { name: 'Trees', exact: true }).click()
  await expect(map.getByText('Modelled trees')).toHaveCount(2)
  for (let i = 0; i < 2; i++) {
    await map.getByRole('button', { name: 'Zoom in' }).click()
    await page.waitForTimeout(550)
  }
  await expect(map.getByText('Point cloud')).toHaveCount(2)
  await map.getByRole('button', { name: 'Reset camera' }).click()
  await expect(map.getByText('Modelled trees')).toHaveCount(2)
  expect(errors).toEqual([])
})
test('mobile layout and missing tile recovery', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let failed = false
  await page.route('**/plumas/open.json.gz', (r) => {
    if (failed) return r.continue()
    failed = true
    return r.fulfill({ status: 404 })
  })
  const { map, errors } = await open(page)
  await expect(page.getByText('LiDAR change · Forest')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByText('LiDAR change · Forest').click()
  await choose(page.getByLabel(/Study tile/), 'open')
  await expect(page.getByRole('alert')).toContainText('Could not open')
  await expect(map).toHaveCount(0)
  await page.getByRole('button', { name: 'Retry' }).click({ timeout: 8000 })
  await expect(map).toHaveAttribute('data-ready', 'true')
  await page.getByText('LiDAR change · Open slope').click()
  await expect(page.getByText(/40,000 shared cells/)).toBeVisible()
  expect(errors).toEqual([])
})

test('the Dev, Forestry and LiDAR libraries lead to the comparison', async ({ page }) => {
  for (const path of ['/dev/', '/dev/forestry/tools', '/dev/lidar/']) {
    await page.goto(path)
    const link = page.getByRole('link', { name: /Compare LiDAR surveys/ })
    await expect(link).toHaveAttribute('href', '/dev/lidar/change/')
    await expect(page.getByRole('link', { name: 'Original peaks vs fitted crowns' })).toHaveAttribute(
      'href',
      '/dev/lidar/change/?demo=crown-fit',
    )
    await expect(page.getByRole('link', { name: 'Circular vs asymmetric crowns' })).toHaveAttribute(
      'href',
      '/dev/lidar/change/?demo=crown-shape',
    )
  }
  await page.getByRole('link', { name: /Compare LiDAR surveys/ }).click()
  await expect(page.getByTestId('survey-comparison')).toHaveAttribute('data-ready', 'true', { timeout: 45000 })
})

test('terrain, timeline, camera link and site entry keep both WebGL contexts', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const { map, errors } = await open(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  const loaded = page.waitForResponse('**/plumas/hillside.json.gz')
  await button('Landscape').click()
  await expect(map.getByRole('button', { name: 'Hillside' })).toBeVisible()
  const first = await map.locator('canvas').first().elementHandle()
  await expect(map.getByText('Trees · 2018 LiDAR')).toBeVisible()
  await expect(map.getByText('Trees · 2021 LiDAR')).toBeVisible()
  const track = page.getByRole('slider', { name: 'Observation date' })
  // The new camera can show both surveys before the landscape's date selection commits.
  await expect(track).toHaveAttribute('aria-valuetext', /10 Jul 2020/)
  await track.press('Home')
  await expectSelected(page.getByLabel('Left imagery'), '2018')
  await choose(page.getByLabel('Left imagery'), '2021-09-21')
  await expectSelected(page.getByLabel('Left survey'), '1')
  await choose(page.getByLabel('Left imagery'), '2020')
  await expectSelected(page.getByLabel('Left survey'), '0')
  expect((await loaded).ok()).toBe(true)
  await map.getByRole('button', { name: 'Hillside' }).click()
  await expect(map.getByText('Points · 2018 LiDAR')).toBeVisible()
  expect(await first!.evaluate((el) => el.isConnected)).toBe(true)
  await button('Stand here').click()
  await expect(map.getByText(/Ground view/)).toBeVisible()
  await button('Leave ground view').click()
  await expect(map.getByText('Points · 2021 LiDAR')).toBeVisible()
  await button('Copy view link').click()
  await expect(map.getByText('View link copied')).toBeVisible()
  const url = await page.evaluate(() => navigator.clipboard.readText())
  expect(new URL(url).searchParams.get('site')).toBe('hillside')
  expect(new URL(url).searchParams.get('camera')).toBeTruthy()
  await page.goto(url)
  await expect(map.getByText('Points · 2018 LiDAR')).toBeVisible()
  await expect(map.getByText('10 Jul 2020 · NAIP')).toBeVisible()
  expect(errors).toEqual([])
})

test('walks all five tour stops, inspects evidence and steps through dated fire observations', async ({ page }) => {
  const { map, errors } = await open(page)
  await page.getByRole('button', { name: 'Tour', exact: true }).click()
  for (let i = 1; i <= 3; i++) {
    await expect(page.getByText(new RegExp(i + '/5 ·'))).toBeVisible()
    await page.getByRole('button', { name: 'Next', exact: true }).first().click()
  }
  await expect(map.getByText('Infrared · 2018 LiDAR')).toBeVisible()
  await expect(map.getByText('Shrub candidates', { exact: true })).toBeVisible()
  await expect(page.getByText(/2016 LANDFIRE shrub cells/)).toBeAttached()
  await expect(map.getByRole('button', { name: '3D view' })).toBeVisible()
  const box = (await map.boundingBox())!
  await map
    .locator('canvas')
    .first()
    .click({ position: { x: box.width * 0.57, y: box.height * 0.5 } })
  await expect(map.getByRole('status')).toContainText('LANDFIRE cell')
  await page.getByRole('button', { name: 'Next', exact: true }).first().click()
  const fire = page.getByRole('region', { name: /Regional burn dates/ })
  await expect(fire.getByText(/Site estimate/)).toBeVisible()
  const track = fire.getByRole('slider', { name: 'Event date' })
  await track.press('Home')
  await expect(fire.getByText(/13 Jul 2021/).first()).toBeVisible()
  await fire.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(fire.getByRole('button', { name: 'Pause' })).toBeVisible()
  await fire.getByRole('button', { name: 'Pause' }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(fire).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await fire.getByRole('button', { name: 'Close timeline' }).click()
  await expect(fire).toHaveCount(0)
  expect(errors).toEqual([])
})

test('keeps the overview usable when a detail request fails and retries in place', async ({ page }) => {
  let fail = true
  await page.route('**/plumas/hillside.json.gz', (r) => {
    if (!fail) return r.continue()
    fail = false
    return r.fulfill({ status: 503 })
  })
  const { map, errors } = await open(page)
  const canvas = await map.locator('canvas').first().elementHandle()
  await page.getByRole('button', { name: 'Landscape', exact: true }).click()
  await map.getByRole('button', { name: 'Hillside' }).click()
  await expect(page.getByText(/Hillside detail unavailable/)).toBeVisible()
  await expect(map.getByText('Trees · 2018 LiDAR')).toBeVisible()
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(map.getByText('Points · 2018 LiDAR')).toBeVisible()
  await map.getByRole('button', { name: 'Landscape overview' }).click()
  await expect(map.getByRole('button', { name: 'Forest' })).toBeVisible()
  expect(await canvas!.evaluate((el) => el.isConnected)).toBe(true)
  expect(errors).toEqual([])
})

test('falls back to the dated returns when the imagery file is missing', async ({ page }) => {
  await page.route('**/plumas/landscape.json.gz', (r) => r.fulfill({ status: 404 }))
  await page.goto('/dev/lidar/change/?left=2018-landscape&right=2021-infrared')
  const map = page.getByTestId('survey-comparison')
  await expect(map).toHaveAttribute('data-ready', 'true', { timeout: 45000 })
  await expect(map.getByText('Point cloud')).toHaveCount(2)
  await expect(page.getByText(/Landscape data unavailable/)).toBeVisible()
})

test('overlays each flight on the same modelled trees and saves the display settings', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const { map, errors } = await open(page)
  const left = map.locator('canvas').first(),
    right = map.locator('canvas').nth(1)
  const dots = page.getByText('Show LiDAR dots on trees', { exact: true })
  const branches = page.getByText('3D branches up close', { exact: true })
  await page.getByRole('button', { name: 'Trees', exact: true }).click()
  await expect(left).toHaveAttribute('data-tree-state', 'ready', { timeout: 20000 })
  await expect(left).toHaveAttribute('data-tree-levels', '0,0,0')
  await expect(left).toHaveAttribute('data-tree-count', '380')
  await expect(right).toHaveAttribute('data-tree-count', '350')
  await dots.click()
  await expect(left).toHaveAttribute('data-return-count', '88605')
  await expect(right).toHaveAttribute('data-return-count', '71596')
  await map.getByRole('button', { name: 'Stand here' }).click()
  await expect(map.getByText(/Ground view/)).toBeVisible()
  for (const canvas of [left, right])
    await expect(canvas).toHaveAttribute('data-tree-levels', /^[1-9]\d*,[1-9]\d*,[1-9]\d*$/, { timeout: 20000 })
  const box = (await map.boundingBox())!
  // Nearby fitted crowns can occlude the centre. Inspect both sides, clear of controls and legends.
  const cyanPixels = async () => {
    const { data, channels } = decode(
      await page.screenshot({
        clip: { x: box.x + 80, y: box.y + 150, width: box.width - 160, height: box.height - 300 },
      }),
    )
    let count = 0
    for (let i = 0; i < data.length; i += channels) if (data[i] < 110 && data[i + 1] > 194 && data[i + 2] > 220) count++
    return count
  }
  await expect.poll(cyanPixels).toBeGreaterThan(100)
  const levels = await left.getAttribute('data-tree-levels')
  await dots.click()
  await expect(left).not.toHaveAttribute('data-return-count', /\d/)
  await expect.poll(cyanPixels).toBeLessThan(50)
  await expect(left).toHaveAttribute('data-tree-levels', levels!)
  await dots.click()
  await branches.click()
  await expect(left).toHaveAttribute('data-tree-state', 'off')
  await expect(left).toHaveAttribute('data-tree-count', '380')
  await expect(right).toHaveAttribute('data-tree-count', '350')
  await page.screenshot({ path: test.info().outputPath('silhouettes.png') })
  await expect.poll(cyanPixels).toBeGreaterThan(100)
  await choose(page.getByLabel('Right survey'), '0')
  await expect(right).toHaveAttribute('data-return-count', '88605')
  await expect(right).toHaveAttribute('data-tree-count', '380')
  const scenario = page.locator('summary').filter({ hasText: 'TreeGen & mortality' })
  await scenario.click()
  await choose(page.getByLabel('TreeGen species', { exact: true }), 'westernLarch')
  await choose(page.getByLabel('Annual mortality', { exact: true }), '100')
  await choose(page.getByLabel('Years elapsed', { exact: true }), '5')
  await page.getByText('Use Sentinel-2 changes', { exact: true }).click()
  await expect(left).toHaveAttribute('data-snag-count', '380')
  await expect(right).toHaveAttribute('data-snag-count', '380')
  await expect(left).toHaveAttribute('data-return-count', '88605')
  await map.getByRole('button', { name: 'Copy view link' }).click()
  await expect(map.getByText('View link copied')).toBeVisible()
  const url = new URL(await page.evaluate(() => navigator.clipboard.readText()))
  expect(url.searchParams.get('dots')).toBe('1')
  expect(url.searchParams.get('branches')).toBe('0')
  expect(url.searchParams.get('preset')).toBe('westernLarch')
  expect(url.searchParams.get('mortality')).toBe('100')
  expect(url.searchParams.get('years')).toBe('5')
  expect(url.searchParams.get('sentinel')).toBe('1')
  await page.goto(url.href)
  await expect(left).toHaveAttribute('data-tree-state', 'off', { timeout: 20000 })
  await expect(left).toHaveAttribute('data-snag-count', '380')
  await expect(right).toHaveAttribute('data-return-count', '88605')
  await scenario.click()
  await page.getByRole('button', { name: 'Reset scenario' }).click()
  await expect(left).toHaveAttribute('data-snag-count', '0')
  await expect(right).toHaveAttribute('data-return-count', '88605')
  expect(errors).toEqual([])
})

test('retains silhouettes and measured dots when the tree asset is unavailable', async ({ page }) => {
  await page.route(/trees\.generated.*\.gz/, (r) => r.fulfill({ status: 503 }))
  const { map, errors } = await open(page)
  await page.getByRole('button', { name: 'Trees', exact: true }).click()
  const canvas = map.locator('canvas').first()
  await expect(canvas).toHaveAttribute('data-tree-state', 'fallback', { timeout: 20000 })
  await expect(canvas).toHaveAttribute('data-tree-count', '380')
  await page.getByText('Show LiDAR dots on trees', { exact: true }).click()
  await expect(canvas).toHaveAttribute('data-return-count', '88605')
  await expect(map.getByText('Modelled trees')).toHaveCount(2)
  expect(errors).toEqual([])
})

test('Sentinel plots compare the same location across dates, masks and survey geometry', async ({ page }) => {
  const { map, errors } = await open(page)
  await expect(page.getByText('74 of 100 paired 20 m plots')).toBeVisible()
  await page.getByRole('button', { name: 'Compare NBR with dNBR' }).click()
  await expectSelected(page.getByLabel('Left Sentinel date'), '2021-06-18')
  await expectSelected(page.getByLabel('Right layer'), 'dnbr')
  await map.getByRole('button', { name: 'Top view' }).click()
  await expect(map.getByRole('button', { name: '3D view' })).toBeVisible()
  const box = (await map.boundingBox())!
  await page.mouse.click(box.x + box.width / 2 + 164, box.y + box.height / 2)
  await expect(map.getByRole('status')).toContainText('Original crowns')
  await page.screenshot({ path: test.info().outputPath('burn.png') })
  await choose(page.getByLabel('Left layer'), 'ndmi')
  await choose(page.getByLabel('Left Sentinel date'), '2022-07-13')
  await expect(map.getByText('2022-07-13')).toBeVisible()
  await page
    .getByRole('group', { name: 'Observation interval' })
    .getByRole('button', { name: 'Recovery', exact: true })
    .click()
  await page.getByRole('button', { name: 'Compare NBR with recovery' }).click()
  await expectSelected(page.getByLabel('Right layer'), 'recovery')
  await page.getByRole('button', { name: 'LiDAR', exact: true }).click()
  await expect(page.getByText('November cover · 80 paired plots')).toBeVisible()
  await page.getByRole('button', { name: 'Compare trees with NDVI' }).click()
  await expectSelected(page.getByLabel('Right Sentinel date'), '2021-11-25')
  await expect(map.locator('canvas.maplibregl-canvas').first()).toHaveAttribute('data-tree-count', '350')
  await page.screenshot({ path: test.info().outputPath('trees.png') })
  await choose(page.getByLabel(/Study tile/), 'hillside')
  await expect(page.getByText(/No clear plots on both dates/)).toBeVisible()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download Sentinel and canopy plots' }).click()
  expect((await pending).suggestedFilename()).toBe('plumas-hillside-sentinel.csv')
  expect(errors).toEqual([])
})

test('the same 2021 survey keeps measured dots as the Sentinel scenario changes risk', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/dev/lidar/change/?site=forest&left=2021-trees&right=2021-ndvi&mortality=2&years=10&dots=1')
  const canvas = page.locator('canvas.maplibregl-canvas').first()
  await expect(canvas).toHaveAttribute('data-snag-count', '69', { timeout: 45000 })
  await expect(canvas).toHaveAttribute('data-return-count', '71596')
  await page.locator('summary').filter({ hasText: 'TreeGen & mortality' }).click()
  await page.getByText('Use Sentinel-2 changes', { exact: true }).click()
  await expect(canvas).toHaveAttribute('data-snag-count', '108')
  await expect(canvas).toHaveAttribute('data-return-count', '71596')
  await page.screenshot({ path: test.info().outputPath('sentinel-scenario.png') })
  await page.getByRole('button', { name: 'Landscape', exact: true }).first().click()
  await expectSelected(page.getByLabel('Left imagery'), '2020')
  await expectSelected(page.getByLabel('Right imagery'), '2022')
  const details = page.locator('summary').filter({ hasText: 'TreeGen & mortality' })
  if (!(await page.getByText('Use Sentinel-2 changes', { exact: true }).isVisible())) await details.click()
  await expect(page.getByText('Landscape · 2018-07-24 → 2020-06-23')).toBeVisible()
  await expect(page.getByText('Landscape · 2021-06-18 → 2022-07-13')).toBeVisible()
  await choose(page.getByLabel('Left imagery'), '2018')
  await expect(page.getByText('Landscape · Baseline only')).toBeVisible()
  expect(errors).toEqual([])
})

test('crown fit compares a fixed flight, maps omissions and preserves the original peaks in links', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const { map, errors } = await open(page)
  const canvas = map.locator('canvas.maplibregl-canvas')
  await choose(page.getByLabel('Left survey'), '1')
  const table = page.getByRole('table', { name: 'Crown footprint comparison' })
  await expect(table.getByRole('row').filter({ hasText: 'Candidate crowns' }).getByRole('cell')).toHaveText([
    '222',
    '350',
    '350',
  ])
  await page.getByRole('button', { name: 'Map gaps', exact: true }).click()
  await expect(map.getByRole('button', { name: '3D view' })).toBeVisible()
  await expect(map.getByText('Crown over gap', { exact: true })).toBeVisible()
  await expect(map.getByText('Original peaks', { exact: true })).toBeVisible()
  await expect(map.getByText('Fitted crowns', { exact: true })).toBeVisible()
  const box = (await map.boundingBox())!
  await page.mouse.click(box.x + box.width / 2 + 76, box.y + box.height / 2)
  await expect(map.getByRole('status')).toContainText('Fitted crowns')
  await page.screenshot({ path: test.info().outputPath('crown-gaps.png') })
  await page.getByRole('button', { name: 'Compare crowns', exact: true }).click()
  await expect(canvas.first()).toHaveAttribute('data-tree-count', '222')
  await expect(canvas.last()).toHaveAttribute('data-tree-count', '350')
  await expectSelected(page.getByLabel('Right survey'), '1')
  await page.screenshot({ path: test.info().outputPath('crown-models.png') })
  await map.getByRole('button', { name: 'Copy view link' }).click()
  await expect(map.getByText('View link copied')).toBeVisible()
  const url = new URL(await page.evaluate(() => navigator.clipboard.readText()))
  expect(url.searchParams.get('leftCrowns')).toBe('original')
  await page.getByRole('button', { name: 'Swap', exact: true }).click()
  await expect(canvas.first()).toHaveAttribute('data-tree-count', '350')
  await expect(canvas.last()).toHaveAttribute('data-tree-count', '222')
  await page.getByRole('group', { name: 'Right crown model' }).getByRole('button', { name: 'Fitted crowns' }).click()
  await expect(canvas.last()).toHaveAttribute('data-tree-count', '350')
  await page.getByText('Show LiDAR dots on trees', { exact: true }).click()
  for (const target of [canvas.first(), canvas.last()])
    await expect(target).toHaveAttribute('data-return-count', '71596')
  expect(errors).toEqual([])
})

test('saved crown demos hold one flight fixed, show asymmetric branches and restore the comparison', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.text().includes('Tree shader failed')) errors.push(m.text())
  })
  await page.goto('/dev/lidar/change/?demo=crown-fit')
  const map = page.getByTestId('survey-comparison')
  await expect(map).toHaveAttribute('data-ready', 'true', { timeout: 45000 })
  const canvas = map.locator('canvas.maplibregl-canvas')
  await expect(canvas.first()).toHaveAttribute('data-tree-count', '222')
  await expect(canvas.last()).toHaveAttribute('data-tree-count', '350')
  await choose(page.getByLabel('Saved demos'), 'crown-shape')
  await expect(map.getByText('Asymmetric crowns', { exact: true })).toBeVisible()
  for (const c of [canvas.first(), canvas.last()]) {
    await expect(c).toHaveAttribute('data-tree-count', '350')
    await expect(c).toHaveAttribute('data-tree-state', 'ready', { timeout: 20000 })
  }
  const row = page.getByRole('row').filter({ hasText: 'Overlap (IoU)' })
  await expect(row.getByRole('cell')).toHaveText(['39.5%', '69.5%', '77.2%'])
  await page.screenshot({ path: test.info().outputPath('shape-demo.png') })
  await map.getByRole('button', { name: 'Stand here' }).click()
  for (const c of [canvas.first(), canvas.last()])
    await expect(c).toHaveAttribute('data-tree-levels', /^[1-9]\d*,[1-9]\d*,[1-9]\d*$/, { timeout: 25000 })
  await page.screenshot({ path: test.info().outputPath('shape-branches.png') })
  await page.getByText('Show LiDAR dots on trees', { exact: true }).click()
  await expect(canvas.last()).toHaveAttribute('data-return-count', '71596')
  await page.screenshot({ path: test.info().outputPath('shape-dots.png') })
  await page.getByRole('button', { name: 'Map gaps', exact: true }).click()
  await expect(map.getByText('Fitted crowns', { exact: true })).toBeVisible()
  await expect(map.getByText('Asymmetric crowns', { exact: true })).toBeVisible()
  await expect(map.getByText('Crown over gap', { exact: true })).toBeVisible()
  const box = (await map.boundingBox())!
  const shot = decode(await page.screenshot({ path: test.info().outputPath('shape-gaps.png') }))
  // Select a green cell in the asymmetric half, away from the divider, labels and controls.
  const matched = (x: number, y: number) => {
    const i = (y * shot.width + x) * shot.channels
    return shot.data[i] < 55 && shot.data[i + 1] > 150 && shot.data[i + 2] > 130
  }
  const y = Math.floor(box.y + box.height * 0.58)
  let x = Math.floor(box.x + box.width * 0.57)
  while (x < box.x + box.width * 0.8 && !(matched(x, y) && matched(x + 2, y) && matched(x, y + 2))) x++
  expect(x).toBeLessThan(box.x + box.width * 0.8)
  await page.mouse.click(x + 1, y + 1)
  await expect(map.getByRole('img', { name: /Asymmetric crown and dashed/ })).toBeVisible()
  await expect(map.getByRole('status')).toContainText('assigned returns')
  await page.screenshot({ path: test.info().outputPath('shape-inspector.png') })
  await map.getByRole('button', { name: 'Copy view link' }).click()
  await expect(map.getByText('View link copied')).toBeVisible()
  const url = new URL(await page.evaluate(() => navigator.clipboard.readText()))
  expect(url.searchParams.get('rightCrowns')).toBe('asymmetric')
  await page.goto(url.toString())
  await expect(map).toHaveAttribute('data-ready', 'true', { timeout: 45000 })
  await expect(map.getByText('Asymmetric crowns', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Compare crowns', exact: true }).click()
  await expect(canvas.last()).toHaveAttribute('data-tree-count', '350')
  await map.getByRole('button', { name: 'Top view' }).click()
  await expect(canvas.last()).toHaveAttribute('data-tree-state', 'off')
  await expect(canvas.last()).toHaveAttribute('data-tree-count', '350')
  expect(errors).toEqual([])
})

test('time presets keep a shared location and distinguish imagery, LiDAR and a simulated cut', async ({
  page,
  context,
}) => {
  test.setTimeout(240000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/dev/lidar/change/?demo=wildfire&dots=1')
  const map = page.getByTestId('survey-comparison')
  const pick = (name: string) =>
    page.getByRole('group', { name: 'Time comparison' }).getByRole('button', { name, exact: true })
  const left = map.locator('canvas').first(),
    right = map.locator('canvas').nth(1)
  const count = async (side: typeof left, crowns: number, dots: number, isolated = true) => {
    await expect(side).toHaveAttribute('data-local-trees', String(crowns), { timeout: 40000 })
    await expect(side).toHaveAttribute('data-return-count', String(dots))
    if (isolated) await expect(side).toHaveAttribute('data-tree-count', String(crowns), { timeout: 25000 })
  }
  await expect(map).toHaveAttribute('data-ready', 'true', { timeout: 45000 })
  await expect(pick('Wildfire')).toHaveAttribute('aria-pressed', 'true')
  await count(left, 380, 88605, false)
  await count(right, 350, 71596, false)
  await expect(left).toHaveAttribute('data-tree-count', '6338')
  await expect(right).toHaveAttribute('data-tree-count', '5619')
  await expect(map.getByText('18 Jun 2021 · Sentinel-2')).toBeVisible()
  await expect(map.getByText(/21 Sept? 2021 · Sentinel-2/)).toBeVisible()
  await expect(page.getByText('Each view uses a different LiDAR survey.')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('wildfire.png') })
  const coverage = page.getByRole('group', { name: 'Inspect LiDAR coverage' })
  await coverage.getByRole('button', { name: 'Height change' }).click()
  await expect(map.getByText('2018 higher by ≥5 m')).toBeVisible()
  await expect(page.getByText(/higher returns/)).toHaveCount(2)
  await count(left, 380, 88605)
  await count(right, 350, 71596)
  await page.screenshot({ path: test.info().outputPath('higher.png') })
  await coverage.getByRole('button', { name: 'Crown gaps' }).click()
  await count(left, 380, 88605)
  await count(right, 350, 71596)
  await expect(page.getByText('8,837 of 71,896 tall returns outside crowns')).toBeVisible()
  await expect(page.getByText('6,818 of 62,797 tall returns outside crowns')).toBeVisible()
  await expect(map.getByText('>5 m outside crowns')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('inspect.png') })
  await pick('Seasonal').click()
  await count(left, 380, 88605)
  await count(right, 380, 88605)
  await expect(map.getByText(/27 Sept? 2018 · Sentinel-2/)).toBeVisible()
  await expect(page.getByText('Both views use the same LiDAR sample.')).toBeVisible()
  await expect(coverage.getByRole('button', { name: 'Height change' })).toBeDisabled()
  await pick('Recovery').click()
  await count(left, 350, 71596)
  await count(right, 350, 71596)
  await expect(map.getByText('13 Jul 2022 · Sentinel-2')).toBeVisible()
  await pick('Harvest').click()
  await count(left, 380, 88605)
  await count(right, 285, 88605)
  await expect(map.getByText('Simulated cut · 95 removed')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('harvest.png') })
  await page.getByRole('button', { name: 'Swap', exact: true }).click()
  await count(left, 285, 88605)
  await count(right, 380, 88605)
  await map.getByRole('button', { name: 'Copy view link' }).click()
  await expect(map.getByText('View link copied')).toBeVisible()
  const url = await page.evaluate(() => navigator.clipboard.readText())
  expect(new URL(url).searchParams.get('inspect')).toBe('crowns')
  await page.goto(url)
  await count(left, 285, 88605)
  await expect(pick('Harvest')).toHaveAttribute('aria-pressed', 'true')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(map.getByText('Simulated cut · 95 removed')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: test.info().outputPath('harvest-mobile.png') })
  expect(errors).toEqual([])
})

test('reviews one real Plumas candidate, changes only the reviewed stand and preserves survey evidence', async ({
  page,
}) => {
  test.setTimeout(180000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/lidar/change/?site=forest&left=2018-trees&right=2021-trees&mode=split')
  const map = page.getByTestId('survey-comparison')
  const left = map.locator('canvas').first(),
    right = map.locator('canvas').last()
  await expect(map).toHaveAttribute('data-ready', 'true', { timeout: 45000 })
  await button('Review missing trees').click()
  await expect(button('Extra tops · 141')).toBeVisible()
  await expect(page.getByText('40 repeat locations first · 1 of 141')).toBeVisible()
  await button('Low columns · 171').click()
  await expect(button('Accept tree')).toBeDisabled()
  await page.getByLabel('Tree height', { exact: true }).fill('14')
  await expect(button('Accept tree')).toBeEnabled()
  await button('Reject').click()
  await expect(page.getByText('0 accepted · 1 rejected')).toBeVisible()
  await button('Undo decision').click()
  await button('Extra tops · 141').click()
  await button('Accept tree').click()
  await expect(left).toHaveAttribute('data-local-trees', '380')
  await expect(right).toHaveAttribute('data-local-trees', '381')
  await expect(right).toHaveAttribute('data-tree-state', 'ready', { timeout: 30000 })
  for (const canvas of [left, right]) await expect(canvas).toHaveAttribute('data-return-count', '88605')
  await expect(map.getByText('3D point assignment')).toBeVisible()
  await page.getByText('Correct crown boundary').click()
  await page.getByLabel('East radius', { exact: true }).fill('2.7')
  await button('Save correction').click()
  const downloaded = page.waitForEvent('download')
  await button('Export review').click()
  const file = await downloaded
  const review = JSON.parse((await (await file.createReadStream()).toArray()).join(''))
  expect(Object.values<{ outline: { radii: number[] } }>(review.decisions)[0].outline.radii[0]).toBe(2.7)
  await button('Compare dates').click()
  await expect(right).toHaveAttribute('data-local-trees', '350')
  await expect(right).toHaveAttribute('data-return-count', '71596')
  await expect(left).toHaveAttribute('data-local-trees', '381')
  await page.getByRole('group', { name: 'Review survey' }).getByRole('button').last().click()
  await expect(button('Extra tops · 131')).toBeVisible()
  await expect(page.getByText('0 accepted · 0 rejected')).toBeVisible()
  await page.reload()
  await expect(left).toHaveAttribute('data-local-trees', '381', { timeout: 45000 })
  await button('Review missing trees').click()
  await expect(page.getByText('1 accepted · 0 rejected')).toBeVisible()
  await button('Undo decision').click()
  await expect(left).toHaveAttribute('data-local-trees', '380')
  expect(errors).toEqual([])
})
