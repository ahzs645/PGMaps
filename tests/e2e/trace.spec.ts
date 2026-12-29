import { test, expect, type Page } from '@playwright/test'
import type * as MapLibreGL from 'maplibre-gl'

// Read the same live GeoJSON sources used by the renderer, including after style changes.
function network(page: Page, key = 'trace-collection', pointIndex = 0) {
  return page.evaluate(
    ({ key, pointIndex }) => {
      type Hook = { memoizedState?: unknown; next?: Hook }
      type Fiber = { memoizedState?: Hook; return?: Fiber }
      const el = document.querySelector('.maplibregl-map')
      const prop = el && Object.keys(el).find((name) => name.startsWith('__reactFiber$'))
      if (!el || !prop) return null
      for (let fiber: Fiber | undefined = (el as unknown as Record<string, Fiber>)[prop]; fiber; fiber = fiber.return) {
        for (let hook = fiber.memoizedState; hook; hook = hook.next) {
          const value = hook.memoizedState as { current?: MapLibreGL.Map; getStyle?: unknown } | undefined
          const map = typeof value?.getStyle === 'function' ? (value as MapLibreGL.Map) : value?.current
          if (typeof map?.getZoom !== 'function' || typeof map.getSource !== 'function' || !map.getStyle()) continue
          const data = (type: string) =>
            map.getSource<MapLibreGL.GeoJSONSource>(type + '-shared-' + key)?.serialize().data as
              | GeoJSON.FeatureCollection<GeoJSON.Point>
              | undefined
          const sites = data('circle')?.features
          const links = data('line')?.features
          if (!sites || !links) return null
          const first = sites[pointIndex]
          const pos = first && map.project(first.geometry.coordinates as [number, number])
          return {
            points: sites.length,
            lines: links.length,
            zoom: map.getZoom(),
            name: first?.properties?.name,
            pixel: pos && { x: pos.x, y: pos.y },
            rendered:
              pos && map.queryRenderedFeatures(pos).some((feature) => feature.source === 'circle-shared-' + key),
          }
        }
      }
      return null
    },
    { key, pointIndex },
  )
}

test('Claiming a pickup survives reload, can be released or undone and closes on receipt', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const tab = (name: string) => page.getByRole('tab', { name, exact: true })
  await page.goto('/dev/trace')
  await tab('Pickups').click()
  await button('Claim pickup · Bridge Repair Studio').click()
  await page.reload()
  await tab('Pickups').click()
  await button('Claimed · 1').click()
  await expect(page.locator('.tr-pickups tbody tr')).toHaveCount(1)
  await button('Release · Bridge Repair Studio').click()
  await expect(button('Claimed · 0')).toBeVisible()
  await button('Quick access: Undo last edit').click()
  await button('Weigh in').click()
  await page.getByLabel('Received weight (kg)').fill('120')
  await page.getByLabel('Receipt reference').fill('SAMPLE-CLAIM')
  await button('Save record').click()
  await tab('Pickups').click()
  await button('Recorded · 1').click()
  await expect(button('View receipt')).toBeVisible()
  await expect(button('Claimed · 0')).toBeVisible()
  await tab('Reports').click()
  const chart = page.getByRole('region', { name: 'Declared and measured weights' })
  await expect(chart).toContainText('220 kg')
  await expect(chart).toContainText('-35 kg')
  await chart.getByRole('button', { name: /Plastic/ }).click()
  await expect(chart).toContainText('-15 kg')
  await expect(chart).toContainText('Compared · 1 / 2')
  await chart.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Day', exact: true }).click()
  await expect(chart.getByRole('button')).toHaveCount(2)
  await expect(chart).toContainText('Compared · 5 / 7')
  await expect(page.locator('.tr-report')).not.toContainText('SAMPLE-CLAIM')
})

