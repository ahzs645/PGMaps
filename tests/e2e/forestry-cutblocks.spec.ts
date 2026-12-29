import { test, expect, type Page } from '@playwright/test'
import { decode, encode } from 'fast-png'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { openStep, openTab, steps } from './step-tools'
import { choose, expectSelected } from './styled-select'
const samples = JSON.parse(readFileSync('src/pages/dev-cutblock/examples.json', 'utf8')) as Record<
  string,
  GeoJSON.FeatureCollection
>

test.use({ serviceWorkers: 'block' })
// The Forestry page would otherwise read the block's public records from the live services.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('pgmaps-forestry-lookups', 'off')))
test.setTimeout(120000)
const pagePath = '/dev/forestry/cutblock-editor'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
/** A button in the open step's settings; the ribbon repeats some of them. */
const act = (page: Page, name: string) => steps(page, 'cutblocks').getByRole('button', { name, exact: true })
const quick = (page: Page, name: string) => button(page, 'Quick access: ' + name)
const tab = (page: Page, name: string) => openStep(page, 'cutblocks', name)
const canvas = (page: Page) => page.locator('.maplibregl-canvas')
async function open(page: Page, path = pagePath) {
  page.setDefaultTimeout(22000)
  await page.route('https://basemaps.cartocdn.com/**', (r) =>
    r.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto(path, { timeout: 60000 })
  if (path !== '/dev/forestry/tools') await expect(canvas(page)).toBeVisible()
}
async function download(page: Page, name: string) {
  const pending = page.waitForEvent('download')
  await act(page, name).or(button(page, name)).first().click()
  const chunks: Buffer[] = []
  for await (const chunk of await (await pending).createReadStream()) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}
async function example(page: Page, id: string) {
  await tab(page, 'File')
  await choose(page.getByLabel('Historical BC example'), id)
  await act(page, 'Open BC example').click()
  // A phone uncovers the map with the block on it.
  if ((page.viewportSize()?.width ?? 1280) < 768) await expect(page.getByRole('dialog')).toHaveCount(0)
}
/** The exact figures sit behind the (i) beside the block's hectares. */
async function aboutBlock(page: Page, text: string) {
  await button(page, 'About this block').click()
  await expect(page.getByText(text).filter({ visible: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText(text).filter({ visible: true })).toHaveCount(0)
}
async function unitsPainted(page: Page) {
  await expect
    .poll(async () => {
      const png = decode(await canvas(page).screenshot())
      let green = 0,
        orange = 0
      for (let i = 0; i < png.data.length; i += png.channels) {
        const r = png.data[i],
          g = png.data[i + 1],
          b = png.data[i + 2]
        if (g > r + 32 && g > b + 16) green++
        if (r > b + 45 && g > b + 20 && r > g + 10) orange++
      }
      return Math.min(green, orange)
    })
    .toBeGreaterThan(200)
}

test('real FTEN block → road buffer → preview, apply, undo, reload and separate outputs', async ({ page }) => {
  await open(page, '/dev/forestry/tools')
  await page
    .getByRole('link', { name: /Standards unit builder/i })
    .first()
    .click()
  await example(page, '1006009')
  await aboutBlock(page, '15.040 ha')
  await act(page, 'Preview units').click()
  await expect(page.getByText('4.041 ha')).toBeVisible()
  await expect(page.getByText('10.999 ha')).toBeVisible()
  await unitsPainted(page)
  await act(page, 'Apply changes').click()
  await quick(page, 'Undo').click()
  await expect(page.getByText('4.041 ha')).toHaveCount(0)
  await quick(page, 'Redo').click()
  await page.reload()
  await expect(page.getByText('4.041 ha').filter({ visible: true })).toBeVisible()
  await tab(page, 'Review')
  const blocks = JSON.parse((await download(page, 'Blocks GeoJSON')).toString())
  const units = JSON.parse((await download(page, 'Units GeoJSON')).toString())
  expect(blocks.features).toHaveLength(1)
  expect(blocks.features[0].properties.BLOCK_ID).toBe('Opening 1665275')
  expect(units.features).toHaveLength(2)
  expect(units.features[0].properties).toMatchObject({
    BLOCK_ID: 'Opening 1665275',
    SU_CODE: 'NPPERMACC',
    BUFFER_M: 25,
  })
  expect((await download(page, 'Review CSV')).toString()).toContain('Opening 1665275')
})
test('the ground shows under a block, stays on, and the block goes to a GPS', async ({ page }) => {
  await open(page)
  await example(page, '1006009')
  await page.getByRole('button', { name: 'Basemap' }).press('Enter')
  // By their words, one after another: the first used to close the panel.
  for (const name of ['Hillshade', 'Contours', 'Slope']) await page.getByText(name, { exact: true }).click()
  await page.keyboard.press('Escape')
  await page.reload()
  await page.getByRole('button', { name: 'Basemap' }).press('Enter')
  for (const name of ['Hillshade', 'Contours', 'Slope'])
    await expect(page.getByRole('checkbox', { name })).toBeChecked()
  await page.keyboard.press('Escape')
  await tab(page, 'Review')
  const gpx = (await download(page, 'GPS file (GPX)')).toString()
  expect(gpx).toContain('<name>Opening 1665275</name><desc>15.0 ha gross</desc>')
})
test('contours keep to what the ground holds, and LiDAR files for the view can be added', async ({ page }) => {
  // Flat general ground, and an NRCan that does not answer.
  await page.route('https://datacube.services.geo.ca/**', (r) => r.fulfill({ status: 503, body: '' }))
  const url = 'https://nrs.objectstore.gov.bc.ca/gdwuts/093/a.tif'
  await page.route('**/arcgis/rest/services/**/query', (r) =>
    r.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [-122.8, 53.8],
                  [-122.7, 53.8],
                  [-122.7, 53.9],
                  [-122.8, 53.8],
                ],
              ],
            },
            properties: { OBJECTID: 1, maptile: '093g_test', filename: 'a.tif', year: 2024, s3Url: url },
          },
        ],
      },
    }),
  )
  await open(page)
  await button(page, 'Basemap').click()
  await page.getByRole('checkbox', { name: 'Contours' }).check()
  const spacing = page.getByRole('group', { name: 'Metres between lines' })
  await expect(spacing).toContainText('10 m')
  await expect(spacing).not.toContainText('5')
  await expect(page.locator('[data-ground-text]')).toHaveText('General, about 20 m. LiDAR did not answer.')

  await button(page, 'Elevation settings').click()
  const dialog = page.getByRole('dialog', { name: 'Elevation' })
  await expect(dialog.getByRole('link', { name: 'Download a.tif' }).first()).toHaveAttribute('href', url)
  await dialog
    .getByLabel('LiDAR ground files')
    .setInputFiles({ name: 'notes.tif', mimeType: 'image/tiff', buffer: Buffer.from('not a tiff') })
  await expect(dialog.getByText('This is not a GeoTIFF.')).toBeVisible()
  await button(page, 'Remove notes.tif').click()
  await expect(dialog.getByText('notes.tif')).toHaveCount(0)
})

