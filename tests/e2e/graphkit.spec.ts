import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({ serviceWorkers: 'block' })
test('BCER renders GraphKit marks, edits an isolated copy, exports a PDF and keeps ranked navigation', async ({
  page,
}) => {
  const points = [
    { label: '2023', value: 1 },
    { label: '2024', value: 4 },
    { label: '2025', value: 2 },
  ]
  await page.route('https://projects.ahmadjalil.com/BCER/data/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop()
    const json =
      file === 'dashboard.json.gz'
        ? {
            totalWells: 3,
            totalHorizontal: 1,
            totalVertical: 2,
            topAreas: [{ areaCode: 11, areaDesc: 'Northern', count: 3 }],
            topFormations: [],
            orientationBreakdown: [],
            recentWells: [],
            productionLeaders: [],
          }
        : file === 'aggregate-production.json.gz'
          ? {
              wellCount: 3,
              earliestFirstProd: null,
              latestFirstProd: null,
              monthlyProduction: points,
              monthlyAvgDaily: points,
              calendarYearProduction: points,
              fiscalYearProduction: points,
            }
          : file === 'search.json.gz'
            ? []
            : file === 'meta.json.gz'
              ? {}
              : null
    return json ? route.fulfill({ json }) : route.fulfill({ status: 404 })
  })
  await page.goto('/dev/bcer/?view=dashboard')
  const plot = page.getByRole('img', { name: 'Monthly gas by month from first production' })
  await expect(plot.locator('[data-graphkit="line"]')).toBeVisible()
  const bars = page.getByRole('img', { name: 'Gas by fiscal year' })
  await expect(bars.locator('[data-graphkit="bar"]')).toHaveCount(3)
  const card = page.locator('section').filter({ has: plot }).last()
  await expect(card.locator('[data-graphkit="cartesian"]')).toHaveCount(1)
  await expect(card.locator('.recharts-wrapper')).toHaveCount(0)
  await bars.press('Home')
  const readout = bars.locator('..').getByRole('status')
  await expect(readout).toContainText('2023')
  await expect(readout).not.toContainText('Gas by fiscal year')
  await expect(readout).toContainText(/1 000 m³/)
  await bars.press('ArrowRight')
  await expect(readout).toContainText('2024')
  await bars.press('Escape')
  await expect(readout).toBeEmpty()
  await card.getByRole('button', { name: 'Report figure' }).click()
  await page.getByRole('button', { name: 'Edit report figure' }).click()
  const editor = page.locator('.gk-editor').first()
  const title = editor.getByLabel('Figure title')
  await title.fill('Monthly check')
  await editor.getByText('Panel 1', { exact: false }).click()
  await editor.getByRole('button', { name: 'Add reference line' }).click()
  await editor.getByLabel('Reference value').fill('3')
  const data = page.waitForEvent('download')
  await editor.getByRole('button', { name: 'Chart JSON' }).click()
  const source = JSON.parse(await readFile(await (await data).path(), 'utf8')).source
  expect(source.options.title).toBe('Monthly check')
  expect(source.panels[0].references[0].value).toBe(3)
  const pdf = page.waitForEvent('download')
  await editor.getByRole('button', { name: 'PDF', exact: true }).click()
  expect((await readFile(await (await pdf).path())).subarray(0, 5).toString()).toBe('%PDF-')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(plot).toBeVisible()
  await page.getByRole('img', { name: 'Top areas by well count' }).locator('[data-graphkit="bar"]').click()
  await expect(page).toHaveURL(/view=areas&area=11/)
  await page.goto('/dev/bcer/?view=dashboard')
  const ranking = page.getByRole('img', { name: 'Top areas by well count' })
  await ranking.press('End')
  const rankedReadout = ranking.locator('..').getByRole('status')
  await expect(rankedReadout).toContainText('Northern')
  await expect(rankedReadout).toContainText('3 wells')
  await expect(rankedReadout).not.toContainText('Top areas by well count')
  await ranking.press('Enter')
  await expect(page).toHaveURL(/view=areas&area=11/)
})

