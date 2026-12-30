import { choose, expectSelected } from './styled-select'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { encode } from 'fast-png'
import { graphs, openFigure } from './figure-menu'

test.use({ serviceWorkers: 'block', contextOptions: { reducedMotion: 'reduce' }, deviceScaleFactor: 0.5 })
test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  // Deterministic imagery and flat Terrarium tiles. Keep the real MapLibre camera.
  const data = new Uint8Array(256 * 256 * 3).fill(128)
  const tile = Buffer.from(encode({ width: 256, height: 256, data, channels: 3 }))
  for (const pattern of ['**/World_Imagery/MapServer/tile/**', '**/elevation-tiles-prod/terrarium/**']) {
    await page.route(pattern, (route) => route.fulfill({ contentType: 'image/png', body: tile }))
  }
})

async function expectWestRidgeMarker(page: Page) {
  // The lazy route loads its surveys and mounts MapLibre after document load.
  const fire = page.getByRole('button', { name: 'Wildfire, High risk, West ridge', exact: true })
  await expect(fire).toBeVisible()
  return fire
}

async function pinWestRidge(page: Page) {
  // The preview follows its marker and closes on mouseleave. Wait for the initial camera and terrain first.
  const fire = await expectWestRidgeMarker(page)
  await expect
    .poll(() => lineState(page), { timeout: 35_000 })
    .toMatchObject({ pitch: 46, conductors: true, settled: true })
  await expect(fire).toBeInViewport()
  await fire.hover()
  await page.getByRole('button', { name: 'Pin reading', exact: true }).click()
}

