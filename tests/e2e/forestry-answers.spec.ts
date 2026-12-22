import { expect, test, type Page } from '@playwright/test'
import { openSection } from './plan-sections'

// Does each block meet the rules: read for itself, answered plainly, and open to the reviewer's own words.
test.use({ serviceWorkers: 'block' })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const rule = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Does it meet the rules' }).getByRole('listitem', { name, exact: true })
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
  await expect(rule(page, 'Parks and reserves')).toContainText('No park or reserve is mapped on the block.', {
    timeout: 60_000,
  })
  await expect(rule(page, 'Parks and reserves')).toContainText('Meets')
  await expect(rule(page, 'Forest stewardship plan')).toContainText('Does not meet')
  expect(asked.length).toBeGreaterThan(0)
  expect(asked.filter((url) => /North|South/.test(url))).toEqual([])

  const plan = rule(page, 'Forest stewardship plan')
  await button(page, 'Change the answer on forest stewardship plan').click()
  await plan.getByRole('combobox', { name: 'Your answer' }).click()
  await page.getByRole('option', { name: 'Meets', exact: true }).click()
  await plan.getByLabel('In your words').fill('Covered by the amendment approved last week.')
  await button(page, 'Save my answer').click()
  await expect(plan).toContainText('Covered by the amendment approved last week.')
  await page.reload()
  await expect(plan).toContainText('Covered by the amendment approved last week.', { timeout: 45_000 })
  await expect(plan).toContainText('Your answer')
  await button(page, 'Why, for forest stewardship plan').click()
  await expect(plan).toContainText('Worked out as “does not meet”')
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
  await page.route('https://openmaps.gov.bc.ca/**', (route) => {
    const asked = decodeURIComponent(route.request().url() + (route.request().postData() ?? ''))
    const features = asked.includes('DGTL_ROAD_ATLAS') ? roads : asked.includes('TMBR_PRCSSING') ? [mill] : []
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
  await expect(page.getByTestId('access-map').locator('canvas.maplibregl-canvas')).toBeVisible()

  // The button already said to design it: the road project opens with no second question.
  await button(page, 'Design a road').click()
  await expect(page).toHaveURL(/road-design/)
  await expect(button(page, 'Start new road project')).toHaveCount(0)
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
  await expect(page.getByRole('heading', { name: 'All blocks · Suggested · All blocks' })).toBeVisible()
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
  await button(page, 'Why, for openings beside it').click()
  await expect(rule(page, 'Openings beside it')).toContainText('under 12 years old')
  await openSection(page, 'All blocks')

  await page.reload()
  await expect(mine).toContainText('BCTS Willow Test operating area · 1 assumption changed', { timeout: 45_000 })
  await expect(all.getByRole('row')).toHaveCount(2)
  await page.goto('/dev/forestry/cutblock-editor')
  await expect(page.getByText(/55\.1\d+° N, 121\.1\d+° W/)).toBeVisible({ timeout: 45_000 })
})
