import { expect, test, type Page } from '@playwright/test'
import {
  SCORE_BUILDER_EXAMPLES,
  SCORE_METRICS,
  SCORE_PRESETS,
  getScoreDataSourcesForWeights,
} from '../../src/maps/scorebuilder/constants'
import { getActivePresetKey, presetAppliesToBoundary } from '../../src/maps/scorebuilder/lib/presets'
import { metricToDataSource } from '../../src/maps/scorebuilder/lib/metrics'
import type { ScoreDataSource } from '../../src/maps/scorebuilder/types'

const boundaryMatrix = {
  census: [
    { level: 'cd', label: 'Census Division', count: 1 },
    { level: 'csd', label: 'Census Subdivision', count: 751 },
    { level: 'northSouthCsd', label: 'North / South CSDs', count: 751 },
    { level: 'ct', label: 'Census Tract', count: 23 },
    { level: 'da', label: 'Dissemination Area', count: 135 },
    { level: 'bcDaSimplified', label: 'Dissemination Area (all BC)', count: 7848 },
    { level: 'db', label: 'Dissemination Block', count: 1011 },
  ],
  bcHealth: [
    { level: 'healthAuthority', label: 'Health Authority', count: 5 },
    { level: 'hsda', label: 'HSDA', count: 16 },
    { level: 'lha', label: 'LHA', count: 89 },
    { level: 'chsa', label: 'CHSA', count: 231 },
  ],
  cityPG: [
    { level: 'elementarySchoolCatchment', label: 'Elementary School Catchment', count: 20 },
    { level: 'secondarySchoolCatchment', label: 'Secondary School Catchment', count: 5 },
  ],
  nrAdmin: [
    { level: 'nrArea', label: 'NR Area', count: 3 },
    { level: 'nrRegion', label: 'NR Region', count: 8 },
    { level: 'nrDistrict', label: 'NR District', count: 23 },
  ],
} as const

