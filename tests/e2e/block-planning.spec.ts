import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { choose } from './styled-select'
import { openTeachingPlan, wholeUnitPlan } from './teaching-plan'

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).first()

async function openSample(page: Page, plan?: unknown) {
  await page.goto('/dev/forestry/block-planning?interface=guided')
  await openTeachingPlan(page, plan)
  await expect(page.getByTestId('block-planning-trend')).toBeVisible({ timeout: 30_000 })
}

test('the sample compares every schedule over time, in every interface', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openSample(page)
  await page.getByRole('tab', { name: 'Compare' }).click()
  const compare = page.getByTestId('block-planning-compare')
  await expect(compare).toContainText('Deferred 10 years')
  // Hectares only: a few openings are not held to the whole unit's targets.
  await expect(compare).toContainText(/Proposed.*\d+ more/)
  await expect(compare).not.toContainText(/target|closer|farther|Unclassified/)
  // The Board's published 2015 and 2018 shares for the sample's unit sit beside the projection.
  await expect(page.getByTestId('block-planning-published')).toContainText('2018')

  // The graphs open on the hectares in each size class, and say what they count.
  const graphs = page.getByTestId('block-planning-trend')
  await expect(graphs.getByRole('figure')).toHaveCount(4)
  await expect(graphs.getByRole('figure').first()).toContainText(/Small · <50 ha\s*\d+ ha/)
  await expect(graphs.getByRole('status')).toContainText(
    /In 2026, Proposed has \d+ ha of young forest, \d+ ha more than No further harvest/,
  )
  await expect(graphs).toContainText('2 past openings loaded')
  await expect(graphs).not.toContainText(/ha (over|under)/)
  await expect(button(page, 'Graph options')).toHaveCount(0)
  await expect(graphs).toContainText('in the other schedules')
  // A year pressed on the graph moves the map, and the sentence follows.
  await graphs.getByRole('img').first().locator('.cursor-pointer').nth(2).click()
  await expect(graphs.getByRole('status')).toContainText('In 2036, Proposed')
  await expect(page.getByText('Map · Proposed · 2036')).toBeVisible()
  await graphs.getByRole('button', { name: /^Small/ }).click()
  await expect(graphs.getByRole('button', { name: /^Small/ })).toHaveAttribute('aria-pressed', 'true')
  // A cut year changed beside the graph says what it did.
  await graphs.getByRole('button', { name: 'Try other cut years' }).click()
  await choose(graphs.getByRole('combobox', { name: 'Block 1' }), '')
  await expect(graphs.getByTestId('block-planning-cut-years')).toContainText(
    /With Block 1 not cut \(was 2026\), .+ patches in 2036 go from \d+ to \d+ ha/,
  )
  await choose(graphs.getByRole('combobox', { name: 'Block 1' }), '2026')

  for (const id of ['ribbon', 'guided-map', 'dashboard']) {
    await page.goto(`/dev/forestry/block-planning?interface=${id}`)
    // The plan is kept in this browser and opens in each interface.
    await expect(page.getByTestId('block-planning-trend')).toBeVisible({ timeout: 30_000 })
    await expect(page).toHaveURL(new RegExp(`interface=${id}`))
  }
  await expect(page.getByTestId('block-planning-table')).toContainText('Deferred 10 years · 2036')
})

test('a plan with its whole unit holds each size class to its target', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openSample(page, wholeUnitPlan)
  await page.getByRole('tab', { name: 'Compare' }).click()
  // Closer and farther are against the same year with no further harvest.
  const compare = page.getByTestId('block-planning-compare')
  await expect(compare).toContainText(/target \d+%/)
  await expect(compare).toContainText(/closer|farther/)
  const graphs = page.getByTestId('block-planning-trend')
  await expect(graphs.getByRole('figure').first()).toContainText(/Small · <50 ha\s*target \d+%\s*\d+ ha (over|under)/)
  await expect(graphs.getByRole('status')).toContainText(
    /In 2026, Proposed is furthest from target in .+: \d+ ha (over|under), .+ No further harvest/,
  )
  await graphs.getByRole('img').first().locator('.cursor-pointer').nth(2).click()
  const options = page.getByRole('dialog', { name: 'Graph options' })
  await button(page, 'Graph options').click()
  await options.getByRole('button', { name: 'Total gap' }).click()
  await expect(graphs.getByRole('figure').first()).toContainText('Distance from the targets')
  // Every schedule, one line each, in the chart's legend and the comparison table.
  const legend = graphs.getByRole('list', { name: 'Schedules' })
  for (const name of ['No further harvest', 'Proposed', 'Deferred 10 years']) await expect(legend).toContainText(name)
  await options.getByRole('button', { name: 'By patch size' }).click()
  await expect(graphs.getByRole('figure')).toHaveCount(4)
  // The Board measured whole units, so its figures are drawn beside one.
  await expect(legend).toContainText('Forest Practices Board')
  await options.getByRole('button', { name: 'Bars' }).click()
  await choose(options.getByRole('combobox', { name: 'Year' }), '2036')
  await page.keyboard.press('Escape')
  await expect(graphs).toContainText('In 2036, the year on the map')
  // Schedules that match are drawn once and named in the sentence.
  await expect(graphs.getByRole('listitem').filter({ hasText: 'Proposed' })).toHaveCount(4)
})

