import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('Explorer draws, annotates, saves and reopens a local field file', async ({ page }) => {
  test.setTimeout(90000)
  // No remote tile or dataset is required to edit an offline feature.
  await page.route(/^https:\/\//, (route) => route.abort())
  await page.goto('/explorer', { waitUntil: 'domcontentloaded' })
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await button('Field notes').click()
  const map = page.locator('.maplibregl-canvas').first()
  await expect(map).toBeVisible()
  await button('Polygon').click()
  await expect(map).toHaveCSS('cursor', 'crosshair')
  for (const [x, y] of [
    [200, 200],
    [310, 245],
    [230, 340],
  ])
    await map.click({ position: { x, y } })
  await expect(button('Save note')).toBeEnabled()
  await expect(page.getByText(/3 vertices · .* · Path /)).toBeVisible()
  await button('Finish shape').click()
  await expect(page.getByText(/3 vertices · .* · Perimeter /)).toBeVisible()
  await button('Undo vertex').click()
  await expect(button('Save note')).toBeDisabled()
  await expect(page.getByText(/2 vertices · Path /)).toBeVisible()
  await map.click({ position: { x: 245, y: 330 } })
  await page.getByLabel('Title', { exact: true }).fill('Test area')
  await page.getByLabel('Note', { exact: true }).fill('Test observation')
  const image = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 300
    c.height = 180
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#178381'
    ctx.fillRect(0, 0, 300, 180)
    return c.toDataURL()
  })
  await page
    .locator('input[aria-label="Attach photo"]')
    .setInputFiles({ name: 'sample.png', mimeType: 'image/png', buffer: Buffer.from(image.split(',')[1], 'base64') })
  const canvas = page.locator('svg[aria-label="Draw on photo"]')
  await expect(canvas).toBeVisible()
  await canvas.scrollIntoViewIfNeeded()
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 70, box.y + 45, { steps: 8 })
  await page.mouse.up()
  await expect(canvas.locator('g')).toHaveCount(1)
  await page.getByLabel('Photo caption', { exact: true }).fill('Looking north')
  await button('Save note').click()
  const download = page.waitForEvent('download')
  await button('Download').click()
  const path = await (await download).path()
  const file = JSON.parse(await readFile(path, 'utf8'))
  expect(file.features).toHaveLength(1)
  expect(file.features[0].properties.image).toBe(image)
  const ring = file.features[0].geometry.coordinates[0]
  expect(ring).toHaveLength(4)
  expect(ring[0]).toEqual(ring[3])
  await page.reload({ waitUntil: 'domcontentloaded' })
  await button('Field notes').click()
  const input = page.locator('input[aria-label="Open field notes"]')
  await input.setInputFiles(path)
  await button('Open photo for Test area').click()
  await expect(canvas.locator('g')).toHaveCount(1)
  await expect(page.getByLabel('Photo caption', { exact: true })).toHaveValue('Looking north')
  await button('Undo stroke').click()
  await expect(canvas.locator('g')).toHaveCount(0)
  await button('Save note').click()
  await input.setInputFiles(path)
  await expect(page.getByText(/replace 1 matching/)).toBeVisible()
  await button('Merge file').click()
  await expect(page.getByText('On this map · 1')).toBeVisible()
  await button('Open photo for Test area').click()
  await expect(canvas.locator('g')).toHaveCount(1)
})

