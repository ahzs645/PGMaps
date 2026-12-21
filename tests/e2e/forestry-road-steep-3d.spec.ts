import { openWorkbench } from './road-workbench'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { alignmentLength, offsetCoordinate } from '../../src/pages/dev-forestry-roads/engine'
import { createDemoProject, DEMO_ORIGIN } from '../../src/pages/dev-forestry-roads/terrain'
import { localRasterResolution } from '../../src/lib/forestry/terrain/localRaster'
import type { LocalRaster } from '../../src/pages/dev-forestry/types'
import { openRoadPanel } from './road-sidebar'
import { choose } from './styled-select'
import { forceCanvasTerrainPreview } from './road-terrain-renderer'
import { openRoadProjectFile } from './road-files'

test.use({ serviceWorkers: 'block', actionTimeout: 15_000 })
test.setTimeout(120_000)

function steepProject() {
  const project = createDemoProject()
  project.name = 'Steep high-fill 3D regression'
  project.alignments = [project.alignments[0]]
  const alignment = project.alignments[0]
  alignment.points = [
    { id: 'start', coordinate: DEMO_ORIGIN, radiusM: 0 },
    { id: 'end', coordinate: offsetCoordinate(DEMO_ORIGIN, 0, 1000), radiusM: 0 },
  ]
  alignment.overrides = []
  const length = alignmentLength(alignment)
  // Reproduce the screenshot's station, elevation and 32.1% longitudinal grade.
  alignment.vertical = [
    { id: 'v0', chainage: 0, elevation: 842.31, curveLength: 0 },
    { id: 'v1', chainage: length, elevation: 842.31 + length * 0.321, curveLength: 0 },
  ]
  const raster: LocalRaster = {
    id: 'flat-test-ground',
    name: 'Flat test ground at 700 m',
    kind: 'terrain',
    epsg: 4326,
    origin: [-122.731, 53.907],
    pixelSize: [0.0002, -0.0002],
    width: 211,
    height: 116,
    values: Array.from({ length: 211 * 116 }, () => 700),
    acquired: '',
    verticalReference: 'Synthetic metres',
    sha256: 'b'.repeat(64),
  }
  project.terrain = {
    kind: 'geotiff',
    name: raster.name,
    epsg: raster.epsg,
    resolutionM: localRasterResolution(raster, raster.origin[1]),
    verticalReference: raster.verticalReference,
    sha256: raster.sha256,
    raster,
  }
  return project
}

async function prepare(page: Page) {
  // These cases measure Canvas2D fill pixels and the software renderer's projected masks.
  await forceCanvasTerrainPreview(page)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await openWorkbench(page, '/dev/forestry/road-design?example=training')
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
  await openRoadProjectFile(page, {
    name: 'steep.road.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(steepProject())),
  })
  // A phone's one-line header has no Projects button to carry the name; it says what it opened instead.
  const projects = page.getByRole('button', { name: 'Projects', exact: true })
  if (await projects.isVisible())
    await expect(projects).toHaveAttribute('title', 'Projects · Steep high-fill 3D regression')
  else
    await expect(page.getByTestId('road-workspace-header').getByRole('status', { includeHidden: true })).toContainText(
      'Opened steep.road.json',
    )
  await page.getByRole('spinbutton', { name: 'Selected station metres', exact: true }).fill('390')
  await page.getByRole('spinbutton', { name: 'Selected station metres', exact: true }).press('Tab')
  const tabs = page.getByRole('tablist', { name: 'Visible road pane', exact: true })
  if (await tabs.isVisible()) await tabs.getByRole('tab', { name: 'Detail', exact: true }).click()
  await choose(page.getByRole('combobox', { name: 'Road detail view', exact: true }), { label: '3D' })
  const preview = page.getByTestId('road-terrain-preview')
  await expect(preview).toHaveAttribute('data-renderer', 'canvas')
  await expect(preview).toHaveAttribute('data-station', '390')
  return { preview, errors }
}

