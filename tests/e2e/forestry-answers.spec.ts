import { expect, test, type Page } from '@playwright/test'
import { openSection } from './plan-sections'
import { choose } from './styled-select'

// Does each block meet the rules: read for itself, answered plainly, and open to the reviewer's own words.
test.use({ serviceWorkers: 'block' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const rule = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Does it meet the rules' }).getByRole('listitem', { name, exact: true })
/** A rule opened from the list, in full. */
async function openRule(page: Page, name: string) {
  await rule(page, name).getByRole('button').click()
  return page.getByRole('dialog', { name })
}
/** The stewardship plan is kept aside, because most planners know it before they draw a block. */
async function showKnown(page: Page) {
  const rules = page.getByRole('region', { name: 'Does it meet the rules' })
  await expect(rules).toContainText('Not counted:', { timeout: 60_000 })
  await rules.getByRole('button', { name: 'Show', exact: true }).click()
}
const square = (x: number, y: number) => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, y],
      [x + 0.008, y],
      [x + 0.008, y + 0.004],
      [x, y + 0.004],
      [x, y],
    ],
  ],
})

async function importBlocks(page: Page) {
  await page.goto('/dev/forestry/')
  await button(page, 'Draw or import blocks').click({ timeout: 45_000 })
  await page.locator('input[aria-label="Import blocks"]').setInputFiles({
    name: 'ridge.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', properties: { name: 'North', year: 2030 }, geometry: square(-122.5, 53.9) },
          { type: 'Feature', properties: { name: 'South', year: 2030 }, geometry: square(-122.3, 53.9) },
        ],
      }),
    ),
  })
  await expect(page.getByTestId('block-planning-steps')).toContainText('South')
  await button(page, 'Block checks').click()
  await expect(page.getByRole('region', { name: 'Block plan', exact: true })).toContainText('Harvest in 2030')
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(150_000)
  await page.route(/^https:/, (route) => route.abort())
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
})

test('a block is checked for itself, and the reviewer can answer otherwise', async ({ page }) => {
  const asked: string[] = []
  // Every public layer answers, and none has anything on the block.
  await page.route('https://openmaps.gov.bc.ca/**', (route) => {
    asked.push(decodeURIComponent(route.request().url() + (route.request().postData() ?? '')))
    return route.fulfill({ json: { type: 'FeatureCollection', features: [], numberMatched: 0, totalFeatures: 0 } })
  })
  await importBlocks(page)
  await openSection(page, 'Rules')
  await expect(rule(page, 'Parks and reserves')).toContainText('Meets', { timeout: 60_000 })
  await expect(await openRule(page, 'Parks and reserves')).toContainText('No park or reserve is mapped on the block.')
  await page.keyboard.press('Escape')
  await expect(rule(page, 'Forest stewardship plan')).toContainText('Does not meet')
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.filter((url) => /North|South/.test(url))).toEqual([])

  const row = rule(page, 'Forest stewardship plan')
  let plan = await openRule(page, 'Forest stewardship plan')
  await button(page, 'Change the answer on forest stewardship plan').click()
  await plan.getByRole('combobox', { name: 'Your answer' }).click()
  await page.getByRole('option', { name: 'Meets', exact: true }).click()
  await plan.getByLabel('In your words').fill('Covered by the amendment approved last week.')
  await button(page, 'Save my answer').click()
  await expect(plan).toContainText('Covered by the amendment approved last week.')
  await page.reload()
  await showKnown(page)
  await expect(row).toContainText('Meets', { timeout: 45_000 })
  plan = await openRule(page, 'Forest stewardship plan')
  await expect(plan).toContainText('Covered by the amendment approved last week.')
  await expect(plan).toContainText('Your answer')
  await plan.getByRole('button', { name: 'What this answer rests on' }).click()
  await expect(page.getByText('Worked out as “does not meet”')).toBeVisible()
})

