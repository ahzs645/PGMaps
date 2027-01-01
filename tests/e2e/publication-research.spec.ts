import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { encode } from 'fast-png'
import { writeArrayBuffer } from 'geotiff'
import JSZip from 'jszip'
import { captureRuntimeErrors, executeTool, installWebMCPTestHost, toolNames } from './webmcp-helpers'

test.use({ serviceWorkers: 'block' })
test.setTimeout(60_000)

// The two scatter panels omit different rows. Zero is a valid linear measurement.
const sites = `latitude,longitude,temperature,distance,canopy,group
53.910,-122.742,15,0,90,North
53.911,-122.741,16,1,80,North
53.912,-122.742,18,2,75,North
53.913,-122.741,19,4,65,North
53.930,-122.753,22,8,32,South
53.931,-122.752,23,16,20,South
53.932,-122.753,24,32,10,South
53.933,-122.752,26,64,,South`

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Publication map', exact: true })
const select = (page: Page, name: string) => dialog(page).getByRole('combobox', { name, exact: true })
const download = (page: Page) => dialog(page).getByRole('button', { name: 'Download', exact: true })

async function start(page: Page) {
  const errors = captureRuntimeErrors(page)
  await installWebMCPTestHost(page)
  await page.route('https://basemaps.cartocdn.com/**', (r) =>
    r.fulfill({
      json: { version: 8, sources: {}, layers: [], glyphs: 'https://research.invalid/{fontstack}/{range}.pbf' },
    }),
  )
  await page.route('https://research.invalid/**', (r) => r.fulfill({ body: Buffer.alloc(0) }))
  await page.goto('/dev/data')
  await expect.poll(() => toolNames(page)).toContain('add_observations_csv')
  return errors
}

async function preview(page: Page, design: string) {
  await expect(select(page, 'Figure style')).toHaveValue(design)
  await expect(download(page)).toBeEnabled()
  const image = dialog(page).getByRole('img', { name: 'Publication map preview' })
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  const report = await executeTool(page, 'read_publication_preview', {})
  expect(report).toMatchObject({ status: 'ready', design })
  return report
}

async function save(page: Page, format: string, design?: string) {
  await select(page, 'Export format').selectOption(format)
  const [file] = await Promise.all([page.waitForEvent('download'), download(page).click()])
  expect(file.suggestedFilename()).toMatch(new RegExp(`\\.${format}$`))
  if (design) expect(file.suggestedFilename().endsWith(`-${design}.${format}`)).toBe(true)
  return readFile(await file.path())
}

test('paired plots use selected columns, preserve vector output and accompany a live QGIS map', async ({ page }) => {
  const errors = await start(page)
  const added = await executeTool<{ layerId: string }>(page, 'add_observations_csv', {
    name: 'Synthetic heat',
    csv: sites,
  })
  await expect
    .poll(() => executeTool(page, 'list_publication_layers', {}))
    .toMatchObject({
      layers: expect.arrayContaining([
        expect.objectContaining({
          id: added.layerId,
          measures: ['temperature', 'distance', 'canopy'],
          designs: expect.arrayContaining(['regression', 'ranks']),
        }),
      ]),
    })
  await executeTool(page, 'prepare_publication_map', {
    layerId: added.layerId,
    design: 'regression',
    field: 'temperature',
    secondField: 'distance',
    thirdField: 'canopy',
    units: '°C',
    title: 'Heat & shade',
    credit: 'Synthetic observations',
  })
  await expect(select(page, 'Response')).toHaveValue('temperature')
  expect(await preview(page, 'regression')).toMatchObject({
    study: { statistics: { fits: [{ n: 7 }, { n: 7 }] } },
  })
  const predictor = select(page, 'First predictor (log scale)')
  await predictor.selectOption('canopy')
  await expect(dialog(page)).toContainText('Choose distinct numeric columns')
  await expect(download(page)).toBeDisabled()
  await select(page, 'Second predictor (linear scale)').selectOption('distance')
  await select(page, 'Colour groups').selectOption('group')
  const report = await preview(page, 'regression')
  expect(report).toMatchObject({
    study: {
      statistics: {
        fits: [
          { n: 7, r: expect.any(Number) },
          { n: 8, r: expect.any(Number) },
        ],
      },
    },
  })
  const svg = (await save(page, 'svg')).toString()
  expect(svg).toContain('Heat &amp; shade')
  expect(svg).toContain('Temperature (°C)')
  expect(svg).toContain('>North<')
  expect(svg).toContain('>South<')
  expect(svg.match(/<circle /g)).toHaveLength(15)
  const pdf = (await save(page, 'pdf')).toString('latin1')
  expect(pdf.startsWith('%PDF')).toBe(true)
  expect(pdf).toContain('/FontFile2')
  expect(pdf).toContain('/ToUnicode')
  expect(pdf).not.toContain('/Subtype /Image')
  const project = await JSZip.loadAsync(await save(page, 'qgz', 'regression'))
  const xml = await project.file('figure.qgs')!.async('string')
  expect(xml).toContain('<Layout name="Publication map"')
  expect(xml).toContain('<Layout name="Research figure"')
  expect(xml).toContain('attachment:research.svg')
  expect(xml).toContain('attachment:result.geojson')
  expect(await project.file('research.svg')!.async('string')).toEqual(svg)
  expect(await project.file('caption.txt')!.async('string')).toContain('Synthetic observations')
  const data = JSON.parse(await project.file('result.geojson')!.async('string'))
  expect(data.features).toHaveLength(8)
  expect(data.features[0].properties).toMatchObject({ temperature: 15, distance: 0, canopy: 90 })
  expect(errors).toEqual([])
})

