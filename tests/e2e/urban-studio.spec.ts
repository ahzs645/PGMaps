import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({
  serviceWorkers: 'block',
  viewport: { width: 1366, height: 860 },
  contextOptions: { reducedMotion: 'reduce' },
  actionTimeout: 15_000,
})
test.setTimeout(90_000)

// Exercise the shipped campus, street graph and basemap with no online services.
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin
  await page.route(
    (url) => /^https?:$/.test(url.protocol) && url.origin !== origin,
    (route) => route.abort('blockedbyclient'),
  )
})

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([])
})

const views = { plan: 'Site plan', scan: 'Urban scan', street: 'Street design', landform: 'Landform' }
type View = keyof typeof views
const tab = (page: Page, view: View) =>
  page.getByRole('tablist', { name: 'Urban studio view' }).getByRole('tab', { name: views[view], exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const drawing = (page: Page) => page.getByRole('group', { name: 'Drawing controls' })
const buildingCounts = (page: Page) =>
  page
    .getByRole('table', { name: 'Existing and proposed buildings' })
    .getByRole('row', { name: /^Buildings\b/ })
    .getByRole('cell')

async function expand(page: Page, heading: string) {
  const disclosure = page
    .getByRole('button', { name: new RegExp(`^${heading}\\b`) })
    .and(page.locator('[aria-expanded]'))
  if ((await disclosure.getAttribute('aria-expanded')) !== 'true') await disclosure.click()
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true')
}

async function enterNumber(page: Page, name: string, value: number) {
  const input = page.getByRole('spinbutton', { name, exact: true })
  await input.fill(String(value))
  await input.press('Enter')
}

async function drawPair(page: Page, touch = false) {
  await expect(drawing(page)).toBeVisible()
  const map = page.locator('canvas.maplibregl-canvas')
  const box = (await map.boundingBox())!
  for (const fraction of [0.42, 0.58]) {
    const position = { x: box.width * fraction, y: box.height * fraction }
    if (touch) await map.tap({ position })
    else await map.click({ position })
    if (fraction === 0.42) await expect(button(page, 'Undo last point')).toBeEnabled()
  }
  await expect(drawing(page)).toBeHidden()
}

async function openFromLibrary(page: Page, view: View) {
  await page.goto('/dev')
  const path = `/dev/urban?view=${view}`
  const link = page.getByRole('link', { name: views[view], exact: true })
  await expect(link).toHaveAttribute('href', path)
  await link.click()
  await expect(page).toHaveURL(path)
  await expect(tab(page, view)).toHaveAttribute('aria-selected', 'true')
}

async function download(page: Page, control: Locator) {
  const pending = page.waitForEvent('download')
  await control.click()
  const result = await pending
  return { name: result.suggestedFilename(), text: await readFile(await result.path(), 'utf8') }
}

async function downloadDrawing(page: Page, control: Locator) {
  const svg = await download(page, control)
  expect(svg.name).toMatch(/\.svg$/)
  const labels = await page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
    if (
      doc.documentElement.localName !== 'svg' ||
      doc.querySelector('parsererror') ||
      !doc.querySelector('path,polygon')
    )
      return null
    return Array.from(doc.querySelectorAll('text'), (node) => node.textContent?.trim())
  }, svg.text)
  expect(labels, 'Expected a valid SVG drawing with paths or polygons').not.toBeNull()
  return { name: svg.name, labels }
}

