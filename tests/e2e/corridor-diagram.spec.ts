import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { decode, encode } from 'fast-png'
import { PDFDocument } from 'pdf-lib'
import { writeGlb } from '../../src/lib/model3d/glb'
import { choose as chooseOption } from './styled-select'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const open = async (page: Page, route = '/dev/site-diagram/') => {
  await page.goto(route)
  await expect(button(page, 'Export')).toBeEnabled({ timeout: 80000 })
}
async function choose(page: Page, label: string, option: string) {
  await chooseOption(page.getByLabel(label, { exact: true }).first(), { label: option })
}
const section = (page: Page, panel: string) => choose(page, 'Studio section', panel)
async function download(page: Page, label: string) {
  const file = page.waitForEvent('download', { timeout: 80000 })
  await button(page, label).click()
  return readFile(await (await file).path())
}

test.describe('Corridor · Site diagram', () => {
  test.use({
    serviceWorkers: 'block',
    deviceScaleFactor: 0.7,
    contextOptions: { reducedMotion: 'reduce' },
    viewport: { width: 1320, height: 870 },
  })
  test.setTimeout(150000)
  test('the diagram reuses its two city sheets across the daylight, style and camera tools', async ({ page }) => {
    const calls = { city: 0, weather: 0, tiles: 0 }
    page.on('request', (r) => {
      const url = r.url()
      if (/\/city-8km\/(downtown|relief)\.json(?:\?.*)?$/.test(url)) calls.city++
      if (url.includes('api.open-meteo.com')) calls.weather++
      if (url.includes('tiles.openfreemap.org')) calls.tiles++
    })
    await open(page)
    await expect(page).toHaveTitle('Site diagram · PGMaps')
    await expect(page.locator('h1')).toHaveText('City Hall')
    await expect(page.locator('.sd-counts strong').first()).toHaveText(/^[1-9]\d{2,}$/)
    const before = await page.locator('.sd-overlay').screenshot()
    await button(page, 'Go to sunrise').click()
    await expect(page.locator('.sd-now')).not.toContainText('14:00')
    await button(page, 'All 27').click()
    await expect(page.locator('.sd-gallery button')).toHaveCount(27)
    await page.locator('.sd-gallery').getByRole('button', { name: 'Midnight', exact: true }).click()
    await button(page, 'Plan view').click()
    await button(page, 'Zoom in').click()
    await button(page, '3D terrain').click()
    const after = await page.locator('.sd-overlay').screenshot()
    expect(before.equals(after)).toBe(false)
    await expect(page.getByTestId('diagram-view')).toHaveAttribute('data-dark', 'true')
    expect(calls).toEqual({ city: 2, weather: 0, tiles: 0 })
  })

  test('the location control previews a single position before committing it to the study', async ({
    page,
    context,
  }) => {
    await context.setGeolocation({ latitude: 53.91742, longitude: -122.75184 })
    await open(page, '/dev/site-diagram/?blank=1')
    await context.grantPermissions(['geolocation'], { origin: new URL(page.url()).origin })
    // Keep the pin and location control independent of the street tile service.
    await page.route('https://**/*', (route) => route.fulfill({ json: { version: 8, sources: {}, layers: [] } }))
    await button(page, 'Change location').click()
    await button(page, 'Choose on map').click()
    const dialog = page.getByRole('dialog', { name: 'Choose on map' })
    const position = '53.91742°, -122.75184°'
    await expect(dialog).not.toContainText(position)
    await button(page, 'Find my location').click()
    await expect(dialog).toContainText(position)
    await expect(page.locator('h1')).not.toHaveText('Custom site')
    await page.getByLabel('Site name', { exact: true }).fill('Position study')
    await choose(page, 'Surroundings', 'Blank study')
    await button(page, 'Use this site').click()
    await expect(page.locator('h1')).toHaveText('Position study')
    await button(page, 'Undo').click()
    await expect(page.locator('h1')).not.toHaveText('Position study')
  })

  test('editable examples open from a direct link, project files and search, with a single undo step', async ({
    page,
  }) => {
    let cityRequests = 0
    page.on('request', (request) => {
      if (request.url().includes('/city-8km/')) cityRequests++
    })
    await open(page, '/dev/site-diagram/?example=courtyard')
    const title = page.locator('.sd-heading h1')
    await expect(title).toHaveText('Courtyard concept')
    await button(page, 'Project and files').click()
    await button(page, 'Symbol sheet').click()
    await expect(title).toHaveText('Symbol sheet')
    await button(page, 'Undo').click()
    await expect(title).toHaveText('Courtyard concept')
    expect(cityRequests).toBe(0)
    await page.keyboard.press('Control+k')
    await page.getByPlaceholder('Find tools, objects, layers or styles').fill('riverfront')
    await page.getByRole('option', { name: 'Fraser riverfront' }).click()
    await expect(title).toHaveText('Fraser riverfront')
    await expect(button(page, 'Export')).toBeEnabled({ timeout: 60000 })
    expect(cityRequests).toBe(2)
    await button(page, 'Project and files').click()
    const project = JSON.parse((await download(page, 'Download project')).toString())
    expect(project.items).toHaveLength(3)
    expect(project.views).toHaveLength(4)
    expect(project.camera.perspective).toBe(true)
  })

  test('a missing map can be retried, or set aside without losing a study', async ({ page }) => {
    let failures = 0
    await page.route('**/city-8km/downtown.json*', async (route) => {
      failures++
      await route.fulfill({ status: 503, body: 'Map unavailable' })
    })
    await page.goto('/dev/site-diagram/?point=-122.7454,53.9128&minute=365')
    const retry = button(page, 'Retry')
    await expect(retry).toBeVisible({ timeout: 60000 })
    await expect(button(page, 'Export')).toBeDisabled()
    await retry.click()
    await expect.poll(() => failures).toBeGreaterThan(1)
    await button(page, 'Continue without map').click()
    await expect(button(page, 'Export')).toBeEnabled()
    await expect(page.locator('.sd-now')).toContainText('06:05')
    await page.unroute('**/city-8km/downtown.json*')
    await button(page, 'Undo').click()
    await expect(page.locator('.sd-counts strong').first()).toHaveText(/^[1-9]\d{2,}$/, { timeout: 50000 })
    await expect(button(page, 'Export')).toBeEnabled()
    await expect(page.locator('.sd-now')).toContainText('06:05')
  })

  test('an offline study edits a drawing, linked materials and views, then reopens its project', async ({ page }) => {
    const external: string[] = []
    page.on('request', (r) => {
      if (/^https:/.test(r.url()) || /\/city-8km\/(downtown|relief)\.json/.test(r.url())) external.push(r.url())
    })
    await open(page, '/dev/site-diagram/?blank=1')
    await button(page, 'Add objects').click()
    await button(page, 'Box').click()
    await button(page, 'New material').click()
    await page.getByLabel('Material name', { exact: true }).fill('Ochre')
    await page.keyboard.press('Enter')
    await button(page, 'Duplicate').click()
    await button(page, 'Unlink').click()
    await button(page, 'Undo').click()
    await button(page, 'Redo').click()
    await section(page, 'Layers')
    await button(page, 'New layer').click()
    await section(page, 'Views')
    await button(page, 'Save current view').click()
    await section(page, 'Objects')
    await button(page, 'Draw area').click()
    const canvas = page.getByTestId('diagram-view').locator('canvas[tabindex]')
    for (const [x, y] of [
      [360, 280],
      [522, 280],
      [490, 423],
    ])
      await canvas.click({ position: { x, y } })
    await page.locator('.sd-side').getByRole('button', { name: 'Finish', exact: true }).click()
    await button(page, 'Project and files').click()
    await page.getByLabel('Project name', { exact: true }).fill('Test courtyard')
    await button(page, 'Save on this device').click()
    await expect(page.getByText('Saved Test courtyard on this device.')).toBeVisible()
    const bytes = await download(page, 'Download project')
    const project = JSON.parse(bytes.toString())
    expect(project.items).toHaveLength(3)
    expect(project.materials[0].name).toBe('Ochre')
    expect(project.items[0].material).toBe(project.materials[0].id)
    expect(project.items[1].material).toBeUndefined()
    expect(project.items[2].points).toHaveLength(3)
    expect(project.views).toHaveLength(1)
    expect(project.groups).toHaveLength(2)
    await button(page, 'Blank studio').click()
    await button(page, 'Project and files').click()
    await page
      .getByRole('dialog')
      .locator('input[type=file]')
      .setInputFiles({ name: 'courtyard.pgmaps.json', mimeType: 'application/json', buffer: bytes })
    await expect(button(page, 'Express')).toBeVisible()
    await button(page, 'Studio').click()
    await section(page, 'Layers')
    await expect(button(page, 'Box copy')).toBeVisible()
    expect(external).toEqual([])
  })

  test('a drawing can become a labelled airflow symbol, reopen and export its CAD outlines', async ({ page }) => {
    await open(page, '/dev/site-diagram/?blank=1')
    await button(page, 'Add objects').click()
    await button(page, 'Draw line').click()
    const canvas = page.getByTestId('diagram-view').locator('canvas[tabindex]')
    await canvas.click({ position: { x: 355, y: 264 } })
    await canvas.click({ position: { x: 427, y: 398 } })
    await page.locator('.sd-side').getByRole('button', { name: 'Finish', exact: true }).click()
    await button(page, 'Replace selected symbol').click()
    await page.getByLabel('Find a symbol', { exact: true }).fill('wind')
    await expect(button(page, 'Vortex')).toBeVisible()
    await button(page, 'Airflow').click()
    await page.getByLabel('Object name', { exact: true }).fill('Summer breeze')
    await page.keyboard.press('Enter')
    await button(page, 'Show name on diagram').click()
    await button(page, 'Project and files').click()
    const bytes = await download(page, 'Download project')
    const { items } = JSON.parse(bytes.toString())
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: 'stream', name: 'Summer breeze', caption: true })
    expect(items[0].points).toBeUndefined()
    await button(page, 'Blank studio').click()
    await button(page, 'Project and files').click()
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles({
      name: 'wind.pgmaps.json',
      mimeType: 'application/json',
      buffer: bytes,
    })
    await expect(button(page, 'Express')).toBeVisible()
    await button(page, 'Export').click()
    await choose(page, 'Export format', 'DXF')
    const cad = (await download(page, 'Download DXF')).toString()
    expect(cad.match(/\r\n8\r\nSTREAM\r\n100\r\nAcDb3dPolyline\r\n/g)).toHaveLength(3)
  })

  test('quick actions distinguish a right click from an orbit and support keyboard editing', async ({ page }) => {
    await open(page, '/dev/site-diagram/?blank=1')
    const canvas = page.getByTestId('diagram-view').locator('canvas[tabindex]')
    const menu = page.getByRole('dialog', { name: 'Diagram actions' })
    await canvas.click({ button: 'right', position: { x: 390, y: 380 } })
    await menu.getByText('Add pin here').click()
    await expect(page.getByLabel('Object name', { exact: true })).toHaveValue('Location pin')
    await canvas.focus()
    await page.keyboard.press('Shift+F10')
    await menu.getByText('Zoom to selection').click()
    await expect(menu).toBeHidden()
    await page.mouse.move(350, 361)
    await page.mouse.down({ button: 'right' })
    await page.mouse.move(498, 423, { steps: 5 })
    await page.mouse.up({ button: 'right' })
    await expect(menu).toBeHidden()
    await page.keyboard.press('Control+k')
    await page.getByPlaceholder('Find tools, objects, layers or styles').fill('transmission')
    await page.getByText('Add Transmission tower', { exact: true }).click()
    await expect(page.getByLabel('Object name', { exact: true })).toHaveValue('Transmission tower')
    await section(page, 'Layers')
    await button(page, 'Select layer').click()
    await button(page, 'Project and files').click()
    const project = JSON.parse((await download(page, 'Download project')).toString())
    expect(project.items.map((i: { kind: string }) => i.kind)).toEqual(['pin', 'tower'])
    expect(project.items[0].x).not.toBe(0)
    expect(project.camera.zoom).toBeGreaterThan(1)
    await page.keyboard.press('Escape')
    await canvas.focus()
    await page.keyboard.press('Shift+F10')
    await menu.getByText('A3 shadow study').click()
    await expect(page.getByLabel('Presentation layout', { exact: true })).toContainText('Shadow sequence')
    await expect(page.getByLabel('Paper size', { exact: true })).toContainText('A3')
    await expect(button(page, 'Download PDF')).toBeEnabled()
  })

  test('a recovery copy survives a reload and stays separate from the named save', async ({ page }) => {
    await open(page, '/dev/site-diagram/?blank=1')
    await button(page, 'Project and files').click()
    const name = page.getByLabel('Project name', { exact: true })
    await name.fill('First version')
    await button(page, 'Save on this device').click()
    await expect(page.getByText('Saved First version on this device.')).toBeVisible()
    await button(page, 'Autosave a recovery copy').click()
    await name.fill('Recovered name')
    await name.press('Enter')
    await expect(page.getByText('Recovery copy saved for Recovered name.')).toBeVisible()
    await page.reload()
    await button(page, 'Project and files').click()
    await button(page, 'Restore recovery copy').click()
    await expect(button(page, 'Project and files')).toContainText('Recovered name')
    await button(page, 'Project and files').click()
    await button(page, 'Autosave a recovery copy').click()
    await expect(button(page, 'Replace recovery copy')).toBeVisible()
    await button(page, 'Cancel').click()
    await button(page, 'Delete recovery copy').click()
    await button(page, 'Confirm deletion').click()
    await expect(button(page, 'Restore recovery copy')).toHaveCount(0)
    await button(page, 'First version').click()
    await expect(button(page, 'Project and files')).toContainText('First version')
  })

  test('wind is opt-in, rounds the site and checks units before changing the diagram', async ({ page }) => {
    let count = 0
    await page.route('https://api.open-meteo.com/**', async (route) => {
      const q = new URL(route.request().url()).searchParams
      expect(q.get('latitude')).toMatch(/^-?\d+\.\d{2}$/)
      expect(q.get('longitude')).toMatch(/^-?\d+\.\d{2}$/)
      count++
      await route.fulfill({
        json: {
          current_units: {
            time: 'unixtime',
            temperature_2m: '°C',
            wind_speed_10m: count === 1 ? 'mph' : 'km/h',
            wind_direction_10m: '°',
            relative_humidity_2m: '%',
          },
          current: {
            time: Math.floor(Date.now() / 1000),
            temperature_2m: 12,
            wind_speed_10m: 18,
            wind_direction_10m: 270,
            relative_humidity_2m: 45,
          },
        },
      })
    })
    await open(page, '/dev/site-diagram/?blank=1')
    await button(page, 'Studio').click()
    await section(page, 'Climate & wind')
    expect(count).toBe(0)
    await button(page, 'Get a model estimate').click()
    await expect(page.getByText(/No model wind with confirmed units/)).toBeVisible()
    await button(page, 'Get a model estimate').click()
    await button(page, 'Use this estimate').click()
    await expect(page.getByText(/Primary wind travels toward E at 18.0 km\/h/)).toBeVisible()
    await button(page, 'Project and files').click()
    const { wind } = JSON.parse((await download(page, 'Download project')).toString())
    expect(wind).toMatchObject({ temperature: 12, humidity: 45, primary: { speed: 5, bearing: 270 } })
    expect(count).toBe(2)
  })

  test('the presentation preview and the downloaded frames share a camera and a calendar', async ({ page }) => {
    await open(page, '/dev/corridor?view=diagram&centre=0,182&radius=225&day=2026-12-21&minute=540')
    await expect(page.locator('.sd-now')).toContainText('09:00')
    await button(page, 'Export').click()
    await choose(page, 'Resolution', '1280 px')
    await choose(page, 'Presentation layout', 'Shadow sequence')
    await button(page, 'Build preview').click()
    await expect(page.locator('.sd-review img')).toBeVisible({ timeout: 40000 })
    await expect
      .poll(() => page.locator('.sd-review img').evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBe(1280)
    const png = decode(await download(page, 'Download PNG'))
    expect(Math.max(png.width, png.height)).toBe(1280)
    expect(new Set(png.data).size).toBeGreaterThan(80)
    await choose(page, 'Export format', 'PDF')
    await page.getByText('Batch months', { exact: true }).click()
    await button(page, 'Jun, Sep, Dec').click()
    const pdf = await PDFDocument.load(await download(page, 'Download PDF'))
    expect(pdf.getPageCount()).toBe(3)
    expect(pdf.getTitle()).toBe('Prince George')
    await choose(page, 'Export format', 'GLB')
    const model = await download(page, 'Download GLB')
    expect(model.toString('ascii', 0, 4)).toBe('glTF')
    expect(model.readUInt32LE(8)).toBe(model.byteLength)
  })

  test('device sharing waits for a second gesture and offers only the rendered file', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperties(navigator, {
        canShare: { value: (data: ShareData) => data.files?.[0]?.type === 'image/png' },
        share: {
          value: async (data: ShareData) => {
            const files = data.files?.map(({ name, type, size }) => ({ name, type, size }))
            document.documentElement.dataset.shared = JSON.stringify({ ...data, files })
            throw new DOMException('Cancelled', 'AbortError')
          },
        },
      })
    })
    await open(page, '/dev/site-diagram/?example=courtyard')
    await button(page, 'Export').click()
    await choose(page, 'Resolution', '1024 px')
    await button(page, 'Prepare to share').click()
    const share = button(page, 'Share file')
    await expect(share).toBeVisible({ timeout: 50000 })
    const shared = () => page.locator('html').getAttribute('data-shared')
    expect(await shared()).toBeNull()
    await share.click()
    const result = JSON.parse((await shared())!)
    expect(Object.keys(result)).toEqual(['files'])
    expect(result.files).toHaveLength(1)
    expect(result.files[0].type).toBe('image/png')
    expect(result.files[0].name).toMatch(/\.png$/)
    await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0)
    const file = await download(page, 'Download PNG')
    expect(file.length).toBe(result.files[0].size)
    await expect(button(page, 'Download again')).toBeVisible()
  })

  test('a GLB keeps its embedded artwork, orientation and material opacity after import', async ({ page }) => {
    const pixels = Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0])
    const uvs = [0, 0, 1, 0, 1, 1, 0, 1]
    const input = writeGlb({
      name: 'Awning',
      origin: { kind: 'lonlat', longitude: -122.7454, latitude: 53.9128, elevation: 0 },
      notes: [],
      parts: [
        {
          name: 'Canvas',
          positions: [0, 0, 2, 3, 0, 2, 3, 4, 2, 0, 4, 2],
          indices: [0, 1, 2, 0, 2, 3],
          opacity: 0.7,
          color: [1, 1, 1],
          texture: {
            image: encode({ data: pixels, width: 2, height: 2, channels: 4, depth: 8 }),
            mime: 'image/png',
            useAlpha: true,
            uvs,
          },
        },
      ],
    })
    await open(page, '/dev/site-diagram/?blank=1')
    await button(page, 'Add objects').click()
    await button(page, 'Import').click()
    const file = page.waitForEvent('filechooser')
    await button(page, 'Import 3D model').click()
    await (await file).setFiles({ name: 'Awning.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(input) })
    await expect(page.getByLabel('Material layer', { exact: true })).toBeVisible()
    await button(page, 'Export').click()
    await choose(page, 'Export format', 'GLB')
    const bytes = await download(page, 'Download GLB')
    const length = bytes.readUInt32LE(12)
    const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + length))
    function slice(index: number) {
      const { byteOffset, byteLength } = gltf.bufferViews[index]
      return bytes.subarray(28 + length + byteOffset, 28 + length + byteOffset + byteLength)
    }
    const material = gltf.materials.findIndex(
      (m: { alphaMode?: string; pbrMetallicRoughness: { baseColorTexture?: object } }) =>
        m.alphaMode === 'BLEND' && m.pbrMetallicRoughness.baseColorTexture,
    )
    expect(material).toBeGreaterThanOrEqual(0)
    const pbr = gltf.materials[material].pbrMetallicRoughness
    expect(pbr.baseColorFactor[3]).toBeCloseTo(0.7)
    const image = gltf.images[gltf.textures[pbr.baseColorTexture.index].source]
    expect(Array.from(decode(slice(image.bufferView)).data)).toEqual(Array.from(pixels))
    const mesh = gltf.meshes.find((m: { primitives: { material: number }[] }) => m.primitives[0].material === material)
    const uv = slice(gltf.accessors[mesh.primitives[0].attributes.TEXCOORD_0].bufferView)
    expect(uvs.map((_, i) => uv.readFloatLE(i * 4))).toEqual(uvs)
  })

  test('the replay menu and search both use the selected condition without copying the scenario', async ({ page }) => {
    await page.goto('/dev/corridor?page=ask&condition=slope', { waitUntil: 'domcontentloaded' })
    await button(page, 'Explore BC maps').click({ timeout: 60000 })
    const menu = page.getByRole('dialog', { name: 'Explore BC maps' })
    const link = menu.getByRole('link', { name: /Site diagram/ })
    await expect(link).toHaveAttribute('href', /view=diagram&point=.*&radius=500&terrain=1/)
    const href = await link.getAttribute('href')
    await page.keyboard.press('Escape')
    await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
    await page.route('https://s3.amazonaws.com/elevation-tiles-prod/**', (route) => route.abort())
    await button(page, 'Search assets, conditions, pages and BC maps').click()
    await page.getByRole('combobox', { name: 'Search the twin' }).fill('Site diagram')
    await page.getByRole('option', { name: /Site diagram/ }).click()
    await expect(page).toHaveURL(href!)
    await expect(page.locator('.sd-heading h1')).toHaveText('Trans Mountain, km 21')
    expect(new URL(page.url()).searchParams.has('condition')).toBe(false)
  })

  test('a LiDAR span and a historical pass keep their own locations and selections across visits', async ({ page }) => {
    await page.goto('/dev/corridor?view=lidar', { waitUntil: 'domcontentloaded' })
    await button(page, 'Next span').click({ timeout: 60000 })
    const station = page.getByRole('heading', { name: 'P04 – P05' })
    await expect(station).toBeVisible()
    await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
    await page.route('https://s3.amazonaws.com/elevation-tiles-prod/**', (route) => route.abort())
    await choose(page, 'Corridor view', 'Site diagram')
    await expect(page).toHaveURL(/view=diagram&point=-120\.285243,53\.345852.*radius=150&terrain=1&day=2021-07-29/)
    await expect(page.locator('.sd-heading h1')).toHaveText('LidarBC · P04 – P05')
    await choose(page, 'Corridor view', 'Fire history')
    const pass = page.getByRole('slider', { name: 'Satellite pass' })
    await pass.press('End')
    await expect(pass).toHaveAttribute('aria-valuetext', 'May 6, 10:56')
    await choose(page, 'Corridor view', 'Site diagram')
    await expect(page).toHaveURL(/view=diagram&point=-120\.104333,53\.301033.*radius=1200&terrain=1&day=2023-05-06/)
    await expect(page.locator('.sd-heading h1')).toHaveText('G30210 · Pass 5 centre')
    await choose(page, 'Corridor view', 'LiDAR spans')
    await expect(station).toBeVisible()
    await choose(page, 'Corridor view', 'Fire history')
    await expect(pass).toHaveAttribute('aria-valuetext', 'May 6, 10:56')
  })

  test('a selected BC Energy turbine keeps its position, hub and rotor in the study', async ({ page }) => {
    await page.goto('/dev/corridor?view=energy&mode=turbines&feature=SKK1', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('heading', { name: 'Sukunka Wind Energy Project · SKK1' })).toBeVisible({
      timeout: 70000,
    })
    await page.route('https://tiles.openfreemap.org/**', (route) => route.abort())
    await choose(page, 'Corridor view', 'Site diagram')
    await expect(page).toHaveURL(/view=diagram&point=-121\.527848,55\.544085.*turbine=135,127/)
    await expect(page.locator('.sd-heading h1')).toHaveText('Sukunka Wind Energy Project · SKK1')
    await button(page, 'Project and files').click()
    const study = JSON.parse((await download(page, 'Download project')).toString())
    expect(study.items).toHaveLength(1)
    expect(study.items[0]).toMatchObject({ kind: 'turbine', w: 127, h: 198.5, x: 0, z: 0 })
  })

  test('Tabletop and the screening cell hand over a site through the Corridor menu', async ({ page }) => {
    await page.goto('/dev/corridor?view=tabletop&model=downtown')
    await expect(button(page, 'Download model')).toBeEnabled({ timeout: 80000 })
    await choose(page, 'Corridor view', 'Site diagram')
    await expect(page).toHaveURL(/view=diagram&centre=0,182/)
    await expect(page.locator('.sd-heading h1')).toHaveText('Downtown')
    await choose(page, 'Corridor view', 'Wind & solar screening')
    await expect(page).toHaveURL(/view=screening&point=/)
    await expect(page.getByRole('region', { name: 'Grid cell inspection' })).toBeVisible({ timeout: 70000 })
    await page.getByRole('link', { name: 'Study this cell in Site diagram' }).click()
    await expect(page).toHaveURL(/view=diagram&point=.*radius=500/)
    await expect(page.locator('.sd-heading')).toContainText('500 m')
  })

  test('a phone without WebGL still has a working plan, inspector, undo and export', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        value: function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
          return type === 'webgl2' ? null : Reflect.apply(original, this, [type, ...args])
        },
      })
    })
    await open(page, '/dev/site-diagram?blank=1')
    await expect(page.getByText(/Plan only/)).toBeVisible()
    await button(page, 'Add objects').click()
    await button(page, 'Box').click()
    await button(page, 'Delete').click()
    await button(page, 'Undo').click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await button(page, 'Export').click()
    await button(page, 'Build preview').click()
    await expect(page.locator('.sd-review img')).toBeVisible({ timeout: 45000 })
  })
})