test('marker, card and sidebar follow one simulated reading', async ({ page }) => {
  // Rebuild the WebGL map after visiting the screening view.
  test.slow()
  await page.goto('/dev/corridor?view=mcbride')
  const sidebar = page.getByRole('complementary')
  // On return the pointer may also open a hover preview for a different marker.
  const pinned = page.getByRole('group').filter({
    has: page.getByRole('button', { name: 'Unpin reading', exact: true, pressed: true }),
  })
  const flyTo = pinned.getByRole('button', { name: 'Fly to', exact: true })
  await pinWestRidge(page)
  await page.mouse.move(0, 0)
  await flyTo.click()
  await expect(sidebar.getByText('Burn area')).toBeVisible()
  await expect(sidebar.getByText('34', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Unpin reading' })).toBeInViewport()
  const slider = page.getByRole('slider', { name: 'Simulation time' })
  await slider.press('End')
  await expect(sidebar.getByText('102', { exact: true })).toBeVisible()
  await sidebar.getByRole('button', { name: 'Acknowledge' }).click()
  await sidebar.getByRole('button', { name: 'Create mission' }).click()
  const dialog = page.getByRole('dialog')
  await choose(dialog.getByLabel('Inspection method'), { label: 'Field inspection' })
  await dialog.getByRole('button', { name: 'Plan mission' }).click()
  await expect(sidebar.getByText(/Field inspection/)).toBeVisible()
  await sidebar.getByRole('button', { name: 'Back to overview' }).click()
  await expect(sidebar.getByText('Fire perimeter expanding')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Unpin reading' })).toBeVisible()
  const at = await slider.getAttribute('aria-valuenow')
  expect(at).toBeTruthy()
  await choose(page.getByRole('combobox', { name: 'Corridor view' }), 'screening')
  await expect(page.getByRole('heading', { name: 'Wind & solar', exact: true })).toBeVisible()
  await page.goBack()
  await expect(slider).toHaveAttribute('aria-valuenow', at!)
  await expect(page.getByRole('button', { name: 'Unpin reading' })).toBeVisible()
  await expect(pinned.getByText('West ridge', { exact: true })).toBeVisible()
  await expect(pinned.getByRole('button', { name: 'Acknowledged', pressed: true })).toBeVisible()
  await flyTo.click()
  await expect(sidebar.getByText('102', { exact: true })).toBeVisible()
  await expect(sidebar.getByText(/Field inspection/)).toBeVisible()
})

test('small screens keep the fly-to popup and timeline reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dev/corridor?view=mcbride')
  await expect(page.getByRole('complementary')).toHaveCount(0)
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Search conditions and assets' })
  await input.fill('Fraser crossing')
  await input.press('Enter')
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  const sidebar = page.getByRole('complementary')
  await expect(sidebar.getByText('River level')).toBeVisible()
  await sidebar.getByRole('button', { name: 'Close sidebar' }).click()
  const slider = page.getByRole('slider')
  await slider.click({ position: { x: 25, y: 20 } })
  await expect(slider).not.toHaveAttribute('aria-valuenow', '36')
  await page.getByRole('button', { name: 'Reset view' }).click()
  await expect(page.getByRole('button', { name: /Flooding, .*risk/ })).toBeInViewport()
  await choose(page.getByRole('combobox', { name: 'Corridor view' }), 'Corridor replay')
  await expect(page).toHaveURL('/dev/corridor')
  await expect(page).toHaveTitle('Corridor watch · PGMaps')
})

test('the tour visits different sites and yields to manual navigation', async ({ page }) => {
  await page.goto('/dev/corridor?view=mcbride')
  const sidebar = page.getByRole('complementary')
  await page.getByRole('button', { name: 'Start tour' }).click()
  await expect(sidebar.getByText('Burn area')).toBeVisible()
  await expect(sidebar.getByText('Clearance loss')).toBeVisible()
  const search = page.getByRole('textbox', { name: 'Search conditions and assets' })
  await search.fill('North slope')
  await search.press('Enter')
  await expect(sidebar.getByText('Displacement', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start tour' })).toBeVisible()
  await page.getByRole('button', { name: '3D terrain' }).click()
  await expect(page.getByRole('button', { name: '3D terrain' })).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => lineState(page)).toMatchObject({ route: true, conductors: false, alerts: 2 })
  await page.getByRole('button', { name: 'Map layers' }).click()
  await page.getByRole('button', { name: 'Transmission line' }).click()
  await expect.poll(() => lineState(page)).toMatchObject({ route: false, conductors: false })
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(page.getByRole('slider')).not.toHaveAttribute('aria-valuenow', '36')
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
})

// Check MapLibre's actual interleaved deck layer, independent of the sidebar.
function lineState(page: Page) {
  return page.evaluate(() => {
    const element = document.querySelector('.maplibregl-map')
    const key = element && Object.keys(element).find((k) => k.startsWith('__reactFiber$'))
    if (!element || !key) return null
    type MapState = import('maplibre-gl').Map & {
      __deck?: { props: { layers: { id: string; props: { data: { tint: number[] }[] } }[] } }
    }
    type Hook = { memoizedState?: MapState; next?: Hook }
    type Fiber = { memoizedState?: Hook; return?: Fiber; alternate?: Fiber }
    let node: Fiber | undefined = (element as unknown as Record<string, Fiber>)[key]
    for (; node; node = node.return) {
      for (const fiber of [node, node.alternate]) {
        for (let hook = fiber?.memoizedState; hook; hook = hook.next) {
          const map = hook.memoizedState
          if (typeof map?.getLayer !== 'function') continue
          const pg = Boolean(map.getSource('line-shared-prince-george'))
          const name = pg ? 'prince-george' : 'mcbride'
          const source = map.getSource('line-shared-' + name + '-alerts') as
            | import('maplibre-gl').GeoJSONSource
            | undefined
          const data = source?.serialize().data as GeoJSON.FeatureCollection | undefined
          const beams = map.__deck?.props.layers.find((layer) => layer.id === name + '-conductors')?.props.data
          const fit = map.__deck?.props.layers.find((layer) => layer.id === 'lidar-wire-fit')?.props.data
          const hotspotSource = map.getSource('circle-shared-fire-passes') as
            | import('maplibre-gl').GeoJSONSource
            | undefined
          const hotspots = hotspotSource?.serialize().data as GeoJSON.FeatureCollection | undefined
          return {
            trees: map.__deck?.props.layers.find((layer) => layer.id === 'lidar-canopy')?.props.data.length ?? 0,
            solid: Boolean(map.__deck?.props.layers.some((layer) => layer.id === 'inspection-tower')),
            fit: fit?.length ?? 0,
            visibleHotspots: hotspots?.features?.length,
            perimeter: Boolean(map.getSource('fill-shared-g30210')),
            route: Boolean(map.getSource('line-shared-' + name)),
            pg,
            gaps: map.__deck?.props.layers.find((layer) => layer.id === 'canopy-gaps')?.props.data.length ?? 0,
            lon: map.getCenter().lng,
            lat: map.getCenter().lat,
            bearing: Math.round(map.getBearing()) || 0,
            conductors: Boolean(map.getLayer('deck-layer-group-last') && beams?.length),
            red: beams?.some((b) => b.tint[1] === 88),
            alerts: data?.features?.length,
            pitch: Math.round(map.getPitch()),
            settled: !map.isMoving() && map.areTilesLoaded(),
          }
        }
      }
    }
    return null
  })
}

test('the selected span follows the timeline and both tower cameras', async ({ page }) => {
  await page.goto('/dev/corridor?view=mcbride')
  await expectWestRidgeMarker(page)
  await expect.poll(() => lineState(page)).toMatchObject({ conductors: true, route: true })
  await page.getByRole('button', { name: '08:15 · Wildfire reaches high risk' }).click()
  const sidebar = page.getByRole('complementary')
  await expect(sidebar.getByText('Aug 14, 08:15')).toBeVisible()
  await expect(sidebar.getByText('30', { exact: true })).toBeVisible()
  await expect(page.locator('.cw-card strong')).toHaveText('30')
  await page.getByRole('button', { name: 'Inspect 3D line' }).click()
  await expect.poll(() => lineState(page)).toMatchObject({ conductors: true, pitch: 60, red: true })
  await expect(sidebar.getByText('Wildfire · Spans 45–50')).toBeVisible()
  await page.getByRole('slider').press('ArrowLeft')
  await expect(sidebar.getByText('Medium', { exact: true })).toBeVisible()
  await expect.poll(() => lineState(page)).toMatchObject({ red: false })
  await page.getByRole('button', { name: 'Side view' }).click()
  await expect.poll(() => lineState(page)).toMatchObject({ conductors: true, pitch: 56 })
  const first = await sidebar.locator('strong').innerText()
  await page.getByRole('button', { name: 'Next tower' }).click()
  await expect(sidebar.locator('strong')).not.toHaveText(first)
  await page.getByRole('button', { name: 'Previous tower' }).click()
  await expect(sidebar.locator('strong')).toHaveText(first)
  await sidebar.getByRole('button', { name: 'Data sources and gaps' }).click()
  await expect(page.getByRole('dialog')).toContainText('53 point cloud')
})

test('time ranges preserve the instant, events jump to a reading and replay stops on scrub', async ({ page }) => {
  await page.goto('/dev/corridor?view=mcbride')
  const slider = page.getByRole('slider')
  const side = page.getByRole('complementary')
  await page.getByRole('button', { name: '6 h', exact: true }).click()
  await expect(slider).toHaveAttribute('aria-valuemax', '24')
  await expect(slider).toHaveAttribute('aria-valuetext', 'Aug 14, 09:00')
  await page.getByRole('button', { name: /Next event, 13:45/ }).click()
  await expect(slider).toHaveAttribute('aria-valuemax', '96')
  await expect(slider).toHaveAttribute('aria-valuetext', 'Aug 14, 13:45')
  await expect(side.getByText('River level', { exact: true })).toBeVisible()
  await expect(page.locator('.cw-card strong')).toHaveText('4')
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuetext', 'Aug 15, 00:00')
  await expect(side.getByText('Aug 15, 00:00')).toBeVisible()
  await page.getByRole('button', { name: '4×' }).click()
  await expect(page.getByRole('button', { name: '4×' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(slider).not.toHaveAttribute('aria-valuenow', '96')
  await expect(slider).not.toHaveAttribute('aria-valuenow', '0')
  const rect = await slider.boundingBox()
  if (!rect) throw Error('Missing time track')
  await page.mouse.move(rect.x + rect.width * 0.8, rect.y + 9)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width * 0.5, rect.y + 9)
  await page.mouse.up()
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  await expect(slider).toHaveAttribute('aria-valuetext', 'Aug 14, 12:00')
  await expect(side.getByText('3.8', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Return to simulated now/ }).click()
  await expect(slider).toHaveAttribute('aria-valuetext', 'Aug 14, 09:00')
})

test('a LiDAR selection replaces the simulation, fits three wires per span and changes camera', async ({ page }) => {
  await page.goto('/dev/corridor?view=mcbride')
  const view = page.getByRole('combobox', { name: 'Corridor view' })
  await choose(view, 'lidar')
  await expect(page).toHaveURL(/view=lidar/)
  const side = page.getByRole('complementary')
  await expect(side.getByText('87.6 m', { exact: true }).first()).toBeVisible()
  await expect.poll(() => lineState(page)).toMatchObject({ fit: 346, conductors: false, pitch: 58 })
  await expect(page.getByRole('slider')).toHaveCount(0)
  await expect(page.getByRole('img', { name: /Centre wire fit/ })).toBeVisible()
  await page.getByRole('button', { name: 'Next span' }).click()
  await expect(side.getByRole('heading', { name: 'P04 – P05' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Next span' })).toBeDisabled()
  await page.getByRole('button', { name: 'Side view' }).click()
  await expect.poll(() => lineState(page)).toMatchObject({ fit: 346, pitch: 48 })
  await page.getByRole('button', { name: 'McBride', exact: true }).click()
  await expect(page.getByRole('slider', { name: 'Simulation time' })).toBeVisible()
  await expect.poll(() => lineState(page)).toMatchObject({ fit: 0, conductors: true })
})

test('historical replay keeps the later perimeter independent of pass times', async ({ page }) => {
  await page.goto('/dev/corridor?view=fire')
  const slider = page.getByRole('slider', { name: 'Satellite pass' })
  await expect(slider).toHaveAttribute('aria-valuetext', 'May 5, 21:04')
  await expect.poll(() => lineState(page)).toMatchObject({ visibleHotspots: 2, perimeter: true, conductors: false })
  await page.getByRole('checkbox', { name: 'Show May 12 perimeter' }).uncheck()
  await slider.press('End')
  await expect(slider).toHaveAttribute('aria-valuetext', 'May 6, 10:56')
  await expect.poll(() => lineState(page)).toMatchObject({ visibleHotspots: 24, perimeter: false })
  const side = page.getByRole('complementary')
  await expect(side.getByText('24 detections')).toBeVisible()
  await side.getByRole('button', { name: /May 6, 05:29/ }).click()
  await expect.poll(() => lineState(page)).toMatchObject({ visibleHotspots: 12 })
  await slider.press('Home')
  await expect.poll(() => lineState(page)).toMatchObject({ visibleHotspots: 2 })
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await expect(slider).not.toHaveAttribute('aria-valuenow', '0')
  await slider.press('ArrowLeft')
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
})

test('Prince George starts on mapped geometry, inspects the scan, flies along spans and yields to manual control', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await page.goto('/dev/corridor?view=prince-george')
  await expectSelected(page.getByRole('combobox', { name: 'Corridor view' }), 'prince-george')
  await expect(page.getByRole('heading', { name: 'Prince George' })).toBeVisible()
  await expect
    .poll(() => lineState(page), { timeout: 35000 })
    .toMatchObject({ pg: true, pitch: 46, conductors: true, red: true, gaps: 0 })
  await page.getByRole('button', { name: 'Inspect 3D line' }).click()
  const sidebar = page.getByRole('complementary')
  await expect(sidebar.getByText('T–002', { exact: true })).toBeVisible()
  await expect(sidebar.getByText('Delta frame')).toBeVisible()
  await expect(sidebar.getByRole('slider', { name: /Vertical profile/ })).toBeVisible()
  await expect.poll(() => lineState(page), { timeout: 30000 }).toMatchObject({ pitch: 60, gaps: 48, conductors: true })
  const gaps = sidebar.getByRole('checkbox', { name: 'Show gaps on map' })
  await gaps.uncheck()
  await expect.poll(() => lineState(page)).toMatchObject({ gaps: 0 })
  await gaps.check()
  await page.getByRole('button', { name: 'Side view' }).click()
  await expect.poll(() => lineState(page)).toMatchObject({ pitch: 56, bearing: 0, gaps: 48 })
  await page.getByRole('button', { name: 'Fly spans' }).click()
  await expect.poll(async () => (await lineState(page))?.lon).toBeLessThan(-122.838)
  await page.getByRole('button', { name: 'Next tower' }).click()
  await expect(page.getByRole('button', { name: 'Fly spans' })).toBeVisible()
  await sidebar.getByRole('button', { name: 'Data sources and gaps' }).click()
  await expect(page.getByRole('dialog')).toContainText('OpenStreetMap way 104404323')
  await page.keyboard.press('Escape')
  await choose(page.getByRole('combobox', { name: 'Corridor view' }), 'mcbride')
  await expect(page.getByRole('heading', { name: 'Robson Valley' })).toBeVisible()
  await expect.poll(() => lineState(page), { timeout: 35000 }).toMatchObject({ pg: false, conductors: true, gaps: 0 })
})

test('simulated fire distance, popup, span alert and moving camera agree on rewind', async ({ page }) => {
  await page.goto('/dev/corridor?view=prince-george')
  await page.getByRole('button', { name: 'Wildfire, High risk, South ridge' }).click()
  const side = page.getByRole('complementary')
  await expect(side.getByText('Distance to line')).toBeVisible()
  const slider = page.getByRole('slider')
  await slider.press('End')
  await expect(page.locator('.cw-card strong')).toHaveText('0')
  await expect.poll(async () => (await lineState(page))?.lat).toBeCloseTo(53.79258, 4)
  await expect.poll(() => lineState(page)).toMatchObject({ red: true })
  await slider.press('Home')
  await expect(page.locator('.cw-card strong')).toHaveText('2.2')
  await expect(side.getByText('2.2', { exact: true })).toBeVisible()
  await expect.poll(() => lineState(page)).toMatchObject({ red: false })
  await expect.poll(async () => (await lineState(page))?.lat).toBeLessThan(53.775)
})

test('3D parts play in order and export the visible span as a named binary model', async ({ page }) => {
  test.setTimeout(180000)
  await page.setViewportSize({ width: 1280, height: 780 })
  await page.goto('/dev/corridor?view=prince-george')
  await page.getByRole('button', { name: 'Inspect 3D line' }).click()
  await expect.poll(() => lineState(page), { timeout: 35000 }).toMatchObject({ pitch: 60 })
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await expect.poll(() => lineState(page), { timeout: 35000 }).toMatchObject({ solid: true, conductors: true })
  await page.getByRole('button', { name: '3D parts', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('T–002 · Delta frame')
  const canvas = dialog.locator('canvas')
  await expect(canvas).toBeVisible()
  await expect.poll(() => canvas.evaluate((c) => Boolean((c as HTMLCanvasElement).getContext('webgl2')))).toBe(true)
  await expect(dialog.getByText(/WebGL is unavailable/)).toHaveCount(0)
  // The centre of the truss includes small openings between its members.
  const bounds = (await canvas.boundingBox())!
  await canvas.click({ position: { x: bounds.width / 2, y: bounds.height * 0.157 } })
  await expect(dialog.getByText('Crossarm members highlighted')).toBeVisible()
  const crossarm = dialog.getByRole('button', { name: 'Highlight Crossarm members' })
  await crossarm.click()
  await expect(crossarm).toHaveAttribute('aria-pressed', 'false')
  const stage = dialog.getByRole('slider', { name: 'Assembly stage' })
  await stage.press('Home')
  await expect(canvas).toHaveAttribute('data-visible', 'footing')
  await dialog.getByRole('button', { name: 'Play assembly' }).click()
  await expect(stage).toHaveValue('5', { timeout: 30000 })
  await dialog.getByRole('button', { name: 'Full span' }).click()
  await expect(dialog).toContainText('T–002 → T–003')
  await expect(stage).toHaveValue('6')
  await dialog.getByRole('button', { name: 'Hide Braces' }).click()
  await expect(canvas).toHaveAttribute('data-visible', 'footing frame crossarm insulator conductor')
  const downloading = page.waitForEvent('download')
  await dialog.getByRole('button', { name: /Export visible parts/ }).click()
  const file = await downloading
  expect(file.suggestedFilename()).toBe('prince-george-T002-span.glb')
  const glb = await readFile(await file.path())
  expect(glb.toString('ascii', 0, 4)).toBe('glTF')
  expect(glb.readUInt32LE(4)).toBe(2)
  expect(glb.readUInt32LE(8)).toBe(glb.length)
  const gltf = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
  const roles = gltf.nodes.map((n: { extras?: { role: string } }) => n.extras?.role)
  expect(roles.filter((role: string) => role === 'conductor')).toHaveLength(3)
  expect(roles).not.toContain('bracing')
  expect(gltf.nodes.find((n: { name: string }) => n.name === 'Transmission assembly').extras.sockets).toHaveLength(6)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: '3D parts', exact: true })).toBeVisible()
})

test('LiDAR canopy and orbit operate separately from gap markers and yield to Escape', async ({ page }) => {
  test.setTimeout(150_000)
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('lidar-canopy')) errors.push(message.text())
  })
  await page.goto('/dev/corridor?view=prince-george')
  await page.getByRole('button', { name: 'Inspect 3D line' }).click()
  await expect.poll(async () => (await lineState(page))?.trees, { timeout: 45000 }).toBeGreaterThan(100)
  await page.getByRole('button', { name: 'Map layers' }).click()
  const trees = page.getByRole('button', { name: 'LiDAR canopy · 3D' })
  await trees.click()
  await expect.poll(() => lineState(page)).toMatchObject({ trees: 0, gaps: 48 })
  await trees.click()
  await page.getByRole('button', { name: 'Close layers' }).click()
  await expect.poll(async () => (await lineState(page))?.trees).toBeGreaterThan(100)
  const bearing = (await lineState(page))?.bearing
  await page.getByRole('button', { name: 'Orbit', exact: true }).click()
  await expect.poll(async () => (await lineState(page))?.bearing).not.toBe(bearing)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Orbit', exact: true })).toBeVisible()
  await expect.poll(() => lineState(page)).toMatchObject({ lon: -122.8311744, gaps: 48 })
  await page.getByRole('button', { name: '3D terrain' }).click()
  await expect.poll(() => lineState(page)).toMatchObject({ trees: 0, conductors: false })
  expect(errors).toEqual([])
})

test('a pinned reading opens its editable figure and remains selected', async ({ page }) => {
  await page.goto('/dev/corridor?view=mcbride')
  await pinWestRidge(page)
  const plot = graphs(page.locator('.cw-metric')).first()
  await expect(plot.locator('[data-graphkit="point"]')).toBeVisible()
  await openFigure(plot)
  await page.getByRole('button', { name: 'Edit report figure' }).click()
  await expect(page.locator('.gk-editor').first().getByLabel('Figure title')).toHaveValue('Wildfire')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Unpin reading' })).toBeVisible()
})