// Inspect MapLibre like forestry-road-design.spec.ts. Reading the evaluated paint catches
// a map that has stopped reacting to the sidebar even if the controls still update.
async function mapState(page: Page) {
  return page.evaluate(() => {
    const container = document.querySelector('.maplibregl-map')
    if (!container) return null
    const key = Object.keys(container).find((name) => name.startsWith('__reactFiber$'))
    if (!key) return null
    type MapInstance = import('maplibre-gl').Map
    type Hook = { memoizedState?: { current?: MapInstance } | MapInstance; next?: Hook }
    type Fiber = { memoizedState?: Hook; return?: Fiber }
    let fiber = (container as unknown as Record<string, Fiber>)[key]
    for (let depth = 0; fiber && depth < 200; depth++, fiber = fiber.return!) {
      for (let hook = fiber.memoizedState, count = 0; hook && count < 40; hook = hook.next, count++) {
        const value = hook.memoizedState
        const map =
          value && typeof value === 'object' && 'current' in value ? value.current : (value as MapInstance | undefined)
        if (typeof map?.queryRenderedFeatures !== 'function' || !map.loaded() || map.isMoving()) continue
        const rendered = map.queryRenderedFeatures()
        const visible = new Set<string>()
        for (const { properties, layer } of rendered) {
          const kind = properties.kind ?? properties.role
          if (typeof kind === 'string') visible.add(`${layer.type}:${kind}`)
        }
        const buildings = rendered.filter((feature) => feature.properties.studioLayer === 'building')
        const colours = new Set<string>()
        const heights = new Set<number>()
        const extrusions = new Set<number>()
        for (const { layer, properties } of buildings) {
          if (layer.type === 'fill') {
            colours.add(JSON.stringify(layer.paint?.['fill-color']))
            heights.add(Number(properties.heightM))
          } else if (layer.type === 'fill-extrusion') {
            extrusions.add(Number(layer.paint?.['fill-extrusion-height']))
          }
        }
        const rasters = map
          .getStyle()
          .layers.filter(
            (layer) =>
              layer.type === 'raster' && layer.source !== 'flatten-hillshade' && layer.layout?.visibility !== 'none',
          )
        return {
          colours: [...colours].sort(),
          heights: [...heights],
          extrusions: [...extrusions],
          pitch: map.getPitch(),
          rasters: rasters.length,
          visible: [...visible],
          serviceStops: rendered.some(
            ({ source, properties }) => source === 'circle-shared-urban-nearby-services' && properties.kind === 'stops',
          ),
          streetBands: rendered.some(
            ({ properties, layer }) => properties.studioLayer === 'street-band' && layer.type === 'fill',
          ),
          shade: rendered.some(({ source, layer }) => source === 'fill-shared-urban-shade' && layer.type === 'fill'),
        }
      }
    }
    return null
  })
}

async function waitForPlan(page: Page) {
  // Software WebGL and the local street graph can finish well after the sidebar mounts.
  await expect
    .poll(async () => (await mapState(page))?.heights.length ?? 0, {
      message: 'Waiting for building footprints on the loaded map',
      timeout: 30_000,
    })
    .toBeGreaterThan(0)
}

async function expectFeatures(page: Page, ...features: string[]) {
  await expect.poll(async () => (await mapState(page))?.visible).toEqual(expect.arrayContaining(features))
}

async function addCentralBlock(page: Page, height: number) {
  await waitForPlan(page)
  await button(page, 'Place block').click()
  await button(page, 'Add map centre').click()
  await enterNumber(page, 'Height', height)
  await expect.poll(async () => (await mapState(page))?.heights.includes(height)).toBe(true)
  await expect(button(page, 'Undo')).toBeEnabled()
}

test('a drawn site narrows the scan, and undo restores the original area', async ({ page }) => {
  await page.goto('/dev/urban?view=unknown')
  await expect(tab(page, 'plan')).toHaveAttribute('aria-selected', 'true')
  await waitForPlan(page)
  await tab(page, 'plan').press('ArrowRight')
  await expect(tab(page, 'scan')).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL(/view=scan/)
  const count = buildingCounts(page).first()
  const before = Number(await count.innerText())
  expect(before).toBeGreaterThan(0)
  await page.goBack()
  await expect(tab(page, 'plan')).toHaveAttribute('aria-selected', 'true')
  await expand(page, 'Study area')
  await button(page, 'Rectangle').click()
  await drawPair(page)
  await tab(page, 'scan').click()
  await expect.poll(async () => Number(await count.innerText())).toBeLessThan(before)
  await button(page, 'Undo').click()
  await expect(count).toHaveText(String(before))
})