async function expectFitted(preview: Locator) {
  const metrics = await preview.locator('svg[role="group"]').evaluate((svg: SVGSVGElement) => {
    const width = svg.width.baseVal.value,
      height = svg.height.baseVal.value
    const points = [...svg.querySelectorAll('polygon')].flatMap((polygon) =>
      [...polygon.points].map((point) => ({ x: point.x, y: point.y })),
    )
    const circles = [...svg.querySelectorAll('circle')].map((circle) => ({
      x: circle.cx.baseVal.value,
      y: circle.cy.baseVal.value,
    }))
    return {
      count: points.length,
      outside: [...points, ...circles].filter(
        (p) => !Number.isFinite(p.x + p.y) || p.x < 0 || p.y < 0 || p.x > width || p.y > height,
      ),
    }
  })
  expect(metrics.count).toBeGreaterThan(0)
  expect(metrics.outside).toEqual([])
}

async function fillPixels(preview: Locator) {
  return preview.getByTestId('road-ground-canvas').evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 2] > data[i + 1] + 5 && data[i + 1] > data[i] + 10 && data[i + 3] > 0) count++
    return count
  })
}

for (const viewport of [
  { width: 1512, height: 982 },
  { width: 390, height: 844 },
]) {
  test(`high and steep formation stays visible with honest partial batters at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(viewport)
    const { preview, errors } = await prepare(page)
    await expect(preview).toHaveAttribute('data-batter-face-count', /^[1-9][0-9]*$/)
    await expect(preview.getByTestId('road-3d-incomplete-section')).toContainText(
      'Increase “Section reach each side (m)” in Review',
    )
    await expect(preview.locator('[data-unfinished-batter="reach"]')).not.toHaveCount(0)
    await expectFitted(preview)
    // In a desktop pane the road is a sliver whose fill blends into its mesh lines, so it is counted expanded.
    const expand = page.getByRole('button', { name: 'Fullscreen 3D terrain', exact: true })
    if (viewport.width > 1000) {
      await expand.click()
      await expect(page.getByRole('button', { name: 'Exit fullscreen 3D terrain', exact: true })).toBeVisible()
    }
    await expect.poll(() => fillPixels(preview)).toBeGreaterThan(20)
    await preview.getByRole('button', { name: 'Around station', exact: true }).click()
    await expectFitted(preview)
    await page.screenshot({ path: testInfo.outputPath('steep-high-fill-follow.png') })
    await preview.getByRole('button', { name: 'Rotate terrain right', exact: true }).click()
    await expectFitted(preview)
    await choose(preview.getByRole('combobox', { name: 'Terrain vertical exaggeration', exact: true }), { label: '×4' })
    await expectFitted(preview)
    await preview.getByRole('button', { name: 'Batters', exact: true }).click()
    await expect(preview.locator('[data-unfinished-batter]')).toHaveCount(0)
    expect(await fillPixels(preview)).toBe(0)
    await expect(preview.getByTestId('road-3d-incomplete-section')).toBeVisible()
    await preview.getByRole('button', { name: 'Batters', exact: true }).click()
    await expect(preview.locator('[data-unfinished-batter]')).not.toHaveCount(0)
    expect(errors).toEqual([])
  })
}

test('live PVI changes remain framed and increasing the reach resolves the marked limit', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 })
  const { preview, errors } = await prepare(page)
  const sidebar = page.getByRole('complementary', { name: 'Road design controls', exact: true })
  const workflow = page.getByRole('tablist', { name: 'Road workflow', exact: true })
  await workflow.getByRole('tab', { name: 'Design', exact: true }).click()
  await openRoadPanel(page, 'Vertical alignment')
  for (const name of ['PVI 1 level', 'PVI 2 level']) {
    const input = sidebar.getByRole('spinbutton', { name, exact: true })
    await input.fill('740')
    await input.press('Tab')
  }
  await expectFitted(preview)
  await expect(preview.locator('[data-unfinished-batter="reach"]')).not.toHaveCount(0)
  await openRoadPanel(page, 'Vertical alignment')
  const first = sidebar.getByRole('spinbutton', { name: 'PVI 1 level', exact: true })
  await first.focus()
  await first.press('ArrowUp')
  // No blur is needed for either the geometry or its fit to refresh.
  await expect(first).toHaveValue('740.1')
  await expectFitted(preview)
  await workflow.getByRole('tab', { name: 'Review', exact: true }).click()
  await openRoadPanel(page, 'Sampling')
  const reach = sidebar.getByRole('spinbutton', { name: 'Section reach each side (m)', exact: true })
  await reach.fill('70')
  await reach.press('Tab')
  await expect(preview.locator('[data-unfinished-batter]')).toHaveCount(0)
  await expect(preview.getByTestId('road-3d-incomplete-section')).toHaveCount(0)
  await expect(sidebar.locator('[data-check="terrain-coverage"]')).toHaveAttribute('data-state', 'met')
  await expectFitted(preview)
  expect(await fillPixels(preview)).toBeGreaterThan(20)
  expect(errors).toEqual([])
})

test('an unfinished edge and the scale bar answer a hover, and the road still takes its clicks', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 })
  const { preview, errors } = await prepare(page)
  await expect(preview.locator('[data-unfinished-tip="reach"]')).toHaveCount(1)
  const found = await preview.locator('svg[role="group"]').evaluate((svg: SVGSVGElement) => {
    const box = svg.getBoundingClientRect()
    const under = (x: number, y: number) => document.elementFromPoint(box.left + x, box.top + y)
    const title = (element: Element | null) => element?.querySelector(':scope > title')?.textContent ?? ''
    const edges = svg.querySelector<SVGPathElement>('[data-unfinished-tip="reach"]')!
    const length = edges.getTotalLength()
    const texts = Array.from({ length: 60 }, (_, i) => {
      const at = edges.getPointAtLength((length * (i + 0.5)) / 60)
      return title(under(at.x, at.y))
    })
    const scale = svg.querySelector<SVGRectElement>('[data-scale-tip]')!.getBoundingClientRect()
    // Every road face's middle must reach a road face, never a hover band lying over it.
    const roads = [...svg.querySelectorAll<SVGPolygonElement>('polygon.cursor-pointer')].map((polygon) => {
      const points = [...polygon.points]
      const mean = (key: 'x' | 'y') => points.reduce((sum, point) => sum + point[key], 0) / points.length
      return under(mean('x'), mean('y'))
    })
    return {
      edge: texts.filter((text) => text.includes('has not met the ground')).length,
      scale: title(document.elementFromPoint(scale.left + scale.width / 2, scale.top + scale.height / 2)),
      roads: roads.length,
      taken: roads.filter((element) => element?.closest('[data-testid="road-3d-tips"]')).length,
    }
  })
  expect(found.edge).toBeGreaterThan(10)
  expect(found.scale).toContain('Scale at the view centre')
  expect(found.roads).toBeGreaterThan(0)
  expect(found.taken).toBe(0)
  expect(errors).toEqual([])
})

test('a small laptop window keeps room for the 3D picture, with every tool in reach on one row', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 650 })
  const { preview, errors } = await prepare(page)
  await expect(preview).toHaveAttribute('data-short', 'true')
  const plot = preview.locator('svg[role="group"]')
  // Wrapped tools and the four-line batter notice used to leave it under 40 px.
  expect((await plot.boundingBox())!.height).toBeGreaterThan(80)
  const tools = preview.getByTestId('road-3d-tools')
  expect((await tools.boundingBox())!.height).toBeLessThan(48)
  await choose(preview.getByRole('combobox', { name: 'Terrain vertical exaggeration', exact: true }), { label: '×2' })
  await expect(preview).toHaveAttribute('data-exaggeration', '2')
  const notice = preview.getByTestId('road-3d-incomplete-section')
  await expect(notice).toContainText('Increase “Section reach each side (m)” in Review')
  expect(errors).toEqual([])
})
