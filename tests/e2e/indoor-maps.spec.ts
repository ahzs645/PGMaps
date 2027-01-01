import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type Page } from '@playwright/test'
import { decode } from 'fast-png'
import { snowColours } from '../../src/pages/dev-indoor-maps/snow'
import { test } from './indoor-browser'
import { choose } from './styled-select'

const root = resolve(process.env.OPENINDOORMAPS_DIR || '../openindoormaps', 'build/campus')
test.skip(!existsSync(resolve(root, 'campus.js')), 'Requires a local OpenIndoorMaps build:campus')
test.setTimeout(90000)

async function checkMobileOverlay(page: Page, selector: string) {
  const canvas = page.locator(selector).first()
  await expect(canvas).toBeVisible()
  const toolbar = page.locator('[data-map-mobile-toolbar="true"]')
  const modes = page.getByRole('group', { name: 'Map view' })
  // Returning from an instruction reveals the toolbar and restores the map's top inset.
  await expect(toolbar).toBeVisible()
  await expect(modes).toBeVisible()
  await expect
    .poll(async () => {
      const top = await toolbar.boundingBox()
      const controls = await modes.boundingBox()
      return top && controls && top.height > 0 && controls.y >= top.y + top.height
    })
    .toBe(true)
  expect((await canvas.boundingBox())!.y).toBe(0)
}

const cityMap = (page: Page) => page.getByTestId('unbc-city-map')
const floorMenu = (page: Page) => page.getByRole('button', { name: /^Floor · / })
async function pickFloor(page: Page, name: string) {
  await floorMenu(page).click()
  await page.getByRole('menuitemradio', { name }).click()
}
/** The rooms of a floor are drawn on the map and have replaced the buildings' roofs. */
async function showsInside(page: Page, storey: string) {
  await expect(cityMap(page)).toHaveAttribute('data-inside', 'true', { timeout: 25000 })
  await expect(cityMap(page)).toHaveAttribute('data-storey', storey)
  await expect(cityMap(page)).toHaveAttribute('data-covered', 'true', { timeout: 60000 })
}

test('campus diagrams keep the chosen walk and diagram through a reload', async ({ page }) => {
  await page.goto('/dev/indoor-maps/stats')
  const diagrams = page.getByRole('region', { name: 'Campus diagrams' })
  const panel = diagrams.getByRole('tabpanel')
  await expect(panel).toContainText('370 of 942 rooms')
  const clock = panel.getByRole('slider')
  await clock.press('PageUp')
  await clock.press('Enter')
  await expect(panel).toContainText('859 of 942 rooms')
  await page.getByRole('button', { name: 'Way out', exact: true }).click()
  await page.getByRole('button', { name: 'Avoids stairs', exact: true }).click()
  const destinations = diagrams.getByRole('tab', { name: 'Shared destinations' })
  await destinations.click()
  await expect(panel).toContainText('449 of 873 rooms')
  await destinations.press('ArrowDown')
  await expect(panel).toContainText('81 of 873')
  await page.reload()
  await expect(panel).toHaveAccessibleName('Between buildings')
  await expect(panel).toContainText('81 of 873')
  const link = new URL((await panel.getByRole('link').getAttribute('href'))!, page.url())
  expect(Object.fromEntries(link.searchParams)).toMatchObject({ view: 'stats', nearest: 'exit', steps: 'no' })
})

test('a phone can switch diagrams and follow the chosen walk without losing the starting room', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/dev/indoor-maps/stats')
  const diagrams = page.getByRole('region', { name: 'Campus diagrams' })
  await diagrams.getByRole('button', { name: 'Previous diagram' }).click()
  await expect(diagrams.getByRole('tabpanel')).toHaveAccessibleName('Path directions')
  await choose(diagrams.getByRole('combobox', { name: 'Campus diagrams' }), 'stairs')
  await expect(diagrams).toContainText('35 of 876')
  await diagrams.getByRole('link', { name: /Avoids stairs.*14-310/ }).click()
  await expect(page.getByRole('list', { name: 'Closest from here' })).toContainText('169 m', { timeout: 30000 })
  await expect(page.getByRole('button', { name: 'Clear starting point' })).toBeVisible()
  await expect(cityMap(page)).toHaveAttribute('data-storey', '14-3', { timeout: 25000 })
})

test('04-313 can be found and selected on the map without creating a route endpoint', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=plan')
  await page.getByRole('textbox', { name: 'Find a place' }).fill('04-313')
  await page.getByRole('button', { name: /04-313.*Map location/ }).click()
  await showsInside(page, '3')
  const card = page.getByText('04-313 · Floor 3')
  await expect(card).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start here' })).toBeHidden()
  await page.waitForTimeout(1000)
  await page.getByRole('button', { name: 'Clear Find a place' }).click()
  await expect(card).toBeHidden()
  await cityMap(page).locator('canvas.maplibregl-canvas').click()
  await expect(card).toBeVisible()
  await page.getByRole('button', { name: 'Directions', exact: true }).click()
  await page.getByRole('textbox', { name: 'Destination' }).fill('04-313')
  await expect(page.getByRole('button', { name: /04-313/ })).toHaveCount(0)
})

test('the two drawing numbers in the 10-1040 suite stay separate from directions', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=plan')
  const search = page.getByRole('textbox', { name: 'Find a place' })
  for (const number of ['10-1042', '10-1046']) {
    await search.fill(number)
    await page.getByRole('button', { name: new RegExp(number + '.*Map location') }).click()
    await showsInside(page, '1')
    await expect(page.getByText(number + ' · Floor 1')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start here' })).toBeHidden()
    await page.getByRole('button', { name: 'Clear Find a place' }).click()
  }
  await search.fill('10-1040')
  await page.getByRole('button', { name: /10-1040.*Office/ }).click()
  await expect(page.getByRole('button', { name: 'Start here' })).toBeVisible()
})

test('both Floor 1 vestibules are searchable exterior entrances', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=plan')
  const search = page.getByRole('textbox', { name: 'Find a place' })
  for (const number of ['07-100', '08-156']) {
    await search.fill('outdoor access')
    await page.getByRole('button', { name: new RegExp(number + '.*Vestibule.*Exterior entrance and exit') }).click()
    await showsInside(page, '1')
    await expect(page.getByText(number + ' · Floor 1')).toBeVisible()
    await page.getByRole('button', { name: 'Clear Find a place' }).click()
  }
})

test('Printing Office uses the existing Floor 1 entrance and keeps its other numbers searchable', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=plan')
  const search = page.getByRole('textbox', { name: 'Find a place' })
  await search.fill('Printing Office')
  await expect(page.getByRole('button', { name: /07-252.*Printing Office.*Entrance/ })).toBeVisible()
  await search.press('Enter')
  await showsInside(page, '1')
  await expect(page.getByText('07-252 · Floor 1')).toBeVisible()
  await page.getByRole('button', { name: 'Clear Find a place' }).click()
  for (const number of ['07-249', '07-253']) {
    await search.fill(number)
    await expect(
      page.getByRole('button', { name: new RegExp(number + '.*Printing Office.*Map location') }),
    ).toBeVisible()
  }
})

test('the shaded room can be selected again away from its label', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=plan')
  await page.getByRole('textbox', { name: 'Find a place' }).fill('bookstore')
  await page
    .getByRole('button', { name: /^07-240/ })
    .first()
    .click()
  await showsInside(page, '1')
  const overlay = page.getByTestId('floor-overlay')
  // Find the actual fill away from the centred name, independent of bearing and pixel ratio.
  await page.waitForTimeout(1000)
  const position = await overlay.evaluate((el) => {
    const canvas = el as HTMLCanvasElement
    const { width, height, clientWidth } = canvas
    const scale = width / clientWidth
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
    const shaded = (x: number, y: number) => {
      const i = (y * width + x) * 4
      return pixels[i] === 0 && pixels[i + 1] === 0 && pixels[i + 2] === 0 && pixels[i + 3] >= 68 && pixels[i + 3] <= 74
    }
    const margin = Math.round(7 * scale)
    for (let y = margin; y < height - margin; y += margin) {
      for (let x = margin; x < width - margin; x += margin) {
        if (Math.hypot(x - width / 2, y - height / 2) < 75 * scale) continue
        if (
          shaded(x, y) &&
          shaded(x - margin, y) &&
          shaded(x + margin, y) &&
          shaded(x, y - margin) &&
          shaded(x, y + margin)
        )
          return { x: x / scale, y: y / scale }
      }
    }
  })
  expect(position).toBeDefined()
  await page.getByRole('button', { name: 'Clear Find a place' }).click()
  await expect(page.getByText('07-240 · Floor 1')).toBeHidden()
  await cityMap(page).locator('canvas.maplibregl-canvas').click({ position })
  await expect(page.getByText('07-240 · Floor 1')).toBeVisible()
})