test('a LiDAR histogram opens both survey series for editing', async ({ page }) => {
  await page.goto('/dev/lidar/change')
  const chart = page.getByLabel('Share of cells by maximum height')
  await expect(chart.locator('[data-graphkit="measure"]')).toHaveCount(20)
  await chart.locator('..').getByRole('button', { name: 'Report figure', exact: true }).first().click()
  await page.getByRole('button', { name: 'Edit report figure' }).click()
  const editor = page.locator('.gk-editor').first()
  const download = page.waitForEvent('download')
  await editor.getByRole('button', { name: 'Chart JSON' }).click()
  const source = JSON.parse(await readFile(await (await download).path(), 'utf8')).source
  expect(source.series).toHaveLength(2)
  expect(source.options.categories).toHaveLength(10)
})

test('material slices select the matching legend category and keep the report available', async ({ page }) => {
  await page.goto('/dev/trace')
  const segments = page.locator('[data-graphkit="slice"]')
  await expect(segments).toHaveCount(4)
  await segments.nth(1).dispatchEvent('click')
  const choice = page.getByRole('button', { name: /kg/, pressed: true })
  await expect(choice).toHaveCount(1)
  await expect(segments.first()).toHaveAttribute('opacity', '0.4')
  await choice.click()
  await expect(segments.first()).toHaveAttribute('opacity', '1')
  await page.getByRole('button', { name: 'Report figure', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit report figure' })).toBeVisible()
})

test('FRESH synchronizes stack selection with the day slider and opens the full schedule', async ({ page }) => {
  await page.goto('/dev/forestry/fresh?view=crews')
  const chart = page.getByRole('img', { name: 'Daily equipment assignments' })
  const slider = page.getByRole('slider', { name: 'Schedule day' })
  await expect(chart.locator('[data-graphkit="bar"]').first()).toBeVisible()
  await chart.press('End')
  await expect(chart.locator('..').getByRole('status')).toContainText('Day 130')
  await chart.press('Enter')
  await expect(slider).toHaveAttribute('aria-valuenow', '130')
  await chart.press('Home')
  await chart.press('Space')
  await expect(slider).toHaveAttribute('aria-valuenow', '1')
  await page.getByRole('button', { name: 'Report figure', exact: true }).first().click()
  await expect(page.getByRole('button', { name: 'Edit report figure' })).toBeVisible()
})

test('FRESH terrain keeps distance samples and marks at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 770 })
  await page.goto('/dev/forestry/fresh?view=terrain')
  const profile = page.getByRole('img', { name: 'Ground elevation by distance' })
  await expect(profile.locator('[data-graphkit="line"]')).toBeVisible()
  await expect(profile.locator('[data-graphkit="scatter"]').first()).toBeVisible()
  await profile.press('Home')
  await expect(profile.locator('..').getByRole('status')).toContainText('m from start')
  const box = await profile.boundingBox()
  expect(box!.x + box!.width).toBeLessThanOrEqual(375)
})

test('BCER well legend changes both the displayed bars and the editable report', async ({ page }) => {
  const detail = {
    overview: { waNum: 42 },
    fracSummary: [],
    fracDescriptions: [],
    activityLocations: [],
    payZones: [],
    gasAnalysis: [],
    recentGasAnalysis: [],
    productionSeries: [],
    calendarYearSeries: [],
    fiscalYearSeries: ['2024', '2025'].map((fiscalYear) => ({
      fiscalYear,
      gasKm3: null,
      oilM3: 1,
      oilBbl: 6,
      condensateM3: 2,
      condensateBbl: 12,
    })),
  }
  const files: Record<string, unknown> = {
    'search.json.gz': [],
    'meta.json.gz': {},
    'manifest.json.gz': { batches: [{ index: 1, minWa: 42, maxWa: 42 }] },
    'batch-1.json.gz': { '42': detail },
  }
  await page.route('https://projects.ahmadjalil.com/BCER/data/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop()!
    return file in files ? route.fulfill({ json: files[file] }) : route.fulfill({ status: 404 })
  })
  await page.goto('/dev/bcer/?view=wells&well=42')
  await page.getByRole('tab', { name: 'Production', exact: true }).click()
  const chart = page.getByRole('img', { name: 'Oil and condensate by fiscal year' })
  const panel = page.locator('section').filter({ has: chart }).last()
  const bars = chart.locator('[data-graphkit="bar"]')
  await expect(bars).toHaveCount(4)
  await panel.getByRole('button', { name: /^Oil \(/, pressed: true }).click()
  await expect(bars).toHaveCount(2)
  await chart.press('Home')
  await expect(chart.locator('..').getByRole('status')).toContainText('Condensate')
  await chart.press('Escape')
  await expect(panel.getByRole('button', { name: /^Condensate \(/, pressed: true })).toBeDisabled()
  await panel.getByRole('button', { name: 'Report figure' }).click()
  await page.getByRole('button', { name: 'Edit report figure' }).click()
  const download = page.waitForEvent('download')
  await page.locator('.gk-editor').first().getByRole('button', { name: 'Chart JSON' }).click()
  const source = JSON.parse(await readFile(await (await download).path(), 'utf8')).source
  expect(source.series).toHaveLength(1)
  expect(source.series[0].name).toMatch(/^Condensate/)
})

test('BCER keeps the original monthly scale, endpoints, active point and mobile year labels', async ({ page }) => {
  const points = Array.from({ length: 60 }, (_, i) => ({ label: String(i + 1), value: 42_204_087.8 / (i + 1) }))
  const fiscal = Array.from({ length: 17 }, (_, i) => ({ label: 2011 + i + '/' + (12 + i), value: i * 10 }))
  await page.route('https://projects.ahmadjalil.com/BCER/data/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop()
    const json =
      file === 'dashboard.json.gz'
        ? {
            totalWells: 1,
            totalHorizontal: 1,
            totalVertical: 0,
            topAreas: [],
            topFormations: [],
            orientationBreakdown: [],
            recentWells: [],
            productionLeaders: [],
          }
        : file === 'aggregate-production.json.gz'
          ? {
              wellCount: 1,
              earliestFirstProd: null,
              latestFirstProd: null,
              monthlyProduction: points,
              monthlyAvgDaily: points.map((p) => ({ ...p, value: p.value / 30 })),
              calendarYearProduction: points.slice(0, 5),
              fiscalYearProduction: fiscal,
            }
          : file === 'search.json.gz'
            ? []
            : file === 'meta.json.gz'
              ? {}
              : null
    return json ? route.fulfill({ json }) : route.fulfill({ status: 404 })
  })
  await page.setViewportSize({ width: 2128, height: 950 })
  await page.goto('/dev/bcer/?view=dashboard', { waitUntil: 'domcontentloaded' })
  const chart = page.getByRole('img', { name: 'Monthly gas by month from first production' })
  const daily = page.getByRole('img', { name: 'Average daily gas by month from first production' })
  await chart.waitFor()
  await page.locator('label').filter({ hasText: 'Gas units' }).first().getByRole('combobox').click()
  await page.getByRole('option', { name: 'MCF', exact: true }).click()
  await expect(chart.getByText('1.6B', { exact: true })).toBeVisible()
  const expected = ['Month 1', ...Array.from({ length: 12 }, (_, i) => 'Month ' + (i + 1) * 5)]
  for (const c of [chart, daily]) await expect(c.locator('text[transform]')).toHaveText(expected)
  const grids = chart.locator('[data-graphkit="vertical-grid"]')
  await expect(grids).toHaveCount(13)
  const tooltip = chart.locator('..').getByRole('tooltip')
  await chart.scrollIntoViewIfNeeded()
  const box = (await chart.boundingBox())!
  const first = Number(await grids.first().getAttribute('x1'))
  const last = Number(await grids.last().getAttribute('x1'))
  const client = (i: number) => box.x + first + ((last - first) * i) / 59
  const x = client(31)
  await page.mouse.move(x, box.y + 75)
  await expect(tooltip).toContainText('Month 32')
  const rect = (await tooltip.boundingBox())!
  expect(rect.x - x).toBeGreaterThan(0)
  expect(rect.x - x).toBeLessThan(20)
  await page.mouse.move(x, box.y + 105)
  await expect.poll(async () => (await tooltip.boundingBox())!.y - rect.y).toBeCloseTo(30, 0)
  await expect(chart.locator('[data-graphkit="active-point"]')).toHaveCount(1)
  await page.mouse.click(x, box.y + 105)
  await page.mouse.move(client(59) - 1, box.y + 105)
  await expect(tooltip).toContainText('Month 32')
  await chart.press('Escape')
  await expect(tooltip).toHaveCount(0)
  await chart.press('End')
  await expect(tooltip).toContainText('Month 60')
  const end = (await tooltip.boundingBox())!
  expect(end.x + end.width).toBeLessThanOrEqual(box.x + box.width)
  await page.setViewportSize({ width: 390, height: 844 })
  const years = page.getByRole('img', { name: 'Gas by fiscal year' }).locator('text[transform]')
  await expect(years.first()).toHaveText('2011/12')
  await expect(years.last()).toHaveText('2027/28')
  await expect(chart.locator('text[transform]').last()).toHaveText('Month 60')
})

test('CANUE keeps empty bins inspectable without drawing a bar and exports the displayed counts', async ({ page }) => {
  const property = 'aqfpm_avf__aqfpm_avf23_01'
  const counts = [154, 33, 22, 10, 5, 2, 0, 2, 0, 1]
  const values = counts.flatMap((count, i) => Array<number>(count).fill(i + 0.5))
  values[0] = 0
  values[values.length - 1] = 10
  const rows = values.map((value, i) => ({
    boundaryId: String(i),
    boundaryName: 'Area ' + i,
    values: { [property]: value },
  }))
  await page.route('**/canue-bc-grid-v2-app-catalog.json', (route) =>
    route.fulfill({
      json: {
        version: 2,
        view: 'BC',
        mode: 'grid',
        gridKm: 1,
        vectorLayer: 'canue',
        r2Prefix: '',
        metadataLookup: '',
        families: [
          {
            id: 'air-quality',
            label: 'Air quality',
            years: [2023],
            datasetCount: 1,
            layerCount: 1,
            variableCount: 1,
            layers: [
              {
                year: 2023,
                pmtiles: { path: 'sample', url: 'https://example.com/unused.pmtiles', bytes: 1 },
                datasets: ['aqfpm_avf'],
                variables: [
                  {
                    property,
                    dataset: 'aqfpm_avf',
                    variable: 'aqfpm_avf23_01',
                    metadataRef: 'test',
                    count: rows.length,
                    min: 0,
                    max: 10,
                  },
                ],
                features: rows.length,
                sourceRows: rows.length,
              },
            ],
          },
        ],
      },
    }),
  )
  await page.route('**/community_health_service_areas.json*', (route) =>
    route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { CMNTY_HLTH_SERV_AREA_CODE: '0', CMNTY_HLTH_SERV_AREA_NAME: 'North' },
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [-123, 53],
                  [-122, 53],
                  [-122, 54],
                  [-123, 54],
                  [-123, 53],
                ],
              ],
            },
          },
        ],
      },
    }),
  )
  await page.route('**/canue/aggregates-v2/bcHealth/chsa/air-quality_2023_aggregate.json*', (route) =>
    route.fulfill({ json: { rows } }),
  )
  await page.goto('/misc/?boundary=chsa')
  await page.getByRole('button', { name: 'Graphs', exact: true }).click()
  const plot = page.locator('section figure [data-graphkit="cartesian"] svg[role="img"]')
  const bars = plot.locator('[data-graphkit="bar"]')
  await expect(bars).toHaveCount(8)
  const heights = await bars.evaluateAll((elements) => elements.map((bar) => bar.getBoundingClientRect().height))
  expect(heights[0] / heights[7]).toBeCloseTo(154, 1)
  await plot.press('Home')
  for (let i = 0; i < 6; i++) await plot.press('ArrowRight')
  await expect(plot.locator('..').getByRole('tooltip')).toContainText('Areas 0')
  await page.getByRole('button', { name: 'Report figure', exact: true }).click()
  await page.getByRole('button', { name: 'Edit report figure' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Chart JSON' }).click()
  const source = JSON.parse(await readFile(await (await download).path(), 'utf8')).source
  expect(source.bins.map((bin: { count: number }) => bin.count)).toEqual(counts)
})
