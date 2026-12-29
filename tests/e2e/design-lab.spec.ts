import { test, expect, type Page } from '@playwright/test'
import { choose } from './styled-select'
import { readFile } from 'node:fs/promises'

const tool = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const canvas = (p: Page) => p.locator('.maplibregl-canvas')
const click = (p: Page, x: number, y: number) => canvas(p).click({ position: { x, y } })
async function download(p: Page) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.keyboard.press('Control+s')])
  return JSON.parse(await readFile(await file.path(), 'utf8'))
}
test.beforeEach(async ({ page }) => {
  test.setTimeout(100000)
  page.setDefaultTimeout(15000)
  page.setDefaultNavigationTimeout(60000)
  await page.route('https://basemaps.cartocdn.com/**', (r) =>
    r.fulfill({ json: { version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }] } }),
  )
  await page.goto('/dev/design')
  await expect(canvas(page)).toBeVisible()
  await expect(page.locator('[data-marker]')).toHaveCount(4)
})
test('layout links start the example and a saved map reopens in the chosen layout', async ({ page }) => {
  for (const layout of ['classic', 'story', 'cards']) {
    await page.goto('/dev/design?layout=' + layout)
    await expect(page.locator('.lab-stage.' + layout)).toBeVisible()
  }
  await tool(page, 'Story').click()
  await field(page, 'Map title').fill('Edited from Cards')
  await tool(page, 'Save in browser').click()
  await expect(page.locator('.lab-save')).toHaveText('Saved')
  expect(new URL(page.url()).searchParams.has('layout')).toBe(false)
  await page.reload()
  await expect(page.locator('.lab-stage.story')).toBeVisible()
  await expect(field(page, 'Map title')).toHaveValue('Edited from Cards')
})
test('story links stay unboxed and only selected places get a location ring', async ({ page }) => {
  const start = tool(page, 'Select Start')
  const river = tool(page, 'Select River')
  const rings = page.locator('.lab-map .lab-anchor')
  const linked = page.locator('.lab-marker-button[data-highlight=true]')
  for (const layout of ['Story', 'Cards']) {
    await tool(page, layout).click()
    await expect(linked).toHaveCount(2)
    await expect(rings).toHaveCount(0)
    for (const place of [start, river]) {
      await expect(place).toHaveAttribute('aria-pressed', 'false')
      const marker = place.locator('[data-marker]')
      expect(await marker.evaluate((el) => getComputedStyle(el, '::after').borderWidth)).toBe('0px')
    }
  }
  await river.click()
  await expect(river).toHaveAttribute('aria-pressed', 'true')
  await expect(river).toHaveCSS('outline-style', 'none')
  await expect(rings).toHaveCount(1)
  await expect(rings).toHaveCSS('border-radius', '50%')
  const pin = (await river.boundingBox())!
  const ring = (await rings.boundingBox())!
  const label = (await river.getByText('River').boundingBox())!
  expect(ring.x + ring.width / 2).toBeCloseTo(pin.x + pin.width / 2, 0)
  expect(ring.y + ring.height / 2).toBeCloseTo(pin.y + pin.height, 0)
  expect(label.y).toBeGreaterThan(ring.y + ring.height)
  await start.click({ modifiers: ['Shift'] })
  await expect(rings).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(rings).toHaveCount(0)
  await expect(linked).toHaveCount(2)
  await tool(page, 'Next article').click()
  await expect(tool(page, 'Select Market')).toHaveAttribute('data-highlight', 'true')
  await expect(rings).toHaveCount(0)
  await tool(page, 'Story layouts').click()
  await tool(page, 'Classic').click()
  await expect(linked).toHaveCount(0)
  await start.focus()
  await page.keyboard.press('Tab')
  await expect(river).toBeFocused()
  await expect(river).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Enter')
  await expect(rings).toHaveCount(1)
  await expect(page.locator('.lab-note')).toContainText('Fraser')
})
test('a shared map and a file both restore the complete design', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (n: string) => tool(page, n)
  await button('Classic').click()
  await button('Marker tool').click()
  await button('Point').click()
  await button('Star').click()
  await button('Place on map').click()
  await click(page, 175, 175)
  await field(page, 'Label').fill('Night stop')
  await field(page, 'Classic note').fill('Look for **Orion**.')
  await button('Path tool').click()
  await button('Curved arrow').click()
  await button('Add path').click()
  await click(page, 185, 120)
  await click(page, 300, 165)
  await page.locator('.lab-sidebar').getByRole('button', { name: 'Finish path' }).click()
  await button('Add gradient stop').click()
  await choose(field(page, 'Brush'), 'Chalk')
  await button('Area tool').click()
  await button('Rectangle').click()
  await click(page, 90, 246)
  await click(page, 220, 380)
  await choose(field(page, 'Pattern'), 'Seigaiha')
  await choose(field(page, 'Material'), 'Linen')
  await field(page, 'Label').fill('Depot')
  await button('Theme & colors').click()
  await button('Original').click()
  await button('Amber Noir').click()
  await button('Story layouts').click()
  await button('Cards').click()
  await button('Add card').click()
  await field(page, 'Article title').fill('North ✨')
  await field(page, 'Article text').fill('A walk at dusk')
  await field(page, 'Depot').check()
  await field(page, 'Night stop').check()
  await expect(page.locator('.lab-lane article[aria-current=true]')).toContainText('North')
  await button('Share & export').click()
  const link = await field(page, 'Share URL').inputValue()
  expect(link).toContain('/s#share=v1.')
  expect(link.length).toBeLessThanOrEqual(7500)
  const doc = await download(page)
  expect(doc.studio.markers).toHaveLength(5)
  expect(doc.studio.markers[4]).toMatchObject({ type: 'star_fill', label: 'Night stop', note: 'Look for **Orion**.' })
  expect(doc.studio.paths[1]).toMatchObject({ type: 'curveArrow', brush: 'Chalk' })
  expect(doc.studio.paths[1].fillColors).toHaveLength(2)
  expect(doc.studio.areas[0]).toMatchObject({ type: 'rectangle', pattern: 'Seigaiha', material: 'Linen' })
  expect(doc.theme.roadColor).toBe('#eeaa2b73')
  expect(doc.meta.template).toBe('cards')
  expect(doc.studio.articles[2].links).toHaveLength(2)
  await page.waitForTimeout(550)
  await page.reload()
  await expect(page.locator('[data-marker=star_fill]')).toHaveCount(1)
  const again = await download(page)
  expect(again.studio).toEqual(doc.studio)
  expect(again.theme).toEqual(doc.theme)
  await page.goto(link)
  await expect(page.locator('.lab-preview-bar')).toBeVisible()
  await expect(page.locator('.lab-lane article')).toHaveCount(3)
  await button('Next article').click()
  await button('Next article').click()
  await expect(page.locator('article[aria-current=true]')).toContainText('North ✨')
  await button('Edit map').click()
  await button('Classic').click()
  await button('Select Night stop').click()
  await expect(page.locator('.lab-note strong')).toHaveText('Orion')
  await button('Save & import').click()
  await field(page, 'Open design or data file').setInputFiles({
    name: 'round-trip.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  })
  await expect(page.locator('.is-cards')).toBeVisible()
  expect((await download(page)).studio).toEqual(doc.studio)
  expect(errors).toEqual([])
})
test('draw a hole, undo, redo and edit on mobile', async ({ page }) => {
  await tool(page, 'Classic').click()
  await tool(page, 'Area tool').click()
  await tool(page, 'Polygon with hole').click()
  for (const [x, y] of [
    [85, 120],
    [305, 120],
    [305, 340],
    [85, 340],
  ])
    await click(page, x, y)
  await page.locator('.lab-sidebar').getByText('Start hole').click()
  for (const [x, y] of [
    [150, 168],
    [225, 166],
    [180, 280],
  ])
    await click(page, x, y)
  await page.locator('.lab-sidebar').getByText('Finish area').click()
  await expect(page.locator('[data-area=polygon-hole]')).toHaveCount(1)
  await tool(page, 'Undo').click()
  await expect(page.locator('[data-area]')).toHaveCount(0)
  await tool(page, 'Redo').click()
  expect((await download(page)).studio.areas[0].holes[0]).toHaveLength(3)
  await page.setViewportSize({ width: 390, height: 844 })
  await tool(page, 'Story layouts').click()
  await tool(page, 'Story').click()
  await expect(page.locator('.is-story')).toBeVisible()
  await tool(page, 'Next article').click()
  await expect(page.locator('article[aria-current=true]')).toContainText('Market to lookout')
  await tool(page, 'Cards').click()
  await expect(page.locator('.is-cards')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})

test('palette groups, photo upload, style storage, and large local snapshots', async ({ page }) => {
  const btn = (name: string) => tool(page, name)
  await btn('Theme & colors').click()
  for (const [category, count] of Object.entries({
    Classic: 6,
    Minimal: 11,
    Editorial: 14,
    Poster: 10,
    Original: 24,
  })) {
    await btn(category).click()
    await expect(page.locator('.lab-themes button')).toHaveCount(count)
  }
  await btn('Cartographer').click()
  await btn('Cool').click()
  await expect(page.locator('.lab-scheme')).toHaveCount(6)
  await page.locator('.lab-scheme').first().click()
  await btn('Marker tool').click()
  await btn('Photo').click()
  await btn('Card photo').click()
  const png = await page.locator('.lab-map').screenshot()
  await page
    .locator('.lab-sidebar input[type=file]')
    .setInputFiles({ name: 'map.png', mimeType: 'image/png', buffer: png })
  await expect(btn('Remove image')).toBeVisible()
  await btn('At center').click()
  await page.locator('.lab-sidebar summary').getByText('Reusable styles').click()
  await field(page, 'Style name').fill('Snapshot')
  await btn('Save current style').click()
  const d = await download(page)
  expect(d.studio.assets).toHaveLength(1)
  expect(d.studio.styles[0].name).toBe('Snapshot')
  expect(d.studio.markers[4].type).toBe('card_image_fill')
  expect(d.theme.roadColor).toBe('#09558c')
  // Use deterministic, poorly compressible text to cross the link budget.
  let seed = 92742
  d.studio.articles[0].body = Array.from({ length: 145000 }, () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return String.fromCharCode(65 + ((seed >>> 16) % 26))
  }).join('')
  d.meta.template = 'classic'
  await btn('Save & import').click()
  await field(page, 'Open design or data file').setInputFiles({
    name: 'large.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(d)),
  })
  await expect(page).toHaveURL(/\?draft=/)
  await page.reload()
  await expect(page.locator('[data-marker=card_image_fill]')).toHaveCount(1)
  const restored = await download(page)
  expect(restored.studio.articles[0].body === d.studio.articles[0].body).toBe(true)
  expect(restored.studio.assets[0].url === d.studio.assets[0].url).toBe(true)
  await btn('Share & export').click()
  await expect(page.getByText('This design exceeds the link size limit.', { exact: false })).toBeVisible()
})
test('import CSV, export image, and discard invalid input without losing work', async ({ page }) => {
  await tool(page, 'Save & import').click()
  const file = field(page, 'Open design or data file')
  await file.setInputFiles({
    name: 'points.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('name,lon,lat,note\nA,-122.78,53.92,Start here\nB,-122.74,53.90,Then here'),
  })
  await tool(page, 'Add elements').click()
  await expect(page.locator('[data-marker]')).toHaveCount(6)
  await tool(page, 'Save & import').click()
  await file.setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"studio":{"markers":false}}'),
  })
  await expect(page.getByRole('status').filter({ hasText: 'unchanged' })).toBeVisible()
  await expect(page.locator('[data-marker]')).toHaveCount(6)
  await tool(page, 'Story layouts').click()
  await tool(page, 'Classic').click()
  await tool(page, 'Share & export').click()
  await tool(page, 'Create QR code').click()
  await expect(page.getByAltText('Download QR code')).toBeVisible()
  const [png] = await Promise.all([page.waitForEvent('download'), page.getByText(/^Export PNG/).click()])
  expect(png.suggestedFilename()).toBe('map.png')
  expect((await readFile(await png.path())).readUInt32BE(16)).toBe(1600)
})