/** A Terrarium elevation tile rising 1 m a cell eastward from 700 m. */
const SLOPE_TILE = Buffer.from(
  encode({
    width: 256,
    height: 256,
    channels: 3,
    data: Uint8Array.from({ length: 256 * 256 * 3 }, (_, i) => {
      const metres = 32768 + 700 + (Math.floor(i / 3) % 256)
      return [metres >> 8, metres & 255, 0][i % 3]
    }),
  }),
)
test('the contours and the ground in view download for ArcGIS Pro', async ({ page }) => {
  // No LiDAR anywhere, so the export is general ground: a slope of 1 m for every cell across a tile.
  await page.route('https://datacube.services.geo.ca/**', (r) => r.fulfill({ status: 503, body: '' }))
  await page.route('**/elevation-tiles-prod/terrarium/**', (r) =>
    r.fulfill({ contentType: 'image/png', body: SLOPE_TILE }),
  )
  await open(page)
  await button(page, 'Basemap').click()
  await page.getByRole('checkbox', { name: 'Contours' }).check()
  await button(page, 'Export contours').click()
  const dialog = page.getByRole('dialog', { name: 'Export contours' })
  // With no LiDAR in the view there is no ground to choose.
  await expect(dialog.getByRole('group', { name: 'Drawn from' })).toHaveCount(0)
  const take = async (name: string) => {
    const waiting = page.waitForEvent('download')
    await dialog.getByRole('button', { name, exact: true }).click()
    const file = await waiting
    return { name: file.suggestedFilename(), bytes: await readFile((await file.path())!) }
  }
  const pack = await take('Contours')
  expect(pack.name).toMatch(/^contours_\d+m_.*\.gpkg$/)
  expect(pack.bytes.subarray(0, 15).toString()).toBe('SQLite format 3')
  await dialog.getByRole('button', { name: 'Shapefile' }).click()
  const shapes = await take('Contours')
  expect(shapes.name).toMatch(/\.zip$/)
  expect(shapes.bytes.includes('contours.shp')).toBe(true)
  const raster = await take('Elevation raster')
  expect(raster.name).toMatch(/^elevation_.*\.tif$/)
  expect(raster.bytes.subarray(0, 2).toString()).toBe('II')
})