test('Replay links the map and handovers and keeps all four cases outside the São Paulo summary', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const example = (id: string) => page.locator('.lp-ribbon [data-ribbon-item=' + id + ']').click()
  await page.goto('/dev/trace?load=glass')
  const lastPoint = () => network(page, 'trace-journey', 2)
  const timeline = page.getByRole('list', { name: 'Handover records' })
  await expect.poll(lastPoint).toMatchObject({ points: 3, lines: 2, rendered: true })
  await expect(timeline).toContainText('Missing')
  await page.locator('.maplibregl-canvas').click({ position: (await lastPoint())!.pixel })
  await expect(timeline).toContainText('Received minus invoiced · -2,600 kg')
  await button('Play').click()
  const frame = page.getByRole('slider', { name: 'Frame' })
  await expect(frame).not.toHaveValue('0')
  await button('Pause').click()
  await expect(page.getByRole('img', { name: 'Route replay' })).toBeVisible()
  await example('cartons')
  await expect(page).toHaveURL(/load=cardboard/)
  await expect.poll(() => network(page, 'trace-journey')).toMatchObject({ points: 2, lines: 1 })
  await expect(frame).toHaveValue('0')
  await expect(page.getByText('0 L', { exact: true })).toBeVisible()
  await example('bale')
  await expect(timeline.getByRole('listitem')).toHaveCount(5)
  await example('plastics')
  await expect(timeline).toContainText('Pending')
  await expect.poll(lastPoint).toMatchObject({ points: 3, lines: 2, rendered: true })
  await button('São Paulo register').click()
  await expect(page).toHaveURL(/\/dev\/trace$/)
  await expect(page.locator('tbody tr')).toHaveCount(6)
  await page.getByRole('tab', { name: 'Reports' }).click()
  await expect(page.locator('.tr-report')).toContainText('1,045 kg')
})

test('Trace walkthrough connects independent collection, evidence, offers and public catalogue', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev')
  await page.getByRole('link', { name: 'Open Trace' }).click()
  await expect(page).toHaveURL(/\/dev\/trace$/)
  await expect.poll(() => network(page)).toMatchObject({ points: 12, lines: 12, rendered: true })
  await page.locator('.lp-ribbon [data-ribbon-item=vehicles]').click()
  await expect.poll(() => network(page)).toMatchObject({ points: 12, lines: 2, rendered: true })
  await button('Guided demo').click()
  await button('Next').click()
  await page.getByLabel('Vehicle 1').uncheck()
  await expect(page.getByText(/Unassigned/)).toBeVisible()
  await page.getByLabel('Vehicle 1').check()
  await button('Next').click()
  await button('Claim · Bridge Repair Studio').click()
  await button('Weigh in · Bridge Repair Studio').click()
  await page.getByLabel('Received weight (kg)').fill('120')
  await page.getByLabel('Receipt reference').fill('DEMO-R-012')
  await button('Save record').click()
  await expect(page.getByText('LOCAL-S11')).toBeVisible()
  await page.locator('.lp-ribbon [data-ribbon-item=import]').click()
  await button('Merge records').click()
  await expect(page.getByText('SP-2607')).toHaveCount(1)
  await button('Next').click()
  await expect(page.getByText('R$ 414.00').first()).toBeVisible()
  await button('Next').click()
  await expect(page.locator('.tr-report')).toContainText('1,165 kg')
  await expect(page.locator('.tr-report')).not.toContainText('Bridge Repair')
  await button('Next').click()
  await expect.poll(() => network(page, 'trace-atlas')).toMatchObject({ points: 152, lines: 0 })
  await page.locator('.lp-ribbon [data-ribbon-item=cooperative]').click()
  await expect.poll(() => network(page, 'trace-atlas')).toMatchObject({ points: 24, lines: 0 })
  await page.reload()
  await expect(page.locator('.metric-summary-panel')).toContainText('1,165')
  await button('Reset demo').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Reset demo' }).click()
  await expect(page.locator('.metric-summary-panel')).toContainText('1,045')
})