// Read the existing map's source and check that a visible layer actually draws it.
async function patchSource(page: Page, sourceId = 'fill-shared-planning-patches') {
  return page
    .getByTestId('block-planning-map')
    .locator('.maplibregl-map')
    .evaluate(async (container, id) => {
      const key = Object.keys(container).find((name) => name.startsWith('__reactFiber$'))!
      type Map = import('maplibre-gl').Map
      type Hook = { memoizedState?: { current?: Map } | Map; next?: Hook }
      type Fiber = { memoizedState?: Hook; return?: Fiber }
      let fiber = (container as unknown as Record<string, Fiber>)[key]
      for (let depth = 0; fiber && depth < 200; depth++, fiber = fiber.return!) {
        for (let hook = fiber.memoizedState, count = 0; hook && count < 40; hook = hook.next, count++) {
          const value = hook.memoizedState
          const map =
            value && typeof value === 'object' && 'current' in value ? value.current : (value as Map | undefined)
          if (map?.getContainer?.() !== container) continue
          const source = map.getSource<import('maplibre-gl').GeoJSONSource>(id)
          if (
            !source ||
            !map.getStyle().layers.some((l) => l.type === 'fill' && l.source === id && l.layout?.visibility !== 'none')
          )
            return null
          const data = await source.getData()
          if (data.type !== 'FeatureCollection') return null
          const point = map.project([-122.7755, 53.9925])
          return {
            count: data.features.length,
            trial: !!data.features[0]?.properties?.method,
            point: { x: point.x, y: point.y },
          }
        }
      }
      return null
    }, sourceId)
}