const labels = ['Very low', 'Low', 'Moderate', 'High']

async function openPolygons(page: Page) {
  // Adjacent strips of equal height with widths in the ratio 1:2:3:4.
  const polygons = labels.map((severity, i) => {
    const west = -122.77 + 0.002 * i * (i + 1)
    const east = west + 0.004 * (i + 1)
    return {
      type: 'Feature',
      properties: { score: i + 1, severity },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [west, 53.91],
            [east, 53.91],
            [east, 53.93],
            [west, 53.93],
            [west, 53.91],
          ],
        ],
      },
    }
  })
  await page.locator('[data-map-sidebar-wrapper]').getByRole('button', { name: 'Add data' }).click()
  await page.getByLabel('Choose files to upload').setInputFiles({
    name: 'hazards.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: polygons })),
  })
  await expect(page.getByRole('heading', { name: 'Your uploads' }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Publication map', exact: true }).click()
}

test('a polygon inset preserves custom classes, area shares and a local GeoTIFF in the project', async ({ page }) => {
  const errors = await start(page)
  await openPolygons(page)
  const style = select(page, 'Figure style')
  await style.selectOption('susceptibility')
  await select(page, 'Class labels').selectOption('severity')
  const breaks = dialog(page).getByLabel('Custom breaks', { exact: true })
  await breaks.fill('2, 3, 3')
  await expect(dialog(page)).toContainText('strictly increasing')
  await expect(download(page)).toBeDisabled()
  await breaks.fill('2, 3, 4')
  await expect(select(page, 'Class breaks')).toBeDisabled()
  await dialog(page).getByLabel('Legend title').fill('Susceptibility')
  expect(await preview(page, 'susceptibility')).toMatchObject({
    classification: 'custom',
    breaks: [2, 3, 4],
    classes: labels.map((label, i) => ({
      label,
      count: 1,
      fraction: expect.closeTo((i + 1) / 10, 5),
    })),
  })
  const tif = Buffer.from(
    writeArrayBuffer(
      Array.from({ length: 64 }, (_, i) => 110 + i),
      {
        width: 8,
        height: 8,
        GTModelTypeGeoKey: 1,
        ProjectedCSTypeGeoKey: 32610,
        GTRasterTypeGeoKey: 1,
        ModelPixelScale: [2000, 2000, 0],
        ModelTiepoint: [0, 0, 0, 510000, 5985000, 0],
      },
    ),
  )
  await dialog(page)
    .getByLabel('Hillshade (optional)')
    .setInputFiles({ name: 'shaded.tif', mimeType: 'image/tiff', buffer: tif })
  await expect(dialog(page)).toContainText('Hillshade: shaded.tif')
  const zip = await JSZip.loadAsync(await save(page, 'zip'))
  expect(await zip.file('hillshade.tif')!.async('nodebuffer')).toEqual(tif)
  const qgz = await JSZip.loadAsync(await zip.file('figure.qgz')!.async('nodebuffer'))
  expect(await qgz.file('hillshade.tif')!.async('nodebuffer')).toEqual(tif)
  expect(await qgz.file('figure.qgs')!.async('string')).toContain('attachment:hillshade.tif')
  const svg = await zip.file('figure.svg')!.async('string')
  expect(svg).toContain('data:image/png;base64,')
  expect(svg).toContain('40.00%')
  for (const name of ['publication.json', 'figure.qpt']) {
    await style.selectOption('map')
    await expect(select(page, 'Map type')).toHaveValue('layer')
    await select(page, 'PNG and raster PDF resolution').press('Tab')
    const load = dialog(page).getByRole('button', { name: 'Load template' })
    await expect(load).toBeFocused()
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), load.press('Enter')])
    await chooser.setFiles({
      name,
      mimeType: 'application/octet-stream',
      buffer: await zip.file(name)!.async('nodebuffer'),
    })
    await preview(page, 'susceptibility')
    await expect(breaks).toHaveValue('2, 3, 4')
    await expect(select(page, 'Class labels')).toHaveValue('severity')
    await expect(dialog(page).getByLabel('Legend title')).toHaveValue('Susceptibility')
    await expect(dialog(page).getByRole('button', { name: 'Remove hillshade' })).toHaveCount(0)
  }
  expect(errors).toEqual([])
})