test('the stewardship plans PGMaps holds open to read, and one is chosen to work under', async ({ page }) => {
  await page.route('https://openmaps.gov.bc.ca/**', (route) => {
    const asked = decodeURIComponent(route.request().url() + (route.request().postData() ?? ''))
    const unit = (id: number, amendment: number) => ({
      type: 'Feature',
      id: 'u' + id,
      geometry: square(-122.5, 53.9),
      properties: {
        FSP_ID: id,
        FDU_ID: 1,
        FSP_AMENDMENT_NUMBER: amendment,
        LIFE_CYCLE_STATUS_CODE: 'APPROVED',
      },
    })
    const features = asked.includes('FSP_FDU_POLY_SPG') ? [unit(24, 27), unit(1067, 2)] : []
    return route.fulfill({
      json: { type: 'FeatureCollection', features, numberMatched: features.length, totalFeatures: features.length },
    })
  })
  await importBlocks(page)
  await openSection(page, 'Rules')
  await showKnown(page)
  await expect(rule(page, 'Forest stewardship plan')).toContainText('To settle', { timeout: 60_000 })
  const dialog = await openRule(page, 'Forest stewardship plan')
  const plans = dialog.getByRole('region', { name: 'Stewardship plans' })
  await expect(plans).toContainText('BCTS Prince George 2023–28', { timeout: 30_000 })
  await expect(plans).toContainText('Amendment 27 is in force')
  await plans.getByRole('tab', { name: /^Measures/ }).click()
  await expect(plans).toContainText('invasive plant')
  await plans.getByRole('tab', { name: /^Reforestation/ }).click()
  await expect(plans.getByRole('table').first()).toBeVisible()
  await plans.getByRole('tab', { name: /^Amendments/ }).click()
  const history = plans.getByRole('list', { name: 'Amendments, newest first' })
  await expect(history.getByRole('heading')).toHaveText(['Term ends', 'Amendment 27', 'Amendment 26', 'Amendment 25'])
  await expect(history.getByRole('listitem').filter({ hasText: 'Amendment 27' })).toContainText('In force')
  await expect(history).toContainText('Adds terms for commercial thinning')
  await choose(plans.getByRole('combobox', { name: 'Plan' }), 'FSP 1067 · read from FSP 11')
  await expect(plans).toContainText('Its own text is not published. FSP 11 is the plan it appears to replace.')
  await expect(plans.getByRole('tab', { name: /^Commitments/ })).toBeVisible()
  await choose(plans.getByRole('combobox', { name: 'Plan' }), { label: /^FSP 24 / })
  await plans.getByRole('button', { name: 'Work under this plan' }).click()
  await expect(plans.getByRole('button', { name: 'Work under this plan' })).toHaveCount(0)
})