test('a joining distance test uses the plan map, schedule and year and keep the planner intact', async ({ page }) => {
  // Two complete planner starts, including a reload to check storage and the map.
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1440, height: 920 })
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await openSample(page)
  const compare = page.getByRole('tab', { name: 'Compare' })
  await compare.click()
  const published = page.getByTestId('block-planning-published')
  const initial = await published.innerText()
  const section = page.getByRole('group', { name: 'Compare', exact: true })
  const open = page.getByRole('button', { name: 'Test a different joining distance' })
  await open.click()
  const editor = page.getByTestId('patch-methods')
  const result = page.getByTestId('patch-method-results')
  const trial = editor.getByRole('combobox', { name: 'Rules to test' })
  await choose(trial, 'Touching harvests · 0–20')
  const onMap = (n: number, trial = true) => expect.poll(() => patchSource(page)).toMatchObject({ count: n, trial })
  await expect(result).toContainText('2 → 3')
  const tiles = result.locator('dl[aria-label="Patch comparison"]')
  await expect(tiles).not.toContainText('Reference ·')
  await onMap(3)
  await editor.getByRole('button', { name: 'Reference', exact: true }).click()
  await onMap(2)
  const map = page.getByTestId('block-planning-map')
  await expect(async () => {
    await map.locator('.maplibregl-canvas').click({ position: (await patchSource(page))!.point })
    await expect(result.getByTestId('method-selection')).toContainText('Opening A', { timeout: 1500 })
  }).toPass({ timeout: 15000 })
  await expect(result.getByTestId('method-selection')).toContainText('Block 1')
  await editor.getByRole('button', { name: 'Changed class' }).click()
  await expect(result).toContainText('Changed class on the map')
  await onMap(2)
  await choose(page.getByRole('combobox', { name: 'Year on the map' }), '2036')
  await expect(result).toContainText('2 → 2')
  await onMap(0, false)
  await choose(page.getByRole('combobox', { name: 'Schedule on the map' }), 'No further harvest')
  await expect(result).toContainText('1 → 1')
  await choose(page.getByRole('combobox', { name: 'Year on the map' }), '2026')
  await choose(page.getByRole('combobox', { name: 'Schedule on the map' }), 'Proposed')
  await expect(result).toContainText('2 → 3')
  await choose(trial, 'Prince George · 2005')
  await choose(editor.getByRole('combobox', { name: 'Preview test through' }), 'Stage 1 · 150 m')
  await expect(editor).toContainText('Preview stops after stage 1')
  await editor.getByRole('button', { name: /^Distances and ages/ }).click()
  const buffer = editor.getByRole('spinbutton', { name: 'Buffer (m)' }).first()
  await buffer.fill('45')
  await buffer.press('Tab')
  await result.getByRole('button', { name: /^How the openings join/ }).click()
  await expect(result).toContainText('Within 90 m')
  await editor.getByRole('button', { name: /Save or share rules/ }).click()
  await editor.getByPlaceholder('Name this method').fill('90 m join')
  await section.getByRole('button', { name: 'Schedules' }).click()
  await open.click()
  await expect(editor.getByPlaceholder('Name this method')).toHaveValue('90 m join')
  await button(page, 'Save copy').click()
  await expect(editor).toContainText('Saved in this browser.')
  await section.getByRole('button', { name: 'Schedules' }).click()
  await onMap(2, false)
  await expect(page.getByTestId('block-planning-trend')).toBeVisible()
  await expect(published).toHaveText(initial, { useInnerText: true })
  await page.reload()
  await open.click()
  await choose(trial, 'My presets · 90 m join')
  await editor.getByRole('button', { name: /^Distances and ages/ }).click()
  await expect(buffer).toHaveValue('45')
  await result.getByRole('button', { name: /^How the openings join/ }).click()
  await expect(result).toContainText('Within 800 m')
  const minAge = editor.getByRole('spinbutton', { name: 'Minimum age (yr)' })
  // Excluding this year's block adds a reference line to just the middle tile.
  // The values must stay aligned even when one tile has a second description.
  await minAge.fill('1')
  await minAge.press('Tab')
  await expect(tiles).toContainText('Reference · 98.55 ha')
  const tops = await tiles
    .locator('div > dd:first-of-type')
    .evaluateAll((values) => values.map((item) => item.getBoundingClientRect().top))
  expect(tops).toHaveLength(3)
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1)
  await minAge.fill('21')
  await minAge.press('Tab')
  await expect(editor).toContainText('Minimum age must')
  await expect(result).toBeHidden()
  await onMap(0, false)
  await editor.getByRole('button', { name: /Save or share rules/ }).click()
  await button(page, 'Remove saved preset').click()
  await expect(trial).toContainText('Fixed gap · 150 m')
})

test('a drawn block is timed per schedule and saved with the plan', async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openSample(page)
  await page.getByRole('tab', { name: 'Blocks' }).click()
  await page.getByTestId('block-planning-steps').getByRole('button', { name: 'Draw', exact: true }).click()
  const canvas = page.getByTestId('block-planning-map').locator('.maplibregl-canvas')
  const box = (await canvas.boundingBox())!
  const corners = [
    [0.15, 0.15],
    [0.3, 0.15],
    [0.3, 0.3],
    [0.15, 0.3],
  ]
  for (const [x, y] of corners) await canvas.click({ position: { x: box.width * x, y: box.height * y } })
  await canvas.click({ position: { x: box.width * corners[0][0], y: box.height * corners[0][1] } })
  await expect(page.getByRole('list', { name: 'Blocks' })).toContainText('Block 2')

  // New blocks start in the schedule under review; the deferred schedule reads them ten years later.
  await page.getByRole('tab', { name: 'Schedules' }).click()
  const timing = page.getByTestId('block-planning-timing')
  await expect(timing.getByLabel('Year Proposed cuts Block 2')).toHaveValue('2026')
  await expect(timing.getByLabel('Year Deferred 10 years cuts Block 2')).toHaveAttribute('placeholder', '2036')
  await timing.getByLabel('Year Proposed cuts Block 2').fill('2031')
  await timing.getByLabel('Year Proposed cuts Block 2').press('Enter')
  await expect(timing.getByLabel('Year Deferred 10 years cuts Block 2')).toHaveAttribute('placeholder', '2041')

  await button(page, 'Save & export').click()
  const dialog = page.getByTestId('block-planning-export')
  await expect(dialog.locator('iframe')).toBeVisible()
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download', exact: true }).click()
  const plan = JSON.parse(await readFile((await (await download).path())!, 'utf8'))
  expect(plan.format).toBe('pgmaps-block-plan/v2')
  const block = plan.blocks.find((b: { name: string }) => b.name === 'Block 2')
  expect(plan.schedules.find((s: { id: string }) => s.id === 'proposed').entries[block.id]).toEqual({ year: 2031 })

  // The assessment record waits for the run and carries the index, marked as no legal test.
  await dialog.getByRole('button', { name: 'Assessment record' }).click()
  const record = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download', exact: true }).click()
  const saved = JSON.parse(await readFile((await (await record).path())!, 'utf8'))
  expect(saved.format).toBe('pgmaps-block-assessment/v1')
  expect(saved.planningIndex.notALegalTest).toBe(true)
  expect(saved.schedules).toHaveLength(3)
})