test('manual save and Recent designs preserve the saved version with auto-save off', async ({ page }) => {
  await tool(page, 'Save & import').click()
  await tool(page, 'Auto-save in browser').click()
  await expect(tool(page, 'Auto-save in browser')).toHaveAttribute('aria-pressed', 'false')
  await tool(page, 'Story layouts').click()
  await field(page, 'Map title').fill('My saved walk')
  await expect(page.locator('.lab-save')).toHaveText('Unsaved')
  await tool(page, 'Save in browser').click()
  await expect(page.locator('.lab-save')).toHaveText('Saved')
  const url = page.url()
  expect(url).toContain('#studio=')
  await field(page, 'Map title').fill('Unsaved second version')
  await expect(page.locator('.lab-save')).toHaveText('Unsaved')
  await tool(page, 'Save & import').click()
  await tool(page, 'Recent designs').click()
  await page.getByRole('button', { name: /^My saved walk ·/ }).click()
  await tool(page, 'Story layouts').click()
  await expect(field(page, 'Map title')).toHaveValue('My saved walk')
  expect(page.url()).toEqual(url)
  await tool(page, 'Undo').click()
  await expect(field(page, 'Map title')).toHaveValue('Unsaved second version')
})

test('failed local writes show a warning and allow retrying the same design', async ({ page }) => {
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'designs') {
        IDBObjectStore.prototype.put = put
        throw new DOMException('Storage full', 'QuotaExceededError')
      }
      return put.apply(this, args)
    }
  })
  await field(page, 'Map title').fill('Still here')
  await expect(page.locator('.lab-save')).toHaveText('Save failed')
  await expect(page.locator('.lab-message')).toContainText('Download the JSON')
  await expect(field(page, 'Map title')).toHaveValue('Still here')
  await tool(page, 'Save in browser').click()
  await expect(page.locator('.lab-save')).toHaveText('Saved')
  await page.reload()
  await expect(field(page, 'Map title')).toHaveValue('Still here')
})
