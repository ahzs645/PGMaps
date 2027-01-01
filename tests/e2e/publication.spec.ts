import { readFile } from 'node:fs/promises'
import { expect, test, type Download, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { openMission, panel, readMission } from './mmgis-helpers'
import { choose, optionLabels } from './styled-select'
import { executeTool, installWebMCPTestHost, toolNames } from './webmcp-helpers'

test.use({ serviceWorkers: 'block' })
test.setTimeout(60_000)

const dialog = (page: Page) => page.locator('[data-publication-map]')
const control = (page: Page, name: string) => dialog(page).getByRole('combobox', { name })
const download = (page: Page) => dialog(page).getByRole('button', { name: 'Download', exact: true })
const publication = (page: Page) => page.getByRole('button', { name: 'Publication map', exact: true })
const bytes = async (file: Download) => readFile(await file.path())

async function start(page: Page, path = '/dev/data') {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({
      json: { version: 8, sources: {}, layers: [], glyphs: 'https://publication.invalid/{fontstack}/{range}.pbf' },
    }),
  )
  await page.route('https://publication.invalid/**', (route) => route.fulfill({ body: Buffer.alloc(0) }))
  await page.route('**/api/nechako-portal/status', (r) =>
    r.fulfill({ json: { available: false, loggedIn: false, isAdmin: false, canWrite: false, readOnly: true } }),
  )
  await page.goto(path)
  return errors
}

async function checkPreview(page: Page) {
  const image = dialog(page).getByRole('img', { name: 'Publication map preview' })
  await expect(image).toBeVisible()
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect(download(page)).toBeEnabled()
}

test('a city legend filter carries through to the editable QGIS layers', async ({ page }) => {
  const errors = await start(page)
  const civic = page.locator('[data-map-sidebar-wrapper] [data-layer-item="Civic facilities"]')
  await civic.getByRole('button', { name: 'Leased' }).click()
  await civic.getByRole('button', { name: 'Civic facilities options' }).click()
  await page.getByRole('menuitem', { name: 'Publication map' }).click()
  await checkPreview(page)
  await expect(dialog(page)).toContainText('38 features')
  await choose(control(page, 'Map type'), { label: 'Choropleth' })
  const [file] = await Promise.all([page.waitForEvent('download'), download(page).click()])
  expect(file.suggestedFilename()).toMatch(/graduated\.qgz$/)
  const zip = await JSZip.loadAsync(await bytes(file))
  const data = JSON.parse(await zip.file('result.geojson')!.async('string'))
  expect(data.features).toHaveLength(38)
  expect(data.features[0].properties).not.toHaveProperty('__devDataId')
  const project = await zip.file('figure.qgs')!.async('string')
  expect(project).toContain('attachment:result.geojson')
  expect(project).toContain('RuleRenderer')
  expect(errors).toEqual([])
})

test('an agent can prepare, check and export a local CSV and reuse its settings', async ({ page }) => {
  await installWebMCPTestHost(page)
  const errors = await start(page)
  await expect.poll(() => toolNames(page)).toContain('add_observations_csv')
  const added = await executeTool<{ layerId: string }>(page, 'add_observations_csv', {
    name: 'River stations',
    csv: 'lat,lon,temp\n53.91,-122.72,17.5\n53.92,-122.73,20\n53.93,-122.74,\n91,-122.74,99',
  })
  expect(added).toMatchObject({ features: 3, skipped: 1 })
  await expect
    .poll(() => executeTool(page, 'list_publication_layers', {}))
    .toMatchObject({
      layers: expect.arrayContaining([
        expect.objectContaining({ id: added.layerId, filteredCount: 3, measures: ['temp'] }),
      ]),
    })
  await executeTool(page, 'prepare_publication_map', {
    layerId: added.layerId,
    method: 'idw',
    field: 'temp',
    units: '°C',
    page: 'comparison',
    title: 'Temperature estimates',
    credit: 'Example only',
  })
  await checkPreview(page)
  await expect
    .poll(() => executeTool(page, 'read_publication_preview', {}))
    .toMatchObject({
      status: 'ready',
      used: 2,
      omitted: 1,
      skippedOnImport: 1,
      crs: 'EPSG:32610',
      pageMm: [170, 143],
    })
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    executeTool(page, 'export_publication_map', { format: 'zip' }),
  ])
  const bundle = await JSZip.loadAsync(await bytes(file))
  expect(Object.keys(bundle.files)).toEqual(
    expect.arrayContaining([
      'result.tif',
      'result.qml',
      'observations.geojson',
      'figure.svg',
      'figure.qpt',
      'figure.qgz',
      'methods.json',
      'publication.json',
    ]),
  )
  const [vector] = await Promise.all([
    page.waitForEvent('download'),
    executeTool(page, 'export_publication_map', { format: 'pdf' }),
  ])
  const pdf = (await bytes(vector)).toString('latin1')
  expect(pdf.startsWith('%PDF')).toBe(true)
  expect(pdf).toContain('/FontFile2')
  expect(pdf).toContain('Bitstream')
  expect(pdf).toContain('/ToUnicode')
  const title = dialog(page).getByLabel('Figure title')
  for (const name of ['figure.qpt', 'publication.json']) {
    await title.fill('')
    await expect(title).toHaveAttribute('data-follows-name', 'true')
    await expect(title).toHaveAttribute('placeholder', /River stations/)
    await checkPreview(page)
    await dialog(page)
      .getByLabel('Load PGMaps template')
      .setInputFiles({
        name,
        mimeType: 'application/octet-stream',
        buffer: await bundle.file(name)!.async('nodebuffer'),
      })
    await expect(title).toHaveValue('Temperature estimates')
    await checkPreview(page)
  }
  await dialog(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect.poll(() => toolNames(page)).not.toContain('export_publication_map')
  expect(errors).toEqual([])
})