test('station names come from the point context and reset when changing source', async ({ page }) => {
  const errors = await start(page)
  await openPolygons(page)
  const style = select(page, 'Figure style')
  await style.selectOption('corridor')
  await expect(dialog(page)).toContainText('Select a point context')
  await expect(download(page)).toBeDisabled()
  const stations = await executeTool<{ layerId: string }>(page, 'add_observations_csv', {
    name: 'Stations',
    csv: 'latitude,longitude,station\n53.915,-122.766,West\n53.923,-122.735,East',
  })
  await select(page, 'Context layer').selectOption(stations.layerId)
  await select(page, 'Context labels').selectOption('station')
  expect(await preview(page, 'corridor')).toMatchObject({
    study: { statistics: { stationCount: 2, labelsPlaced: 2, labelsOmitted: 0 } },
  })
  const svg = (await save(page, 'svg')).toString()
  expect(svg).toContain('>West<')
  expect(svg).toContain('>East<')
  await select(page, 'Source layer').selectOption(stations.layerId)
  await preview(page, 'map')
  await expect(select(page, 'Context layer')).toHaveValue('')
  await expect(select(page, 'Context labels')).toHaveCount(0)
  await expect(style.locator('option[value="coordinates"]')).toHaveCount(1)
  await expect(
    style.locator('option[value="corridor"], option[value="ranks"], option[value="regression"]'),
  ).toHaveCount(0)
  expect(errors).toEqual([])
})

test('seasonal profiles sort periods and count missing values independently', async ({ page }) => {
  const errors = await start(page)
  const csv = `latitude,longitude,week,air,water
53.91,-122.74,Week 10,11,6
53.92,-122.74,Week 10,10,5
53.91,-122.74,Week 2,0,
53.92,-122.74,Week 2,-1,
53.91,-122.74,Week 1,,3
53.92,-122.74,Week 1,-2,2
53.92,-122.74,,8,5`
  const { layerId } = await executeTool<{ layerId: string }>(page, 'add_observations_csv', {
    name: 'Air and water',
    csv,
  })
  await expect
    .poll(async () =>
      (await executeTool<{ layers: { id: string }[] }>(page, 'list_publication_layers', {})).layers.map((s) => s.id),
    )
    .toContain(layerId)
  await executeTool(page, 'prepare_publication_map', { layerId, design: 'seasonal', units: '°C' })
  const period = select(page, 'Period or week')
  await expect(period).toHaveValue('week')
  await period.selectOption('air')
  await expect(dialog(page)).toContainText('separate period column')
  await expect(download(page)).toBeDisabled()
  await period.selectOption('week')
  const expected = {
    study: {
      statistics: {
        groupField: 'week',
        periods: 3,
        ungrouped: 1,
        series: [
          { field: 'air', n: 5, missingPeriods: 0, singletonPeriods: 1 },
          { field: 'water', n: 4, missingPeriods: 1, singletonPeriods: 0 },
        ],
      },
    },
  }
  expect(await preview(page, 'seasonal')).toMatchObject(expected)
  const svg = (await save(page, 'svg')).toString()
  expect(svg.match(/>Week \d+</g)).toEqual(['>Week 1<', '>Week 2<', '>Week 10<'])
  expect(svg).toContain('Air (°C)')
  expect(svg).toContain('Water (°C)')
  // A numeric period can be the current map's measure. Switching to a graph
  // must reserve this column for its time axis before choosing two readings.
  const numeric = await executeTool<{ layerId: string }>(page, 'add_observations_csv', {
    name: 'Numbered weeks',
    csv: csv.replace(/Week /g, ''),
  })
  await select(page, 'Source layer').selectOption(numeric.layerId)
  await select(page, 'Map type').selectOption('graduated')
  await select(page, 'Measurement').selectOption('week')
  await select(page, 'Figure style').selectOption('seasonal')
  await expect(period).toHaveValue('week')
  expect(await preview(page, 'seasonal')).toMatchObject(expected)
  expect(errors).toEqual([])
})