test('UNBC draws its floors on the campus map, including cross-floor directions and the public hand-off', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const files: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/__indoor/')) files.push(req.url())
  })
  await page.goto('/dev')
  await page.getByRole('link', { name: 'Open UNBC indoor map' }).click()
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
  await expect(cityMap(page)).toHaveAttribute('data-inside', 'false')
  // Outdoors only the visitor's own outline and first floor are here.
  expect(files.filter((f) => f.endsWith('.bin'))).toHaveLength(2)
  expect(files.some((f) => f.includes('route.worker'))).toBe(false)
  expect((await request.get('/__indoor/assets/network.json')).status()).toBe(404)
  const canvas = await cityMap(page).locator('canvas.maplibregl-canvas').elementHandle()
  await pickFloor(page, 'Floor 1')
  await showsInside(page, '1')
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  await page.getByRole('button', { name: '3D', exact: true }).click()
  await page.getByRole('textbox', { name: 'Find a place' }).fill('bookstore')
  await page
    .getByRole('button', { name: /^07-240/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'About this map', exact: true }).click()
  const link = page.getByRole('link', { name: /Open in OpenIndoorMaps/ })
  await expect(link).toHaveAttribute('href', /campus\/3d\?profile=walk&place=rm-/)
  await page.getByRole('button', { name: 'Clear Find a place' }).click()
  // The map stopped on the Bookstore, so its name is in the middle: a name is also a way to choose a room.
  await page.waitForTimeout(1000)
  await cityMap(page).locator('canvas.maplibregl-canvas').click()
  await expect(page.getByRole('button', { name: 'Clear Find a place' })).toBeVisible()
  await expect(page.getByText('07-240 · Floor 1')).toBeVisible()
  await page.getByRole('button', { name: 'Clear Find a place' }).click()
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
  await expect(page.getByText(/^12\.4 m/)).toBeVisible({ timeout: 45000 })
  await expect(link).toHaveAttribute('href', /campus\/3d\?profile=nosteps&from=rm-.+&to=rm-/)
  await page
    .getByRole('button', { name: /Arrive.*Floor 2/i })
    .last()
    .click()
  await showsInside(page, '2')
  expect(await canvas?.evaluate((node) => node.isConnected)).toBe(true)
  expect(errors).toEqual([])
})

test('a phone can open a sample route, collapse the panel and explore another floor', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dev/indoor-maps')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
  await page.getByRole('button', { name: 'Show panel', exact: true }).click()
  await page.getByText('Try 08-155 → 10-1060').click()
  await expect(page.getByText(/^30\.1 m · 2 steps/)).toBeVisible()
  await expect(page.getByText(/verify access on site/i)).toHaveCount(0)
  await expect(page.getByText('Access', { exact: true })).toHaveCount(0)
  await showsInside(page, '1')
  await page.getByRole('button', { name: 'End', exact: true }).click()
  await pickFloor(page, 'Floor 4')
  await showsInside(page, '4')
  await expect(page.getByRole('button', { name: 'Show panel', exact: true })).toBeVisible()
})

test('a missing drawing has a working retry', async ({ page }) => {
  await page.route('**/__indoor/assets/1-*.bin', (route) => route.fulfill({ body: 'damaged' }))
  await page.goto('/dev/indoor-maps?view=3d')
  await expect(page.getByText('Floor 1 could not be opened')).toBeVisible({ timeout: 25000 })
  await expect(cityMap(page)).toHaveAttribute('data-covered', 'false')
  await page.unroute('**/__indoor/assets/1-*.bin')
  await page.getByRole('button', { name: 'Retry', exact: true }).click()
  await showsInside(page, '1')
})

test('visitor directions use the west ramp and leave the unverified door sill for the editor', async ({ page }) => {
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
  await expect(page.getByText('145.4 m · 13 steps')).toBeVisible({ timeout: 45000 })
  await expect(page.getByRole('button', { name: /Take the west ramp down/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Arrive at 09-200/ })).toBeVisible()
  await expect(page.getByText(/50 mm/)).toHaveCount(0)
  await expect(page.getByText(/verify access on site/i)).toHaveCount(0)
})

test('Developer draws indoor paths on the displayed floor only when requested', async ({ page }) => {
  test.setTimeout(200000)
  let reads = 0
  page.on('request', (r) => {
    if (r.url().includes('indoor-paths.bin') && r.resourceType() === 'fetch') reads++
  })
  await page.goto('/dev/indoor-maps?view=developer')
  const toggle = page.getByRole('button', { name: 'Show indoor paths' })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(cityMap(page)).toBeVisible()
  const pixels = () =>
    page.getByTestId('floor-overlay').evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      let coverage = 0
      // Repeated canvas reads can change Chromium's antialiasing. Count
      // fractional coverage of #7733ad against its white halo. Blending
      // scales both channel differences equally, unlike the lift colour.
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i],
          g = data[i + 1],
          b = data[i + 2],
          contrast = b - g
        if (contrast > 32 && Math.abs((b - r) / contrast - 54 / 122) < 0.04)
          coverage += (contrast / 122) * (data[i + 3] / 255)
      }
      return coverage
    })
  expect(reads).toBe(0)
  await toggle.click()
  await showsInside(page, '1')
  await expect(page.getByText(/Floor 1 · Purple lines/)).toBeVisible()
  await expect.poll(pixels, { timeout: 50000 }).toBeGreaterThan(5)
  const types = page.getByRole('group', { name: 'Indoor path type' })
  const full = await pixels()
  for (const name of ['Doors', 'Main', 'Entrances']) {
    const filter = types.getByRole('button', { name, exact: true })
    await filter.click()
    await expect(filter).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(pixels).toBeLessThan(full)
    await expect.poll(pixels).toBeGreaterThan(0)
  }
  await expect(page.getByText(/connections to exterior doors/)).toBeVisible()
  await types.getByRole('button', { name: 'All', exact: true }).click()
  const alternatives = page.getByRole('button', { name: 'Show alternate paths' })
  await expect(alternatives).toHaveAttribute('aria-pressed', 'false')
  await alternatives.click()
  await expect(alternatives).toHaveAttribute('aria-pressed', 'true')
  await pickFloor(page, 'Floor 2')
  await showsInside(page, '2')
  await expect(page.getByText(/Floor 2 · Purple lines/)).toBeVisible()
  await expect(alternatives).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(pixels, { timeout: 50000 }).toBeGreaterThan(5)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(pixels, { timeout: 50000 }).toBe(0)
  await toggle.click()
  await expect(page.getByText(/Floor 2 · Purple lines/)).toBeVisible()
  await expect.poll(pixels, { timeout: 50000 }).toBeGreaterThan(5)
  expect(reads).toBe(1)

  // Every type at once. Doors are orange, which nothing else on this layer uses.
  const orange = () =>
    page.getByTestId('floor-overlay').evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
      let count = 0
      for (let i = 0; i < data.length; i += 4)
        if (data[i + 3] > 128 && data[i] - data[i + 1] > 90 && data[i + 1] - data[i + 2] > 30) count++
      return count
    })
  expect(await orange()).toBe(0)
  await page.getByRole('button', { name: 'Colour by type' }).click()
  await expect(types).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Indoor path colours' }).getByRole('listitem')).toHaveText([
    'Main',
    'Doors',
    'Entrances',
    'Alternates',
  ])
  await expect(page.getByText(/Floor 2 · Each line has the colour of its type/)).toBeVisible()
  await expect.poll(orange, { timeout: 50000 }).toBeGreaterThan(5)
  expect(await pixels()).toBeGreaterThan(0)
})