test('a plan shows the way in, the haul to a mill and one road for blocks close together', async ({ page }) => {
  const line = (id: number, name: string, kind: string, surface: string, coordinates: number[][]) => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates },
    properties: { DIGITAL_ROAD_ATLAS_LINE_ID: id, ROAD_NAME_FULL: name, ROAD_CLASS: kind, ROAD_SURFACE: surface },
  })
  // prettier-ignore
  const roads = [
    line(1, 'Beaver FSR', 'resource', 'loose', [[-122.52, 53.8], [-122.52, 53.85], [-122.52, 53.92]]),
    line(2, 'Hwy 97', 'highway', 'paved', [[-122.7, 53.8], [-122.52, 53.8]]),
    line(3, 'Hwy 97', 'highway', 'paved', [[-122.52, 53.8], [-122.2, 53.8]]),
  ]
  const mill = {
    type: 'Feature',
    geometry: null,
    properties: {
      COMPANY_NAME: 'Sawmill Ltd.',
      LOCALITY: 'Westville',
      LATITUDE: 53.8,
      LONGITUDE: -122.7,
      MILL_ID: 'M1',
      STATUS: 'Op',
      PRODUCT_CODE: 'LBR',
      EST_AN_CAP_MLN_BOARD_FT: 200,
    },
  }
  const bridge = {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-122.52, 53.84] },
    properties: {
      CROSSING_NAME: 'Beaver Creek',
      CROSSING_SITE_TYPE_DESC: 'Crossing',
      CROSSING_SITE_STATUS_DESC: 'Active',
      STRUCTURE_TYPE_CLASS_DESC: 'Bridge',
      CURRENT_LOAD_RATING: 30,
    },
  }
  await page.route('https://openmaps.gov.bc.ca/**', (route) => {
    const asked = decodeURIComponent(route.request().url() + (route.request().postData() ?? ''))
    const features = asked.includes('DGTL_ROAD_ATLAS')
      ? roads
      : asked.includes('TMBR_PRCSSING')
        ? [mill]
        : asked.includes('RRI_BRIDGES')
          ? [bridge]
          : []
    return route.fulfill({
      json: { type: 'FeatureCollection', features, numberMatched: features.length, totalFeatures: features.length },
    })
  })
  await importBlocks(page)
  await openSection(page, 'Roads')
  const access = page.getByRole('region', { name: 'Way in and haul' })
  await expect(access).toContainText('from Beaver FSR', { timeout: 60_000 })
  await expect(access).toContainText('Sawmill Ltd., Westville')
  await expect(access).toContainText('Loaded trucks leave to the south, then Beaver FSR, Hwy 97.')
  await expect(access).toContainText('Authority to build the new road')
  await expect(access).toContainText(/Beaver Creek.*is rated for 30 t.*A loaded highway truck can weigh 63\.5 t\./)
  await expect(page.getByTestId('access-map').locator('canvas.maplibregl-canvas')).toBeVisible()

  // The button already said to design it: the road project opens with no second question.
  await button(page, 'Design a road').click()
  await expect(page).toHaveURL(/road-design/)
  await expect(button(page, 'Start new road project')).toHaveCount(0)
})

test('another company’s block is named with its permit, and its ground can be taken out', async ({ page }) => {
  // Theirs covers the east quarter of North, on a Forest Operations Map and since under a permit.
  const theirs = square(-122.494, 53.9)
  const records: Record<string, unknown> = {
    FOM_CUTBLOCK_SP: {
      FSP_HOLDER_NAME: 'EXAMPLE TIMBER LTD.',
      NAME: 'EX1',
      LIFECYCLE_STATUS: 'Final',
      CREATE_DATE: '2026-07-14Z',
    },
    FTEN_CUT_BLOCK_POLY_SVW: {
      CUT_BLOCK_FOREST_FILE_ID: 'N9Z',
      HARVEST_AUTH_CUTTING_PERMIT_ID: 'A1',
      CUT_BLOCK_ID: 'EX1',
      BLOCK_STATUS_DATE: `${new Date().getFullYear()}-01-05Z`,
      PLANNED_HARVEST_DATE: '2028-12-05Z',
    },
  }
  await page.route('https://openmaps.gov.bc.ca/**', (route) => {
    const asked = decodeURIComponent(route.request().url() + (route.request().postData() ?? ''))
    // The review reads the permit map too, with fields of its own.
    const layer = Object.keys(records).find((name) => asked.includes(name) && !asked.includes('SP_EXEMPT_IND'))
    const features = layer ? [{ type: 'Feature', id: layer, geometry: theirs, properties: records[layer] }] : []
    return route.fulfill({
      json: { type: 'FeatureCollection', features, numberMatched: features.length, totalFeatures: features.length },
    })
  })
  await importBlocks(page)
  const plan = page.getByRole('region', { name: 'Block plan', exact: true })
  await openSection(page, 'Block')
  await expect(plan).toContainText('Other companies’ blocks', { timeout: 60_000 })
  await openSection(page, 'Rules')
  const dialog = await openRule(page, 'Other companies’ blocks')
  await expect(dialog).toContainText(
    'is also in Example Timber block EX1, under N9Z cutting permit A1, to start in 2028.',
  )
  await button(page, 'Take that ground out').click()
  await expect(dialog.getByRole('region', { name: 'The block without that ground' })).toContainText('in one piece')
  await button(page, 'Use this boundary').click()
  await expect(dialog).toHaveCount(0)
  await expect(plan).toContainText('without other companies’ blocks')
  await expect(rule(page, 'Other companies’ blocks')).toContainText('Meets', { timeout: 60_000 })
})