test('site plan updates painted colours and switches between flat footprints and extruded heights', async ({
  page,
}) => {
  await openFromLibrary(page, 'plan')
  await waitForPlan(page)
  const colours = page.getByRole('combobox', { name: 'Colour buildings by' })
  await colours.selectOption('change')
  await expect.poll(async () => (await mapState(page))?.colours.length).toBe(1)
  await colours.selectOption('height')
  await expect.poll(async () => (await mapState(page))?.colours.length ?? 0).toBeGreaterThan(1)

  const hasExtrusions = async () => {
    const state = await mapState(page)
    return state && state.pitch > 0 && state.extrusions.some((height) => height > 0)
  }
  await button(page, '3D').click()
  await expect.poll(hasExtrusions).toBe(true)
  await tab(page, 'street').click()
  await expect(page.getByRole('group', { name: 'Street view', exact: true })).toBeVisible()
  await tab(page, 'plan').click()
  await expect(button(page, '3D')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(hasExtrusions).toBe(true)
  await button(page, '2D').click()
  await expect.poll(() => mapState(page)).toMatchObject({ pitch: 0, extrusions: [] })
  await waitForPlan(page)
})

test('proposed block edits reach the map, change the scan and round-trip in project files', async ({ page }) => {
  await openFromLibrary(page, 'scan')
  await waitForPlan(page)
  const counts = buildingCounts(page)
  const existing = Number(await counts.first().innerText())
  expect(existing).toBeGreaterThan(0)
  await tab(page, 'plan').click()
  await button(page, 'Place block').click()
  await expect(drawing(page)).toBeVisible()
  await page.locator('canvas.maplibregl-canvas').click()
  await expect(drawing(page)).toBeHidden()
  const height = page.getByRole('spinbutton', { name: 'Height', exact: true })
  await height.fill('37')
  await height.press('Enter')
  const hasEdit = async () => (await mapState(page))?.heights.includes(37)
  await expect.poll(hasEdit).toBe(true)
  await button(page, 'Undo').click()
  await expect.poll(hasEdit).toBe(false)
  await button(page, 'Redo').click()
  await expect.poll(hasEdit).toBe(true)

  await page.getByRole('slider', { name: 'Section cut' }).press('ArrowRight')
  const section = await downloadDrawing(page, button(page, 'Download plan and section SVG'))
  expect(section.name).toMatch(/-section-51\.svg$/)
  expect(section.labels).toContain('Plan · north up')
  expect(section.labels).toContain('Section · 37 m')

  await button(page, 'Dismiss selection').click()
  await tab(page, 'scan').click()
  await waitForPlan(page)
  // The editor frames the newly placed block. Pick it from the scan and return to its editor.
  await page.locator('canvas.maplibregl-canvas').click()
  await button(page, 'Site plan').click()
  await expect(height).toHaveValue('37')
  await tab(page, 'scan').click()
  await expect(counts.nth(0)).toHaveText(String(existing))
  await expect(counts.nth(1)).toHaveText(String(existing + 1))
  const report = await download(page, button(page, 'Download site CSV'))
  expect(report.name).toBe('urban-scan.csv')
  expect(report.text).toContain(`"Buildings","records","${existing}","${existing + 1}","1"`)
  await expand(page, 'Project files')
  await button(page, 'Save project').click()
  const file = await download(page, button(page, 'Export project JSON'))
  expect(file.name).toMatch(/\.json$/)
  expect(JSON.parse(file.text)).toMatchObject({
    format: 'urban-studio-v1',
    scenario: { proposed: expect.arrayContaining([expect.objectContaining({ heightM: 37, source: 'Design' })]) },
  })
  const geo = await download(page, button(page, 'Export GeoJSON'))
  const data = JSON.parse(geo.text) as GeoJSON.FeatureCollection
  expect(data.type).toBe('FeatureCollection')
  expect(data.features.some((f) => f.properties?.heightM === 37)).toBe(true)
  await button(page, 'Undo').click()
  await expect.poll(hasEdit).toBe(false)
  await button(page, 'Load project').click()
  await expect.poll(hasEdit).toBe(true)

  const input = page.getByLabel('Import project JSON', { exact: true })
  await input.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(page.getByText('Choose an Urban studio project JSON file.')).toBeVisible()
  await expect.poll(hasEdit).toBe(true)
  await page.reload()
  await expand(page, 'Project files')
  await expect(input).toBeEnabled()
  await input.setInputFiles({ name: file.name, mimeType: 'application/json', buffer: Buffer.from(file.text) })
  await expect.poll(hasEdit).toBe(true)
})

test('switching via Urban tools preserves a new block in paired plans and the site model', async ({ page }) => {
  await page.goto('/dev/urban?view=plan')
  await addCentralBlock(page, 31)

  await button(page, 'Urban tools').click()
  const tools = page.getByRole('dialog', { name: 'Urban tools' })
  const search = tools.getByLabel('Find a tool')
  await search.fill('Travel times')
  await expect(tools.getByRole('button', { name: 'Site plan' })).toBeHidden()
  const travel = tools.getByRole('link', { name: 'Travel times' })
  await expect(travel).toHaveAttribute('href', '/dev/transit')
  await expect(travel).toHaveAttribute('target', '_blank')
  await search.clear()
  await tools.getByRole('button', { name: 'Site plan' }).press('ArrowDown')
  const scan = tools.getByRole('button', { name: 'Urban scan' })
  await expect(scan).toBeFocused()
  await scan.press('Enter')
  await expect(tab(page, 'scan')).toHaveAttribute('aria-selected', 'true')
  await expect(button(page, 'Undo')).toBeEnabled()
  const counts = buildingCounts(page)
  await expect(counts.first()).toHaveText(/^[1-9]\d*$/)
  const existing = Number(await counts.first().innerText())
  await expect(counts.nth(1)).toHaveText(String(existing + 1))

  await button(page, 'Compare footprint plans').click()
  const divider = page.getByRole('slider', { name: 'Compare Existing and Proposed' })
  await divider.press('Home')
  await expect(divider).toHaveAttribute('aria-valuenow', '0')
  await divider.press('End')
  await expect(divider).toHaveAttribute('aria-valuenow', '100')
  const paired = await downloadDrawing(page, button(page, 'Download paired plans SVG'))
  expect(paired.labels).toContain(`Existing · ${existing} footprints`)
  expect(paired.labels).toContain(`Proposed · ${existing + 1} footprints`)
  await page.keyboard.press('Escape')

  await expand(page, 'Project files')
  const model = await download(page, button(page, 'Export site model OBJ'))
  expect(model.name).toBe('urban-proposed.obj')
  expect(model.text).toMatch(/^o Site_boundary$/m)
  expect(model.text).toMatch(/^v \S+ \S+ 31$/m)
  expect(model.text).toMatch(/^f \d+ \d+ \d+$/m)
})

test('an imported footprint stays selectable and exportable after rejecting a crossing polygon', async ({ page }) => {
  await page.goto('/dev/urban?view=plan')
  await waitForPlan(page)
  await expand(page, 'Project files')
  const input = page.getByLabel('Import building footprints', { exact: true })
  const sw = [-122.8147, 53.8929]
  const se = [-122.8143, 53.8929]
  const ne = [-122.8143, 53.8931]
  const nw = [-122.8147, 53.8931]
  const upload = (ring: GeoJSON.Position[]) => {
    const data: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Corner store', height: 17, storeys: 5, use: 'Retail' },
          geometry: { type: 'Polygon', coordinates: [ring] },
        },
        { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: sw } },
      ],
    }
    return input.setInputFiles({
      name: 'parcels.geojson',
      mimeType: 'application/geo+json',
      buffer: Buffer.from(JSON.stringify(data)),
    })
  }

  const valid = [sw, se, ne, nw, sw]
  await upload(valid)
  await expect(page.getByText('Loaded 1 footprint. Skipped 1 other record.')).toBeVisible()
  await expect.poll(async () => (await mapState(page))?.heights).toEqual([17])
  // The two lobes have different sizes, so the area check alone cannot detect this crossing.
  await upload([sw, ne, [-122.8148, 53.8931], se, sw])
  await expect(page.getByText(/Polygon edges cannot cross/)).toBeVisible()
  const geo = await download(page, button(page, 'Export GeoJSON'))
  const data = JSON.parse(geo.text) as GeoJSON.FeatureCollection
  const buildings = data.features.filter((f) => f.properties?.studioLayer === 'building')
  expect(buildings).toHaveLength(1)
  expect(buildings[0]).toMatchObject({
    properties: { name: 'Corner store', heightM: 17, floors: 5, use: 'Retail' },
    geometry: { type: 'Polygon', coordinates: [valid] },
  })
  await page.locator('canvas.maplibregl-canvas').click()
  await expect(page.getByRole('spinbutton', { name: 'Height', exact: true })).toHaveValue('17')
  await expect(page.getByRole('spinbutton', { name: 'Floors', exact: true })).toHaveValue('5')
})