test('the site catalog opens a mission and switches from its publication preview to the watershed portal', async ({
  page,
}) => {
  await installWebMCPTestHost(page)
  const errors = await start(page, '/')
  await expect.poll(() => toolNames(page)).toContain('list_map_experiences')
  const catalog = await executeTool<{ experiences: { id: string; path: string }[] }>(page, 'list_map_experiences', {
    query: 'QGIS',
  })
  const mission = catalog.experiences.find((item) => item.path === '/dev/mmgis')
  expect(mission).toBeDefined()
  await executeTool(page, 'open_map_experience', { id: mission!.id })
  await expect.poll(() => toolNames(page)).toContain('list_publication_layers')
  await expect.poll(() => executeTool(page, 'read_mission_workbench', {})).toMatchObject({ map: { loaded: true } })
  const { layers } = await executeTool<{ layers: { id: string; name: string }[] }>(page, 'list_publication_layers', {})
  const stations = layers.find((l) => l.name === 'Field stations')
  expect(stations).toMatchObject({ measures: ['samples'], filteredCount: 6 })
  await executeTool(page, 'prepare_publication_map', { layerId: stations!.id, method: 'graduated', field: 'samples' })
  await checkPreview(page)
  expect(await executeTool(page, 'read_publication_preview', {})).toMatchObject({
    status: 'ready',
    source: 'Field stations',
    field: 'samples',
    count: 6,
  })
  const portal = catalog.experiences.find((item) => item.path === '/dev/nechako/portal')
  expect(portal).toBeDefined()
  await executeTool(page, 'open_map_experience', { id: portal!.id })
  await expect(page.locator('[data-nechako-portal-map]')).toBeVisible()
  await expect.poll(() => toolNames(page)).toContain('list_publication_layers')
  expect(await toolNames(page)).not.toContain('read_mission_workbench')
  expect(await toolNames(page)).not.toContain('export_publication_map')
  expect(errors).toEqual([])
})

test('mission time and search filters are applied before publication', async ({ page }) => {
  const errors = await openMission(page)
  await panel(page, 'Search')
  await page.getByRole('textbox', { name: 'Search mission features' }).fill('Water')
  await page.getByLabel('Filter map and table to these results').check()
  await page.getByRole('button', { name: 'Toggle time control' }).click()
  await page.getByLabel('Time window end').fill('2026-06-02')
  await expect.poll(async () => (await readMission(page)).visibleFeatures).toBe(1)
  await panel(page, 'Mission')
  await publication(page).click()
  await choose(control(page, 'Source layer'), { label: 'Field stations (1)' })
  await checkPreview(page)
  await choose(control(page, 'Export format'), 'data')
  const [file] = await Promise.all([page.waitForEvent('download'), download(page).click()])
  const data = JSON.parse((await bytes(file)).toString())
  expect(data.features).toHaveLength(1)
  expect(data.features[0].properties.name).toBe('River station')
  expect(errors).toEqual([])
})

test('Explorer offers source measures for the filtered transit stops', async ({ page }) => {
  await installWebMCPTestHost(page)
  const errors = await start(page, '/explorer?datasets=transitStops')
  await expect(publication(page)).toBeEnabled()
  const list = () =>
    executeTool<{ layers: { filteredCount: number; measures: string[] }[] }>(page, 'list_publication_layers', {})
  await expect.poll(async () => (await list()).layers.length).toBe(1)
  expect(await executeTool(page, 'list_map_experiences', { query: 'QGIS' })).toMatchObject({
    experiences: expect.arrayContaining([expect.objectContaining({ id: 'explorer', active: true })]),
  })
  const [initial] = (await list()).layers
  expect(initial.measures).toEqual(['weekdayTrips', 'serviceSpanHours'])
  await page.getByLabel('Search explorer items').fill('UNBC')
  await expect.poll(async () => (await list()).layers[0]?.filteredCount).toBeLessThan(initial.filteredCount)
  await publication(page).click()
  await choose(control(page, 'Map type'), 'kde')
  await checkPreview(page)
  const weights = await optionLabels(control(page, 'Weight'))
  expect(weights).toContain('Weekday trips')
  expect(weights).not.toContain('Relevance')
  expect(errors).toEqual([])
})

