import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { storyDataPath } from '../../src/maps/project-story/testing/readStoryData'
import { executeTool, installWebMCPTestHost, toolNames } from './webmcp-helpers'

test.use({ serviceWorkers: 'block', contextOptions: { reducedMotion: 'reduce' } })
test.setTimeout(90_000)

async function openStory(page: Page, slug: string) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await installWebMCPTestHost(page)
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {},
        layers: [{ id: 'base', type: 'background', paint: { 'background-color': '#e7eceb' } }],
      },
    }),
  )
  await page.goto('/projects/' + slug)
  await expect.poll(() => toolNames(page)).toContain('list_publication_layers')
  return errors
}
const list = (page: Page) =>
  executeTool<{ layers: { id: string; filteredCount: number; measures: string[] }[] }>(
    page,
    'list_publication_layers',
    {},
  )
const preview = (page: Page) =>
  executeTool<{
    status: string
    count: number
    crs: string
    credit: string
    classes: { color: string; count: number }[]
  }>(page, 'read_publication_preview', {})

test('exports only the four Cariboo areas visible in the selected scene, without refetching the census', async ({
  page,
}) => {
  const census = '/data/census/canada-csd/provinces/59.geojson.gz'
  let censusLoads = 0
  // Production resolves census URLs against the separate BC DataMapper host.
  await page.route(`**${census}`, (route) => {
    censusLoads++
    return route.fulfill({ path: storyDataPath(census), headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  const errors = await openStory(page, 'where-is-north-bc')
  await executeTool(page, 'go_to_map_scene', { scene: 'Cariboo' })
  const id = 'census-north-south'
  await expect
    .poll(async () => (await list(page)).layers.find((l) => l.id === id)?.filteredCount, { timeout: 45_000 })
    .toBe(4)
  await executeTool(page, 'prepare_publication_map', { layerId: id })
  await expect.poll(() => toolNames(page)).toContain('read_publication_preview')
  await expect.poll(async () => (await preview(page)).status).toBe('ready')
  expect(await preview(page)).toMatchObject({ count: 4, crs: 'EPSG:32610', credit: 'Statistics Canada, 2021' })
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    executeTool(page, 'export_publication_map', { format: 'qgz' }),
  ])
  const zip = await JSZip.loadAsync(await readFile(await download.path()))
  const data = JSON.parse(await zip.file('result.geojson')!.async('string')) as GeoJSON.FeatureCollection
  expect(data.features.map((f) => f.properties?.CSDNAME).sort()).toEqual([
    'Cariboo D',
    'Cariboo E',
    'Williams Lake',
    'Williams Lake 1',
  ])
  expect(censusLoads).toBe(1)
  await page.keyboard.press('Escape')
  await executeTool(page, 'set_map_layer_visibility', { layer: id, action: 'hide' })
  await expect.poll(async () => (await list(page)).layers.map((l) => l.id)).toEqual(['health-authorities'])
  expect(errors).toEqual([])
})

test('opens a phone print preview from Sources and downloads with the authored ecoregion colours', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors = await openStory(page, 'roadless-areas-bc-ecoregions')
  await executeTool(page, 'go_to_map_scene', { scene: 'More roadless' })
  await expect.poll(async () => (await list(page)).layers[0]?.filteredCount).toBe(43)
  await page.getByRole('button', { name: 'Sources and downloads' }).click()
  await page.getByRole('button', { name: 'Publication map', exact: true }).click()
  const dialog = page.locator('[data-publication-map]')
  await expect(dialog.getByRole('img', { name: 'Publication map preview' })).toBeVisible()
  await expect(dialog).toContainText('43 features')
  await expect(dialog).toContainText('Dimmed features')
  const result = await preview(page)
  expect(result.crs).toBe('EPSG:3005')
  expect(result.classes.map((c) => c.count)).toEqual([6, 10, 8, 19])
  expect(result.classes[0].color).toBe('#ffffcc')
  await page.keyboard.press('Escape')
  // The story may still show its independent swipe-navigation hint.
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Sources and interpretation' })).toHaveCount(0)
  await expect.poll(() => toolNames(page)).not.toContain('export_publication_map')
  expect(errors).toEqual([])
})
