import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { decode } from 'fast-png'
import { PDFDocument } from 'pdf-lib'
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
    expect(cad.match(/POLYLINE\r\n8\r\nstream\r\n/g)).toHaveLength(3)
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