test('Developer shows the outdoor paths only when requested', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=developer')
  const toggle = page.getByRole('button', { name: 'Show outdoor paths' })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect(cityMap(page)).toBeVisible()
  const key = page.getByRole('region', { name: 'Legend' })
  const legend = key.getByText('Walking paths', { exact: true })
  await expect(key.getByText('Buildings', { exact: true })).toBeVisible()
  await expect(legend).toHaveCount(0)
  await toggle.click()
  await expect(legend).toBeVisible()
  await toggle.click()
  await expect(legend).toHaveCount(0)
  // Choosing the ends of a walk needs them.
  await page.getByRole('button', { name: 'Directions', exact: true }).click()
  await expect(legend).toBeVisible()
})

test('the map locates the campus, compares City geometry and saves paired points locally', async ({ page }) => {
  test.setTimeout(240_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1440, height: 970 })
  await page.goto('/dev/indoor-maps')
  await expect(floorMenu(page)).toHaveText('Campus')
  const map = page.getByTestId('unbc-city-map')
  await expect(map.getByText(/3333 University Way|check RMS/)).toHaveCount(0)
  await page.getByRole('button', { name: 'About this map', exact: true }).click()
  await expect(page.getByText(/3333 University Way.*Revit model/)).toBeVisible()
  await expect(page.getByRole('link', { name: /Building outlines/ })).toHaveAttribute(
    'href',
    /2f515830cc0843cc857ae2dea9ad5e5b_7/,
  )
  await expect(map.getByRole('button', { name: /Enter building/ })).toHaveCount(8)
  const outline = page.getByRole('button', { name: 'City outline' })
  const match = page.getByRole('button', { name: 'Match points' })
  await expect(outline).toBeHidden()
  await expect(match).toBeHidden()
  await expect(page.getByRole('button', { name: 'Review entrances' })).toBeHidden()
  await page.getByRole('button', { name: 'Developer', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Review entrances' })).toBeVisible()
  await outline.click()
  await expect(outline).toHaveAttribute('aria-pressed', 'true')
  await expect(map.getByRole('button', { name: /Enter building/ })).toHaveCount(0)
  await match.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/6 controls · 0.66 m RMS · 6 checks · 0.81 m RMS/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Select map point 1', exact: true }).click()
  await dialog.getByRole('button', { name: 'Use as check' }).click()
  await expect(dialog.getByText(/5 controls .*7 checks/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Save alignment' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(outline).toHaveAttribute('aria-pressed', 'false')
  await page.goto('/dev/indoor-maps?view=developer')
  await match.click()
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
  await page.getByRole('textbox', { name: 'Find a place' }).fill('bookstore')
  await page
    .getByRole('button', { name: /^07-240/ })
    .first()
    .click()
  await showsInside(page, '1')
  // Back outdoors the room keeps a way in.
  await map.getByRole('button', { name: 'Fit campus' }).click()
  await expect(map).toHaveAttribute('data-inside', 'false')
  await map.getByRole('button', { name: /Go inside .*07-240/ }).click()
  await showsInside(page, '1')
  expect(errors).toEqual([])
})

test('phone city view leaves all eight building buttons usable and opens one in place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 })
  await page.goto('/dev/indoor-maps?view=map')
  const map = page.getByTestId('unbc-city-map')
  await expect(map.getByRole('button', { name: /Enter building/ })).toHaveCount(8)
  await expect(map.getByText(/3333 University Way|check RMS/)).toHaveCount(0)
  await expect(map.getByRole('button', { name: 'Basemap' })).toBeVisible()
  await expect(map.getByText('Loading map data')).toHaveCount(0, { timeout: 20000 })
  await checkMobileOverlay(page, 'canvas.maplibregl-canvas')
  const labels = await map.getByRole('button', { name: /^(Enter building|Explore Building|Bus shelter)/ }).all()
  expect(labels).toHaveLength(11)
  const boxes = await Promise.all(labels.map(async (label) => (await label.boundingBox())!))
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      expect(
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height,
        'one label covers another',
      ).toBe(false)
  await map.getByRole('button', { name: 'Explore Building 14' }).click({ trial: true })
  for (const button of await map.getByRole('button', { name: /Enter building/ }).all())
    await button.click({ trial: true, timeout: 7000 })
  await map.getByRole('button', { name: 'Enter building 03' }).click()
  await showsInside(page, '1')
  await expect(map.getByRole('button', { name: /Enter building/ })).toHaveCount(0)
})

test('UNBC trails retain the raw traces and review decisions beside the connected walk', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/indoor-maps?view=trails')
  await expect(page.getByRole('list', { name: 'Path slope' })).toContainText('Under 5%')
  await expect(button('Bus shelter')).toHaveText('')
  await button('Bus shelter').click()
  await choose(page.getByRole('combobox', { name: 'Walk to' }), 'L12')
  await expect(page.getByRole('status').getByText('527.1 m', { exact: true })).toBeVisible()
  const slope = page.getByRole('slider', { name: 'Ground height along the walk' })
  // A closing list hands the focus back to its button, which would take it from the profile.
  await expect(page.getByRole('combobox', { name: 'Walk to' })).toBeFocused()
  await slope.focus()
  await slope.press('End')
  await expect(slope).toHaveAttribute('aria-valuetext', /^526\.2 m · 7\d\d\.\d m/)
  await expect(page.getByTestId('profile-spot')).toBeVisible()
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
  await expect(page.getByText(/^334\.7 m · 12 steps/)).toBeVisible({ timeout: 25000 })
  await expect(page.getByText('298.4 m indoors · 36.3 m outside')).toBeVisible()
  await expect(page.getByText('5 min walk')).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Ground height along the walk' })).toBeVisible()
  await expect(page.getByText(/Stay clear of the service drive/)).toBeVisible()
  const map = page.getByTestId('unbc-city-map')
  await expect(map.getByRole('button', { name: /View indoor approach/ })).toHaveCount(2)
  await button('View indoor approach at 08-156').click()
  await showsInside(page, '1')
  const steps = page.getByRole('group', { name: 'Journey steps' })
  await button('Next step').click()
  await expect(steps).toContainText('Exit Teaching Laboratory at 08-156')
  await button('Next step').click()
  await expect(steps).toContainText('Follow the path to door 10-1300')
  await button('Indoor finish').click()
  await expect(steps).toContainText('Turn left after door 10-1300')
  await showsInside(page, '1')
  await button('Previous step').click()
  await expect(steps).toContainText('Enter Teaching and Learning Centre at 10-1300')
  await button('Route overview').click()
  await expect(button('Fit entire route')).toBeVisible()
  await button('Reverse direction').click()
  await button('Show route').click()
  await expect(page.getByText('298.4 m indoors · 36.3 m outside')).toBeVisible({ timeout: 20000 })
  expect(errors).toEqual([])
})

test('a trail stop can be paired with a room without promising a step-free route', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=trails')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Bus shelter').click()
  await button('Use in campus directions').click()
  await page.getByRole('textbox', { name: 'Destination' }).fill('bookstore')
  await page
    .getByRole('button', { name: /^07-240/ })
    .first()
    .click()
  const profile = page.getByRole('combobox', { name: 'Route profile' })
  await choose(profile, 'nosteps')
  await button('Show route').click()
  await expect(page.getByText(/Choose Walking to preview/)).toBeVisible()
  await choose(profile, 'walk')
  await expect(page.getByText(/^107\.6 m · 7 steps/)).toBeVisible({ timeout: 20000 })
  await expect(page.getByText('15.0 m indoors · 92.6 m outside')).toBeVisible()
  await expect(button('View indoor approach at 06-201')).toBeVisible()
  await button('Reverse direction').click()
  await button('Show route').click()
  await expect(page.getByText('15.0 m indoors · 92.6 m outside')).toBeVisible({ timeout: 20000 })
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
  await expect(page.getByText(/CAD exterior/)).toBeVisible()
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
  await showsInside(page, '1')
  await pickFloor(page, 'Campus outdoors')
  await btn('Show panel').click()
  await btn('Campus guide').click()
  await btn('Site plan').click()
  await sheet.locator('[role="button"][data-guide-id="b5"]').click()
  await btn('Open 3D').click()
  await showsInside(page, '1')
})

