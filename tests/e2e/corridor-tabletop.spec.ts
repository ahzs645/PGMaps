import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'
import { choose, expectSelected } from './styled-select'

test.use({ serviceWorkers: 'block', contextOptions: { reducedMotion: 'reduce' }, deviceScaleFactor: 0.5 })
test.setTimeout(225_000)

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const ready = async (page: Page, id: string) => {
  const canvas = page.locator('canvas[data-model="' + id + '"][data-ready=true]')
  await expect(canvas).toBeVisible({ timeout: 65_000 })
  return canvas
}

const readShareLink = async (page: Page) => {
  await button(page, 'Share QR code').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('img', { name: 'QR code for this model', exact: true })).toBeVisible()
  const field = dialog.getByRole('textbox', { name: 'Model link', exact: true })
  await expect(field).toBeVisible()
  const address = new URL(await field.inputValue())
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  return address
}

test('a relief model, profile, scale and phone address follow the same selection', async ({ page }) => {
  const grids: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'fetch' && /\/(gibraltar|willow|milligan|highland|fording)[^/]*\.json/.test(r.url()))
      grids.push(r.url())
  })
  await page.goto('/dev/corridor?view=tabletop&model=gibraltar&private=omit')
  const canvas = await ready(page, 'gibraltar')
  await expect(page.getByText('50.1 × 29.3 cm')).toBeVisible()
  await expect(page.getByText('12.1 cm', { exact: true })).toBeVisible()
  await canvas.press('ArrowRight')
  await canvas.press('Home')
  await button(page, 'Profile').click()
  const size = await canvas.boundingBox()
  const point = (part: number) => canvas.click({ position: { x: size!.width * part, y: size!.height * 0.5 } })
  await point(0.44)
  await expect(page.getByText('Pick the other end of the profile.')).toBeVisible()
  await point(0.56)
  const chart = page.getByRole('slider', { name: 'Gibraltar · ground profile' })
  await expect(chart).toBeVisible()
  await chart.press('ArrowRight')
  await expect(chart).toHaveAttribute('aria-valuetext', /m along/)
  await chart.press('Home')
  await expect(chart).toHaveAttribute('aria-valuenow', '0')
  await button(page, 'Step along profile').click()
  const at = async () => Number(await chart.getAttribute('aria-valuenow'))
  const stepped = await at()
  expect(stepped).toBeGreaterThan(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await button(page, 'Play profile').click()
  await expect.poll(at).toBeGreaterThan(stepped)
  await button(page, 'Pause profile').click()
  await expect(button(page, 'Play profile')).toBeVisible()
  await chart.press('End')
  await expect.poll(at).toBeGreaterThan(stepped)
  await button(page, 'Play profile').click()
  await expect(button(page, 'Pause profile')).toBeVisible()
  await expect.poll(at).toBeGreaterThan(0)
  await chart.press('Home')
  await expect(button(page, 'Play profile')).toBeVisible()
  await expect(chart).toHaveAttribute('aria-valuenow', '0')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await button(page, 'Close profile').click()
  await button(page, 'True height').click()
  await expect(page.getByText('8.9 cm', { exact: true })).toBeVisible()
  expect(grids).toHaveLength(1)
  expect((await readShareLink(page)).search).toBe('?view=tabletop&model=gibraltar&height=1')
  await button(page, 'Mount Milligan').click()
  await ready(page, 'milligan')
  await expect(page.getByRole('link', { name: 'Open in BC mining' })).toHaveAttribute(
    'href',
    /view=mining&feature=mount-milligan$/,
  )
  await expect(button(page, 'True height')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Profile').click()
  await button(page, 'Use centre line').click()
  await expect(page.getByText('Gaps in survey', { exact: true })).toBeVisible()
})

