import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { useCommand, useTool } from './nechako-portal-map'
import { choose, expectSelected } from './styled-select'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
const sharedBoundary = JSON.parse(
  readFileSync('public/data/boundaries/BCFWA/echoscreen_fraser_nechako.geojson', 'utf8'),
)
const nechakoFeature = sharedBoundary.features.find(
  (feature: GeoJSON.Feature) => feature.properties?.namedWatershedId === 8886,
)
const researchRows = JSON.parse(readFileSync('public/data/nechako-showcase/submissions.cleaned.json', 'utf8'))
const unmappedResearch = researchRows.find((row: { locationIds: string[] }) => row.locationIds.length === 0)
test.use({ actionTimeout: 30_000 })

for (const width of [1440, 390]) {
  test(`native portal preserves its map through tools and windows at ${width}px`, async ({ page }) => {
    // This flow opens two WebGL maps and exercises imports, drawing and persistence.
    // Software rendering on the CI runner needs a larger total budget; individual
    // actions and assertions keep their own short deadlines.
    test.setTimeout(240_000)
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    const errors: string[] = []
    const unexpectedReads: string[] = []
    const mapReads: string[] = []
    let searchArea: { geojson: string } | undefined
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.protocol !== 'https:') return route.continue()
      // The eDNA project opens on the shared satellite imagery.
      if (url.hostname.endsWith('arcgisonline.com')) return route.fulfill({ contentType: 'image/png', body: png })
      if (url.hostname === 'basemaps.cartocdn.com')
        return route.fulfill({
          json: {
            version: 8,
            sources: {},
            layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#dce9e9' } }],
          },
        })
      const operation = url.searchParams.get('REQUEST')
      if (operation === 'GetMap' || operation === 'GetLegendGraphic') {
        if (operation === 'GetMap') mapReads.push(url.searchParams.get('LAYERS') || '')
        return route.fulfill({ contentType: 'image/png', body: png })
      }
      if (operation === 'GetFeatureInfo')
        return route.fulfill({
          json: {
            type: 'FeatureCollection',
            features: [{ type: 'Feature', geometry: null, properties: { station: 'Native test river' } }],
          },
        })
      if (url.pathname.endsWith('getSearchContext.php'))
        return route.fulfill({
          json: {
            success: true,
            attributes: [{ context: 'Submission Title' }],
          },
        })
      if (url.pathname.endsWith('getSearchResults.php')) {
        const body = new URLSearchParams(route.request().postData() || '')
        searchArea = JSON.parse(body.get('area') || 'null')
        return route.fulfill({
          json: {
            success: false,
            error: 'Website is not registered',
          },
        })
      }
      unexpectedReads.push(url.href)
      return route.abort('internetdisconnected')
    })
    await page.goto('/dev/nechako/portal')
    await expect(page.getByRole('heading', { name: 'Nechako Watershed Portal', exact: true })).toBeVisible()
    const mapCanvas = page.locator('[data-nechako-portal-map] canvas')
    await expect(mapCanvas).toBeVisible()
    // The portal's default project, the eDNA map, opens with its summed layers drawn.
    await expect.poll(() => mapReads).toContain('All_Species_Summed - Overview')
    const canvas = await mapCanvas.elementHandle()
    const layers = page.getByTestId('nechako-portal-layers')

    // Identify starts on the project's top queryable layer; turn it off so a click picks the vectors alone.
    await useTool(page, 'Identify')
    await expect(page.getByLabel('Inspect on map click')).not.toHaveAttribute('data-value', '')
    await choose(page.getByLabel('Inspect on map click'), { value: '' })
    await page.getByRole('button', { name: 'Close Identify', exact: true }).click()
    await expect(async () => {
      await mapCanvas.click()
      await expect(page.getByRole('heading', { name: 'Vector data', exact: true })).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 15000 })
    await expectSelected(page.getByLabel('Primary vector'), 'nechako-watershed-boundary')
    await expect(page.getByRole('row').filter({ hasText: '47257.951' })).toContainText('Nechako River')
    await page.getByRole('button', { name: 'Close Vector data', exact: true }).click()

    await useTool(page, 'Layers')
    await expect(layers.getByRole('button', { name: 'Show Nechako research locations', exact: true })).toBeVisible()
    await layers.getByRole('button', { name: 'Hide Nechako Watershed', exact: true }).click()
    await layers.getByRole('button', { name: 'Show Nechako Watershed', exact: true }).click()
    await layers.getByRole('button', { name: 'Show Nechako research locations', exact: true }).click()
    await layers.getByRole('button', { name: 'Hide Nechako research locations', exact: true }).click()
    await expect(layers.getByRole('button', { name: 'Hide Nechako Watershed', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Close Layers', exact: true }).click()

    await useTool(page, 'Add layers')
    await expect(page.getByText('33 WMS services', { exact: false })).toBeVisible()
    await expect(page.getByLabel('Named layer or group')).not.toHaveAttribute('data-value', '')
    await choose(page.getByLabel('Named layer or group'), 'River')
    await choose(page.getByLabel('Layer style', { exact: true }), 'default')
    await page.getByRole('button', { name: 'Add layer to map', exact: true }).click()
    await choose(page.getByLabel('Named layer or group'), 'Lake')
    await page.getByRole('button', { name: 'Add layer to map', exact: true }).click()
    await page.getByRole('button', { name: 'Close Add layers', exact: true }).click()

    await useTool(page, 'Layers')
    await layers.getByRole('button', { name: 'River', exact: true }).click()
    await page.getByLabel('Raise River', { exact: true }).click()
    await expect(page.getByLabel('Raise River', { exact: true })).toBeDisabled()
    await page.getByLabel('Lower River', { exact: true }).click()
    await expect(page.getByLabel('Raise River', { exact: true })).toBeEnabled()
    await layers.getByRole('button', { name: 'Remove Lake', exact: true }).click()
    await layers.getByRole('button', { name: 'Hide River', exact: true }).click()
    await layers.getByRole('button', { name: 'Show River', exact: true }).click()
    await page.getByLabel('Opacity for River', { exact: true }).press('Home')
    for (let step = 0; step < 10; step++)
      await page.getByLabel('Opacity for River', { exact: true }).press('ArrowRight')
    await expect(layers.getByAltText('Legend for River', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Close Layers', exact: true }).click()

    await useTool(page, 'Identify')
    await choose(page.getByLabel('Inspect on map click', { exact: true }), { label: 'Watershed Context — River' })
    await page.getByRole('button', { name: 'Close Identify', exact: true }).click()
    await mapCanvas.click({ position: { x: 150, y: 180 } })
    await expect(page.getByRole('heading', { name: 'Identify: River' })).toBeVisible()
    await expect(page.getByText('Native test river', { exact: false })).toBeVisible()
    await page.getByRole('button', { name: 'Close Identify', exact: true }).click()

    await useCommand(page, 'Data inventory')
    await page.getByRole('tab', { name: 'Search collections', exact: true }).click()
    await page
      .getByRole('tablist', { name: 'Watershed search type' })
      .getByRole('tab', { name: 'Research', exact: true })
      .click()
    await expect(page.getByText('1,408 matching results · page 1 of 57', { exact: true })).toBeVisible()
    await page.getByLabel('Search all watershed information').fill(unmappedResearch.title)
    await page.getByRole('button').filter({ hasText: unmappedResearch.title }).first().click()
    const recordDialog = page
      .getByRole('dialog')
      .filter({ has: page.getByRole('heading', { name: unmappedResearch.title, exact: true }) })
    await expect(recordDialog).toContainText(`nwsviz research ID ${unmappedResearch.id}`)
    const researchDownload = page.waitForEvent('download')
    await recordDialog.getByRole('button', { name: 'Download source record JSON', exact: true }).click()
    const sourceRecord = JSON.parse(readFileSync((await (await researchDownload).path())!, 'utf8'))
    expect(sourceRecord.id).toBe(unmappedResearch.id)
    expect(sourceRecord.locationIds).toEqual([])
    await recordDialog.getByRole('button', { name: 'Close', exact: true }).last().press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await page.getByRole('tab', { name: 'Live portal submissions', exact: true }).click()
    await choose(page.getByLabel('Search geographic limit'), 'polygon')
    await choose(page.getByLabel('Search area layer'), 'nechako-watershed-boundary')
    await page.getByRole('button', { name: 'Search portal', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Portal request failed' })).toContainText(
      'Website is not registered',
    )
    expect(JSON.parse(searchArea!.geojson).features).toEqual([nechakoFeature])
    await page.getByRole('button', { name: 'Close portal window', exact: true }).click()
    expect(await canvas!.isVisible()).toBe(true)

    await useCommand(page, 'Import')
    await page.getByLabel('GIS files').setInputFiles({
      name: 'native-site.geojson',
      mimeType: 'application/geo+json',
      buffer: Buffer.from(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { name: 'Local site' },
              geometry: { type: 'Point', coordinates: [-124.5, 54] },
            },
          ],
        }),
      ),
    })
    await page.getByRole('button', { name: 'Review GIS import', exact: true }).click()
    await page.getByRole('button', { name: 'Add native-site.geojson to map', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await useTool(page, 'Draw')
    await choose(page.getByLabel('Drawing mode'), 'Point')
    // Below the Draw card, which sits at the map's top-left.
    await mapCanvas.click({ position: { x: 140, y: 420 } })
    await page.getByRole('button', { name: 'Finish drawing', exact: true }).click()
    await page.getByRole('button', { name: 'Close drawing', exact: true }).click()
    await useCommand(page, 'Projects')
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export workspace JSON', exact: true }).click()
    const exported = JSON.parse(readFileSync((await (await downloadPromise).path())!, 'utf8'))
    const exportedNames = exported.layers.map((layer: { layer: { name: string } }) => layer.layer.name)
    // The eDNA project's 13 layers, then River; Lake was removed.
    expect(exportedNames).toHaveLength(14)
    expect(exportedNames).not.toContain('Lake')
    const river = exported.layers.find((layer: { layer: { name: string } }) => layer.layer.name === 'River')
    expect(river.opacity).toBe(0.5)
    expect(river.style).toBe('default')
    expect(exported.basemap).toBe('satellite')
    expect(exported.vectors.map((vector: { data: { features: unknown[] } }) => vector.data.features.length)).toEqual([
      46, 1, 1, 1,
    ])
    expect(exported.vectors[1].data.features).toEqual([nechakoFeature])
    expect(exported.vectors[1]).toMatchObject({ color: '#0891b2', fillOpacity: 0.14, lineOpacity: 1, lineWidth: 2.2 })
    expect(exported.vectors[0].visible).toBe(false)
    await page.getByRole('button', { name: 'Save workspace in browser', exact: true }).click()
    await page.getByRole('button', { name: 'Close', exact: true }).click()

    await useCommand(page, 'Research map')
    const researchMap = page.locator('[data-nechako-research-map]')
    if (width === 390) await researchMap.locator('[data-map-mobile-sheet-handle]').press('End')
    await expect(researchMap.getByText('1,408', { exact: true })).toBeVisible()
    await expect(researchMap.locator('.maplibregl-canvas')).toBeVisible()
    await researchMap.getByRole('button', { name: 'Show Nechako River boundary', exact: true }).click()
    await expect(researchMap.getByLabel('Boundary shading')).toBeVisible()
    await expect(researchMap.locator('[data-regional-boundary-count]')).toContainText('Nechako River')
    await expect(researchMap.getByText('Boundary unavailable', { exact: true })).toHaveCount(0)
    const researchBounds = await researchMap.boundingBox()
    expect(researchBounds!.height).toBeGreaterThan(300)
    await researchMap.getByRole('button', { name: 'Timeline', exact: true }).click()
    await expect(researchMap.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
    await researchMap.getByRole('button', { name: 'Watershed map', exact: true }).click()
    expect(await canvas!.isVisible()).toBe(true)

    await useCommand(page, 'Reports')
    await page.getByRole('tab', { name: 'Monitoring and local charts', exact: true }).click()
    await expect(page.getByLabel('Monitoring CSV')).toBeVisible()
    await page.getByRole('button', { name: 'Close portal window', exact: true }).press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await useCommand(page, 'Login / Sign-up')
    await expect(page.getByRole('link', { name: 'Open portal login and sign-up' })).toHaveAttribute(
      'href',
      'https://nechakowatershed-portal.ca/',
    )
    await page.getByRole('button', { name: 'Close portal window', exact: true }).press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/dev\/nechako\/portal$/)

    await page.reload()
    await expect(mapCanvas).toBeVisible()
    await useCommand(page, 'Projects')
    await page.getByRole('button', { name: 'Restore browser workspace', exact: true }).click()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await useTool(page, 'Layers')
    await expect(layers.getByRole('button', { name: 'Show Nechako research locations', exact: true })).toBeVisible()
    await expect(layers.getByRole('button', { name: 'Hide native-site.geojson', exact: true })).toBeVisible()
    await expect(layers.getByRole('button', { name: 'Hide Nechako Watershed', exact: true })).toBeVisible()
    await expect(layers.getByRole('button', { name: 'Hide River', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Close Layers', exact: true }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const mapBounds = await mapCanvas.boundingBox()
    expect(mapBounds!.height).toBeGreaterThan(400)
    expect(unexpectedReads).toEqual([])
    expect(errors).toEqual([])
  })
}

test('native portal reports a missing shared boundary and retries without leaving the page', async ({ page }) => {
  let fail = true
  await page.route('**/data/boundaries/BCFWA/echoscreen_fraser_nechako.geojson', (route) =>
    fail ? route.fulfill({ status: 503, body: 'Unavailable' }) : route.continue(),
  )
  await page.goto('/dev/nechako/portal')
  await expect(page.getByText('Map preview unavailable', { exact: true })).toBeVisible()
  fail = false
  await page.getByRole('button', { name: 'Retry preview', exact: true }).click()
  await expect(page.locator('[data-nechako-portal-map]')).toBeVisible()
})