test('entrance review maps all estimated approaches and honours exclusions without certifying access', async ({
  page,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/indoor-maps')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
  await button('Developer').click()
  await button('Review entrances').click()
  await expect(page.getByTestId('unbc-city-map').getByText('Entrance gap · 11.3 m')).toBeVisible()
  // Exercise the selector and exclusion switch at every door under software WebGL.
  test.setTimeout(300000)
  const file = page.waitForEvent('download')
  await button('Field checklist · GeoJSON').click()
  const survey = JSON.parse(await readFile(await (await file).path(), 'utf8'))
  expect(survey.features).toHaveLength(29)
  const rooms = survey.features.map((f: { id: string }) => f.id)
  expect(rooms).not.toContain('07-211')
  expect(rooms).toEqual(expect.arrayContaining(['07-217 north', '07-217 south', '07-276', '10-B500']))
  expect(survey.features.slice(0, 3).map((f: { properties: { gap_m: number } }) => f.properties.gap_m)).toEqual([
    11.3, 7.4, 11.3,
  ])
  for (const { properties: p } of survey.features) {
    expect(p.step_free).toBe('Unknown')
    expect(p.path_elev_m).toBeNull()
    expect(p.door_lon).toBeNull()
    if (['06-201', '04-238', '10-1314'].includes(p.room)) {
      expect(p.ground_above_floor_m).not.toBeNull()
      expect(Math.abs(p.ground_above_floor_m)).toBeLessThan(1.5)
    } else expect(p.ground_above_floor_m).toBeNull()
    expect(p.gap_m).toBeLessThanOrEqual(15)
    const choice = page.getByRole('button', { name: new RegExp('^' + p.room + ' · Floor . · [LW]') })
    await expect(choice).toContainText(p.building)
    await expect(choice).toContainText(p.gap_m.toFixed(1) + ' m')
    await choice.click()
    await expect(
      page.getByTestId('unbc-city-map').getByText('Entrance gap · ' + p.gap_m.toFixed(1) + ' m'),
    ).toBeVisible()
    if (p.room === '10-1314') await expect(page.getByText(/Model level 1.25/)).toBeVisible()
    if (p.room === '10-B500') await expect(page.getByText(/Model level 0 · -2.2 m/)).toBeVisible()
    await button('Exclude ' + p.room + ' from routes').click()
  }
  await button('Back to campus').click()
  await page.getByText('Try Bus shelter → Bookstore').click()
  await expect(page.getByText(/All entrances are excluded/)).toBeVisible()
  await button(`Review entrances · ${rooms.length} excluded`).click()
  await button('Exclude 06-201 from routes').click()
  await button('Back to campus').click()
  await button('Show route').click()
  await expect(button('View indoor approach at 06-201')).toBeVisible({ timeout: 20000 })
  await button(`Review entrances · ${rooms.length - 1} excluded`).click()
  await button('Inspect 06-201 indoors').click()
  await showsInside(page, '2')
})

test('the upper Agora entrance descends to the Canfor Winter Garden on Floor 1', async ({ page }) => {
  test.setTimeout(150000)
  await page.goto('/dev/indoor-maps?from=n0319&to=rm-311-9b71eb0f9afd&profile=walk')
  const stairs = page.getByText(/Take the stairs down to the upper lounge, then follow 07-S201/)
  await expect(stairs).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('button', { name: /Enter Agora Courtyard .*07-276 · Floor 2/ })).toBeVisible()
  await expect(page.getByText('25.2 m indoors · 10.3 m outside')).toBeVisible()
  const approach = page.getByRole('button', { name: 'View indoor approach at 07-276' })
  const start = cityMap(page).locator('span[aria-label="Start"]')
  await showsInside(page, '2')
  await expect(approach).toBeVisible()
  await expect(start).toBeVisible()
  await expect(page.getByRole('button', { name: 'View indoor approach at 07-211' })).toHaveCount(0)
  await pickFloor(page, 'Floor 3')
  await showsInside(page, '3')
  await expect(approach).toHaveCount(0)
  await expect(start).toHaveCount(0)
  await pickFloor(page, 'Floor 2')
  await showsInside(page, '2')
  await approach.click()
  await expect(page.getByRole('button', { name: /Take the stairs down to the upper lounge/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  // The guide switches to the arrival floor automatically during the descent.
  await showsInside(page, '1')
  await expect(approach).toHaveCount(0)
  await expect(start).toHaveCount(0)
  await page.getByText(/Continue into Canfor Winter Garden 07-216/).click()
  await showsInside(page, '1')
})

test('the service drive reaches the local basement corridor through 10-B500', async ({ page }) => {
  await page.goto('/dev/indoor-maps?from=W32&to=10-B512')
  const approach = page.getByRole('button', { name: 'View indoor approach at 10-B500' })
  await expect(approach).toBeVisible({ timeout: 25000 })
  await expect(page.getByText(/Watch for vehicles on the service drive/)).toBeVisible()
  await approach.click()
  await showsInside(page, 'B')
})

test('phone entrance panel keeps the selected trail visible and permits exclusions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 860 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/indoor-maps')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
  await button('Show panel').click()
  // The last section of the panel needs the sheet opened all the way.
  await page.locator('[data-map-mobile-sheet-handle="true"]').press('End')
  await button('Developer').click()
  await expect(button('Match points')).toBeVisible()
  await expect(button('City outline')).toBeVisible()
  await button('Review entrances').click()
  const choice = page.getByRole('button', { name: /^10-B500 · Floor B · W32/ })
  await expect(choice).toContainText('W32 · 6.4 m')
  await choice.click()
  await expect(page.getByTestId('unbc-city-map').getByText('Trail W32', { exact: true })).toBeVisible()
  await button('Show panel').click()
  await button('Exclude 10-B500 from routes').click()
  await expect(choice).toContainText('W32 · Excluded')
})

test('Sport Centre from the guide, private plans, reverse walk and route replay', async ({ page, request }) => {
  test.setTimeout(180_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/indoor-maps?view=site')
  await page.locator('[role="button"][data-guide-id="b14"]').click()
  await button('Open 3D').click()
  await expect(button('14-200 · Entrance')).toBeVisible()
  await expect(page.getByText(/14-200 · Entrance · 9.6 m/)).toBeVisible()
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
  await expect(page.getByText(/^482\.2 m · 9 steps/)).toBeVisible({ timeout: 25000 })
  await page.getByRole('button', { name: /Go to the Sport Centre/ }).click()
  const steps = page.getByRole('group', { name: 'Journey steps' })
  await expect(steps).toContainText('Step 9 of 9')
  await expect(page).toHaveURL(/instruction=9/)
  await page.reload()
  await expect(steps).toContainText('10 m', { timeout: 25000 })
  await button('Reverse direction').click()
  await button('Show route').click()
  await button('Follow steps').click()
  await expect(steps).toContainText('Leave the Sport Centre at 14-200')
  await choose(page.getByRole('combobox', { name: 'Route profile' }), 'nosteps')
  await expect(page.getByText(/Choose Walking to preview/)).toBeVisible()
  await expect(steps).toHaveCount(0)
  expect(errors).toEqual([])
})

test('phone can restore an indoor instruction, continue, then return to overview', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const steps = page.getByRole('group', { name: 'Journey steps' })
  await page.goto('/dev/indoor-maps?from=06-350&to=07-148&instruction=2')
  await expect(steps).toContainText('Step 2 of 7', { timeout: 45000 })
  // While following, the phone shows only the two cards over the full-height map.
  await expect(page.getByRole('group', { name: 'Map view' })).toBeHidden()
  await expect(page.locator('[data-map-mobile-toolbar="true"]')).toBeHidden()
  await expect(steps).toBeInViewport({ ratio: 1 })
  await expect(button('Preview Floor 1')).toHaveAttribute('aria-pressed', 'true')
  await button('Next step').click()
  await expect(page).toHaveURL(/instruction=3/)
  await expect(page).toHaveURL(/stepRef=/)
  await page.reload()
  await expect(steps).toContainText('Step 3 of 7', { timeout: 45000 })
  await button('Back a step').click()
  await expect(steps).toContainText('Step 2 of 7')
  await button('Exit').click()
  await expect(page).not.toHaveURL(/instruction=|stepRef=/)
  await checkMobileOverlay(page, 'canvas.maplibregl-canvas')
  await button('Start').click()
  await expect(steps).toContainText('Step 1 of 7')
})

test('UNBC winter priorities and vehicle references stay independent of the walking route', async ({ page }) => {
  // The current path network supplies the priority of each section. Only the vehicle reference is separate.
  const retired: string[] = []
  const errors: string[] = []
  page.on('request', (r) => {
    if (/unbc-winter\.geojson/.test(r.url()) && !r.url().includes('import')) retired.push(r.url())
  })
  let roadsLoaded = false
  page.on('response', (r) => {
    if (r.ok() && /unbc-roads\.geojson/.test(r.url()) && !r.url().includes('import')) roadsLoaded = true
  })
  const drawn = async () => {
    const { data, channels } = decode(await cityMap(page).locator('canvas.maplibregl-canvas').screenshot())
    // A 20 px legend sample alone is too small to count as a line on the map.
    return ([2, 4] as const).filter((priority) => {
      const colour = parseInt(snowColours[priority].line.slice(1), 16)
      let count = 0
      for (let i = 0; i < data.length; i += channels) {
        if (((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]) === colour) count++
      }
      return count > 100
    })
  }
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/dev/indoor-maps?view=trails')
  await choose(page.getByRole('combobox', { name: 'Walk from' }), 'P01')
  await choose(page.getByRole('combobox', { name: 'Walk to' }), 'W01')
  const distance = page.getByRole('status').getByText('382.7 m', { exact: true })
  await expect(distance).toBeVisible()
  await page.getByText('Roads and parking aisles', { exact: true }).click()
  await page.getByText('Flag walking and road overlaps', { exact: true }).click()
  await expect(page.getByText(/20 red points/)).toBeVisible()
  const winter = page.getByRole('combobox', { name: 'Snow clearing priority' })
  await choose(winter, 'all')
  await expect(page.getByText('P4', { exact: true })).toBeVisible()
  await expect(page.getByText(/OpenStreetMap contributors · ODbL/)).toBeVisible()
  await expect.poll(() => roadsLoaded).toBe(true)
  const legend = (priority: number) => page.getByText('Snow clearing P' + priority, { exact: true })
  await expect(legend(4)).toBeVisible()
  await expect.poll(drawn, { timeout: 25000 }).toEqual([2, 4])
  await choose(winter, '2')
  await expect(page.getByText('P4', { exact: true })).toHaveCount(0)
  await expect(page.getByText('P2', { exact: true })).toBeVisible()
  await expect(legend(4)).toHaveCount(0)
  await expect(legend(2)).toBeVisible()
  await expect.poll(drawn, { timeout: 25000 }).toEqual([2])
  await expect(distance).toBeVisible()
  expect(retired).toEqual([])
  expect(errors).toEqual([])
})
test('EFL through Building 4 uses two allowed entrances and the indoor worker in both directions', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/dev/indoor-maps?from=P01&to=L16')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(page.getByText('170.2 m indoors · 124.9 m outside')).toBeVisible({
    timeout: 30000,
  })
  await expect(button('View indoor approach at 04-238')).toBeVisible()
  await button('Through building').click()
  await showsInside(page, '2')
  await button('Last walk').click()
  await expect(page.getByRole('group', { name: 'Journey steps' })).toContainText('Exit Research Laboratory')
  await button('Reverse direction').click()
  await button('Show route').click()
  await expect(page.getByText('295.1 m · 20 steps')).toBeVisible({ timeout: 25000 })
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
  const blockedHeaders: Record<string, string>[] = [
    {},
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-origin', 'x-forwarded-host': 'external.example' },
  ]
  for (const headers of blockedHeaders) {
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
  await expect(button('Reverse direction')).toBeVisible()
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
  const combo = page.getByRole('combobox', { name: 'Find a place' })
  await choose(combo, { index: 1 })
  const selected = page.locator('[data-room][aria-pressed=true]')
  await expect(selected).toBeVisible()
  const label = await selected.getAttribute('data-room')
  expect(page.url()).not.toContain(label)
  await button('3D').click()
  await expect(selected).toBeVisible()
  await button('Fit floor').click()
  await expect(selected).toHaveCount(0)
  expect(errors).toEqual([])
})