test('Mount Milligan compares only matching blocks and reopens the selected section', async ({ page }) => {
  await page.goto('/dev/corridor?view=tabletop&model=milligan')
  const map = await ready(page, 'milligan')
  await button(page, 'Surveys').click()
  const panel = page.getByRole('region', { name: 'Survey comparison' })
  await expect(panel).toContainText('3,783 shared 12 m cells')
  await expect(map).toHaveAttribute('data-surface', 'surveys')
  const paired = panel.getByRole('slider', { name: 'Mount Milligan · 2021 and 2025 elevations' })
  await paired.press('Home')
  await expect(paired).toHaveAttribute('aria-valuetext', /2021 1104.7 m/)
  await button(page, 'Long section').click()
  await expect(page).toHaveURL(/focus=long/)
  await expect(panel).toContainText('1,776 m')
  await button(page, 'Difference').click()
  const difference = panel.getByRole('slider', { name: 'Mount Milligan · 2025 minus 2021' })
  await difference.press('End')
  await expect(difference).toHaveAttribute('aria-valuetext', /Δ -0.2 m/)
  await button(page, 'Short section').click()
  await expect(panel).toContainText('144 m')
  await expect(difference).toBeVisible()
  await button(page, 'Long section').click()
  const query = (await readShareLink(page)).searchParams
  expect(query.get('focus')).toBe('long')
  expect(query.get('difference')).toBe('1')
  await page.setViewportSize({ width: 375, height: 784 })
  await button(page, 'Inspect mine site').click()
  await expect(page).toHaveURL(/site=1.*focus=long&difference=1/)
  await page.reload()
  await ready(page, 'milligan')
  await expect(difference).toBeVisible()
  await expect(button(page, 'Open tabletop and AR').getByText('Tabletop & AR')).toBeInViewport()
  await expect(panel).toContainText('1,776 m')
  await expect(panel.getByText(/Height differences here track the slope/)).toBeVisible()
  expect(await page.locator('.tt-body').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  await button(page, 'Elevation').click()
  await expect(page).not.toHaveURL(/difference=/)
  await expect(panel).toHaveCount(0)
  await expect(map).toHaveAttribute('data-surface', 'elevation')
})

test('the exported terrain archive and Quick Look file contain metre-scale geometry', async ({ page }) => {
  // Chromium has no Quick Look. Simulate only the support probe and inspect
  // the real USDZ link prepared for Safari, without attempting a handoff.
  await page.addInitScript(() => {
    const supports = DOMTokenList.prototype.supports
    DOMTokenList.prototype.supports = function (value) {
      return value === 'ar' || supports.call(this, value)
    }
  })
  await page.goto('/dev/corridor?view=tabletop&model=willow')
  await ready(page, 'willow')
  await button(page, 'Download model').click()
  async function save(format: 'GLB' | 'USDZ') {
    const download = page.waitForEvent('download', { timeout: 70_000 })
    await button(page, 'Download ' + format).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('pgmaps-willow-raised.' + format.toLowerCase())
    return readFile(await file.path())
  }
  const glb = await save('GLB')
  expect(glb.subarray(0, 4).toString()).toBe('glTF')
  expect(glb.readUInt32LE(8)).toBe(glb.byteLength)
  const structure = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString())
  const meta = structure.nodes.find((n: { name: string }) => n.name === 'Willow Creek').extras
  expect(meta).toMatchObject({
    units: 'metres',
    groundScale: 6000,
    verticalMultiplier: 1.5,
    gridIntervalM: 12,
    surveyYear: 2025,
  })
  expect(meta.credit).toContain('Open Government Licence')
  expect(structure.images).toHaveLength(1)
  expect(structure.meshes).toHaveLength(3)
  await button(page, 'USDZ').click()
  const usdz = await save('USDZ')
  expect(usdz.readUInt32LE(0)).toBe(0x04034b50)
  expect(usdz.includes('metersPerUnit = 1')).toBe(true)
  expect(usdz.includes('preliminary:planeAnchoring:alignment = "horizontal"')).toBe(true)
  await page.keyboard.press('Escape')
  await button(page, 'Prepare for AR').click()
  const link = page.getByRole('link', { name: 'Open in Quick Look' })
  await expect(link).toHaveAttribute('href', /^blob:.*#allowsContentScaling=0$/, { timeout: 45_000 })
  await expect(link).toHaveAttribute('rel', 'ar')
  await expect(link.locator('img')).toHaveCount(1)
})

test('phone controls switch subjects and a denied AR session leaves the viewer intact', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    document.documentElement?.removeAttribute('data-attempt')
    Object.defineProperty(navigator, 'xr', {
      configurable: true,
      value: {
        isSessionSupported: async () => true,
        addEventListener: () => {},
        removeEventListener: () => {},
        requestSession: async () => {
          document.documentElement.dataset.attempt = 'yes'
          throw new DOMException('Camera disabled', 'NotAllowedError')
        },
      },
    })
  })
  await page.goto('/dev/corridor?view=tabletop&model=downtown')
  const canvas = await ready(page, 'downtown')
  const picker = page.getByRole('combobox', { name: 'Tabletop model' })
  await expectSelected(picker, 'downtown')
  await expect(button(page, 'Place in AR')).toBeInViewport()
  await expect(page.locator('html')).not.toHaveAttribute('data-attempt', 'yes')
  await button(page, 'Place in AR').click()
  await expect(page.locator('html')).toHaveAttribute('data-attempt', 'yes')
  await expect(page.getByText(/AR could not start/)).toBeVisible()
  await expect(canvas).toBeInViewport()
  await button(page, 'Next model').click()
  await ready(page, 'tower')
  await expectSelected(picker, 'tower')
  await choose(picker, { value: 'span' })
  await ready(page, 'span')
  await expect(page.getByText('Centre sag')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Explore the power line' })).toHaveAttribute(
    'href',
    /view=prince-george$/,
  )
  expect(await page.locator('.tt-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('a missing terrain file can be retried, even with WebGL unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
      if (kind === 'webgl2' && this.closest('.tt-frame')) return null
      return Reflect.apply(getContext, this, [kind, ...args])
    } as typeof getContext
  })
  let failed = false
  await page.route(/\/fording[^/]*\.json/, (route) => {
    if (failed || route.request().resourceType() !== 'fetch') return route.continue()
    failed = true
    return route.fulfill({ status: 503, body: '' })
  })
  await page.goto('/dev/corridor?view=tabletop&model=fording&site=1')
  await expect(page.getByText(/Could not open Fording River/)).toBeVisible({ timeout: 65_000 })
  await button(page, 'Try again').click()
  await expect(page.getByText(/WebGL 2 is unavailable/)).toBeVisible()
  await button(page, 'Tabletop & AR').click()
  await expect(page).not.toHaveURL(/site=1/)
  await expect(page.getByText('LidarBC · 2016')).toBeVisible()
  await expect(button(page, 'Download model')).toBeEnabled()
})