test('mobile CSV import, zoom and SVG download fit the dialog', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors = await start(page)
  await page.getByRole('separator', { name: 'Drag to resize sheet' }).press('End')
  await page.locator('[data-map-sidebar-wrapper]').getByRole('button', { name: 'Add data' }).click()
  await page.getByLabel('Choose files to upload').setInputFiles('docs/examples/publication/simulated-stations.csv')
  await expect(page.getByRole('heading', { name: 'Your uploads' }).first()).toBeVisible()
  await publication(page).click()
  await checkPreview(page)
  await expect(dialog(page)).toContainText('90 features')
  await dialog(page).getByRole('button', { name: 'Zoom in', exact: true }).click()
  expect(await dialog(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  await choose(control(page, 'Export format'), 'svg')
  const [file] = await Promise.all([page.waitForEvent('download'), download(page).click()])
  expect((await bytes(file)).toString()).toContain('width="170mm"')
  expect(errors).toEqual([])
})
test('Nechako workspace colours retain typed rules and closing restores the existing image composer', async ({
  page,
}) => {
  const vector = {
    name: 'Water samples',
    id: 'samples',
    visible: true,
    color: '#123456',
    categories: {
      property: 'type',
      fallback: '#777777',
      rules: [
        { value: 0, color: '#123abc' },
        { value: '0', color: '#ef3456' },
      ],
    },
    data: {
      type: 'FeatureCollection',
      features: [0, '0', 1].map((type, i) => ({
        type: 'Feature',
        id: i,
        geometry: { type: 'Point', coordinates: [-124.5 + 0.05 * i, 54] },
        properties: { type, observations: 3 + i },
      })),
    },
  }
  const workspace = {
    schema: 'nechako-workspace-v1',
    camera: { center: [-124.5, 54], zoom: 8, pitch: 0, bearing: 0 },
    layers: [],
    vectors: [vector, { ...vector, id: 'hidden', name: 'Hidden samples', visible: false }],
    tiles: [],
    warnings: [],
  }
  await installWebMCPTestHost(page)
  const errors = await start(page, '/')
  await expect.poll(() => toolNames(page)).toContain('open_map_experience')
  await executeTool(page, 'open_map_experience', { id: 'nechako-portal' })
  await expect.poll(() => toolNames(page)).toContain('list_publication_layers')
  await page
    .getByRole('navigation', { name: 'Watershed portal' })
    .getByRole('button', { name: 'Projects', exact: true })
    .click()
  const projects = page.getByRole('dialog', { name: 'Projects' })
  await expect.poll(() => toolNames(page)).not.toContain('list_publication_layers')
  await projects.getByLabel('Import portal project or workspace JSON').setInputFiles({
    name: 'sample.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(workspace)),
  })
  await expect(projects).toContainText('Workspace loaded.')
  await projects.getByRole('button', { name: 'Close', exact: true }).click()
  await expect.poll(() => toolNames(page)).toContain('list_publication_layers')
  expect(await executeTool(page, 'list_publication_layers', {})).toMatchObject({
    layers: [{ id: 'point-samples', name: 'Water samples', filteredCount: 3 }],
  })
  await executeTool(page, 'prepare_publication_map', { layerId: 'point-samples', design: 'coordinates' })
  await checkPreview(page)
  await expect(page.locator('[data-nechako-map-export]')).toHaveCount(0)
  await dialog(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect.poll(() => toolNames(page)).not.toContain('export_publication_map')
  await page.getByRole('button', { name: 'Expand Map Tools', exact: true }).click()
  await page.getByRole('button', { name: 'Export map image', exact: true }).click()
  await page.getByLabel('Map image title', { exact: true }).fill('My existing draft')
  await publication(page).click()
  await checkPreview(page)
  const [file] = await Promise.all([page.waitForEvent('download'), download(page).click()])
  const project = await JSZip.loadAsync(await bytes(file))
  const data = JSON.parse(await project.file('result.geojson')!.async('text'))
  expect(data.features[0].properties.type).toBe(0)
  expect(data.features[1].properties.type).toBe('0')
  expect(data.features[0].properties.map_class).not.toBe(data.features[1].properties.map_class)
  const xml = await project.file('figure.qgs')!.async('text')
  expect(xml).toContain('18,58,188,255')
  expect(xml).toContain('239,52,86,255')
  await dialog(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByLabel('Map image title', { exact: true })).toHaveValue('My existing draft')
  expect(errors).toEqual([])
})