test('common searches find places, and a place can start or end a trip', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/indoor-maps?view=3d')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
  const searches = page.getByRole('group', { name: 'Common searches' }).getByRole('button')
  await expect(searches).toHaveText([
    'Library',
    'Food',
    'Coffee',
    'Bookstore',
    'Lecture halls',
    'Washrooms',
    'Lockers',
    'Parking',
    'Bus',
    'Bikes',
  ])
  const field = page.getByRole('textbox', { name: 'Find a place' })
  for (const name of await searches.allInnerTexts()) {
    await button(name.trim()).click()
    await expect(page.getByText(/No matches/)).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Floor|Basement|Outdoors/ }).first()).toBeVisible()
    await field.press('Escape')
  }
  await button('Bookstore').click()
  await page
    .getByRole('button', { name: /^07-240/ })
    .first()
    .click()
  await button('Start here').click()
  await expect(button('Clear Starting point')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Destination' })).toBeVisible()
})

test('offices and people open at their room, from a search, a room or a link', async ({ page }) => {
  await page.goto('/dev/indoor-maps')
  await page.getByRole('textbox', { name: 'Find a place' }).fill('cashiers office')
  await page.getByRole('button', { name: /^Cashier Office/ }).click()
  await expect(page.getByRole('heading', { name: 'Cashier Office' })).toBeVisible()
  await showsInside(page, '1')
  await page.getByRole('button', { name: 'Directions', exact: true }).click()
  await expect(page.getByText('07-204 · Floor 1')).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  // The room now chosen says who is there.
  await page
    .getByRole('group', { name: 'Offices and people at 07-204' })
    .getByRole('button', { name: /^Cashier Office/ })
    .click()
  await page.getByRole('button', { name: 'All offices and people' }).click()
  await expect(page.getByRole('textbox', { name: 'Find an office or person' })).toBeVisible()

  // Parking is reached through the Bookstore, which directions know.
  await page.goto('/dev/indoor-maps?view=offices&group=parking')
  await expect(page.getByRole('heading', { name: 'Parking Services' })).toBeVisible()
  await showsInside(page, '1')
  await page.getByRole('button', { name: 'Directions to 07-240' }).click()
  await expect(page.getByText('07-240 · Floor 1')).toBeVisible()
})

test('the map opens on the street map, shows rooms on zooming in, and keeps its floors in one menu', async ({
  page,
}) => {
  const reads: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (!url.search && /\/(campus-buildings|sport-roof)\.json$/.test(url.pathname)) reads.push(url.pathname)
  })
  const angle = (name: string) =>
    page.getByRole('group', { name: 'Map view' }).getByRole('button', { name, exact: true })
  const map = cityMap(page)
  await page.goto('/dev/indoor-maps')
  await expect(page.locator('.scene-viewport')).toHaveAttribute('data-status', 'ready')
  await map.getByRole('button', { name: 'Basemap', exact: true }).click()
  const street = map.getByRole('radio', { name: 'Map', exact: true })
  await expect(street).toBeChecked()
  await map.getByRole('radio', { name: /Satellite/ }).check()
  await street.check()
  await page.keyboard.press('Escape')
  await expect(map).toHaveAttribute('data-inside', 'false')
  await expect(floorMenu(page)).toHaveText('Campus')
  for (let i = 0; i < 4 && (await map.getAttribute('data-inside')) === 'false'; i++) {
    await map.getByRole('button', { name: 'Zoom in' }).click()
    await page.waitForTimeout(700)
  }
  await showsInside(page, '1')
  await expect(floorMenu(page)).toHaveText('Floor 1')
  await expect(floorMenu(page).locator('[data-badge]')).toHaveAttribute('data-badge', '1')
  await angle('Plan').click()
  await floorMenu(page).click()
  await expect(page.getByRole('menuitemradio')).toHaveText([
    'Floor 4',
    'Floor 3',
    'Floor 2',
    'Floor 1',
    'Basement',
    'Campus outdoors',
    /^Buildings from outside\s*Keep the walls and roofs on when you zoom in$/,
    'As drawn',
    'Separate rooms',
    /^Join adjoining rooms\s*Only where the destination is clear$/,
  ])
  await page.getByRole('menuitemradio', { name: 'Floor 2' }).click()
  await showsInside(page, '2')
  await expect(angle('Plan')).toHaveAttribute('aria-pressed', 'true')
  await angle('3D').click()
  await pickFloor(page, 'Campus outdoors')
  await expect(map).toHaveAttribute('data-inside', 'false')
  await expect(map.getByRole('button', { name: /Enter building/ })).toHaveCount(8)
  await expect(page.getByTestId('floor-overlay')).toHaveCSS('opacity', '0')
  expect(reads).toHaveLength(0)
  await expect(angle('3D')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Paths and slopes', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Walk from' })).toBeVisible()
  await expect(angle('Plan')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Back to campus', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Find a place' })).toBeVisible()
})