/** A square of `size` degrees, for the stubbed DataBC answers. */
const square = (west: number, south: number, size: number) => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [west + size, south],
      [west + size, south + size],
      [west, south + size],
      [west, south],
    ],
  ],
})

test('the order’s unit and past disturbances are read from DataBC and checked against the Board', async ({ page }) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const asked: string[] = []
  // DataBC is stubbed: the reads run in a worker, which the browser context's routes also serve.
  await page.context().route(/RMP_PLAN_LEGAL_POLY_SVW/, (route) => {
    asked.push('unit')
    return route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          {
            geometry: square(-122.6, 53.9, 0.2),
            properties: {
              LEGAL_FEAT_ATRB_2_NAME: 'NDZ_NAME',
              LEGAL_FEAT_ATRB_3_NAME: 'ORG_CODE',
              LEGAL_FEAT_ATRB_5_VALUE: 'A5',
              LEGAL_FEAT_ATRB_6_NAME: 'NDZ_SUB',
            },
          },
        ],
      },
    })
  })
  await page.context().route(/MapServer\/543\/query/, (route) => {
    asked.push('cutblocks')
    return route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          {
            geometry: square(-122.55, 53.95, 0.02),
            properties: { VCCB_SYSID: 1, OBJECTID: 1, HARVEST_START_YEAR_CALENDAR: 2005 },
          },
          {
            geometry: square(-122.5, 53.95, 0.03),
            properties: { VCCB_SYSID: 2, OBJECTID: 2, HARVEST_START_YEAR_CALENDAR: 2012 },
          },
        ],
      },
    })
  })
  await page.context().route(/PROT_HISTORICAL_FIRE_POLYS_SP/, (route) => {
    asked.push('fires')
    return route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          { id: 'f.1', geometry: square(-122.45, 54.0, 0.05), properties: { FIRE_NUMBER: 'G1', FIRE_YEAR: 2010 } },
        ],
      },
    })
  })
  await page.goto('/dev/forestry/block-planning?interface=guided')
  const steps = page.getByTestId('block-planning-steps')
  await choose(steps.getByRole('combobox', { name: 'Historic forest district' }), 'Prince George')
  await choose(steps.getByRole('combobox', { name: 'Natural disturbance sub-unit' }), 'Moist Interior - Mountain')
  await button(page, 'Read the order’s unit').click()
  const boundary = page.getByTestId('block-planning-unit')
  await expect(boundary).toContainText('Prince George · Moist Interior - Mountain')
  await expect(boundary).toContainText('1 polygon')
  await expect(boundary.getByRole('button', { name: 'Remove' })).toHaveCSS('white-space', 'nowrap')
  await expect(page.getByTestId('block-planning-order-unit')).toContainText('Landscape units A5')
  const district = steps.getByRole('combobox', { name: 'Historic forest district' })
  await choose(district, 'Vanderhoof')
  await expect(steps.getByText(/Boundary mismatch.*Prince George.*Vanderhoof/).filter({ visible: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Compare' }).click()
  await expect(steps.getByText(/Boundary mismatch.*Prince George.*Vanderhoof/).filter({ visible: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Area' }).click()
  await choose(district, 'Prince George')
  await expect(steps.getByText(/Boundary mismatch.*Prince George/)).toHaveCount(0)
  await expect(boundary).toContainText('Prince George · Moist Interior - Mountain')
  const patchMode = steps.getByRole('combobox', { name: 'Patches at the boundary' })
  await choose(patchMode, { value: 'clipped' })
  await expect(steps).toContainText('DataBC from 1995 · Inside unit only')
  await choose(patchMode, { value: 'whole' })
  await expect(steps).toContainText('DataBC from 1995 · 5 km buffer')
  const cutblocks = steps.getByRole('checkbox', { name: 'Cutblocks', exact: true })
  const fires = steps.getByRole('checkbox', { name: 'Fire perimeters', exact: true })
  await cutblocks.uncheck()
  await fires.uncheck()
  await expect(button(page, 'Read past disturbances')).toBeDisabled()
  await cutblocks.check()
  await fires.check()
  await expect(page.getByTestId('block-planning-offline-note')).not.toBeVisible()
  await button(page, 'About unit boundary and databc').click()
  await expect(page.getByTestId('block-planning-offline-note')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, 'Read past disturbances').click()
  const read = page.getByTestId('block-planning-databc-read')
  await expect(read).toContainText('DataBC consolidated cutblocks: 2 kept of 2 read')
  await expect(read).toContainText('DataBC historical fire perimeters: 1 kept of 1 read')
  await expect(read).toContainText('years from 1995, 5 km past the unit')
  expect(asked).toEqual(expect.arrayContaining(['unit', 'cutblocks', 'fires']))

  await page.getByRole('tab', { name: 'Compare' }).click()
  await button(page, /^Published 2015 and 2018/).click()
  await button(page, 'Check the method against these figures').click()
  await button(page, 'Run the check').click()
  const check = page.getByTestId('block-planning-board-check')
  await expect(check.getByRole('table')).toContainText('>1,000 ha', { timeout: 60_000 })
  await expect(check).toContainText('2015')
  await expect(check).not.toContainText('was not read from DataBC')
})

test('old and old interior forest are read and calculated for an order unit, with the GIS’s A10 figure named', async ({
  page,
}) => {
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const empty = { type: 'FeatureCollection', features: [] }
  // DataBC's WFS answers these reads by POST; the layer is in the body.
  await page.context().route(/openmaps\.gov\.bc\.ca\/geo\/pub\/wfs/, async (route) => {
    const body = route.request().postData() ?? ''
    if (body.includes('RMP_PLAN_LEGAL_POLY_SVW'))
      return route.fulfill({
        json: {
          type: 'FeatureCollection',
          features: [
            {
              geometry: square(-122.6, 53.9, 0.1),
              properties: {
                LEGAL_FEAT_ATRB_1_NAME: 'BECLABEL',
                LEGAL_FEAT_ATRB_1_VALUE: 'SBS wk 1',
                LEGAL_FEAT_ATRB_3_NAME: 'ORG_CODE',
                LEGAL_FEAT_ATRB_3_VALUE: 'DPG',
                LEGAL_FEAT_ATRB_5_NAME: 'UNIT_IDENT',
                LEGAL_FEAT_ATRB_5_VALUE: 'A10',
                LEGAL_FEAT_ATRB_7_NAME: 'OLD_RETEN',
                LEGAL_FEAT_ATRB_7_VALUE: 0.12,
              },
            },
          ],
        },
      })
    if (body.includes('VEG_COMP_LYR_R1_POLY'))
      return route.fulfill({
        json: {
          type: 'FeatureCollection',
          features: [
            {
              geometry: square(-122.6, 53.9, 0.06),
              properties: {
                FEATURE_ID: 1,
                PROJ_AGE_1: 200,
                PROJECTED_DATE: '2025-12-31Z',
                BCLCS_LEVEL_2: 'T',
                FOR_MGMT_LAND_BASE_IND: 'Y',
                SPECIES_CD_1: 'SX',
                BEC_ZONE_CODE: 'SBS',
                BEC_SUBZONE: 'wk',
                BEC_VARIANT: '1',
                SITE_INDEX: 18,
              },
            },
            {
              geometry: square(-122.54, 53.9, 0.04),
              properties: {
                FEATURE_ID: 2,
                PROJ_AGE_1: 30,
                PROJECTED_DATE: '2025-12-31Z',
                BCLCS_LEVEL_2: 'T',
                FOR_MGMT_LAND_BASE_IND: 'Y',
                SPECIES_CD_1: 'PLI',
                BEC_ZONE_CODE: 'SBS',
                BEC_SUBZONE: 'mk',
                BEC_VARIANT: '1',
                SITE_INDEX: 21,
              },
            },
          ],
        },
      })
    return route.fulfill({ json: empty })
  })
  await openSample(page)
  await page.getByRole('tab', { name: 'Compare' }).click()
  await button(page, /^Old and old interior forest/).click()
  const steps = page.getByTestId('block-planning-steps')
  await choose(steps.getByRole('combobox', { name: 'Old forest unit (Map 2)' }), 'A10')
  await expect(page.getByTestId('block-planning-old-unit')).toContainText('17% of the CFLB old')
  await button(page, 'Read and calculate').click()
  const result = page.getByTestId('block-planning-old-forest')
  await expect(result).toContainText('Year', { timeout: 90_000 })
  await expect(result).toContainText('records 12% for A10; the order’s table says 17%')
  await expect(result).toContainText('no shortfall over the projection')
  // 200 m of old forest beside the 30-year-old pine is not interior until the pine passes 60, in 2056.
  await expect(result.getByRole('row', { name: /^2051/ })).toContainText('2,539 / 162')
  await expect(result.getByRole('row', { name: /^2056/ })).toContainText('2,632 / 162')

  // D.3: old forest beside the CFLB by leading species, as figures, with the order's words above them.
  await result.getByRole('button', { name: /Representative stands \(D\.3\)/ }).click()
  const d3 = page.getByTestId('block-planning-old-d3')
  await expect(d3).toContainText('i.e. non-pine forest')
  await expect(page.getByTestId('block-planning-old-d3-split')).toContainText('of old forest')
  await expect(d3.getByRole('row', { name: /^Spruce/ })).toBeVisible()

  // The map draws the same calculation for the year on the map, and its legend names what it shows.
  await result.getByRole('checkbox', { name: 'Draw on the map' }).check()
  const legend = page.getByTestId('block-planning-old-forest-legend')
  await expect(legend).toContainText('Old interior', { timeout: 60_000 })
  await expect(legend).toContainText('Old, by an edge')
  // The interior drawn is the interior counted: the panel's 2,539 ha in 2026.
  await expect(legend).toContainText(/Old interior\s*2,539 ha/)
  await expect(legend).not.toContainText('differ')
})

test('block impact isolates the selected cut, visualises joins and keeps the historical series separate', async ({
  page,
}) => {
  test.setTimeout(180000)
  await page.setViewportSize({ width: 1480, height: 940 })
  await page.route('https://basemaps.cartocdn.com/**', (r) =>
    r.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await openSample(page)
  await page.getByRole('tab', { name: 'Compare' }).click()
  const compare = page.getByRole('group', { name: 'Compare', exact: true })
  await compare.getByRole('button', { name: 'Block impact' }).click()
  const editor = page.getByTestId('block-impact')
  const view = (name: string) => editor.getByRole('button', { name, exact: true }).click()
  await expect(page.getByTestId('impact-totals')).toContainText('65.7 ha → 98.55 ha')
  await expect(page.getByTestId('join-links')).toContainText('58.9 m')
  const results = page.getByTestId('patch-method-results')
  const info = results.getByRole('button', { name: 'About this comparison' })
  await expect(results).not.toContainText('Synthetic demonstration')
  await info.click()
  const dialog = page.getByRole('dialog', { name: 'About this comparison' })
  await expect(dialog).toContainText('Synthetic demonstration near Prince George')
  await expect(dialog).toContainText('No reporting boundary')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(info).toBeFocused()
  const chart = results.getByRole('figure')
  const metric = (name: string) => results.getByRole('button', { name, exact: true }).click()
  await expect(chart).toContainText('66.7%')
  await expect(chart).not.toContainText('Target')
  await metric('Count')
  await expect(chart).toContainText(/<50 ha.*Without\s*2.*With\s*1/)
  await metric('Area')
  await expect(chart).toContainText('65.7 ha')
  await metric('Table')
  await expect(chart).toHaveCount(0)
  await expect(results).toContainText('65.7 ha ÷ 98.55 ha = 66.7%')
  await expect(results.getByText('32.85 ha', { exact: true })).toHaveCount(3)
  await metric('Share')
  await view('Changed')
  await expect.poll(() => patchSource(page)).toMatchObject({ count: 1 })
  await view('Without')
  await expect.poll(() => patchSource(page)).toMatchObject({ count: 2 })
  await view('With')
  await view('Buffers')
  await expect.poll(() => patchSource(page)).toMatchObject({ count: 0 })
  await view('Swipe')
  const slider = page.getByTestId('block-impact-swipe-slider')
  await slider.press('ArrowRight')
  await expect(slider).toHaveAttribute('aria-valuenow', '51')
  await expect(page.getByTestId('block-planning-map').locator('.maplibregl-canvas')).toHaveCount(2)
  await view('With')
  await view('Edges')
  await expect(page.getByTestId('ground-results')).toContainText('165.03 ha')
  await view('Result')
  await choose(page.getByRole('combobox', { name: 'Year on the map' }), '2036')
  await expect(page.getByTestId('impact-totals')).toContainText('32.85 ha → 65.7 ha')
  await expect(page.getByTestId('join-links')).toHaveCount(0)
  await compare.getByRole('button', { name: 'Schedules' }).click()
  await button(page, /^Published 2015 and 2018/).click()
  await button(page, /Explore 12 historical comparisons/).click()
  await expect(page.getByTestId('historical-checks')).toContainText('10 of 12')
  const history = page.getByTestId('historical-checks')
  await expect(history.getByRole('figure')).toContainText(/Board\s*53.9%.*PGMaps\s*55.7%.*Target\s*40.0%/)
  await choose(history.getByRole('combobox', { name: 'Historical year' }), '2015')
  await expect(history.getByRole('figure')).toContainText('44.0%')
  await history.getByRole('button', { name: 'Table', exact: true }).click()
  await expect(history.getByRole('figure')).toHaveCount(0)
  await expect(history).toContainText('45.3%')
  await expect(page.getByTestId('block-planning-compare')).toContainText('Proposed')
})

test('annual eligibility follows the block and a retained island changes only the local edge screen', async ({
  page,
}) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1460, height: 935 })
  await page.route('https://basemaps.cartocdn.com/**', (r) =>
    r.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await openSample(page)
  await page.getByRole('tab', { name: 'Compare' }).click()
  await page.getByRole('group', { name: 'Compare', exact: true }).getByRole('button', { name: 'Block impact' }).click()
  const evolution = page.getByTestId('patch-evolution')
  await evolution.getByRole('button', { name: /^Patch evolution/ }).click()
  await button(page, 'Calculate annual changes').click()
  await expect(evolution).toContainText('Lost connections · Opening A', { timeout: 30000 })
  await expect(evolution).toContainText('Aged out · Opening A')
  await expect(evolution.getByRole('button', { name: '2032', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Map 2031').click()
  await expect(page.getByTestId('block-impact')).toContainText('Viewing 2031')
  await expect(evolution).toContainText('Lost connections · Opening A')
  await button(page, 'Edges').click()
  const results = page.getByTestId('ground-results')
  await expect(results).toContainText('165.03 ha', { timeout: 30000 })
  await expect.poll(() => patchSource(page, 'fill-shared-impact-fringe')).toMatchObject({ count: 1 })
  await button(page, /^Habitat and retention/).click()
  const island = {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-122.7689, 53.991],
          [-122.7629, 53.991],
          [-122.7629, 53.994],
          [-122.7689, 53.994],
          [-122.7689, 53.991],
        ],
      ],
    },
  }
  await page.locator('input[aria-label="Habitat GeoJSON"]').setInputFiles({
    name: 'Island.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(JSON.stringify(island)),
  })
  await expect(results).toContainText('Inside block')
  await expect(results).toContainText('With · 0.00 ha')
  const retain = page.getByRole('checkbox', { name: 'Retain mapped areas inside this block' })
  await expect(retain).toBeVisible()
  await retain.check()
  await expect(results).toContainText('With · 5.85 ha')
  await expect(retain).toBeChecked()
  await expect.poll(() => patchSource(page, 'fill-shared-impact-interior')).toMatchObject({ count: 1 })
  await expect(page.getByTestId('impact-totals')).toContainText('65.7 ha → 98.55 ha')
  await choose(page.getByRole('combobox', { name: 'Schedule on the map' }), 'Deferred 10 years')
  await expect(evolution).toContainText('Calculate annual changes')
  await expect(page.getByTestId('evolution-detail')).toHaveCount(0)
})