test('uploaded details and a credited field photo travel with the artwork only', async ({ page }) => {
  const errors = await start(page)
  await openPolygons(page)
  await select(page, 'Figure style').selectOption('plate')
  await dialog(page).getByText('Detail images and field photos').click()
  const buffer = Buffer.from(encode({ width: 16, height: 12, channels: 3, data: new Uint8Array(16 * 12 * 3).fill(85) }))
  const local = { name: 'site.png', mimeType: 'image/png', buffer }
  await dialog(page).getByLabel('Detail 2', { exact: true }).setInputFiles(local)
  await expect(dialog(page)).toContainText('source credit for the supplied images')
  await expect(download(page)).toBeDisabled()
  await dialog(page).getByLabel('Field photo C', { exact: true }).setInputFiles(local)
  await dialog(page).getByLabel('Detail 2 caption').fill('Study area')
  await dialog(page).getByLabel('Field photo C caption').fill('Upper bank')
  await dialog(page).getByLabel('Image credits').fill('Synthetic image')
  expect(await preview(page, 'plate')).toMatchObject({
    study: {
      statistics: {
        panels: [
          { panel: 'b1', kind: 'map' },
          { panel: 'b2', kind: 'image', caption: 'Study area', width: 16, height: 12 },
          { panel: 'b3', kind: 'map' },
          { panel: 'b4', kind: 'map' },
          { panel: 'c', kind: 'photo', caption: 'Upper bank' },
        ],
      },
    },
  })
  const project = await JSZip.loadAsync(await save(page, 'qgz'))
  const artwork = await project.file('research.svg')!.async('string')
  expect(artwork).toContain('data:image/png;base64,' + buffer.toString('base64'))
  expect(artwork).toContain('Upper bank')
  expect(await project.file('caption.txt')!.async('string')).toContain('Synthetic image')
  expect(await project.file('publication.json')!.async('string')).not.toContain('data:image/')
  await dialog(page).getByRole('button', { name: 'Remove Field photo C' }).click()
  await dialog(page).getByRole('button', { name: 'Remove Detail 2' }).click()
  await expect(dialog(page).getByLabel('Image credits')).toHaveCount(0)
  await preview(page, 'plate')
  const cleared = (await save(page, 'svg')).toString()
  expect(cleared).not.toContain('data:image/')
  expect(cleared).not.toContain('Upper bank')
  expect(errors).toEqual([])
})

test.describe('paper figures on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true })

  test('imported stations can switch between map and graph presets', async ({ page }) => {
    const errors = await start(page)
    await page.getByRole('separator', { name: 'Drag to resize sheet' }).press('End')
    await page.locator('[data-map-sidebar-wrapper]').getByRole('button', { name: 'Add data' }).tap()
    await page.getByLabel('Choose files to upload').setInputFiles({
      name: 'sites.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(sites),
    })
    await expect(page.getByRole('heading', { name: 'Your uploads' }).first()).toBeVisible()
    await page.getByRole('button', { name: 'Publication map', exact: true }).tap()
    const format = select(page, 'Export format')
    await expect(format.locator('option:checked')).toHaveText('QGIS (.qgz)')
    const style = select(page, 'Figure style')
    for (const [design, method] of [
      ['coordinates', 'layer'],
      ['cells', 'hex'],
      ['density', 'kde'],
      ['clusters', 'gi-star'],
    ]) {
      await style.selectOption(design)
      expect(await preview(page, design)).toMatchObject({ method, count: 8 })
      expect(await dialog(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
    }
    await style.selectOption('ranks')
    await select(page, 'Second measure').selectOption('canopy')
    expect(await preview(page, 'ranks')).toMatchObject({
      study: {
        statistics: {
          curves: [
            { field: 'temperature', n: 8 },
            { field: 'canopy', n: 7 },
          ],
        },
      },
    })
    const second = select(page, 'Second measure')
    await second.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await second.selectOption('temperature')
    const alert = dialog(page).getByRole('alert')
    await expect(alert).toContainText('Choose distinct numeric columns')
    await expect(alert).toBeInViewport({ ratio: 1 })
    await expect(download(page)).toBeDisabled()
    await second.selectOption('canopy')
    await preview(page, 'ranks')
    await expect(alert).toHaveCount(0)
    await expect(download(page)).toBeInViewport()
    await style.selectOption('map')
    await preview(page, 'map')
    await expect(select(page, 'Map type')).toHaveValue('layer')
    await expect(select(page, 'Second measure')).toHaveCount(0)
    expect(errors).toEqual([])
  })
})