test('vestibules switch between plan, separate and joined across floors', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=plan')
  await showsInside(page, '1')
  const option = (name: string) => page.getByRole('menuitemradio', { name })
  await floorMenu(page).click()
  await expect(option('As drawn')).toBeChecked()
  await option('Separate rooms').click()
  await floorMenu(page).click()
  await expect(option('Separate rooms')).toBeChecked()
  await option('Join adjoining rooms').click()
  await pickFloor(page, 'Floor 2')
  await showsInside(page, '2')
  await floorMenu(page).click()
  await expect(option('Join adjoining rooms')).toBeChecked()
  await option('As drawn').click()
  await floorMenu(page).click()
  await expect(option('As drawn')).toBeChecked()
  await expect(option('Join adjoining rooms')).not.toBeChecked()
})

test('room doors start visible and passage frames switch independently across floors', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=plan')
  await showsInside(page, '1')
  const doors = page.getByRole('menuitemcheckbox', { name: 'Show room doors' })
  await floorMenu(page).click()
  const frames = page.getByRole('menuitemcheckbox', { name: 'Frame passage doors' })
  await expect(doors).toBeChecked()
  await expect(frames).toBeChecked()
  await frames.click()
  await floorMenu(page).click()
  await expect(frames).not.toBeChecked()
  await doors.click()
  await showsInside(page, '1')
  await pickFloor(page, 'Floor 4')
  await showsInside(page, '4')
  await floorMenu(page).click()
  await expect(frames).not.toBeChecked()
  await expect(doors).not.toBeChecked()
  await doors.click()
  await floorMenu(page).click()
  await expect(doors).toBeChecked()
})

test('Agora steps keep the exterior visible up close until a floor or the campus is selected', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=agora')
  const map = cityMap(page)
  await expect(floorMenu(page)).toHaveText('Agora steps')
  await map.getByRole('button', { name: 'Zoom in' }).click()
  await expect(map).toHaveAttribute('data-inside', 'false')
  await pickFloor(page, 'Floor 1')
  await showsInside(page, '1')
  await floorMenu(page).click()
  await page.getByRole('menuitem', { name: /Agora steps/ }).click()
  await expect(floorMenu(page)).toHaveText('Agora steps')
  await expect(map).toHaveAttribute('data-covered', 'false')
  await expect(page.getByTestId('floor-overlay')).toHaveCSS('opacity', '0')
  await pickFloor(page, 'Campus outdoors')
  await expect(floorMenu(page)).toHaveText('Campus')
  await expect(map).toHaveAttribute('data-inside', 'false')
})

test('EFL office fills select the public entrance and clear when changing floors', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.goto('/dev/indoor-maps?view=efl')
  await showsInside(page, '11-1')
  await pickFloor(page, 'Level 2')
  await showsInside(page, '11-2')
  await expect(cityMap(page).getByText('Offices', { exact: true })).toBeVisible()
  await page.getByRole('group', { name: 'Map view' }).getByRole('button', { name: 'Plan' }).click()
  // Plan tilts for 500 ms. A click while the camera is moving stops it.
  await expect(cityMap(page).getByText(/^z 19\.6$/)).toBeVisible()
  // In the north-up plan this is 25 CSS pixels below the centre of
  // 11-207, away from both the text and the corridor entrance.
  const canvas = cityMap(page).locator('canvas.maplibregl-canvas')
  await canvas.click({ position: { x: 250, y: 376 } })
  await expect(page.getByText('11-207 · Research office entrance', { exact: true })).toBeVisible()
  await pickFloor(page, 'Level 1')
  await showsInside(page, '11-1')
  await expect(page.getByText('11-207 · Research office entrance', { exact: true })).toBeHidden()
})

test('the studio route checks in at reception and leaves the endpoints to the floor drawing', async ({ page }) => {
  await page.goto('/dev/indoor-maps?from=14-200&to=14-STUDIO')
  await showsInside(page, '14-2')
  await expect(page.getByText(/Check in at reception · 14-206/)).toBeVisible()
  const trip = page.url()
  for (const name of ['Show room doors', 'Frame passage doors']) {
    await floorMenu(page).click()
    await page.getByRole('menuitemcheckbox', { name }).click()
    await showsInside(page, '14-2')
    await expect(page).toHaveURL(trip)
    await expect(page.getByText(/Continue to Workout studio/)).toBeVisible()
  }
  await expect(cityMap(page).locator('span[aria-label="Start"], span[aria-label="End"]')).toHaveCount(0)
})

test('the Sport Centre and the lab open in place, with their own levels', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/dev/indoor-maps')
  await page.getByRole('button', { name: 'Explore Building 14' }).click()
  await showsInside(page, '14-2')
  await expect(page.getByText('Check in at reception', { exact: true })).toBeVisible()
  await pickFloor(page, 'Upper level')
  await showsInside(page, '14-3')
  // Four outdoor sign markers share the name of the panel action.
  await page.getByRole('button', { name: 'Campus map', exact: true }).filter({ hasText: 'Campus map' }).click()
  await page.getByRole('button', { name: 'Explore Building 11' }).click()
  await showsInside(page, '11-1')
  await page.goto('/dev/indoor-maps?from=07-240&to=14-304&lift=1')
  await page.getByRole('button', { name: /Take the lobby elevator to Upper/ }).click({ timeout: 30000 })
  // A change of floor is seen at an angle, and the floor the lift reaches takes the place of the one it leaves.
  const angle = (name: string) => page.getByRole('group', { name: 'Map view' }).getByRole('button', { name })
  await expect(angle('3D')).toHaveAttribute('aria-pressed', 'true')
  await showsInside(page, '14-3')
  await page.getByRole('button', { name: 'Next step' }).click()
  await expect(angle('Plan')).toHaveAttribute('aria-pressed', 'true')
  await showsInside(page, '14-3')
  await page.getByRole('button', { name: 'Finish directions' }).click()
  await expect(page.getByRole('group', { name: 'Journey steps' })).toHaveCount(0)
})

