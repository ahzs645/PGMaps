import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import JSZip from 'jszip'
import { captureRuntimeErrors, executeTool, installWebMCPTestHost, toolNames } from './webmcp-helpers'

test.use({ serviceWorkers: 'block' })
test.setTimeout(60_000)

for (const width of [1440, 390]) {
  test(`research project prints only the filtered mapped places at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 })
    const errors = captureRuntimeErrors(page)
    await installWebMCPTestHost(page)
    await page.route('https://basemaps.cartocdn.com/**', (route) =>
      route.fulfill({
        json: { version: 8, sources: {}, layers: [], glyphs: 'https://glyphs.test/{fontstack}/{range}.pbf' },
      }),
    )
    await page.route('https://glyphs.test/**', (route) => route.fulfill({ body: Buffer.alloc(0) }))
    // Exercise the canonical package against its bundled, versioned research snapshot.
    await page.route('https://projects.ahmadjalil.com/nwsviz/data/**', (route) => {
      const file = new URL(route.request().url()).pathname.split('/').at(-1)
      return route.fulfill({ path: `public/data/nechako-showcase/${file}` })
    })
    await page.goto('/projects/nechako-watershed-research-portal')
    const sheet = page.locator('[data-map-mobile-sheet-handle]')
    if (width === 390) await sheet.press('End')
    const open = page.getByRole('button', { name: 'Publication map', exact: true })
    await expect(open).toBeEnabled()
    await expect.poll(() => toolNames(page)).toContain('list_publication_layers')
    const layers = () => executeTool(page, 'list_publication_layers', {})
    await expect.poll(layers).toMatchObject({
      layers: [{ id: 'research-locations', filteredCount: 46, measures: ['count'] }],
    })
    await page.getByRole('button', { name: 'Timeline', exact: true }).click()
    // Opening the timeline collapses the mobile controls to expose the map.
    if (width === 390) {
      await expect(sheet).toHaveAttribute('aria-valuenow', '0')
      await sheet.press('End')
    }
    await page.getByRole('combobox', { name: 'Filter by decade' }).click()
    await page.getByRole('option', { name: /^2010s/ }).click()
    await expect.poll(layers).toMatchObject({ layers: [{ filteredCount: 30 }] })
    await open.click()
    const dialog = page.getByRole('dialog', { name: 'Publication map', exact: true })
    const download = dialog.getByRole('button', { name: 'Download', exact: true })
    await expect(download).toBeEnabled()
    await expect(dialog).toContainText('Regional-only records')
    await expect(dialog).toContainText('27 distinct positions')
    const report = await executeTool(page, 'read_publication_preview', {})
    expect(report).toMatchObject({
      status: 'ready',
      count: 30,
      field: 'count',
      title: 'Research locations · 2010s',
      credit: expect.stringContaining('271 mapped links'),
    })
    await page.screenshot({ path: testInfo.outputPath(`research-print-${width}.png`) })
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()])
    const project = await JSZip.loadAsync(await readFile(await file.path()))
    const data = JSON.parse(await project.file('result.geojson')!.async('string')) as GeoJSON.FeatureCollection
    expect(data.features).toHaveLength(30)
    expect(data.features.reduce((n, f) => n + f.properties!.count, 0)).toBe(271)
    expect(data.features.find((f) => f.properties!.id === 'prince_george')?.properties).toMatchObject({
      name: 'Prince George',
      count: 118,
      coordinateSource: 'project_reference',
    })
    // A changed filter must invalidate the open draft, including its record-link credit.
    await executeTool(page, 'filter_research_map', { query: 'no-such-record' })
    await expect(dialog).toHaveCount(0)
    if (width === 390) {
      await expect(sheet).toHaveAttribute('aria-valuenow', '0')
      await sheet.press('End')
    }
    await expect(page.getByRole('combobox', { name: 'Filter by decade' })).toContainText('2010s')
    await expect(open).toBeDisabled()
    await expect.poll(layers).toEqual({ layers: [] })
    expect(errors).toEqual([])
  })
}