test('travel access renders local streets and exports the network for the selected mode and duration', async ({
  page,
}) => {
  await openFromLibrary(page, 'scan')
  await expand(page, 'Travel access')
  await button(page, 'Show reachable streets').click()
  await expect(page.getByText(/^Fastest ·/)).toHaveCount(3)
  await button(page, 'Fit streets').click()
  await expectFeatures(page, 'line:link', 'line:assumed_walk', 'line:final_walk', 'circle:destination')
  const exportButton = button(page, 'Export access GeoJSON')
  const walk = JSON.parse((await download(page, exportButton)).text)
  expect(walk.metadata).toMatchObject({
    mode: 'walk',
    minutes: 10,
    destination_counts: { retail: 1, education: 1, stops: 1 },
  })
  const legs = walk.features.filter((f: GeoJSON.Feature) => f.properties?.kind === 'final_walk')
  expect(legs).toHaveLength(3)
  expect(legs.every((f: GeoJSON.Feature) => f.geometry.type === 'LineString' && f.properties?.minutes > 0)).toBe(true)
  await button(page, 'Cycle').click()
  await page.getByRole('slider', { name: 'Travel time' }).press('Home')
  const result = await download(page, exportButton)
  const { metadata, features } = JSON.parse(result.text)
  expect(metadata).toMatchObject({
    mode: 'bike',
    minutes: 5,
    destination_counts: { retail: 1, education: 2, stops: 1 },
  })
  expect(metadata.link_count).toBeGreaterThan(0)
  expect(features.filter((f: GeoJSON.Feature) => f.properties?.kind === 'link')).toHaveLength(metadata.link_count)
  expect(features.filter((f: GeoJSON.Feature) => f.properties?.kind === 'destination')).toHaveLength(4)
  await button(page, 'Show reachable streets').click()
  await expect.poll(async () => (await mapState(page))?.visible.includes('line:link')).toBe(false)
})