test('campus photo landmarks pair a pixel with a model hit and stay local to the current photo', async ({ page }) => {
  await page.setViewportSize({ width: 1410, height: 920 })
  await page.goto('/dev/indoor-maps')
  await page.getByRole('link', { name: 'Match a campus photo' }).click()
  const dialog = page.getByRole('dialog')
  // Exercise the local image reader with a disposable PNG, without recording any real photos or locations.
  const image = {
    name: 'example.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 250, height: 179 } }),
  }
  const input = page.getByLabel('Open campus photos')
  await input.setInputFiles([image, { ...image, name: 'second.png' }])
  await page.getByRole('button', { name: 'Match landmarks' }).click()
  const canvas = dialog.locator('canvas[aria-label="Campus landmarks"]')
  const photo = dialog.getByAltText('Campus reference')
  await canvas.click({ position: { x: 241, y: 205 } })
  await dialog.getByRole('button', { name: 'Zoom in on the campus photo' }).click()
  const zoomed = (await photo.boundingBox())!
  const cx = zoomed.x + zoomed.width / 2
  const cy = zoomed.y + zoomed.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx - 33, cy, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await photo.boundingBox())!.x).toBeLessThan(zoomed.x - 20)
  await expect(dialog.getByText(/Now pick the same corner/)).toBeHidden()
  await dialog.getByRole('button', { name: 'Fit the campus photo' }).click()
  await photo.click()
  await expect(dialog.getByText(/Now pick the same corner/)).toBeVisible()
  await canvas.click({ position: { x: 5, y: 5 } })
  await expect(dialog.getByText(/Pick a visible surface/)).toBeVisible()
  await canvas.click({ position: { x: 230, y: 120 } })
  await expect(dialog.getByText('1 of 6 pairs needed')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Compare view' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Undo' }).click()
  await expect(dialog.getByText('0 of 6 pairs needed')).toBeVisible()

  // Screen points from a synthetic north-facing camera. A roll transform
  // must keep the centre of the engine canvas on the centre of the image.
  const scale = (await photo.boundingBox())!.width / 250
  for (const [u, v, x, y] of [
    [98, 81, 203, 68],
    [133, 79, 254, 43],
    [106, 71, 229, 142],
    [13, 62, 187, 153],
    [192, 84, 298, 121],
    [209, 84, 311, 122],
    [91, 73, 210, 112],
    [92, 71, 216, 127],
  ]) {
    await photo.click({ position: { x: u * scale, y: v * scale } })
    await canvas.click({ position: { x, y } })
  }
  await dialog.getByRole('button', { name: 'Compare view' }).click()
  await expect(dialog.getByText(/Estimated camera/)).toBeVisible()
  const overlay = dialog.locator('canvas:not([aria-label="Campus landmarks"])')
  await expect(overlay).toBeVisible()
  const frame = (await overlay.boundingBox())!
  const reference = (await photo.boundingBox())!
  expect(Math.abs(frame.x + frame.width / 2 - reference.x - reference.width / 2)).toBeLessThan(2)
  expect(Math.abs(frame.y + frame.height / 2 - reference.y - reference.height / 2)).toBeLessThan(2)
  await dialog.getByRole('button', { name: /Remove point/ }).click()
  await expect(dialog.getByText('7 pairs')).toBeVisible()
  await expect(overlay).toHaveCount(0)
  await photo.click()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: 'Photo 2' }).click()
  await page.getByRole('button', { name: 'Match landmarks' }).click()
  await expect(dialog.getByText(/Click the approximate camera location/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Move camera' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('campus photo controls restore estimates by name after reordering photos', async ({ page }) => {
  await page.setViewportSize({ width: 1420, height: 860 })
  await page.goto('/dev/indoor-maps?view=photo')
  const input = page.getByLabel('Open campus photos')
  await expect(input).toBeAttached()
  // Too small for automatic matching. Exercise picking and reloading without a private fixture.
  const a = {
    name: 'first.png',
    mimeType: 'image/png',
    buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 24, height: 18 } }),
  }
  const b = { ...a, name: 'second.png' }
  await input.setInputFiles([a, b])
  const plan = page.getByLabel('Campus landmarks')
  await expect(page.getByText(/Choose a starting point/)).toBeVisible()
  await plan.click({ position: { x: 20, y: 20 } })
  await expect(page.getByText(/No reliable outline/)).toBeVisible()
  const divider = page.getByRole('slider', { name: /Divider between/ })
  await divider.press('ArrowLeft')
  await expect(divider).toHaveAttribute('aria-valuenow', '45')
  await page.getByText('Blend', { exact: true }).click()
  const image = (await page.getByAltText('Campus reference').boundingBox())!
  const drag = async () => {
    await page.mouse.move(image.x + image.width * 0.5, image.y + image.height * 0.5)
    await page.mouse.down()
    await page.mouse.move(image.x + image.width * 0.55, image.y + image.height * 0.45, { steps: 5 })
    await page.mouse.up()
  }
  const estimated = page.getByText(/Estimated position/)
  const location = await estimated.textContent()
  await drag()
  await expect(page.getByText('Camera adjusted by hand.')).toBeVisible()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save cameras' }).click(),
  ])
  const file = await download.path()
  const first = JSON.parse(await readFile(file, 'utf8'))
  expect(first.photo).toBe(a.name)
  expect(first.pose.pitch).not.toBe(0)
  await input.setInputFiles([b, a])
  await expect(page.getByRole('button', { name: 'Open cameras' })).toBeEnabled()
  await page.getByLabel('Load camera estimates').setInputFiles(file)
  await page.getByRole('button', { name: 'Photo 2' }).click()
  await expect(page.getByText(/Saved camera\. Check/)).toBeVisible()
  await expect(estimated).toHaveText(location!)
  await page.getByRole('button', { name: 'Photo 1' }).click()
  await expect(estimated).toHaveCount(0)
  // A mixed pick resumes the batch directly, without running a new camera search.
  await input.setInputFiles([
    a,
    b,
    { name: 'cameras.json', mimeType: 'application/json', buffer: await readFile(file) },
  ])
  await expect(page.getByText(/Saved camera. Check/)).toBeVisible()
  await expect(estimated).toHaveText(location!)
  await page.getByRole('link', { name: 'Back to campus map' }).click()
  await expect(page.getByRole('link', { name: 'Match a campus photo' })).toBeVisible()
})

test('Developer compares Floor 5 with Floor 4 in place on campus', async ({ page }) => {
  test.setTimeout(180000)
  const files: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'fetch' && /fifth-(plans|stairs)/.test(r.url())) files.push(r.url())
  })
  await page.goto('/dev/indoor-maps?view=developer')
  const toggle = page.getByRole('button', { name: 'Show Floor 5', exact: true })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await floorMenu(page).click()
  const option = page.getByRole('menuitemradio', { name: /Floor 5/ })
  await expect(option).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(files).toHaveLength(0)
  await toggle.click()
  await showsInside(page, '5')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/Lift labels refer to Floor 4/)).toBeVisible()
  const group = page.getByRole('group', { name: 'Visible floors' })
  const only = (name: string) => group.getByRole('button', { name, exact: true })
  await expect(only('Both')).toHaveAttribute('aria-pressed', 'true')
  await only('5').click()
  await expect(only('5')).toHaveAttribute('aria-pressed', 'true')
  await only('4').click()
  await showsInside(page, '4')
  await expect(only('4')).toHaveAttribute('aria-pressed', 'true')
  await only('Both').click()
  await showsInside(page, '5')
  await floorMenu(page).click()
  const reference = page.getByRole('menuitemcheckbox', { name: 'Show Floor 4 below' })
  await expect(reference).toBeChecked()
  await reference.click()
  await pickFloor(page, 'Floor 4')
  await showsInside(page, '4')
  await pickFloor(page, 'Floor 5')
  await showsInside(page, '5')
  await floorMenu(page).click()
  await expect(reference).not.toBeChecked()
  await reference.click()
  await page.getByRole('button', { name: 'Building 10', exact: true }).click()
  await showsInside(page, '5')
  await toggle.click()
  await showsInside(page, '4')
  await floorMenu(page).click()
  await expect(option).toHaveCount(0)
  await expect(group).toHaveCount(0)
  expect(files.filter((url) => url.includes('fifth-plans'))).toHaveLength(1)
  expect(files.filter((url) => url.includes('fifth-stairs'))).toHaveLength(1)
})

test('Developer opens Floor 5 plans separately from visitor routes', async ({ page }) => {
  const reads: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('fifth-plans') && r.resourceType() === 'fetch') reads.push(r.url())
  })
  await page.goto('/dev/indoor-maps?view=developer')
  const plans = page.getByRole('link', { name: 'Floor 5 plans · 04, 08, 10' })
  await expect(plans).toBeVisible()
  expect(reads).toHaveLength(0)
  await plans.click()
  await expect(page.getByText('Floor 5 · Drawing only')).toBeVisible()
  const building = page.getByRole('combobox', { name: 'Building', exact: true })
  await expect(page.locator('[data-room="04-S501"]')).toBeAttached()
  await expect(page.locator('[data-room]')).toHaveCount(4)
  await expect(page.getByRole('button', { name: 'Show room doors' })).toHaveAttribute('aria-pressed', 'true')
  await choose(building, '08')
  await expect(page.locator('[data-room]')).toHaveCount(3)
  await page.getByText('3D', { exact: true }).click()
  await choose(building, '10')
  await expect(page.locator('[data-room="10-S502"]')).toBeAttached()
  await expect(page.locator('[data-room]')).toHaveCount(4)
  await expect(page.locator('canvas').last()).toBeVisible()
  await expect(page.getByText('Detailed', { exact: true })).toHaveCount(0)
  await expect(page.getByText('Directions', { exact: true })).toHaveCount(0)
  expect(reads).toHaveLength(1)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('link', { name: 'Campus', exact: true }).click()
  await page.getByRole('button', { name: 'Show panel', exact: true }).click()
  await expect(plans).toBeVisible()
})