test('mine viewpoints and dated imagery share a fixed survey and survive an optional image failure', async ({
  page,
}) => {
  let blocked = false
  await page.route(/\/photo-S2A_10UED_20240807_0_L2A[^/]*\.jpg/, (route) => {
    if (blocked || route.request().resourceType() !== 'fetch') return route.continue()
    blocked = true
    return route.fulfill({ status: 503, body: '' })
  })
  await page.goto('/dev/corridor?view=tabletop&model=gibraltar&surface=slope')
  const canvas = await ready(page, 'gibraltar')
  await expect(canvas).toHaveAttribute('data-surface', 'slope')
  await expect(button(page, 'Map layers')).toBeVisible()
  const picker = page.getByRole('combobox', { name: 'Site viewpoint' })
  await choose(picker, { value: '1117936076' })
  await expect(page.getByRole('link', { name: 'Conveyor', exact: true })).toHaveAttribute('href', /way\/1117936076$/)
  const feature = page.getByRole('region', { name: 'Mapped feature' })
  await expect(feature).toContainText('Inside model')
  await button(page, 'Ground profile').click()
  const terrain = page.getByRole('slider', { name: 'Gibraltar · ground profile · Conveyor' })
  await terrain.press('ArrowRight')
  await expect(terrain).toHaveAttribute('aria-valuetext', /m along/)
  await button(page, 'Close profile').click()
  await expect(button(page, 'Map layers, 1 active')).toBeVisible()
  await expect(page.locator('[data-map-scale]')).toHaveText(/\d+ (k?m)/)
  await button(page, 'Satellite').click()
  await button(page, 'Retry image').click()
  await expect(canvas).toHaveAttribute('data-surface', 'later')
  await expect(page.getByText(/Contains modified Copernicus Sentinel data/)).toBeVisible()
  await button(page, '2019-08-09').click()
  await expect(canvas).toHaveAttribute('data-surface', 'earlier')
  await expect(page.getByText(/Fixed 2024 terrain/)).toBeVisible()
  await expectSelected(picker, '1117936076')
  const address = await readShareLink(page)
  expect(Object.fromEntries(address.searchParams)).toEqual({
    view: 'tabletop',
    model: 'gibraltar',
    surface: 'earlier',
    layers: 'belt',
    focus: '1117936076',
  })
  await button(page, 'Reset view').click()
  await expectSelected(picker, 'all')
  await button(page, 'Map layers, 1 active').click()
  await button(page, 'Waterways').click()
  await expect(button(page, 'Waterways')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Clear').click()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Map layers')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(button(page, '2019-08-09')).toBeInViewport()
  expect(await page.locator('.tt-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('a clipped road keeps its section in links and the site has a separate whole-model fit', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/dev/corridor?view=tabletop&model=gibraltar&site=1&focus=42470999')
  await ready(page, 'gibraltar')
  const section = page.getByRole('combobox', { name: 'Mapped section' })
  const viewpoint = page.getByRole('combobox', { name: 'Site viewpoint' })
  await choose(section, { value: '1' })
  await expect(page).toHaveURL(/part=2/)
  const panel = page.getByRole('region', { name: 'Mapped feature' })
  await expect(panel).toContainText('+5.5% mean ground grade')
  const address = await readShareLink(page)
  expect(address.searchParams.get('part')).toBe('2')
  await button(page, 'Open tabletop and AR').click()
  await expectSelected(section, '1')
  await expect(panel).toContainText('+5.5% mean ground grade')
  await button(page, 'Ground profile').click()
  await expect(page.getByRole('slider', { name: /Gibraltar Mine Road · Part 2/ })).toBeVisible()
  await button(page, 'Close profile').click()
  await button(page, 'Inspect mine site').click()
  // The site view replaces this menu, so an earlier click would open the one going away.
  await expect(button(page, 'Open tabletop and AR')).toBeVisible()
  await choose(viewpoint, { label: 'Whole model' })
  await expect(page).not.toHaveURL(/part=/)
  await expect(page).toHaveURL(/focus=whole/)
  await expect(panel).toBeHidden()
  await button(page, 'Look down').click()
  await expectSelected(viewpoint, 'all')
  await expect(page).not.toHaveURL(/focus=/)
})

test('a compact mine view returns to the correct record and distinguishes a footprint from a line', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/dev/corridor?view=tabletop&model=gibraltar&layers=building&focus=way-1117936068')
  await ready(page, 'gibraltar')
  const panel = page.getByRole('region', { name: 'Mapped feature' })
  await expect(panel).toContainText(/Footprint 2,?108 m²/)
  await expect(panel).toContainText('Perimeter 194 m')
  await expect(button(page, 'Ground profile')).toHaveCount(0)
  const map = page.getByRole('link', { name: 'Open in BC mining' })
  await expect(map).toBeInViewport()
  await expect(map).toHaveAttribute('href', /view=mining&feature=gibraltar$/)
  await page.getByText('2025 mine record', { exact: true }).click()
  await expect(page.getByText(/Recorded owner · Taseko/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Bedrock map' })).toHaveAttribute(
    'href',
    /view=mining&mode=geology&feature=gibraltar$/,
  )
  expect(await page.locator('.tt-body').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('a site opens the selected rock unit and keeps it in the tabletop handoff', async ({ page }) => {
  await page.goto('/dev/corridor?view=tabletop&model=milligan&site=1&surface=bedrock&focus=unit-4536')
  const canvas = await ready(page, 'milligan')
  const bc = page.getByRole('link', { name: 'Open in BC mining' })
  await expect(bc).toHaveAttribute('href', /view=mining&mode=geology&feature=mount-milligan$/)
  await expect(canvas).toHaveAttribute('data-surface', 'bedrock')
  const legend = page.getByRole('region', { name: 'Bedrock map' })
  await expect(legend.getByRole('status')).toHaveText(/Volcanic.*uTrTW.*Late Triassic volcaniclastic rocks/)
  await expect(page.getByText('Ground window')).toBeVisible()
  const viewpoints = page.getByRole('combobox', { name: 'Site viewpoint' })
  await choose(viewpoints, { value: 'unit-5124' })
  await expect(legend.getByRole('status')).toHaveText(/Intrusive.*EJsy.*Early Jurassic/)
  await expect(page).toHaveURL(/focus=unit-5124/)
  await button(page, 'Open tabletop and AR').click()
  await expect(page).not.toHaveURL(/site=1/)
  await expect(legend.getByRole('status')).toHaveText(/Intrusive.*EJsy/)
  await expect(button(page, 'Download model')).toBeVisible()
  await button(page, 'Slope').click()
  await expect(bc).toHaveAttribute('href', /view=mining&feature=mount-milligan$/)
  await expect(page).not.toHaveURL(/focus=unit-/)
  await expect(legend).toBeHidden()
  await button(page, 'Inspect mine site').click()
  await expect(page).toHaveURL(/site=1/)
  await expect(await ready(page, 'milligan')).toHaveAttribute('data-surface', 'slope')
  await page.setViewportSize({ width: 360, height: 730 })
  await choose(page.getByRole('combobox', { name: 'Mine site' }), { value: 'fording' })
  await ready(page, 'fording')
  await button(page, 'Bedrock').click()
  await expect(legend).toContainText('Sedimentary')
  await expect(bc).toHaveAttribute('href', /view=mining&mode=geology&feature=fording-river$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})