test('ground closed to harvest is taken out of a block, checked again and put back', async ({ page }) => {
  // No harvest on the east quarter of North.
  const winter = square(-122.494, 53.8999)
  winter.coordinates[0].forEach((point) => (point[1] = point[1] < 53.902 ? 53.89 : 53.91))
  await page.route('https://openmaps.gov.bc.ca/**', (route) => {
    const asked = decodeURIComponent(route.request().url() + (route.request().postData() ?? ''))
    const features = asked.includes('WCP_UNGULATE_WINTER_RANGE')
      ? [
          {
            type: 'Feature',
            id: 'w1',
            geometry: winter,
            properties: {
              UNGULATE_WINTER_RANGE_ID: 1,
              UWR_NUMBER: 'u-7-001',
              UWR_UNIT_NUMBER: 'T-1',
              SPECIES_1: 'M-ODHE',
              TIMBER_HARVEST_CODE: 'NO HARVEST ZONE',
            },
          },
        ]
      : []
    return route.fulfill({
      json: { type: 'FeatureCollection', features, numberMatched: features.length, totalFeatures: features.length },
    })
  })
  await importBlocks(page)
  const plan = page.getByRole('region', { name: 'Block plan', exact: true })
  await openSection(page, 'Rules')
  await expect(rule(page, 'Wildlife habitat')).toContainText('Does not meet', { timeout: 60_000 })
  const dialog = await openRule(page, 'Wildlife habitat')
  await button(page, 'Take that ground out').click()
  await expect(dialog.getByRole('region', { name: 'The block without that ground' })).toContainText('in one piece')
  await button(page, 'Use this boundary').click()
  await expect(dialog).toHaveCount(0)
  await expect(plan).toContainText('without the no-harvest habitat')
  await expect(rule(page, 'Wildlife habitat')).not.toContainText('Does not meet', { timeout: 60_000 })
  await openSection(page, 'Block')
  await expect(page.getByRole('combobox', { name: 'Boundary in this schedule' })).toContainText(
    'Without the no-harvest',
  )
  await button(page, 'Undo').click()
  await expect(page.getByRole('combobox', { name: 'Boundary in this schedule' })).toHaveCount(0)
  await openSection(page, 'Rules')
  await expect(rule(page, 'Wildlife habitat')).toContainText('Does not meet', { timeout: 60_000 })

  // What the maps answered goes into the review at a press.
  const review = page.getByRole('region', { name: 'Full review' })
  await expect(review).toContainText('Not started')
  await button(page, 'Fill in from the maps').click()
  await expect(review).not.toContainText(/Block rulesNot started/)
  await expect(button(page, 'Fill in from the maps')).toHaveCount(0)
})

test('a record that cannot be read is never taken as clear', async ({ page }) => {
  await importBlocks(page)
  await openSection(page, 'Rules')
  await expect(rule(page, 'Parks and reserves')).toContainText('To settle', { timeout: 60_000 })
  await expect(rule(page, 'Land you can log')).toContainText('To settle')
})