test('a two-point sightline crosses a proposed block above the existing roofs', async ({ page }) => {
  await page.goto('/dev/urban?view=plan')
  await addCentralBlock(page, 31)
  await button(page, 'Frame study area').click()
  await tab(page, 'scan').click()
  await expand(page, 'Sightlines')
  // The campus roofs are below 25 m. Only the new block reaches the chosen sightline.
  await enterNumber(page, 'Eye height', 25)
  await enterNumber(page, 'Target height', 25)
  await button(page, 'Draw sightline').click()
  await drawPair(page)
  await expectFeatures(page, 'circle:observer', 'circle:target', 'line:in_site', 'line:blocked')
  const output = await download(page, button(page, 'Export sightline GeoJSON'))
  expect(output.name).toBe('urban-sightline.geojson')
  const { metadata, features } = JSON.parse(output.text)
  expect(metadata.distance_m).toBeGreaterThan(0)
  expect(metadata.in_site_m).toBeCloseTo(metadata.distance_m)
  expect(metadata.results).toMatchObject([
    { scenario: 'existing', status: 'none', first_blocker_id: null },
    { scenario: 'proposed', status: 'blocked', first_blocker_id: expect.any(String) },
  ])
  const blocked = features.find((f: GeoJSON.Feature) => f.properties?.kind === 'blocked')
  expect(blocked.properties).toMatchObject({
    scenario: 'proposed',
    height_m: 31,
    building_id: metadata.results[1].first_blocker_id,
  })
  await button(page, 'Existing').click()
  await expect(page.getByRole('img', { name: /^Existing section/ })).toBeVisible()
  await expect.poll(async () => (await mapState(page))?.visible.includes('line:blocked')).toBe(false)
  await button(page, 'Clear sightline').click()
  await expect.poll(async () => (await mapState(page))?.visible.includes('line:ray')).toBe(false)
})

test('Civic sites loads flood areas on demand and reports unknown coverage outside the city', async ({ page }) => {
  const flood = '/data/citypg/ocp_2025_flood_hazard.geojson'
  let requested = false
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith(flood)) requested = true
  })
  await page.goto('/dev/urban?view=scan')
  await expand(page, 'Study area')
  await button(page, 'Civic sites').click()
  await expect(page.getByText(/City civic facilities only/)).toBeVisible()
  await expand(page, 'Site constraints')
  expect(requested).toBe(false)
  await button(page, 'Show planning areas').click()
  const exportButton = button(page, 'Export constraints GeoJSON')
  await expect(exportButton).toBeVisible()
  expect(requested).toBe(true)
  await expectFeatures(page, 'fill:planning_overlap')
  const result = await download(page, exportButton)
  expect(result.name).toBe('urban-flood-constraints.geojson')
  const { metadata, features } = JSON.parse(result.text)
  expect(metadata).toMatchObject({ local_snapshot: flood, coverage: 'full' })
  expect(metadata.overlap_m2).toBeGreaterThan(0)
  expect(metadata.share_of_site).toBeCloseTo(metadata.overlap_m2 / metadata.site_area_m2)
  const overlap = features.find((f: GeoJSON.Feature) => f.properties?.kind === 'planning_overlap')
  expect(overlap.geometry.type).toBe('MultiPolygon')
  expect(overlap.properties.area_m2).toBeCloseTo(metadata.overlap_m2)

  await expand(page, 'Study area')
  await button(page, 'Size').click()
  await enterNumber(page, 'Longitude', -121)
  await button(page, 'Apply area').click()
  await expect(page.getByText(/outside the Prince George municipal boundary/)).toBeVisible()
  await expect(exportButton).toBeHidden()
})