test('building plans default to interpreted doors and keep room selection across detail levels', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('/__indoor/building-details.json')) requests.push(r.url())
  })
  await page.goto('/dev/indoor-maps?view=buildings&building=12')
  await expect(page.locator('[data-room]')).toHaveCount(4)
  await expect(page.getByText('All 4 labels')).toBeVisible()
  const wallDoors = page.getByRole('button', { name: 'Show room doors' })
  await expect(wallDoors).toHaveAttribute('aria-pressed', 'false')
  await wallDoors.click()
  await expect(wallDoors).toHaveAttribute('aria-pressed', 'true')
  await page.locator('[data-room="12-101"]').click()
  await expect(page.getByText(/12-101 · Workshop · Drawing outline/)).toBeVisible()
  expect(requests).toHaveLength(0)
  if (existsSync(resolve('../UNBC-private/building-details.json'))) {
    await page.getByText('Detailed', { exact: true }).click()
    await expect(page.getByText(/12-101 · Workshop · Shared area/)).toBeVisible()
    await page.getByText('Simplified', { exact: true }).click()
    await expect(wallDoors).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('[data-room="12-101"]')).toHaveAttribute('aria-pressed', 'true')
  }
  await page.getByText('Second floor', { exact: true }).click()
  await expect(page.locator('[data-room]')).toHaveCount(5)
  await page.getByText('3D', { exact: true }).click()
  await expect(page.locator('canvas').last()).toBeVisible()
  await choose(page.getByRole('combobox', { name: 'Building', exact: true }), '19')
  await expect(page.locator('[data-room]')).toHaveCount(6)
  await page.getByText('Upper floor', { exact: true }).click()
  await expect(page.locator('[data-room]')).toHaveCount(18)
  await page.setViewportSize({ width: 390, height: 844 })
  await choose(page.getByRole('combobox', { name: 'Building', exact: true }), '02')
  await expect(page.locator('[data-room]')).toHaveCount(19)
  await page.getByText('Level 1', { exact: true }).click()
  await expect(page.locator('[data-room]')).toHaveCount(30)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  expect((await page.request.get('/__indoor/building-details.json')).status()).toBe(404)
})

test('vestibule review opens the eight resolved entrances and keeps the other 21 available', async ({ page }) => {
  test.skip(!existsSync(resolve('../UNBC-private/vestibule-review.bin')), 'Requires a local vestibule review')
  expect((await page.request.get('/__indoor/vestibule-review.bin')).status()).toBe(404)
  await page.goto('/dev/indoor-maps?view=review&queue=vestibules&item=entry-09-281')
  await expect(page.getByRole('heading', { name: '09-281' })).toBeVisible({ timeout: 20000 })
  await expect(page.getByText('1 of 8 · 8 answered')).toBeVisible()
  await page.getByText('Revit', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Keep shared' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Join 09-284' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Join 09-284' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Next pin' }).click()
  await expect(page.getByRole('heading', { name: '10-1300' })).toBeVisible()
  await expect(page.getByText('2 of 8 · 8 answered')).toBeVisible()
  await page.getByRole('combobox', { name: 'Status', exact: true }).click()
  await page.getByRole('option', { name: 'All statuses' }).click()
  await expect(page.getByText(/of 29 · 8 answered/)).toBeVisible()
})

test('review map shows the original door and saves private decisions independently of the display', async ({
  page,
}) => {
  test.skip(!existsSync(resolve('../UNBC-private/floor-review.bin')), 'Requires a local floor review')
  expect((await page.request.get('/__indoor/floor-review.bin')).status()).toBe(404)
  await page.goto('/dev/indoor-maps?view=review&item=door-A468D')
  const plan = page.locator('svg[aria-label^="Floor plan around"]')
  await expect(page.getByRole('heading', { name: '12-102 · Confirmed door' })).toBeVisible({ timeout: 20000 })
  const frame = await plan.getAttribute('viewBox')
  await page.getByText('Original DWG', { exact: true }).click()
  await expect(plan).toHaveAttribute('viewBox', frame!)
  await page.getByText('Simplified', { exact: true }).click()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(plan).not.toHaveAttribute('viewBox', frame!)
  await page.getByRole('button', { name: 'Centre on pin' }).click()
  await expect(plan).toHaveAttribute('viewBox', frame!)
  await choose(page.getByRole('combobox', { name: 'Status', exact: true }), 'review')
  await expect(page.getByRole('heading', { name: '10-1042' })).toBeVisible()
  await page.getByRole('button', { name: 'Keep 10-1042' }).click()
  await page.getByLabel('Your notes').fill('Check the two signs')
  await page.getByRole('button', { name: 'Next unanswered' }).click()
  await expect(page.getByRole('heading', { name: '14-208' })).toBeVisible()
  await page.getByRole('button', { name: 'Previous pin' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Keep 10-1042' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Your notes')).toHaveValue('Check the two signs')
  await page.setViewportSize({ width: 390, height: 844 })
  const button = page.getByRole('button', { name: 'Export (1)' })
  const waiting = page.waitForEvent('download')
  await button.click()
  const file = await waiting
  const data = JSON.parse(await readFile(await file.path(), 'utf8'))
  expect(data.decisions).toEqual([
    expect.objectContaining({ id: 'id-10-1042', answer: 'Keep 10-1042', note: 'Check the two signs' }),
  ])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('surface review retains the two approved source footprints and protects the library slab edge', async ({
  page,
}) => {
  test.skip(!existsSync(resolve('../UNBC-private/surface-review.bin')), 'Requires a local surface scan')
  expect((await page.request.get('/__indoor/surface-review.bin')).status()).toBe(404)
  const queue = '/dev/indoor-maps?view=review&queue=surfaces&item='
  const id = 'campus-B--2200-42984--163240'
  await page.goto(queue + id)
  const region = page.getByRole('region', { name: 'Review drawing' })
  await expect(page.getByRole('heading', { name: /10-B512/ })).toBeVisible({ timeout: 20000 })
  await expect(page.getByText('Applied decision · Simplify finish')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Simplify finish' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(/700 mm square/)).toBeVisible()
  const preview = region.getByTestId('surface-preview')
  await expect(preview).toHaveCount(0)
  await region.getByText('Source plan', { exact: true }).click()
  await region.getByText('Simplified', { exact: true }).click()
  await page.getByRole('button', { name: 'Next pin' }).click()
  await expect(page.getByRole('heading', { name: '03-011 · Office' })).toBeVisible()
  await expect(page.getByText('Applied decision · Connect divider')).toBeVisible()
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export (2)' }).click()
  const file = await waiting
  const saved = JSON.parse(await readFile(await file.path(), 'utf8'))
  expect(saved.decisions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id, answer: 'Simplify finish' }),
      expect.objectContaining({ id: 'campus-1-0-41042-154320', answer: 'Connect divider' }),
    ]),
  )
  await page.goto(queue + 'campus-3-7400-60095--20001')
  await expect(page.getByRole('heading', { name: /Study Carrels/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Keep clear' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Simplify finish' })).toHaveCount(0)
  await expect(preview).toHaveCount(0)
})

test('lower floors follow a Library lift and the Building 09 stairs in opposite directions', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/dev/indoor-maps?from=05-003&to=07-240&profile=nosteps')
  await showsInside(page, 'B')
  await page
    .getByRole('button', { name: /Take the lift to Floor 1/ })
    .first()
    .click()
  await showsInside(page, '1')
  await page.goto('/dev/indoor-maps?from=09-S202&to=09-S102')
  await page.getByRole('button', { name: /Take 09-S102 stairs to the basement/ }).click({ timeout: 25000 })
  await showsInside(page, 'B')
  await page.getByRole('button', { name: 'Next step' }).click()
  await showsInside(page, 'B')
  await expect(page).toHaveURL(/to=lower-09-S102/)
  expect(errors).toEqual([])
})

test('lower floors have selectable lobbies and map-only rooms', async ({ page }) => {
  await page.goto('/dev/indoor-maps?view=plan')
  const search = page.getByRole('textbox', { name: 'Find a place' })
  await search.fill('09-117')
  await page.getByRole('button', { name: /09-117.*Lift lobby/ }).click()
  await showsInside(page, 'B')
  await page.getByRole('button', { name: 'Clear Find a place' }).click()
  await search.fill('05-007')
  await page.getByRole('button', { name: /05-007.*Map location/ }).click()
  await showsInside(page, 'B')
  await expect(page.getByText('05-007 · Basement')).toBeVisible()
})