/** The Recipes dialog: the shared index catalogue, project packages and saved indexes. */
async function openRecipesTab(page: Page, tab: 'Indices' | 'Projects' | 'My indexes') {
  await page.getByRole('button', { name: 'Browse recipes' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Recipes' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('tab', { name: tab }).click()
  return dialog
}

async function applyPresetFromDialog(page: Page, presetName: string) {
  const dialog = await openRecipesTab(page, 'Indices')
  await dialog.getByRole('button', { name: presetName, exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Recipes' })).toHaveCount(0)
}

function dataSourceButton(page: Page, label: string) {
  return page.locator(
    `button[aria-label^="${label}"][aria-label$="ON"], button[aria-label^="${label}"][aria-label$="OFF"]`,
  )
}

/** The data-source list's switch for drawing the sources' points over the map. */
function pointsToggle(page: Page) {
  return page.getByRole('button', { name: /^Source points on map/ })
}

function requiredSourcesForWeights(weights: Record<string, number>): ScoreDataSource[] {
  const sources = new Set<ScoreDataSource>()
  SCORE_METRICS.forEach((metric) => {
    if (!weights[metric.key]) return
    const source = metricToDataSource(metric.category)
    if (source) sources.add(source)
    if (metric.key === 'crimePerCapita') sources.add('census')
    if (metric.key === 'parkTransit20Access') sources.add('transit')
    if (metric.key === 'serviceAccessComposite') {
      sources.add('parks')
      sources.add('heatShade')
    }
  })
  return [...sources]
}

function levelSelectTrigger(page: Page) {
  return page.locator('[data-score-builder-level-select="true"]').getByRole('combobox')
}

async function expectLevelOptions(page: Page, labels: string[]) {
  await levelSelectTrigger(page).click()
  await expect(page.getByRole('option')).toHaveText(labels)
  await page.keyboard.press('Escape')
}

async function selectLevel(page: Page, label: string) {
  await levelSelectTrigger(page).click()
  await page.getByRole('option', { name: label, exact: true }).click()
}

async function chooseBoundarySource(page: Page, source: string) {
  const studyArea = page.locator('[data-score-builder-left-panel="true"]')
  await studyArea.getByRole('button', { name: 'Add', exact: true }).click()
  await page.locator(`[data-score-builder-boundary-source="${source}"]`).click()
}

/**
 * Every region the study area loaded: the ranked ones in the region list and those the
 * data-coverage floor leaves unranked (thin data), which the map legend counts.
 */
async function expectStudyAreaRegions(page: Page, count: number, timeout = 30_000) {
  const stats = page.locator('[data-score-builder-region-stats="true"]')
  const unranked = page.getByText(/^\d[\d,]* regions? unranked \(thin data\)\.$/).first()
  const readCount = (text: string | null, pattern: RegExp) => Number(text?.match(pattern)?.[1]?.replace(/,/g, '') ?? 0)
  await expect
    .poll(
      async () => {
        const statsText = await stats.textContent()
        // The list's own count of what it shows is ranked of ranked: no search is typed.
        const ranked = readCount(statsText, /([\d,]+) of [\d,]+ regions/)
        const thin = (await unranked.count()) ? readCount(await unranked.textContent(), /^([\d,]+)/) : 0
        return ranked + thin
      },
      { timeout },
    )
    .toBe(count)
}

/** Loading a URL with weights collapses both side panels; reopen them so controls are reachable. */
async function openPanels(page: Page) {
  for (const name of ['Show sidebar', 'Show right sidebar']) {
    const button = page.getByRole('button', { name }).first()
    if (await button.isVisible().catch(() => false)) {
      await button.click().catch(() => {})
    }
  }
}

test.describe('Score Builder preset model', () => {
  test('presets have coherent metadata, source derivation, and active matching', () => {
    const metricKeys = new Set(SCORE_METRICS.map((metric) => metric.key))

    for (const preset of SCORE_PRESETS) {
      expect(preset.key, 'preset key').toBeTruthy()
      expect(preset.label, `label for ${preset.key}`).toBeTruthy()
      expect(preset.description, `description for ${preset.key}`).toBeTruthy()

      const activeKeys = Object.entries(preset.weights).filter(([, weight]) => weight !== 0)
      expect(activeKeys.length, `${preset.key} has active weights`).toBeGreaterThan(0)
      for (const [key, weight] of activeKeys) {
        expect(metricKeys.has(key as keyof typeof preset.weights), `${preset.key} metric ${key}`).toBe(true)
        expect(Math.abs(weight), `${preset.key} metric ${key} weight`).toBeLessThanOrEqual(100)
      }

      const derivedSources = getScoreDataSourcesForWeights(preset.weights)
      const requiredSources = requiredSourcesForWeights(preset.weights)
      expect(new Set(derivedSources), `${preset.key} sources`).toEqual(new Set(requiredSources))
      expect(derivedSources.length, `${preset.key} source count`).toBe(requiredSources.length)

      const activeBoundarySource =
        preset.recommendedBoundarySource || (presetAppliesToBoundary(preset, 'census') ? 'census' : 'bcHealth')
      expect(getActivePresetKey(preset.weights, derivedSources, activeBoundarySource), `${preset.key} active key`).toBe(
        preset.key,
      )

      if (preset.recommendedBoundaryLevel) {
        expect(preset.recommendedBoundarySource, `${preset.key} level needs source`).toBeTruthy()
      }
    }
  })

  test('examples enable every source required by active weights', () => {
    const violations: string[] = []
    for (const example of SCORE_BUILDER_EXAMPLES) {
      const requiredSources = requiredSourcesForWeights(example.weights)
      for (const source of requiredSources) {
        if (!example.dataSources.includes(source)) {
          violations.push(`${example.key} is missing required source "${source}"`)
        }
      }
    }
    expect(violations, `Examples with weights whose data source is not enabled:\n${violations.join('\n')}`).toEqual([])
  })
})

test.describe('Score Builder desktop interface', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/score-builder', { waitUntil: 'domcontentloaded' })
    await expect(page.locator('[data-score-builder-left-panel="true"]')).toBeVisible()
    await expect(page.locator('[data-score-builder-right-panel="true"]')).toBeVisible()
    await expect(page.locator('[data-score-builder-results-preview="true"]')).toBeVisible({ timeout: 20_000 })
  })

  test('default example applies matching data sources and live results', async ({ page }) => {
    await expect(dataSourceButton(page, 'Parks & Trails')).toContainText('ON')
    await expect(dataSourceButton(page, 'Demographics')).toContainText('ON')
    await expect(dataSourceButton(page, 'Air Quality')).toContainText('OFF')

    // The recipe title lives in the shared Index Lab header; the preview card holds the equation.
    await expect(page.locator('[data-index-lab-header="true"]')).toContainText('Greenest Neighbourhoods')
    const preview = page.locator('[data-score-builder-results-preview="true"]')
    await expect(preview).toContainText('Score=')
    await expect(preview).not.toContainText('|weights|')
    await preview.getByRole('button', { name: 'Equation details' }).click()
    await expect(preview.getByTitle('Copy equation to clipboard')).toBeVisible()
    await expect(preview.locator('code')).toContainText('for each region')
    await preview.getByRole('button', { name: 'Equation details' }).click()
    await expect(page.locator('[data-score-builder-equation-term]')).toHaveCount(5)

    await preview.getByRole('button', { name: 'Hide equation' }).click()
    await expect(page.locator('[data-score-builder-equation-term]')).toHaveCount(0)
    await expect(preview.getByRole('button', { name: 'Show equation' })).toBeVisible()

    await preview.getByRole('button', { name: 'Show equation' }).click()
    await expect(page.locator('[data-score-builder-equation-term]')).toHaveCount(5)
  })

  test('clicking an example card immediately applies it to the builder', async ({ page }) => {
    const dialog = await openRecipesTab(page, 'Indices')
    await dialog.getByRole('button', { name: /Air Monitoring Gaps \(Tract\)/ }).click()
    await expect(page.getByRole('dialog', { name: 'Recipes' })).toHaveCount(0)

    await expect(page.locator('[data-index-lab-header="true"]').first()).toContainText('Air Monitoring Gaps (Tract)')
    await expect(dataSourceButton(page, 'Air Quality')).toContainText('ON')
    await expect(dataSourceButton(page, 'Parks & Trails')).toContainText('OFF')
    await expect(dataSourceButton(page, 'Demographics')).toContainText('ON')
    await expect(levelSelectTrigger(page)).toContainText('Census Tract')

    // Equation-term chips live in the always-visible top equation bar.
    await expect(page.locator('[data-score-builder-equation-term="overallDensity"]')).toBeVisible()
    await expect(page.locator('[data-score-builder-equation-term="populationDensity"]')).toBeVisible()
  })

  test('boundary levels stay focused and keep region scores available', async ({ page }) => {
    const levelTrigger = levelSelectTrigger(page)
    const loadingMessage = page.getByText('Building region scores...')
    const errorMessage = page.getByText('Unable to build scores')

    // Cold start lands on the 31 CityPG community polygons.
    await expectStudyAreaRegions(page, 31)

    await chooseBoundarySource(page, 'census')
    await expectStudyAreaRegions(page, 23)
    await expectLevelOptions(page, [
      'Census Division',
      'Census Subdivision',
      'North / South CSDs',
      'Census Tract',
      'Dissemination Area',
      'Dissemination Area (all BC)',
      'Dissemination Block',
    ])

    await selectLevel(page, 'Dissemination Area')
    await expect(levelTrigger).toContainText('Dissemination Area')
    await expect(loadingMessage).toBeHidden({ timeout: 30_000 })
    await expect(errorMessage).toHaveCount(0)
    await expectStudyAreaRegions(page, 135)

    await chooseBoundarySource(page, 'bcHealth')
    await expectLevelOptions(page, ['Health Authority', 'HSDA', 'LHA', 'CHSA'])
    await expect(levelTrigger).toContainText('CHSA')
    await expect(loadingMessage).toBeHidden({ timeout: 30_000 })
    await expect(errorMessage).toHaveCount(0)
    await expectStudyAreaRegions(page, 231)
  })

  test('all boundary levels update options, URL state, and region counts', async ({ page }) => {
    test.slow() // Iterates every boundary level with a data load + region-count wait apiece.
    const levelTrigger = levelSelectTrigger(page)
    const loadingMessage = page.getByText('Building region scores...')
    const errorMessage = page.getByText('Unable to build scores')

    for (const [source, levels] of Object.entries(boundaryMatrix)) {
      await chooseBoundarySource(page, source)
      await expectLevelOptions(
        page,
        levels.map((entry) => entry.label),
      )

      for (const entry of levels) {
        await selectLevel(page, entry.label)
        await expect(levelTrigger).toContainText(entry.label)
        await expect(loadingMessage).toBeHidden({ timeout: 30_000 })
        await expect(errorMessage).toHaveCount(0)
        await expectStudyAreaRegions(page, entry.count)
        await expect(page).toHaveURL(new RegExp(`src=${source}.*level=${entry.level}`))
      }
    }
  })

  test('unsupported boundary URL params fall back to focused builder levels', async ({ page }) => {
    await page.goto(
      '/score-builder?src=bcHealth&level=csd&w=0%2C0%2C0%2C0%2C0%2C0%2C0%2C22%2C28%2C20%2C15%2C0%2C0%2C0%2C0%2C15%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0&ds=parks%2Ccensus',
      {
        waitUntil: 'domcontentloaded',
      },
    )
    await expect(page.locator('[data-score-builder-results-preview="true"]')).toBeVisible({ timeout: 20_000 })
    await openPanels(page)

    const errorMessage = page.getByText('Unable to build scores')

    await expect(levelSelectTrigger(page)).toContainText('CHSA')
    await expect(errorMessage).toHaveCount(0)
    await expectStudyAreaRegions(page, 231)
    await expect(page).toHaveURL(/src=bcHealth.*level=chsa/)
  })

  test('each lab shows only its own concept and links back to the Labs page', async ({ page }) => {
    // The Index Lab carries no density or correlation controls, and no way into the other labs.
    await expect(page.getByLabel('Density metric')).toHaveCount(0)
    await expect(page.getByLabel('Correlation metric X')).toHaveCount(0)
    await expect(page.locator('a[href^="/density-lab"], a[href^="/correlation-lab"]')).toHaveCount(0)

    await page.getByRole('link', { name: 'Back to Labs' }).click()
    await expect(page).toHaveURL(/\/labs$/)
    await expect(page.locator('[data-lab-card]')).toHaveCount(3)

    await page.locator('[data-lab-card="density"]').click()
    await expect(page).toHaveURL(/\/density-lab/)
    await expect(page.locator('[data-score-lab-sidebar="density"]')).toBeVisible()
    await expect(page.getByLabel('Density metric')).toBeVisible()
    // No equation, ranked regions, or correlation controls here.
    await expect(page.locator('[data-score-builder-equation-term]')).toHaveCount(0)
    await expect(page.locator('[data-score-builder-section="regions"]')).toHaveCount(0)
    await expect(page.getByLabel('Correlation metric X')).toHaveCount(0)
    await page.getByLabel('Density metric').click()
    await page.getByRole('option', { name: 'Shade Gap' }).click()
    await expect(page).toHaveURL(/dm=shadeGap/)

    await page.getByRole('link', { name: 'Back to Labs' }).click()
    await page.locator('[data-lab-card="correlate"]').click()
    await expect(page).toHaveURL(/\/correlation-lab/)
    await expect(page.locator('[data-score-lab-sidebar="correlate"]')).toBeVisible()
    await expect(page.getByLabel('Correlation metric X')).toBeVisible()
    await expect(page.getByLabel('Density metric')).toHaveCount(0)
    await expect(page).toHaveURL(/cx=.*cy=/)
  })

  test('equation builder can add a metric and generate a share URL', async ({ page }) => {
    await page
      .locator('[data-score-builder-results-preview="true"]')
      .getByRole('button', { name: 'Add metric' })
      .click()
    await expect(page.getByRole('dialog', { name: 'Add Metric' })).toBeVisible()
    await page.getByRole('button', { name: /Raw Sensor Count/i }).click()

    await expect(page.locator('[data-score-builder-equation-term="monitorCount"]')).toBeVisible()
    await page.locator('[data-score-builder-share="true"]').click({ force: true })
    await expect(page).toHaveURL(/s=/)
  })

  test('flipping a metric turns the active example into a custom index', async ({ page }) => {
    const header = page.locator('[data-index-lab-header="true"]').first()
    const preview = page.locator('[data-score-builder-results-preview="true"]').first()
    await expect(header).toContainText('Greenest Neighbourhoods')

    // The first chip button flips the metric's direction — a real edit that no longer matches the example.
    await preview.locator('[data-score-builder-equation-term="parkDensity"] button').first().click()

    await expect(header).toContainText('Custom index')
    await expect(header).not.toContainText('Greenest Neighbourhoods')
  })

  test('priority mode can rank active metrics and apply weights', async ({ page }) => {
    // Priority ranking is a Build-view equation mode.
    await page.getByRole('group', { name: 'Lab view' }).getByRole('button', { name: 'Build' }).click()
    const builderMode = page.getByRole('group', { name: 'Builder mode' })
    await builderMode.getByRole('button', { name: 'Priority' }).click()
    await expect(page.getByRole('button', { name: 'Apply ranking' })).toBeVisible()
    await page.getByRole('button', { name: 'Apply ranking' }).click()
    await builderMode.getByRole('button', { name: 'Formula' }).click()
    await expect(page.locator('[data-score-builder-equation-number="parkDensity"]')).toHaveValue('80')
  })

  test('presets enable their required data sources and air networks', async ({ page }) => {
    await page.goto(
      '/score-builder?src=census&level=da&w=0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C4%2C6%2C0%2C28%2C14%2C18%2C0%2C8%2C22%2C0%2C0%2C0&ds=census%2CbcAssessment',
      {
        waitUntil: 'domcontentloaded',
      },
    )
    await expect(page.locator('[data-score-builder-results-preview="true"]')).toBeVisible({ timeout: 20_000 })
    await openPanels(page)

    await applyPresetFromDialog(page, 'Balanced Coverage')

    await expect(dataSourceButton(page, 'Air Quality')).toContainText('ON')
    await expect(dataSourceButton(page, 'BC Assessment')).toContainText('OFF')
    // Monitors load asynchronously; the preset selects every network once they arrive.
    await expect(page.getByText('0 networks')).toHaveCount(0, { timeout: 30_000 })
    await expect(page).toHaveURL(/ds=airQuality/)
    await expect(page).toHaveURL(/norm=winsorizedMinMax/)
  })

  test('preset changes toggle point visibility to match air quality usage', async ({ page }) => {
    await page.goto(
      '/score-builder?src=census&level=da&w=18%2C45%2C8%2C12%2C7%2C10%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0&ds=airQuality',
      {
        waitUntil: 'domcontentloaded',
      },
    )
    await expect(page.locator('[data-score-builder-results-preview="true"]')).toBeVisible({ timeout: 20_000 })
    await openPanels(page)
    await expect(pointsToggle(page)).toHaveAttribute('aria-pressed', 'true')

    await applyPresetFromDialog(page, 'Housing Affordability')

    await expect(pointsToggle(page)).toHaveAttribute('aria-pressed', 'false')
    await expect(dataSourceButton(page, 'Air Quality')).toContainText('OFF')
    await expect(dataSourceButton(page, 'BC Assessment')).toContainText('ON')
    await expect(page).toHaveURL(/ds=bcAssessment%2Ccensus|ds=census%2CbcAssessment/)

    await applyPresetFromDialog(page, 'Balanced Coverage')

    await expect(pointsToggle(page)).toHaveAttribute('aria-pressed', 'true')
    await expect(dataSourceButton(page, 'Air Quality')).toContainText('ON')
  })

  test('transit and school presets apply source and boundary intent', async ({ page }) => {
    // The cold-start community polygons are not a transit preset's study area; census is.
    await chooseBoundarySource(page, 'census')
    await applyPresetFromDialog(page, 'Transit Access')

    await expect(dataSourceButton(page, 'Transit')).toContainText('ON')
    await expect(dataSourceButton(page, 'Demographics')).toContainText('ON')
    await expect(dataSourceButton(page, 'Parks & Trails')).toContainText('ON')
    await expect(page).toHaveURL(/ds=parks%2Ccensus%2Ctransit|ds=parks,census,transit/)
    await expect(page).toHaveURL(/w=.*30%2C28%2C22|w=.*30,28,22/)

    await applyPresetFromDialog(page, 'School Access + Safety Proxy')

    await expect(page.locator('[data-score-builder-boundary-source="cityPG"]')).toContainText('School catchments')
    await expect(levelSelectTrigger(page)).toContainText('Elementary School Catchment')
    await expect(dataSourceButton(page, 'Air Quality')).toContainText('ON')
    await expect(dataSourceButton(page, 'Crime')).toContainText('ON')
    await expect(dataSourceButton(page, 'BC Assessment')).toContainText('OFF')
    await expect(page).toHaveURL(/src=cityPG.*level=elementarySchoolCatchment/)
  })

  test('an index keeps the study area it covers and moves from one it does not', async ({ page }) => {
    await chooseBoundarySource(page, 'bcHealth')
    await expect(levelSelectTrigger(page)).toContainText('CHSA')
    await expect(page).toHaveURL(/src=bcHealth/)

    const dialog = await openRecipesTab(page, 'Indices')
    await expect(dialog.locator('[data-index-entry="balancedCoverage"]')).toContainText('Your study area')
    await expect(dialog.locator('[data-index-entry="housingAffordability"]')).toContainText('Dissemination areas')
    await dialog.getByRole('button', { name: 'Balanced Coverage', exact: true }).click()
    await expect(page).toHaveURL(/src=bcHealth&level=chsa/)

    await applyPresetFromDialog(page, 'Housing Affordability')
    await expect(page).toHaveURL(/src=census&level=da/)
  })

  test('the Labs page finds an index and opens it', async ({ page }) => {
    await page.goto('/labs', { waitUntil: 'domcontentloaded' })
    await page.getByLabel('Search indices').fill('extreme heat')
    await expect(page).toHaveURL(/q=extreme\+heat/)
    const entry = page.locator('[data-index-entry="climateHeatPg"]')
    await expect(entry).toContainText('High score: more vulnerable to extreme heat')
    await entry.getByRole('link', { name: 'Extreme heat vulnerability' }).click()
    await expect(page).toHaveURL(/\/score-builder\?.*src=census&level=da.*w=/)
    await expect(page.locator('[data-index-lab-header="true"]').first()).toContainText('Extreme heat vulnerability')

    // Going back restores the search, and a published index opens in the Density Lab.
    await page.goBack()
    await expect(page.getByLabel('Search indices')).toHaveValue('extreme heat')
    await page.getByLabel('Search indices').fill('MHCCA')
    await page.getByRole('link', { name: 'MHCCA Climate Vulnerability Index' }).click()
    await expect(page).toHaveURL(/\/density-lab\?.*src=postal&level=fsa/)
    await expect(page.getByLabel('Density metric')).toContainText('MHCCA Climate Vulnerability Index (observed)')
    await expect(page.locator('[data-score-builder-section="density"]')).toContainText('8.78', { timeout: 30_000 })
  })

  test('desktop can open and close region insight modal', async ({ page }) => {
    const insightButtons = page.locator('[data-score-builder-region-insight]')
    await expect(insightButtons.first()).toBeVisible({ timeout: 20_000 })
    await insightButtons.first().click()

    const dialog = page.locator('[data-score-builder-region-insight-dialog="true"]')
    await expect(dialog).toBeVisible()

    await expect(dialog.getByRole('columnheader', { name: 'Contribution', exact: true }).first()).toBeVisible()
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toBeHidden()
  })
})

test.describe('Score Builder mobile interface', () => {
  // A phone: `touch:` controls size themselves to a coarse pointer, not to the width.
  test.use({ hasTouch: true, isMobile: true })

  const MOBILE_URL =
    '/score-builder?src=census&level=ct&w=0%2C0%2C0%2C0%2C0%2C0%2C0%2C22%2C28%2C20%2C15%2C0%2C0%2C0%2C0%2C15%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0%2C0&ds=parks%2Ccensus'

  test('phone sheet edits weights in place and leads back to the Labs page', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(MOBILE_URL, { waitUntil: 'domcontentloaded' })

    const handle = page.locator('[data-map-mobile-sheet-handle="true"]')
    await expect(handle).toBeVisible()
    // Collapsed, the sheet peeks the recipe name rather than a page title.
    await expect(handle).toContainText('Custom index')
    await expect(page.getByText('Index Lab', { exact: true }).filter({ visible: true })).toHaveCount(1)

    await handle.press('End')
    await expect(handle).toHaveAttribute('aria-valuenow', '2')

    const sheet = page.locator('[data-score-builder-mobile-sheet="true"]')
    await expect(sheet.getByRole('button', { name: 'Browse recipes' })).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Open build view' })).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Open index settings' })).toBeVisible()
    await expect(sheet.locator('[data-score-builder-share="true"]')).toBeVisible()

    const equationSection = sheet.locator('[data-score-builder-section="equation"]')
    await expect(equationSection.locator('[data-score-builder-weight-row]')).toHaveCount(5)
    await expect(equationSection.getByRole('button', { name: 'Add metric' })).toBeVisible()
    // Method, model, and examples no longer crowd the sheet; they sit behind Settings and Recipes.
    await expect(page.locator('[data-score-builder-section-nav]')).toHaveCount(0)

    // Rows start closed, showing only each metric's name and share; tapping one opens its controls.
    const row = equationSection.locator('[data-score-builder-weight-value="parkAreaRatio"]')
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(40)
    await expect(equationSection.locator('[data-score-builder-equation-slider]')).toHaveCount(0)
    await expect(equationSection.locator('[data-score-builder-equation-group="lower"]')).toHaveCount(0)
    await row.click()
    await expect(equationSection.locator('[data-score-builder-equation-slider="parkAreaRatio"]')).toBeVisible()
    // Choosing Lower moves the metric to the other group and leaves its row open.
    const lower = equationSection
      .locator('[data-score-builder-flip="parkAreaRatio"]')
      .getByRole('button', { name: 'Lower' })
    expect((await lower.boundingBox())!.height).toBeGreaterThanOrEqual(40)
    await lower.click()
    await expect(lower).toHaveAttribute('aria-pressed', 'true')
    await expect(equationSection.locator('[data-score-builder-equation-group="lower"]')).toBeVisible()
    await equationSection.locator('[data-score-builder-equation-number="parkAreaRatio"]').fill('40')
    await expect(page).toHaveURL(/w=.*-40/)

    // The only way to another lab is back through the Labs page.
    await handle.press('Home')
    await page.locator('[data-score-builder-mobile-actions]').getByRole('link', { name: 'Back to Labs' }).click()
    await page.locator('[data-lab-card="density"]').click()
    await expect(page).toHaveURL(/\/density-lab/)
    await expect(handle).toContainText('Density Lab')
    await handle.press('End')
    const lensSheet = page.locator('[data-score-lab-sidebar="density"]')
    await expect(lensSheet.locator('[data-score-builder-lens-panel="density"]')).toBeVisible()
    await expect(lensSheet.getByLabel('Density metric')).toBeVisible()
  })

  test('phone Build view puts results under the equation and adds metrics through the picker', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`${MOBILE_URL}&view=build`, { waitUntil: 'domcontentloaded' })

    const equation = page.locator('[data-score-builder-section="equation"]')
    await expect(equation.locator('[data-score-builder-weight-row]')).toHaveCount(5)
    // The library column is gone below lg; the picker takes its place.
    await expect(page.locator('[data-score-builder-metric-library="true"]')).toHaveCount(0)
    await equation.getByRole('button', { name: 'Add metric' }).click()
    await expect(page.getByRole('dialog', { name: 'Add Metric' })).toBeVisible()
    await page.getByRole('button', { name: /Raw Sensor Count/i }).click()
    await expect(equation.locator('[data-score-builder-weight-row]')).toHaveCount(6)

    // Live results sit directly under the equation instead of at the bottom of the page.
    const equationBox = await equation.boundingBox()
    const resultsBox = await page.locator('[data-score-builder-live-results="true"]').boundingBox()
    expect(resultsBox!.y - (equationBox!.y + equationBox!.height)).toBeLessThan(40)
  })
})