test('nearby services loads local schedules on demand and exports only points within the radius', async ({ page }) => {
  let requestedSchedule = false
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/prince_george_gtfs_summary.json')) requestedSchedule = true
  })
  await page.goto('/dev/urban?view=scan')
  await expect(tab(page, 'scan')).toHaveAttribute('aria-selected', 'true')
  await waitForPlan(page)
  await expand(page, 'Nearby services')
  const visible = async () => (await mapState(page))?.serviceStops
  await expect.poll(visible).toBe(false)
  expect(requestedSchedule).toBe(false)

  await button(page, 'Show nearby services').click()
  await expect(page.getByText(/GTFS matched/)).toBeVisible()
  expect(requestedSchedule).toBe(true)
  await button(page, 'Fit radius').click()
  await expect.poll(visible).toBe(true)
  const exportButton = button(page, 'Export services GeoJSON')
  const { metadata, features } = JSON.parse((await download(page, exportButton)).text)
  expect(metadata.radius_m).toBe(1000)
  expect(metadata.matched_stops).toBeGreaterThan(0)
  const stops = features.filter((f: GeoJSON.Feature) => f.properties?.kind === 'stops')
  expect(stops).toHaveLength(metadata.stops)
  expect(stops.filter((f: GeoJSON.Feature) => f.properties?.weekday_calls != null)).toHaveLength(metadata.matched_stops)

  await page.getByRole('slider', { name: 'Search radius' }).press('Home')
  const smaller = JSON.parse((await download(page, exportButton)).text)
  expect(smaller.metadata.radius_m).toBe(400)
  expect(smaller.features.every((f: GeoJSON.Feature) => f.properties?.distance_m <= 400)).toBe(true)
  await button(page, 'Show nearby services').click()
  await expect(exportButton).toBeHidden()
  await expect.poll(visible).toBe(false)
})

test('sun and shade calculates the visible ground shadow and clears it at night', async ({ page }) => {
  await page.goto('/dev/urban?view=plan')
  await expect(tab(page, 'plan')).toHaveAttribute('aria-selected', 'true')
  await waitForPlan(page)
  const shaded = async () => (await mapState(page))?.shade
  await expect.poll(shaded).toBe(false)
  await expand(page, 'Sun and shade')
  await button(page, 'Show building shadows').click()
  await button(page, 'Manual').click()
  await expect.poll(shaded).toBe(true)
  const exportButton = button(page, 'Export shade GeoJSON')
  const result = await download(page, exportButton)
  const { metadata, features } = JSON.parse(result.text)
  expect(metadata).toMatchObject({
    scenario: 'Proposal',
    sun_azimuth_deg: 225,
    sun_elevation_deg: 35,
    local_time: null,
  })
  expect(metadata.shaded_m2).toBeGreaterThan(0)
  expect(metadata.shaded_m2).toBeLessThanOrEqual(metadata.open_m2)
  expect(features[0].geometry.type).toBe('MultiPolygon')
  expect(features[0].geometry.coordinates.length).toBeGreaterThan(0)

  await button(page, 'Date and time').click()
  await page.getByRole('slider', { name: 'Time of day' }).press('Home')
  await expect(page.getByText(/below the horizon/)).toBeVisible()
  await expect(exportButton).toBeHidden()
  await expect.poll(shaded).toBe(false)
})

test('street width fitting updates each drawing view and the placed site geometry', async ({ page }) => {
  await openFromLibrary(page, 'street')
  const width = page.getByRole('spinbutton', { name: /^Right-of-way/ })
  await width.fill('26')
  await width.press('Enter')
  await button(page, 'Fit to width').click()
  const controls = page.getByRole('group', { name: 'Street view', exact: true })
  for (const [name, view] of Object.entries({
    Section: 'section',
    Plan: 'plan',
    Axonometric: 'axonometric',
    'Eye level': 'perspective',
  })) {
    await controls.getByRole('button', { name, exact: true }).click()
    const drawing = page.locator(`svg[data-street-drawing="${view}"]`)
    await expect(drawing).toBeVisible()
    await expect.poll(async () => Number(await drawing.getAttribute('data-street-width'))).toBeCloseTo(26)
  }
  await button(page, 'Export street drawing').click()
  await downloadDrawing(page, page.getByRole('menuitem', { name: 'SVG drawing' }))
  await button(page, 'Place on site').click()
  await expect(tab(page, 'plan')).toHaveAttribute('aria-selected', 'true')
  await waitForPlan(page)
  await drawPair(page)
  const placed = async () => (await mapState(page))?.streetBands
  await expect.poll(placed).toBe(true)
  await expand(page, 'Project files')
  const geo = await download(page, button(page, 'Export GeoJSON'))
  const data = JSON.parse(geo.text) as GeoJSON.FeatureCollection
  const bands = data.features.filter(({ properties }) => properties?.studioLayer === 'street-band')
  expect(bands.length).toBeGreaterThan(1)
  expect(bands.every(({ geometry }) => geometry.type === 'Polygon')).toBe(true)
  expect(bands.reduce((sum, { properties }) => sum + properties?.widthM, 0)).toBeCloseTo(26)
  await button(page, 'Existing').click()
  await expect.poll(placed).toBe(false)
  await button(page, 'Proposed').click()
  await expect.poll(placed).toBe(true)
})