test('a reviewed FTEN opening becomes one scheduled block and keeps its year on repeat', async ({ page }) => {
  test.setTimeout(180000)
  await open(page)
  await example(page, '1006009')
  await aboutBlock(page, '15.040 ha')
  await tab(page, 'Review')
  await act(page, 'Schedule selected block').click()
  const candidate = page.getByRole('region', { name: 'Candidate block' })
  await expect(candidate).toContainText('Opening 1665275', { timeout: 45000 })
  const input = candidate.getByLabel('Proposed harvest year')
  const year = String(Number(await input.inputValue()) + 3)
  await input.fill(year)
  await input.blur()
  await button(page, 'Add to plan').click()
  await button(page, 'Block checks').click()
  const plan = page.getByRole('region', { name: 'Block plan', exact: true })
  await expect(plan).toContainText('Harvest in ' + year)
  await expect(plan).toContainText('Cutblock editor · Opening 1665275')
  await open(page)
  await tab(page, 'Review')
  await act(page, 'Schedule selected block').click()
  await expect(candidate).toContainText('Already in this plan', { timeout: 45000 })
  await button(page, 'Select existing block').click()
  await button(page, 'Block checks').click()
  await expect(plan).toContainText('1 block ·')
  await expect(plan).toContainText('Harvest in ' + year)
})