test('suggested years join the plan as a schedule of their own', async ({ page }) => {
  await importBlocks(page)
  await openSection(page, 'All blocks')
  await button(page, 'Suggest cut years').click()
  await page.getByLabel('First year').fill('2030')
  await page.getByLabel('Years to spread over').fill('2')
  await button(page, 'Suggest years').click()
  await expect(page.getByRole('region', { name: 'Suggested years' })).toContainText('Cut year')
  await button(page, 'Add as a new schedule').click()
  await expect(page.getByRole('heading', { name: 'All blocks' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Harvest schedule' })).toContainText('Suggested')
  const rows = page.getByRole('region', { name: 'All blocks', exact: true }).getByRole('row')
  await expect(rows.filter({ hasText: '2031' })).toHaveCount(1)
  await expect(rows.filter({ hasText: '2030' })).toHaveCount(1)
  await page.getByRole('combobox', { name: 'Harvest schedule' }).click()
  await page.getByRole('option', { name: 'Proposed', exact: true }).click()
  await expect(rows.filter({ hasText: '2030' })).toHaveCount(2)
})

test('one person’s area and assumptions are set once and used everywhere', async ({ page }) => {
  // Both blocks are in one supply area. Only the west one is in the operating area.
  await page.route('https://openmaps.gov.bc.ca/**', (route) => {
    const ask = new URLSearchParams(route.request().postData() ?? route.request().url().split('?')[1])
    const layer = ask.get('typeNames') ?? ''
    const filter = ask.get('CQL_FILTER') ?? ''
    const listed = filter.endsWith('IS NOT NULL')
    const name = { TIMBER_SALES_OFFICE_NAME: 'Prince George', OPERATING_AREA_NAME: 'Willow Test' }
    const properties = layer.includes('FADM_TSA')
      ? { TSA_NUMBER_DESCRIPTION: 'Prince George TSA' }
      : layer.includes('BCTS_OPERATING') && (listed || filter.includes('-122.49'))
        ? name
        : null
    const features = properties ? [{ type: 'Feature', id: 'a', geometry: null, properties }] : []
    return route.fulfill({
      json: { type: 'FeatureCollection', features, numberMatched: features.length, totalFeatures: features.length },
    })
  })
  await page.route('https://delivery.maps.gov.bc.ca/**', (route) =>
    route.fulfill({ json: { type: 'FeatureCollection', features: [] } }),
  )
  await page.route('https://maps.gov.bc.ca/**/query?**', (route) =>
    route.fulfill({ json: { extent: { xmin: -121.2, ymin: 55.1, xmax: -121, ymax: 55.2 } } }),
  )
  await importBlocks(page)
  await button(page, 'Check South too').click({ timeout: 60_000 })
  await openSection(page, 'All blocks')
  const all = page.getByRole('region', { name: 'All blocks', exact: true })
  await expect(all.getByText('All blocks (2)')).toBeVisible()

  const mine = page.getByRole('region', { name: 'My defaults' })
  await button(page, 'Change my defaults').click()
  const form = page.getByRole('dialog', { name: 'My defaults' })
  await form.getByRole('button', { name: /^My area/ }).click()
  await page.getByRole('dialog').last().getByText('BCTS Willow Test operating area').click()
  await form.getByLabel('An opening is grown up after').fill('12')
  await page.keyboard.press('Escape')
  await expect(form).toHaveCount(0)
  await expect(all.getByRole('row')).toHaveCount(2, { timeout: 60_000 })
  await expect(all).toContainText('BCTS Willow Test operating area (1)')
  await openSection(page, 'Rules')
  await (await openRule(page, 'Openings beside it')).getByRole('button', { name: 'What this answer rests on' }).click()
  await expect(page.getByRole('tooltip')).toContainText('under 12 years old')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await openSection(page, 'All blocks')

  await page.reload()
  await expect(mine).toContainText('BCTS Willow Test operating area · 1 assumption changed', { timeout: 45_000 })
  await expect(all.getByRole('row')).toHaveCount(2)
  await page.goto('/dev/forestry/cutblock-editor')
  await expect(page.getByText(/55\.1\d+° N, 121\.1\d+° W/)).toBeVisible({ timeout: 45_000 })
})