test('landform paints the local elevation grid and exports contour geometry', async ({ page }) => {
  await openFromLibrary(page, 'landform')
  const source = page.getByLabel('Elevation source', { exact: true })
  await expect(source).toHaveValue('plots')
  await button(page, 'Elevation').click()
  await expect.poll(async () => (await mapState(page))?.rasters).toBe(2)
  await button(page, 'Slope').click()
  await expect.poll(async () => (await mapState(page))?.rasters).toBe(1)
  const contours = await download(page, button(page, 'Contour GeoJSON'))
  const data = JSON.parse(contours.text) as GeoJSON.FeatureCollection
  expect(data.type).toBe('FeatureCollection')
  expect(data.features.length).toBeGreaterThan(0)
  expect(data.features[0].geometry.type).toMatch(/LineString$/)
  expect(data.features[0].properties).toMatchObject({ source_name: 'UNBC plot medians · 50 m', source_grid_m: 50 })
  await source.selectOption('demo')
  await button(page, 'Draw profile').click()
  await drawPair(page)
  const profile = await download(page, button(page, 'Profile CSV'))
  expect(profile.text).toContain('"Distance (m)","Longitude","Latitude","Elevation (m)"')
  expect(profile.text).toContain('Synthetic hillside')
  expect(profile.text.trim().split('\n').length).toBeGreaterThan(3)
})

test('Landform drainage moves the pour point and exports the supported area and upstream cells', async ({ page }) => {
  await page.goto('/dev/urban?view=landform')
  await expect(page.getByLabel('Elevation source', { exact: true })).toHaveValue('plots')
  await expand(page, 'Drainage')
  await page.getByRole('combobox', { name: 'Minimum contributing area' }).selectOption('0.5')
  await button(page, 'Outlet basins').click()
  await page.getByRole('combobox', { name: 'Snap radius' }).selectOption('2')
  await expectFeatures(page, 'circle:outlet', 'fill:watershed')

  const trace = async (action: string, fraction: number) => {
    await button(page, action).click()
    await expect(drawing(page)).toBeVisible()
    const map = page.locator('canvas.maplibregl-canvas')
    const box = (await map.boundingBox())!
    await map.click({ position: { x: box.width * fraction, y: box.height / 2 } })
    await expect(drawing(page)).toBeHidden()
    await expectFeatures(page, 'circle:pour-point')
    const output = await download(page, button(page, 'Drainage GeoJSON'))
    expect(output.name).toBe('plots-drainage.geojson')
    const data = JSON.parse(output.text) as GeoJSON.FeatureCollection
    expect(data.type).toBe('FeatureCollection')
    const point = data.features.find((f) => f.properties?.role === 'pour-point')
    expect(point?.geometry.type).toBe('Point')
    return { features: data.features, point: point!.properties! }
  }
  const first = await trace('Trace catchment', 0.5)
  const { features, point } = await trace('Move point', 0.56)
  expect(point.requested).not.toEqual(first.point.requested)
  expect(point.snappedDistanceM).toBeLessThanOrEqual(point.snapRadiusM)
  expect(new Set(features.map((f) => f.properties?.role))).toEqual(
    new Set(['flow-path', 'outlet', 'watershed', 'catchment', 'pour-point']),
  )
  const catchment = features.find((f) => f.properties?.role === 'catchment')
  expect(catchment?.geometry.type).toMatch(/Polygon$/)
  const basin = catchment!.properties!
  expect(basin).toMatchObject({ source_name: 'UNBC plot medians · 50 m', source_grid_m: 50, surface: 'preview' })
  expect(basin.supported_area_m2).toBeGreaterThan(0)
  expect(basin.threshold_m2).toBeCloseTo(basin.supported_area_m2 * 0.005)
  expect(basin.cells).toBeGreaterThan(0)
  expect(basin.areaHa).toBeCloseTo(point.areaHa)
  expect(basin.areaHa * 10000).toBeCloseTo(basin.cells * basin.preview_width_m * basin.preview_height_m)
  await button(page, 'Clear point').click()
  await expect.poll(async () => (await mapState(page))?.visible.includes('circle:pour-point')).toBe(false)
})