test('multipart section selection, explode, reassign, merge, clear, restore and remove shape record', async ({
  page,
}) => {
  await open(page)
  await example(page, '1464556')
  await tab(page, 'Units')
  await page.getByLabel('Buffer each side').fill('10')
  await act(page, 'Preview units').click()
  await expect(page.getByText('1.881 ha')).toBeVisible()
  await act(page, 'Cancel').click()
  await tab(page, 'Blocks')
  await act(page, 'Explode multipart').click()
  await page.getByLabel('Second block ID').fill('B')
  await act(page, 'Review pieces').click()
  await act(page, 'Apply changes').click()
  await choose(page.getByLabel('Merge into'), { label: 'B' })
  await act(page, 'Merge blocks').click()
  await act(page, 'Apply changes').click()
  await aboutBlock(page, '37.693 ha')
  await act(page, 'Clear shape').click()
  await act(page, 'Apply changes').click()
  await aboutBlock(page, 'Recorded area 0.000 ha')
  await quick(page, 'Undo').click()
  await act(page, 'Remove shape record').click()
  await act(page, 'Apply changes').click()
  await aboutBlock(page, 'Recorded area 37.693 ha')
})
test('real invalid ring is located and a draft remains available but export is blocked', async ({ page }) => {
  await open(page)
  await example(page, '1065292')
  await page.getByText(/Self-intersection.*Zoom/i).click()
  await tab(page, 'Review')
  await expect(act(page, 'Blocks GeoJSON')).toBeDisabled()
  await expect(act(page, 'Schedule selected block')).toBeDisabled()
  await tab(page, 'File')
  const saved = await download(page, 'Save project')
  await act(page, 'New project').click()
  await page
    .locator('#cutblock-project')
    .setInputFiles({ name: 'saved.json', mimeType: 'application/json', buffer: saved })
  await expect(page.getByText(/Self-intersection.*Zoom/i)).toBeVisible()
})
test('draw on the map, move a vertex and split along a temporary line', async ({ page }) => {
  await open(page)
  await tab(page, 'Blocks')
  await page.getByLabel('New block ID').fill('A')
  await act(page, 'Draw block').click()
  const map = canvas(page)
  const area = (await map.boundingBox())!
  const pt = async (x: number, y: number) => map.click({ position: { x: area.width * x, y: area.height * y } })
  await expect(page.locator('canvas.maplibregl-canvas')).toHaveCSS('cursor', 'crosshair')
  await pt(0.28, 0.28)
  await pt(0.72, 0.28)
  await pt(0.72, 0.72)
  await pt(0.28, 0.72)
  await act(page, 'Finish (4)').click()
  await act(page, 'Apply changes').click()
  await act(page, 'Reshape').click()
  await act(page, 'Move vertex').click()
  await pt(0.32, 0.32)
  await act(page, 'Apply changes').click()
  await act(page, 'Draw temporary line').click()
  await pt(0.06, 0.54)
  await pt(0.94, 0.54)
  await act(page, 'Finish (2)').click()
  await act(page, 'Split block').click()
  await page.getByLabel('Second block ID').fill('B')
  await act(page, 'Review pieces').click()
  await act(page, 'Apply changes').click()
  await act(page, 'Clear temporary lines').click()
  await tab(page, 'File')
  await expect(page.getByText('2 blocks · 0 lines')).toBeVisible()
  await tab(page, 'Review')
  expect(JSON.parse((await download(page, 'Blocks GeoJSON')).toString()).features).toHaveLength(2)
})
test('explicit comparison sources find a duplicate boundary and gate exports', async ({ page }) => {
  await open(page)
  await example(page, '1006009')
  await tab(page, 'File')
  await choose(steps(page, 'cutblocks').getByRole('combobox', { name: 'Import into' }), 'references')
  await page.locator('#cutblock-file').setInputFiles({
    name: 'existing.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(JSON.stringify(samples['1006009'])),
  })
  await expect(page.getByText(/1 feature imported/)).toBeVisible()
  await tab(page, 'Review')
  await page.getByRole('checkbox', { name: 'Opening 1665275' }).check()
  await expect(page.getByText(/overlap.*15.0403 ha/)).toBeVisible()
  await expect(act(page, 'Blocks GeoJSON')).toBeDisabled()
})
test('mobile builder remains reachable at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 790 })
  await open(page, '/dev/forestry/standards-unit-builder')
  await example(page, '1006009')
  await tab(page, 'Units')
  await act(page, 'Preview units').click()
  await act(page, 'Apply changes').click()
  await tab(page, 'Review')
  await expect(act(page, 'Units GeoJSON')).toBeEnabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

for (const title of ['AVAST volume', 'THLB impact', 'Road design', 'Visual quality']) {
  test('hand off one real block to ' + title, async ({ page }) => {
    await open(page)
    await example(page, '1006009')
    await tab(page, 'Review')
    await page.route('https://delivery.maps.gov.bc.ca/**', (r) =>
      r.fulfill({ json: { type: 'FeatureCollection', features: [] } }),
    )
    await act(page, title).click()
    if (title === 'AVAST volume') {
      await expectSelected(page.locator('[data-avast-input="candidates"]').getByLabel('Block ID'), 'BLOCK_ID', {
        timeout: 45000,
      })
    } else if (title === 'THLB impact') {
      await expectSelected(page.locator('[data-thlb-entry="areas"] [data-select-trigger]').nth(1), 'BLOCK_ID', {
        timeout: 45000,
      })
    } else if (title === 'Visual quality') {
      await expect(
        page.getByText('Imported 1 polygon from cutblocks.geojson.').filter({ visible: true }).first(),
      ).toBeVisible()
      await openTab(page, 'Identify')
      await expect(page.getByRole('button', { name: 'Zoom to Opening 1665275' })).toBeVisible()
    } else {
      await expect(page.getByRole('combobox', { name: 'Cutblock history selection' })).toHaveText('Opening 1665275', {
        timeout: 45000,
      })
      await expect(page.getByTestId('road-cutblock-history-evidence')).toContainText(
        'Proposed cutblock · no harvest history',
      )
      // Check the actual map, since the incoming harvest polygon can be far from the existing terrain.
      await expect
        .poll(() =>
          page.evaluate(() => {
            const node = document.querySelector('[data-testid="road-plan-view"] .maplibregl-map')
            if (!node) return false
            const key = Object.keys(node).find((name) => name.startsWith('__reactFiber$'))
            if (!key) return false
            type Map = import('maplibre-gl').Map
            type Hook = { memoizedState?: { current?: Map } | Map; next?: Hook }
            type Fiber = { memoizedState?: Hook; return?: Fiber }
            let fiber = (node as unknown as Record<string, Fiber>)[key]
            for (let depth = 0; fiber && depth < 200; depth++, fiber = fiber.return!) {
              for (let hook = fiber.memoizedState, count = 0; hook && count < 40; hook = hook.next, count++) {
                const value = hook.memoizedState
                const map =
                  value && typeof value === 'object' && 'current' in value ? value.current : (value as Map | undefined)
                if (typeof map?.getLayer === 'function' && map.getLayer('road-context-fill')) {
                  return map
                    .queryRenderedFeatures({ layers: ['road-context-fill'] })
                    .some((f) => f.properties?.name === 'Opening 1665275')
                }
              }
            }
            return false
          }),
        )
        .toBe(true)
      await button(page, 'Quick access: Save project file').click()
      const project = JSON.parse((await download(page, 'Save project JSON')).toString())
      expect(project.context).toContainEqual(
        expect.objectContaining({
          kind: 'harvest',
          name: 'Opening 1665275',
          harvestEvidence: expect.objectContaining({ status: 'proposed' }),
        }),
      )
    }
  })
}

async function importLayer(page: Page, role: string, features: unknown[]) {
  await tab(page, 'File')
  await choose(steps(page, 'cutblocks').getByRole('combobox', { name: 'Import into' }), role)
  await page.locator('#cutblock-file').setInputFiles({
    name: role + '.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(JSON.stringify({ type: 'FeatureCollection', features })),
  })
  await expect(page.getByText(/features? imported/)).toBeVisible()
}
function box(name: string, left: number, bottom: number, right: number, top: number) {
  return {
    type: 'Feature',
    properties: { name },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [left, bottom],
          [right, bottom],
          [right, top],
          [left, top],
          [left, bottom],
        ],
      ],
    },
  }
}
test('pick a reference on the map, flatten its inset, select pieces and check polygon operations', async ({ page }) => {
  await open(page)
  await importLayer(page, 'references', [box('Outer', -122.76, 53.87, -122.74, 53.89)])
  await tab(page, 'Blocks')
  await page.getByLabel('New block ID').fill('A')
  await act(page, 'Pick and copy').click()
  await canvas(page).click()
  await act(page, 'Apply changes').click()
  await expectSelected(steps(page, 'cutblocks').getByRole('combobox', { name: /^Active block/ }), 'A')
  await importLayer(page, 'references', [box('Inset', -122.755, 53.875, -122.745, 53.885)])
  await tab(page, 'Blocks')
  await act(page, 'Flatten').click()
  const first = page.getByRole('checkbox', { name: /Piece 1/ })
  const second = page.getByRole('checkbox', { name: /Piece 2/ })
  await expect(first).toBeChecked()
  await expect(second).not.toBeChecked()
  await canvas(page).click()
  await expect.poll(async () => Number(await first.isChecked()) + Number(await second.isChecked())).not.toBe(1)
  await first.check()
  await second.check()
  await act(page, 'Review pieces').click()
  await act(page, 'Apply changes').click()
  for (const op of ['Subtract', 'Clip', 'Union']) {
    await act(page, op).click()
    await act(page, 'Cancel').click()
  }
  await act(page, 'Subtract').click()
  await act(page, 'Apply changes').click()
  await tab(page, 'Review')
  const blocks = JSON.parse((await download(page, 'Blocks GeoJSON')).toString())
  expect(blocks.features[0].geometry.coordinates).toHaveLength(2)
})
test('import Road Design alternatives, choose one centreline, clip an exclusion, restore the recipe', async ({
  page,
}) => {
  await open(page, '/dev/forestry/standards-unit-builder')
  const [block, road] = samples['1006009'].features
  await importLayer(page, 'blocks', [block])
  await importLayer(
    page,
    'lines',
    ['alignment', 'culvert', 'alignment'].map((kind, i) => ({
      ...road,
      properties: { name: 'Route', kind, alignment_id: 'r' + i },
    })),
  )
  await expect(page.getByText('2 features imported. 1 skipped.')).toBeVisible()
  await tab(page, 'Units')
  await expect(act(page, 'Preview units')).toBeDisabled()
  await page.getByRole('checkbox', { name: 'Route · r2' }).check()
  await page.getByLabel('Buffer each side').fill('10')
  await importLayer(page, 'references', [box('Reserve', -121.3365, 52.6183, -121.3359, 52.6186)])
  await tab(page, 'Units')
  await page.getByRole('checkbox', { name: 'Reserve' }).check()
  await act(page, 'Preview units').click()
  await expect(page.getByText('EX-Reserve')).toBeVisible()
  await act(page, 'Apply changes').click()
  await page.reload()
  await expect(page.getByLabel('Buffer each side')).toHaveValue('10')
  await expect(page.getByRole('checkbox', { name: 'Route · r2' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Route · r0' })).not.toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Reserve' })).toBeChecked()
  await tab(page, 'Review')
  const units = JSON.parse((await download(page, 'Units GeoJSON')).toString())
  expect(units.features).toHaveLength(3)
  expect(units.features[0].properties).toMatchObject({ BUFFER_M: 10, ROAD_IDS: 'Route · r2' })
})
test('review loaded unit gaps, spill and overlap independently and prevent final exports', async ({ page }) => {
  await open(page)
  await importLayer(page, 'blocks', [box('A', -122.76, 53.87, -122.74, 53.89)])
  await importLayer(page, 'units', [
    box('U1', -122.76, 53.87, -122.74, 53.88),
    box('U2', -122.77, 53.878, -122.74, 53.887),
  ])
  await tab(page, 'Review')
  for (const kind of ['spill', 'overlap', 'gap']) {
    const issue = page.getByRole('button', { name: new RegExp(kind + '.*Zoom') })
    await expect(issue).toBeVisible()
    await issue.click()
  }
  await expect(act(page, 'Blocks GeoJSON')).toBeDisabled()
  await expect(act(page, 'Units GeoJSON')).toBeDisabled()
  await expect(act(page, 'AVAST volume')).toBeDisabled()
  const csv = (await download(page, 'Review CSV')).toString()
  for (const kind of ['spill', 'overlap', 'gap']) expect(csv).toContain(kind)
  await quick(page, 'Undo').click()
  await expect(act(page, 'Blocks GeoJSON')).toBeEnabled()
})