test('field forms, annotated albums, GIS downloads and shared map copies', async ({ page, context }) => {
  test.setTimeout(95000)
  page.setDefaultTimeout(13000)
  await context.route(/^https:\/\//, (route) => route.abort())
  await page.goto('/explorer', { waitUntil: 'domcontentloaded' })
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  async function download(name: string) {
    const waiting = page.waitForEvent('download')
    await button(name).click()
    return readFile(await (await waiting).path(), 'binary')
  }
  async function choose(name: string, value: string) {
    await page.getByLabel(name, { exact: true }).first().click()
    await page.getByRole('option', { name: value, exact: true }).click()
  }
  await button('Field notes').click()
  await button('Manage forms').click()
  await button('New form').click()
  await page.getByLabel('Form title', { exact: true }).fill('Creek check')
  await page.getByLabel('Form ID', { exact: true }).fill('creek')
  await button('Edit as text').click()
  await page
    .getByLabel('Questions', { exact: true })
    .fill('stream | Stream name | text*\nwidth | Width | number | 0,\nblocked | Blocked | yesno')
  await button('Use form').click()
  const template = await download('Save JSON')
  expect(JSON.parse(template).form.id).toBe('creek')
  await button('Form link').click()
  const formLink = await page.getByLabel('Share URL').inputValue()
  const peer = await context.newPage()
  await peer.goto('/explorer#' + formLink.split('#')[1], { waitUntil: 'domcontentloaded' })
  await peer.getByRole('button', { name: 'Add form', exact: true }).click({ timeout: 10000 })
  await expect(peer.getByText(/Creek check is available/)).toBeVisible()
  await peer.close()
  await button('Point').click()
  const map = page.locator('.maplibregl-canvas').first()
  await expect(map).toHaveCSS('cursor', 'crosshair')
  await map.click({ position: { x: 290, y: 270 } })
  await page.getByLabel('Title', { exact: true }).fill('Test feature')
  await choose('Field form', 'Creek check · v1')
  await expect(button('Save note')).toBeDisabled()
  await page.getByLabel('Stream name *', { exact: true }).fill('Hidden answer')
  await page.getByLabel('Width', { exact: true }).fill('0')
  await choose('Blocked', 'No')
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR42mNkAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
    'base64',
  )
  const photos = page.locator('svg[aria-label="Draw on photo"]')
  for (let i = 0; i < 2; i++) {
    await page
      .getByLabel('Attach photo', { exact: true })
      .setInputFiles({ name: 'blank.png', mimeType: 'image/png', buffer: image })
    // The picker is disabled until each file and its metadata have been read.
    await expect(photos).toHaveCount(i + 1)
  }
  await choose('Ink colour', 'Blue')
  await choose('Markup tool', 'Text')
  await page.getByLabel('Photo text', { exact: true }).fill('Check')
  await photos.first().click()
  await expect(photos.first().locator('text')).toHaveText('Check')
  await button('Save note').click()
  const data = JSON.parse(await download('Download'))
  expect(data.features[0].properties).toMatchObject({
    morePhotos: [{ image: expect.any(String) }],
    submission: { answers: { width: 0, blocked: false, stream: 'Hidden answer' } },
    ink: [{ kind: 'pin', text: 'Check', color: '#2563eb' }],
  })
  const packageBytes = await download('GeoPackage')
  expect(packageBytes).toMatch(/^SQLite format 3/)
  expect(await download('GPX')).toContain('<wpt ')
  await choose('Include in map link', 'Test feature')
  await button('Create link').click()
  const link = await page.getByLabel('Share URL').inputValue()
  const copy = await context.newPage()
  await copy.goto('/explorer#' + link.split('#')[1], { waitUntil: 'domcontentloaded' })
  await copy.getByRole('button', { name: 'Open map', exact: true }).click({ timeout: 10000 })
  await expect(copy.getByText('Test feature', { exact: true })).toBeVisible()
  await expect(copy.getByText('Hidden answer')).toHaveCount(0)
  await expect(copy.getByLabel('Open photo for Test feature')).toHaveCount(0)
  await page.locator('input[aria-label="Open field notes"]').setInputFiles({
    name: 'import.gpkg',
    mimeType: 'application/geopackage+sqlite3',
    buffer: Buffer.from(packageBytes, 'binary'),
  })
  await expect(page.getByText(/replace 0 matching/)).toBeVisible()
  await button('Merge file').click()
  const merged = JSON.parse(await download('Download'))
  expect(merged.features).toHaveLength(2)
  expect(merged.features[0].properties.submission).toEqual(data.features[0].properties.submission)
  expect(merged.features[0].id).not.toEqual(merged.features[1].id)
  expect(merged.features[0].properties.image).toBeUndefined()
  await button('Open photo for Test feature').click()
  await button('Align 3D outlines').click()
  const scene = {
    format: 'pgmaps-forest-scene',
    version: 1,
    origin: { lng: 0, lat: 0 },
    camera: { position: [0, 0, 5], bearingDegrees: 0, pitchDegrees: 0, verticalFovDegrees: 50 },
    terrain: { west: -20, south: 0, columns: 2, rows: 2, spacing: 40, heights: [0, 0, 0, 0] },
    openings: [
      {
        rings: [
          [
            [-3, 19],
            [3, 19],
            [0, 30],
          ],
        ],
      },
    ],
  }
  await page
    .getByLabel('Open 3D scene or photo layers', { exact: true })
    .setInputFiles({ name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(scene)) })
  await expect(page.getByAltText('Alignment reference')).toBeVisible()
  await expect(page.getByLabel('Terrain and polygon preview')).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Terrain' })).toHaveValue('25')
})

test('responsive trial answers, custom size, team history and 3D preview', async ({ page }) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 1380, height: 930 })
  await page.route(/^https:\/\//, (route) => route.abort())
  await page.goto('/explorer', { waitUntil: 'domcontentloaded' })
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  const choose = async (name: string, option: string) => {
    await page.getByLabel(name, { exact: true }).first().click()
    await page.getByRole('option', { name: option, exact: true }).click()
  }
  await button('Field notes').click()
  await button('Manage forms').click()
  await button('New form').click()
  await page.getByLabel('Form title', { exact: true }).fill('Creek health')
  await page.getByLabel('Form ID', { exact: true }).fill('creek')
  await button('3. Width (m)').click()
  await choose('Show when', 'Condition = Poor')
  const preview = page.getByTestId('form-preview')
  await expect(preview.getByText('Width (m)', { exact: true })).toHaveCount(0)
  await choose('Condition *', 'Poor')
  await expect(preview.getByText('Width (m)', { exact: true })).toBeVisible()
  await choose('Preview size', 'Custom')
  await page.getByLabel('Width', { exact: true }).fill('514')
  await expect(preview).toHaveCSS('width', '514px')
  await button('Rotate preview').click()
  await expect(preview).toHaveCSS('height', '514px')
  await choose('Preview size', 'Responsive')
  await expect(preview.getByText('Width (m)', { exact: true })).toBeVisible()
  await button('Use form').click()
  await button('Point').click()
  await page
    .locator('.maplibregl-canvas')
    .first()
    .click({ position: { x: 350, y: 270 } })
  await button('Save note').click()
  const file = page.waitForEvent('download')
  await button('Download v1').click()
  const path = await (await file).path()
  await button('Detach history').click()
  await page.locator('input[aria-label="Open team history"]').setInputFiles(path)
  await button('Keep both').click()
  await expect(page.getByText('On this map · 2')).toBeVisible()
  await button('3D terrain & photo layers').click()
  await expect(page.getByLabel('Terrain and polygon preview')).toBeVisible()
  await page.getByRole('slider', { name: 'Bearing' }).press('ArrowRight')
  await expect(page.getByRole('slider', { name: 'Bearing' })).toHaveValue('0.1')
})