test.describe('mobile studio', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('the Dev card and sheet give access to every workspace at phone width', async ({ page }) => {
    await page.goto('/dev')
    const link = page.getByRole('link', { name: 'Open Urban studio', exact: true })
    await expect(link).toHaveAttribute('href', '/dev/urban')
    await link.tap()
    await expect(button(page, 'Main menu')).toHaveText('Urban studio')
    await waitForPlan(page)
    const handle = page.getByRole('separator', { name: 'Drag to resize sheet' })
    await handle.press('End')
    await expect(handle).toHaveAttribute('aria-valuenow', '2')
    await expect(tab(page, 'plan')).toHaveAttribute('aria-selected', 'true')

    for (const view of ['scan', 'street', 'landform', 'plan'] as const) {
      await tab(page, view).tap()
      await expect(tab(page, view)).toHaveAttribute('aria-selected', 'true')
      await expect
        .poll(() =>
          page.evaluate(() => {
            const sidebar = document.querySelector('[data-map-sidebar-scroll]')!
            return document.documentElement.scrollWidth <= innerWidth && sidebar.scrollWidth <= sidebar.clientWidth + 1
          }),
        )
        .toBe(true)
    }
    await expand(page, 'Study area')
    const area = page.getByLabel('Study area size', { exact: true })
    const before = await area.innerText()
    await button(page, 'Circle').tap()
    await expect(handle).toBeHidden()
    await waitForPlan(page)
    await drawPair(page, true)
    await expect(handle).toHaveAttribute('aria-valuenow', '0')
    await handle.press('End')
    await expand(page, 'Study area')
    await expect(area).toBeVisible()
    await expect(area).not.toHaveText(before)
  })
})

test('missing satellite tiles offer a local map without losing visible footprints', async ({ page }) => {
  await openFromLibrary(page, 'plan')
  await expect.poll(async () => (await mapState(page))?.heights.length ?? 0).toBeGreaterThan(0)
  await expand(page, 'Map layers')
  await button(page, 'Satellite').click()
  await expect(page.getByText(/Some satellite tiles could not load/)).toBeVisible()
  await button(page, 'Use local map').click()
  await expect(button(page, 'Use local map')).toBeHidden()
  await expect.poll(async () => (await mapState(page))?.heights.length ?? 0).toBeGreaterThan(0)
  await expect.poll(async () => (await mapState(page))?.rasters).toBe(0)
})

test('tool search opens a specific panel, preserves the URL context and handles a delayed terrain panel', async ({
  page,
}) => {
  await page.goto('/dev/urban?view=plan&source=test')
  await button(page, 'Urban tools').click()
  const search = page.getByLabel('Find a tool')
  await search.fill('line of sight')
  await expect(page.getByText('Open Sightlines', { exact: true })).toBeVisible()
  await search.press('Enter')
  await expect(tab(page, 'scan')).toHaveAttribute('aria-selected', 'true')
  const sightlines = button(page, 'Sightlines')
  await expect(sightlines).toHaveAttribute('aria-expanded', 'true')
  await expect(sightlines).toBeInViewport()
  expect(new URL(page.url()).searchParams.get('source')).toBe('test')
  expect(new URL(page.url()).searchParams.get('tool')).toBe('sightlines')
  await sightlines.click()
  await expect(sightlines).toHaveAttribute('aria-expanded', 'false')
  await tab(page, 'street').click()
  expect(new URL(page.url()).searchParams.has('tool')).toBe(false)
  await page.goBack()
  await expect(sightlines).toHaveAttribute('aria-expanded', 'true')
  await page.goto('/dev/urban?tool=drainage')
  await expect(tab(page, 'landform')).toHaveAttribute('aria-selected', 'true')
  await expect(button(page, 'Drainage')).toHaveAttribute('aria-expanded', 'true')
  await expect(button(page, 'Drainage')).toBeInViewport()
})