test('Portuguese capture works on a phone without horizontal page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dev/trace?lang=pt')
  await expect(page.getByRole('tab', { name: 'Visão geral' })).toBeVisible()
  await page.getByRole('button', { name: 'Nova coleta' }).click()
  await page.getByLabel('Local ou apelido').fill('Feira livre')
  await page.getByLabel('Peso estimado (kg)').fill('95,5')
  await page.getByRole('button', { name: 'Adicionar coleta' }).click()
  await expect(page.locator('tbody tr').first()).toContainText('95,5 kg')
  await expect(page.locator('tbody tr').first()).toContainText('Autônoma')
  await page.getByRole('tab', { name: 'Visão geral' }).click()
  await page.locator('.metric-summary-bar button[aria-expanded]').click()
  await expect(page.locator('.metric-summary-panel')).toContainText('1.895,5')
  expect(await page.locator('.tr-content').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test('Trace shares the PGMaps ribbon, finder, side guide and panel controls', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/dev/trace')
  const workspace = page.getByTestId('trace-workspace')
  const ribbon = workspace.locator('.lp-ribbon')
  const tool = (id: string) => workspace.locator(`[data-ribbon-item="${id}"]`)
  await expect(ribbon.getByRole('img', { name: 'DDC Trace' })).toBeVisible()
  await expect(ribbon.getByRole('tab')).toHaveCount(8)
  await expect(workspace.locator('.lp-panel-grip')).toHaveCount(3)
  // Data sources and the pilot proposal open from the header's info button, not a tab.
  await ribbon.getByRole('button', { name: 'About the data' }).click()
  await expect(page.getByRole('dialog', { name: 'About the data' })).toContainText('GeoSampa')
  await page.getByRole('button', { name: 'Close' }).click()
  await ribbon.getByRole('button', { name: 'Minimize ribbon' }).click()
  await expect(tool('newPickup')).toBeHidden()
  await ribbon.getByRole('button', { name: 'Show ribbon tools' }).click()
  await page.keyboard.press('Alt+q')
  await page.getByLabel('Search ribbon tools').fill('pickup points')
  await page.keyboard.press('Enter')
  await expect(tool('points')).toHaveAttribute('aria-pressed', 'true')
  await workspace.getByRole('button', { name: 'Fullscreen Collection map' }).click()
  await expect(page.getByRole('button', { name: 'Exit fullscreen Collection map' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Switch workspace' }).click()
  await page.getByRole('button', { name: 'Open Side guide' }).click()
  const side = workspace.locator('.lp-guide')
  await expect(side.getByRole('tab')).toHaveCount(8)
  await side.getByRole('tab', { name: 'Evidence' }).click()
  await side.getByRole('button', { name: 'Needs review' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(4)
  await workspace.getByRole('button', { name: 'Switch workspace' }).click()
  await page.getByRole('button', { name: 'Open Ribbon' }).click()
  await expect(ribbon.getByRole('tab', { name: 'Evidence' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('tbody tr')).toHaveCount(4)
  await ribbon.getByRole('button', { name: 'Português' }).click()
  await expect(ribbon.getByRole('tab', { name: 'Comprovantes' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('tbody tr')).toHaveCount(4)
  expect(errors).toEqual([])
})

test('Map and material chart share the current selection without resetting the map', async ({ page }) => {
  await page.goto('/dev/trace')
  await expect.poll(() => network(page)).toMatchObject({ points: 12, lines: 12, rendered: true })
  const canvas = page.locator('.maplibregl-canvas')
  const first = await network(page)
  await canvas.click({ position: first!.pixel })
  await expect(page.getByRole('dialog')).toContainText(first!.name)
  await page.keyboard.press('Escape')
  const metal = page.getByRole('button', { name: /Metal .*kg/ })
  await metal.click()
  await expect.poll(() => network(page)).toMatchObject({ points: 2, lines: 2, zoom: first!.zoom })
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await metal.click()
  await page.getByRole('button', { name: 'Layers', exact: true }).click()
  await page.getByRole('button', { name: 'Hide Metal', exact: true }).click()
  await expect.poll(() => network(page)).toMatchObject({ points: 10, lines: 10 })
  await page.getByRole('button', { name: 'Close Layers' }).click()
  await page.getByRole('button', { name: 'Measure', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Measure', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Fit to data' }).click()
  await expect(page.locator('.lp-project-field')).toContainText('Cooperativa Horizonte')
})

test('Trace keeps its layers through basemap changes and shares the map table', async ({ page }) => {
  test.setTimeout(75000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/trace')
  const canvas = page.locator('.maplibregl-canvas')
  await expect.poll(() => network(page)).toMatchObject({ points: 12, lines: 12, rendered: true })
  const initial = await network(page)
  await canvas.evaluate((el) => el.setAttribute('data-camera-test', 'original'))
  for (const choice of ['none', 'map']) {
    const radio = page.locator('[data-basemap="' + choice + '"] input')
    if (!(await radio.isVisible())) await button('Basemap').click()
    await radio.click()
    await page.keyboard.press('Escape')
    await expect.poll(() => network(page)).toMatchObject({ points: 12, lines: 12, zoom: initial!.zoom, rendered: true })
    await expect(canvas).toHaveAttribute('data-camera-test', 'original')
  }
  await button('Open table').click()
  await expect(page.getByText('12 rows', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Metal .*kg/ }).click()
  await expect(page.getByText('2 rows', { exact: true })).toBeVisible()
  await button('Close').click()
  await expect(button('Open table')).toBeVisible()
})
