import { readFile, writeFile } from 'node:fs/promises'
import zlib from 'node:zlib'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { choose, expectSelected, optionLabels } from './styled-select'
import {
  closeVisualsExport,
  downloadVisualsExport,
  openVisualsExport,
  openVisualsExportPackage,
} from './visuals-export'
import { takePlanTool } from './visuals-plan-tools'

// Production-preview caching would serve around the stubbed sources below.
test.use({ serviceWorkers: 'block' })

// These steps are Guided mode's; the ribbon, the default, has its own specs (`ribbon-workflows.spec.ts`).
const PAGE_PATH = '/dev/forestry/visual-quality?interface=guided'

const CRC_TABLE = Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

/**
 * A 256×256 Terrarium tile of perfectly flat ground, so the expected answer is
 * geometry rather than whatever the real world does today. Terrarium packs
 * metres as `r * 256 + g + b / 256 - 32768`.
 */
function flatTerrariumTile(elevationMeters: number): Buffer {
  const packed = elevationMeters + 32768
  const red = Math.floor(packed / 256)
  const green = packed % 256

  const size = 256
  const raw = Buffer.alloc(size * (size * 3 + 1))
  for (let row = 0; row < size; row += 1) {
    const offset = row * (size * 3 + 1)
    raw[offset] = 0 // filter: none
    for (let column = 0; column < size; column += 1) {
      const pixel = offset + 1 + column * 3
      raw[pixel] = red
      raw[pixel + 1] = green
      raw[pixel + 2] = 0
    }
  }

  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // colour type: truecolour

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

const FLAT_TILE = flatTerrariumTile(800)

/**
 * An empty basemap style that actually finishes loading.
 *
 * `glyphs: ''` does not: MapLibre never resolves an empty glyph URL template, so
 * the style stays unloaded, `map.loaded()` never returns true, and the map
 * context's `isLoaded` stays false for the whole run. Everything guarded on it —
 * 3D terrain, hillshade, the 3D stand — then silently does nothing, and a test
 * that only reads sidebar text passes anyway. (`sprite: ''` is harmless; it was
 * the glyphs.)
 */
async function stubBasemap(page: Page) {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  // The land status checks read nine DataBC layers of the ground catalogue, the page's only reads by
  // POST (the layer in the body); offline, each answers with nothing there. A test that wants a layer's
  // features routes it after this, which takes precedence. (The catalogue is JSON, which this runner
  // cannot import without an attribute, so the layers are not listed here.)
  await page.route('**/geo/pub/wfs', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ json: { type: 'FeatureCollection', features: [], numberMatched: 0 } })
      : route.fallback(),
  )
}

async function stubTerrain(page: Page, status: 'ok' | 'fail' = 'ok') {
  await page.route('**/elevation-tiles-prod/terrarium/**', (route) =>
    status === 'ok'
      ? route.fulfill({ status: 200, contentType: 'image/png', body: FLAT_TILE })
      : route.fulfill({ status: 503, body: '' }),
  )
}

/** One rated unit and one unrated one, matching the shape DataBC returns. */
function inventoryFeature(properties: Record<string, unknown>, offsetLng: number) {
  return {
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-122.6 + offsetLng, 53.86],
          [-122.45 + offsetLng, 53.86],
          [-122.45 + offsetLng, 53.93],
          [-122.6 + offsetLng, 53.93],
          [-122.6 + offsetLng, 53.86],
        ],
      ],
    },
    properties,
  }
}

async function stubInventory(page: Page, mode: 'covered' | 'empty' = 'covered') {
  const features =
    mode === 'empty'
      ? [inventoryFeature({ OBJECTID: 99, VLI_POLYGON_NO: 999 }, 10)]
      : [
          inventoryFeature(
            {
              OBJECTID: 1,
              VLI_POLYGON_NO: 1668,
              REC_EVQO_CODE: 'R',
              REC_VAC_FINAL_VALUE_CODE: 'L',
              REC_VSC_FINAL_VALUE_CODE: '2',
              SCENIC_AREA_IND: 'Y',
            },
            0,
          ),
          inventoryFeature({ OBJECTID: 2, VLI_POLYGON_NO: 1672, REC_VSC_FINAL_VALUE_CODE: 'W' }, 0.08),
        ]
  // The page reads the inventory live from DataBC's WFS (it keeps no stored
  // copy); answer with these units, filtered by the request's box as GeoServer would.
  await page.route('**/geo/pub/wfs?**', (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('typeName') !== 'WHSE_FOREST_VEGETATION.REC_VISUAL_LANDSCAPE_INVENTORY')
      return route.fallback()
    const [west, south, east, north] = /BBOX\(GEOMETRY,([^']+),'/
      .exec(url.searchParams.get('CQL_FILTER') ?? '')![1]
      .split(',')
      .map(Number)
    const inBox = features.filter((feature) => {
      const ring = feature.geometry.coordinates[0]
      const lngs = ring.map(([lng]) => lng)
      const lats = ring.map(([, lat]) => lat)
      return (
        Math.min(...lngs) <= east &&
        Math.max(...lngs) >= west &&
        Math.min(...lats) <= north &&
        Math.max(...lats) >= south
      )
    })
    return route.fulfill({
      json: { type: 'FeatureCollection', numberMatched: inBox.length, features: inBox },
    })
  })
}

/** The lookup also asks for existing openings; keep the test off the network. */
async function stubHarvest(page: Page, features: unknown[] = []) {
  await page.route('**/bcgw_pub_whse_forest_vegetation/MapServer/4/query**', (route) =>
    route.fulfill({ json: { type: 'FeatureCollection', features } }),
  )
}

/** RESULTS forest cover, which the lookup pulls to draw the 3D stand. */
async function stubForestCover(page: Page, features: unknown[] = []) {
  await page.route('**/bcgw_pub_whse_forest_vegetation/MapServer/27/query**', (route) =>
    route.fulfill({ json: { type: 'FeatureCollection', features } }),
  )
}

/**
 * VRI rank-1, which the run asks for whenever the scene carries a landform: it
 * supplies the treed area the planimetric figure divides by. Un-stubbed, the
 * worker waits on a multi-megabyte live query.
 */
async function stubVegetation(page: Page, features: unknown[] = []) {
  await page.route('**/WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY/ows**', (route) =>
    route.fulfill({ json: { type: 'FeatureCollection', features, numberMatched: features.length } }),
  )
}

async function openPage(page: Page) {
  // The page restores its last scene from storage; tests want the sample.
  await page.addInitScript(() => window.localStorage.clear())
  await page.goto(PAGE_PATH)
  await expect(page.getByRole('heading', { name: 'Visual quality' })).toBeVisible()
  await openAllSteps(page)
}

/** The sidebar shows one handbook step at a time, as tabs; this brings one forward. */
async function showStep(page: Page, id: 'identify' | 'visit' | 'design' | 'assess' | 'rate') {
  const tab = page.locator(`[data-via-step="${id}"]`)
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
  await expect(page.locator(`[data-via-panel="${id}"]`)).toBeVisible()
}

/**
 * Unfolds every folded section in every step, so tests can reach any control,
 * and leaves the Simulate step showing. Tests then switch steps with `showStep`.
 */
async function openAllSteps(page: Page) {
  await expect(page.locator('[data-via-step]')).toHaveCount(5)
  for (const id of ['identify', 'visit', 'design', 'assess', 'rate'] as const) {
    await showStep(page, id)
    const panel = page.locator(`[data-via-panel="${id}"]`)
    // Open visible parents first; controls inside a closed detail or another
    // tab are mounted but cannot be interacted with yet.
    while (true) {
      await showStep(page, id)
      const next = panel
        .locator(
          [
            '[data-forestry-disclosure][aria-expanded="false"]:visible',
            'details[data-forestry-disclosure]:not([open]) > summary:visible',
            'details:not([open]):has([data-forestry-disclosure]) > summary:visible',
          ].join(', '),
        )
        .first()
      if ((await next.count()) === 0) break
      await next.click()
    }
  }
  await showStep(page, 'design')
}

/**
 * What a map is actually doing, rather than what the sidebar says about it. The road view has its
 * own map while it is open; `auto` reads that one then, and the plan map otherwise.
 */
async function readMapState(page: Page, which: 'auto' | 'plan' | 'eye' = 'auto') {
  return page.evaluate((which) => {
    const eye = document.querySelector('[data-testid="visuals-road-view"] .maplibregl-map')
    const plan = document.querySelector('[data-testid="visuals-plan-map"] .maplibregl-map')
    const container = which === 'eye' ? eye : which === 'plan' ? plan : (eye ?? plan)
    if (!container) return null
    const fiberKey = Object.keys(container).find((key) => key.startsWith('__reactFiber$'))
    if (!fiberKey) return null

    let node = (container as unknown as Record<string, { memoizedState?: unknown; return?: unknown }>)[fiberKey]
    for (let depth = 0; node && depth < 200; depth += 1) {
      let hook = (node as { memoizedState?: { memoizedState?: unknown; next?: unknown } }).memoizedState
      for (let index = 0; hook && index < 40; index += 1) {
        const value = (hook as { memoizedState?: unknown }).memoizedState as { current?: Record<string, never> }
        const map = value?.current as unknown as {
          queryTerrainElevation?: unknown
          getTerrain?: () => unknown
          loaded?: () => boolean
          getLayer?: (id: string) => unknown
          getSource?: (id: string) => unknown
          getZoom?: () => number
          getCenter?: () => { lng: number; lat: number }
          getBearing?: () => number
          getPitch?: () => number
          getStyle?: () => { layers?: Array<{ id: string }> }
          getContainer?: () => Element
        }
        // The page holds both maps' refs, so match the map by its own container.
        if (map?.queryTerrainElevation && map.getContainer?.() === container) {
          const tree = map.getLayer?.('forestry-trees') as
            | {
                implementation?: {
                  distanceRanges: number[][]
                  renderLayerCount: number
                  bakedCards: boolean
                  treeCount: number
                  reusedPatches: number
                  treeGenPreview?: { state: string; trees: number; snags: number } | null
                  nearTreeCount: number
                  coverageMeters: number
                  error: string | null
                }
              }
            | undefined
          return {
            loaded: Boolean(map.loaded?.()),
            terrain: Boolean(map.getTerrain?.()),
            hillshade: Boolean(map.getLayer?.('forestry-hillshade')),
            treeLayer: Boolean(map.getLayer?.('forestry-trees')),
            treeCount: tree?.implementation?.treeCount ?? 0,
            reusedPatches: tree?.implementation?.reusedPatches ?? 0,
            preview: tree?.implementation?.treeGenPreview,
            nearTreeCount: tree?.implementation?.nearTreeCount ?? 0,
            forestError: tree?.implementation?.error ?? null,
            forestDistanceRanges: tree?.implementation?.distanceRanges,
            forestRenderLayerCount: tree?.implementation?.renderLayerCount,
            forestBakedCards: Boolean(tree?.implementation?.bakedCards),
            forestReach: tree?.implementation?.coverageMeters ?? 0,
            zoom: map.getZoom?.() ?? 0,
            viewerCone: Boolean(map.getStyle?.()?.layers?.some((layer) => layer.id.startsWith('viewer-cone-fill'))),
            camera: {
              center: map.getCenter?.(),
              bearing: map.getBearing?.(),
              pitch: map.getPitch?.(),
              zoom: map.getZoom?.(),
            },
          }
        }
        hook = (hook as { next?: unknown }).next as typeof hook
      }
      node = (node as { return?: unknown }).return as typeof node
    }
    return null
  }, which)
}

/** A road view narrower than 640 px, such as the pane beside the plan, opens with its options folded. */
async function showRoadOptions(controls: Locator) {
  const show = controls.getByRole('button', { name: 'Show options', exact: true })
  if (await show.isVisible()) await show.click()
}

/** The drawn timber is the road view bar's tree popover; this opens it and returns the popover. */
async function openDrawnTimber(page: Page) {
  const controls = page.getByRole('region', { name: 'Road view controls' })
  await showRoadOptions(controls)
  await controls.getByRole('button', { name: /^Drawn timber/ }).click()
  const panel = page.getByRole('dialog', { name: 'Drawn timber' })
  await expect(panel).toBeVisible()
  return panel
}

/**
 * How the road view looks is in its bar's View options panel, in tabs (General, Trees, Water, Roads); this opens it
 * on `tab` and returns the panel. The panel remembers its last tab in this browser, so always name the one wanted.
 */
async function openViewOptions(page: Page, tab: 'General' | 'Trees' | 'Water' | 'Roads' = 'General') {
  const controls = page.getByRole('region', { name: 'Road view controls' })
  await showRoadOptions(controls)
  await controls.getByRole('button', { name: /^View options/ }).click()
  const panel = page.getByTestId('road-view-options')
  await expect(panel).toBeVisible()
  const tabButton = panel.getByRole('tab', { name: tab, exact: true })
  await tabButton.click()
  await expect(tabButton).toHaveAttribute('aria-selected', 'true')
  return panel
}

/** Sets one of the run's inputs in the sidebar header's *Simulation settings* popover, then closes it. */
async function setNumberField(page: Page, label: string, value: string) {
  const toggle = page.getByRole('button', { name: 'Simulation settings', exact: true })
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  const field = page.getByTestId('simulation-settings').getByRole('spinbutton', { name: label, exact: true })
  await field.fill(value)
  await field.blur()
  await toggle.click()
}

/**
 * The verdict scales are only shown once the numerical evidence is complete.
 * The stubbed vegetation query answers nothing, so the green base is unverified
 * and no existing-disturbance inventory was requested; both have to be stated
 * as scenario assumptions before a run reports percentages rather than a
 * provisional result with its numerical fields withheld.
 */
async function confirmScenarioAssumptions(page: Page) {
  await showStep(page, 'design')
  await page.locator('label', { hasText: 'Treat the entire active landform' }).locator('input[type="checkbox"]').check()
  await page
    .locator('label', { hasText: 'The included features represent the existing disturbance' })
    .locator('input[type="checkbox"]')
    .check()
}

test.beforeEach(async ({ page }) => {
  if (process.env.PGMAPS_FORESTRY_LIVE === '1') return
  await stubInventory(page)
  await stubHarvest(page)
  await stubForestCover(page)
  await page.route('**/bcgw_pub_whse_forest_vegetation/MapServer/20/query**', (route) =>
    route.fulfill({ json: { type: 'FeatureCollection', features: [] } }),
  )
})

test.describe('forestry visual quality', () => {
  test('opens on the sample scenario with a viewpoint and blocks', async ({ page }) => {
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await openPage(page)

    await showStep(page, 'identify')
    await expect(page.getByRole('button', { name: /^Block A — west face/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Block B — over the height of land/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Tabor Mountain landform/ })).toBeVisible()
    // The scene's one landform is the active assessment unit without being asked.
    await expect(page.getByLabel('Active assessment landform')).toHaveText('Tabor Mountain landform')
    // The sample viewpoint is a driven length of road, not a single spot.
    await expect(page.getByText(/5 points · 9\.\d+ km/)).toBeVisible()
    await showStep(page, 'design')
    await expect(page.getByRole('button', { name: 'Run visibility' })).toBeEnabled()
  })

  test('reports every block as visible when nothing can block the view', async ({ page }) => {
    test.setTimeout(180_000)
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await openPage(page)

    // Flat ground plus an eye well above it leaves no terrain to hide behind,
    // and a long enough view distance to keep both blocks in range.
    await setNumberField(page, 'Eye height above the road m', '500')
    await setNumberField(page, 'Max view distance km', '40')

    // Without the assumptions stated the run is provisional and shows no scales.
    await showStep(page, 'design')
    await page.getByRole('button', { name: 'Run visibility' }).click()
    await expect(page.getByText('Provisional result — PDF numerical fields withheld')).toBeVisible({
      timeout: 120_000,
    })
    await expect(page.getByText('Alteration in perspective view', { exact: true })).toHaveCount(0)

    // Stating them also changes the scene, so the earlier result is withdrawn
    // until a run matches it.
    await confirmScenarioAssumptions(page)
    await expect(page.getByText(/Scene changed — rerun the analysis/)).toBeVisible()
    await showStep(page, 'design')
    await page.getByRole('button', { name: 'Run visibility' }).click()
    await expect(page.getByText('Alteration in perspective view', { exact: true })).toBeVisible({
      timeout: 120_000,
    })
    await expect(page.getByText('Scenario numerical fields available')).toBeVisible()

    // Both blocks, whole: a bare "100" would also match the chart's axis label,
    // so assert on the rows that only a fully visible block can produce. The
    // 40 km view distance above makes this the heaviest run in the file, and
    // the per-block rows land after the headline under parallel load, so these
    // get more than the default expect budget.
    await expect(page.getByText('131.2 ha of 131.2 ha', { exact: true })).toHaveCount(2, { timeout: 60_000 })
    await expect(page.getByText('100.0%', { exact: true })).toHaveCount(2, { timeout: 60_000 })

    // Both scales are reported, each against its own thresholds. Collapsing
    // them into one number is the mistake this page previously made.
    await expect(page.getByText('Alteration in perspective view', { exact: true })).toBeVisible()
    // Exact: the results panel's heading, not a viewpoint summary card.
    await expect(page.getByText('Planimetric denudation', { exact: true })).toBeVisible()
    await expect(page.getByText('Bare earth only', { exact: true })).toBeVisible()
  })

  test('walks the handbook steps to a Table 7 rating', async ({ page }) => {
    test.setTimeout(180_000)
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await page.addInitScript(() => window.localStorage.clear())
    await page.goto(PAGE_PATH)

    // The sample already has a road, blocks and a landform, so step 1 is done
    // and the headline points at the next step rather than at a rating.
    const rating = page.locator('[data-via-rating]')
    await expect(rating).toHaveAttribute('data-via-rating', 'none')
    await expect(page.locator('[data-via-panel="identify"] [data-step-status]')).toHaveAttribute(
      'data-step-status',
      'done',
    )
    // The page opens on the step to work on next, so the headline has no
    // "go to" prompt for it; from another step it offers one.
    await expect(page.locator('[data-via-step="visit"]')).toHaveAttribute('aria-selected', 'true')
    // Named by what it shows: "Next: step 2 · …".
    await expect(page.getByRole('button', { name: /^Next: step 2\b/ })).toHaveCount(0)
    await showStep(page, 'identify')
    await page.getByRole('button', { name: /^Next: step 2\b/ }).click()
    await expect(page.locator('[data-via-step="visit"]')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('[data-via-step="assess"]')).toHaveAttribute('aria-selected', 'false')

    await openAllSteps(page)
    await confirmScenarioAssumptions(page)
    await showStep(page, 'design')
    await page.getByRole('button', { name: 'Run visibility' }).click()
    await expect(page.getByText('Scenario numerical fields available')).toBeVisible({ timeout: 120_000 })
    const headline = page.getByRole('region', { name: 'VIA headline result' })
    await expect(headline.getByText(/^\d+\.\d%$/).first()).toBeVisible()

    // The ocular class is the reviewer's to give. Very easy to see, very large
    // and geometric is maximum modification, which cannot achieve partial
    // retention whatever the measured percentage.
    await showStep(page, 'assess')
    await choose(page.getByLabel('Ease of seeing'), 'very-easy')
    await choose(page.getByLabel('Scale relative to the landform'), 'very-large')
    await choose(page.getByLabel('Shape', { exact: true }), 'geometric')
    for (const label of [
      'Response to visual force lines',
      'Borrows from natural character',
      'Incorporates edge treatments',
      'Position on the landform',
      'Number, size and spacing',
    ]) {
      await choose(page.getByLabel(label, { exact: true }), '0')
    }
    await choose(page.getByLabel('Roads, landings and sidecast'), '0')
    await choose(page.getByLabel('Tree retention', { exact: true }), 'low')
    await expect(rating).toHaveAttribute('data-via-rating', /^(not-met|clearly-not-met)$/)
    await expect(headline.getByText('Definition not achieved', { exact: true })).toBeVisible()

    // Placed on the class boundary, Table 7 calls it inconclusive.
    await choose(page.getByLabel('Ease of seeing'), 'easy')
    await choose(page.getByLabel('Scale relative to the landform'), 'medium')
    await choose(page.getByLabel('Shape', { exact: true }), 'natural')
    await page.getByRole('checkbox', { name: 'On the class boundary' }).check()
    await expect(rating).toHaveAttribute('data-via-rating', 'inconclusive')

    // A rating with its rationale finishes step 5; the rating is made at the top of Save & export's package.
    const exportDialog = await openVisualsExportPackage(page)
    await exportDialog.getByLabel('Rationale', { exact: true }).fill('Opening follows the hollow; skyline left intact.')
    await closeVisualsExport(page)
    await showStep(page, 'rate')
    await expect(page.locator('[data-via-panel="rate"] [data-step-status]')).toHaveAttribute('data-step-status', 'done')

    // The review is a record, not a run input: editing it must not stale the run.
    await expect(page.getByText(/Scene changed — rerun the analysis/)).toHaveCount(0)
    const stored = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('pgmaps.forestry-visual-quality.v1') ?? '{}'),
    )
    expect(stored.viaReview).toMatchObject({ ocular: { visibleness: 'easy', onBoundary: true }, retention: 'low' })
  })

  test('reads a partial cut from Table 6 and retention from the blocks', async ({ page }) => {
    test.setTimeout(180_000)
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await page.addInitScript(() => window.localStorage.clear())
    await page.goto(PAGE_PATH)
    await openAllSteps(page)
    await confirmScenarioAssumptions(page)

    await showStep(page, 'identify')
    const system = page.getByLabel(/^Harvest system for /).first()
    const name = ((await system.getAttribute('aria-label')) ?? '').replace('Harvest system for ', '')

    // Retention is a record for Table 5, not a run input: it does not stale a run.
    await showStep(page, 'design')
    await page.getByRole('button', { name: 'Run visibility' }).click()
    await expect(page.getByText('Scenario numerical fields available')).toBeVisible({ timeout: 120_000 })
    await showStep(page, 'identify')
    await choose(system, 'retention')
    // Area-weighted with the sample's clearcut blocks, so well over 22% here.
    await page.getByLabel(`Stand retained in ${name}`).fill('80')
    await expect(page.getByText(/Scene changed — rerun the analysis/)).toHaveCount(0)
    // The menu opens only on its own step.
    await showStep(page, 'assess')
    await expect
      .poll(async () => (await optionLabels(page.getByLabel('Tree retention', { exact: true })))[0])
      .toMatch(/^From the blocks: .*retained \([−-]2\)$/)

    // A partial cut changes what the run counts as cleared, so it does stale it.
    await showStep(page, 'identify')
    await choose(system, 'partial')
    await expect(page.getByText(/Scene changed — rerun the analysis/).first()).toBeVisible()
    await showStep(page, 'design')
    await page.getByRole('button', { name: 'Run visibility' }).click()
    await expect(page.getByText('Scenario numerical fields available')).toBeVisible({ timeout: 120_000 })
    const numerical = page.getByLabel('Numerical assessment')
    await showStep(page, 'assess')
    await expect(numerical.getByText(`Partial cut · ${name} (Table 6)`)).toBeVisible()
    await expect(numerical.getByText('needs volume and height')).toBeVisible()
    await showStep(page, 'identify')
    await page.getByLabel(`Volume removed from ${name}`).fill('40')
    await page.getByLabel(`Residual tree height in ${name}`).fill('25')
    await showStep(page, 'assess')
    await expect(numerical.getByText('+3.4%')).toBeVisible()
  })

  test('lines the road view up with a street-level field photo', async ({ page }) => {
    test.setTimeout(180_000)
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    // A photo on the sample road, looking east along it and tipped up 5°.
    const photoAt = [-122.62, 53.9085]
    const requests: string[] = []
    await page.route('**/graph.mapillary.com/**', (route) => {
      const url = route.request().url()
      requests.push(url)
      expect(route.request().headers().authorization).toBe('OAuth MLY|e2e-stub')
      if (url.includes('/images?') && url.includes('is_pano=true')) return route.fulfill({ json: { data: [] } })
      if (url.includes('/images?')) {
        return route.fulfill({
          json: {
            data: [
              {
                id: '1111111111',
                computed_geometry: { type: 'Point', coordinates: photoAt },
                computed_compass_angle: 100,
                captured_at: 1690318393383,
                is_pano: false,
              },
            ],
          },
        })
      }
      return route.fulfill({
        json: {
          id: '1111111111',
          computed_geometry: { type: 'Point', coordinates: photoAt },
          computed_compass_angle: 95,
          // Level camera, bearing 95°, pitched 5° up (OpenSfM angle-axis).
          computed_rotation: [1.104727, -1.205598, 1.31568],
          camera_type: 'perspective',
          camera_parameters: [0.6, 0, 0],
          captured_at: 1690318393383,
          creator: { username: 'e2e-photographer' },
          width: 4000,
          height: 3000,
          make: 'Test',
          model: 'Camera',
          is_pano: false,
          thumb_2048_url: 'https://photos.e2e.test/photo.png',
        },
      })
    })
    await page.route('https://photos.e2e.test/**', (route) =>
      route.fulfill({ contentType: 'image/png', body: FLAT_TILE }),
    )
    await openPage(page)

    await showStep(page, 'visit')
    const panel = page.getByLabel('Field photo')
    await panel.getByRole('button', { name: 'Find photos facing the cutblock' }).click()
    await expect(panel.getByText(/photos along the road look toward the cutblock/)).toBeVisible()

    await panel
      .getByLabel('Mapillary photo link or image key')
      .fill('https://www.mapillary.com/app/?pKey=1111111111&focus=photo')
    await panel.getByRole('button', { name: 'Load', exact: true }).click()
    await expect(panel.getByText('e2e-photographer · Mapillary · CC BY-SA 4.0').first()).toBeVisible()
    await expect(panel.getByText('80° × 64°')).toBeVisible()

    await panel.getByRole('button', { name: 'Line up the road view' }).click()
    const comparison = page.getByRole('region', { name: 'Photo comparison' })
    await expect(comparison).toBeVisible({ timeout: 120_000 })
    // The map camera takes the photo's bearing, pitch and lens: this is map
    // state, not the panel's description of it.
    await expect.poll(async () => (await readMapState(page))?.camera.bearing, { timeout: 30_000 }).toBeCloseTo(95, 0)
    await expect.poll(async () => (await readMapState(page))?.camera.pitch).toBeCloseTo(95, 0)

    // Nudging turns the camera, and closing ends the comparison.
    await comparison.getByRole('button', { name: 'Turn right' }).click()
    await comparison.getByRole('button', { name: 'Turn right' }).click()
    await expect.poll(async () => (await readMapState(page))?.camera.bearing).toBeCloseTo(96, 0)
    await comparison.getByRole('button', { name: 'Stop comparing' }).click()
    await expect(comparison).toHaveCount(0)
    expect(requests.some((url) => url.includes('MLY|'))).toBe(false)
  })

  test('writes the run up as a worksheet you can check the figures in', async ({ page }) => {
    test.setTimeout(180_000)
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await openPage(page)

    // Before a run the worksheet is not refused: it is one of RUNS_ON_EXPORT, which runs the assessment itself on
    // Preview or Download (69f729cb). Its contents say the run is still missing.
    const dialog = await openVisualsExport(page, 'Worksheet')
    await expect(dialog.getByRole('region', { name: 'Run', exact: true })).toContainText('Not run')
    await expect(dialog.getByRole('button', { name: 'Download Worksheet', exact: true })).toBeEnabled()
    await closeVisualsExport(page)

    // Well above the default 1.6 m, and inside the field's own 100 m ceiling.
    await setNumberField(page, 'Eye height above the road m', '90')
    await confirmScenarioAssumptions(page)
    await showStep(page, 'design')
    await page.getByRole('button', { name: 'Run visibility' }).click()
    await expect(page.getByText('Alteration in perspective view', { exact: true })).toBeVisible({ timeout: 120_000 })

    // The land checks sum up in the summary: with every layer empty, the blocks are clear.
    const summary = page.getByRole('complementary', { name: 'Viewpoint summary', exact: true })
    await expect(summary.locator('[data-metric="checks"]')).toContainText('Clear', { timeout: 30_000 })
    await expect(summary.locator('[data-metric="result-alteration"]')).toContainText('perspective · the run')
    const download = await downloadVisualsExport(page, 'Worksheet')
    expect(download.suggestedFilename()).toMatch(/^visual-quality-worksheet-\d{4}-\d{2}-\d{2}\.md$/)

    const text = await readFile(await download.path(), 'utf8')
    expect(text.split('\n')[0]).toBe('# Visual Quality Effectiveness Evaluation — simulation draft')
    expect(text).toContain('FS1252 2008/04. Not a field evaluation')
    // Bound to the run: the active landform, the stated assumptions, and a
    // station row from the flat stub terrain at the corridor's first vertex.
    expect(text).toContain('Active landform: Tabor Mountain landform.')
    // The reviewer's assumption is kept apart from the source's status and named as theirs (7ac615c0).
    expect(text).toContain(
      'Green denominator: confirmed-landform. Existing disturbance: Reviewer assumption: the included features are all the existing disturbance (not confirmed by a complete inventory read: DataBC openings, not looked up).',
    )
    expect(text).toContain('Numerical form fields: available as modelled scenario estimates.')
    expect(text).toMatch(
      /\| 1 \| -122\.700000 \| 53\.915000 \| 800\.0 \| \d+\.\d\d \| \d+\.\d\d \| \d+\.\d\d \| \d+\.\d\d \| \S+ \|/,
    )
    // The field half stays blank rather than being inferred.
    expect(text).toContain('2.2.3 Basic VQC (ocular): ______. Not inferred from the numerical class.')
    expect(text).toContain('Signature: ______.')
  })

  test('refuses to report numbers when the terrain cannot be fetched', async ({ page }) => {
    await stubBasemap(page)
    await stubTerrain(page, 'fail')
    await stubVegetation(page)
    await openPage(page)

    await showStep(page, 'design')
    await page.getByRole('button', { name: 'Run visibility' }).click()
    await expect(page.getByLabel('Design and simulate').getByText(/terrain tiles loaded/)).toBeVisible({
      timeout: 120_000,
    })
    await expect(page.getByText('Alteration in perspective view', { exact: true })).toHaveCount(0)
  })

  test('adopts a BC inventory unit as the landform with its own rating', async ({ page }) => {
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await stubInventory(page)
    await stubHarvest(page)
    await stubForestCover(page)
    await openPage(page)

    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'Look up this view' }).click()
    await expect(page.getByText('2 units · 1 with an established objective · 1 with a VAC rating')).toBeVisible()

    // Unrated units are selectable too; missing objectives stay explicit.
    // Anchored: the inventory suggestions' rows are "Show boundary: VLI …" buttons.
    await expect(page.getByRole('button', { name: /^VLI 1672/ })).toBeVisible()
    await page.getByRole('button', { name: /^VLI 1668/ }).click()

    // The province's own objective and absorption rating come across, rather
    // than the page's defaults.
    const adopted = page.locator('li').filter({ hasText: 'VLI 1668 · R (established)' })
    await expect(adopted).toBeVisible()
    // The adopted row names its source (the reviewed scope's summary names it too, so read the row's own).
    await expect(adopted.getByText('BC visual landscape inventory', { exact: false }).first()).toBeVisible()
    await expectSelected(adopted.locator('[data-select-trigger][aria-label*="objective"]'), 'retention')
    await expectSelected(adopted.locator('[data-select-trigger][aria-label*="absorption"]'), 'low')
    // Adopting it makes it the active assessment landform, displacing the sample's.
    await expect(page.getByLabel('Active assessment landform')).toHaveText('VLI 1668 · R (established)')
  })

  test('suggests and downloads nearby full-resolution boundaries from the WFS, never the capped ArcGIS layer', async ({
    page,
  }) => {
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    let liveVliCalls = 0
    page.on('request', (request) => {
      if (request.url().includes('/MapServer/6/query')) liveVliCalls++
    })
    await openPage(page)
    // The inventory section folds; its rows show a boundary and only the shown one offers "Use candidate".
    const suggestions = page.locator('section:has(> div > [data-forestry-disclosure="inventory-landforms"])')
    // With a block in the scene the search starts near it (529c170e): the landform assessed is the one it sits on.
    await showStep(page, 'identify')
    await expect(suggestions.getByText('VLI 1668 · contains search point')).toBeVisible()
    await choose(suggestions.getByLabel('Landform search area'), 'road')
    await showStep(page, 'identify')
    await expect(suggestions.getByText('VLI 1668 · intersects road')).toBeVisible()
    await suggestions.getByRole('button', { name: 'Show boundary' }).first().click()
    await expect(page.getByLabel('Active assessment landform')).toHaveText('Tabor Mountain landform')
    const pending = page.waitForEvent('download')
    await suggestions.getByRole('button', { name: 'Download nearby inventory (GeoJSON)' }).click()
    const download = await pending
    const contents = JSON.parse(await readFile((await download.path())!, 'utf8'))
    expect(contents.features).toHaveLength(2)
    expect(contents.features[0].geometry.coordinates[0][0]).toEqual([-122.6, 53.86])
    await suggestions.getByRole('button', { name: 'Use candidate' }).first().click()
    await expect(page.getByLabel('Active assessment landform')).toHaveText('VLI 1668 · R (established)')
    // Once adopted and assessed against, the unit offers no second adoption (529c170e).
    await expect(suggestions.getByText('Adopted: the landform assessed against.')).toBeVisible()
    await expect(suggestions.getByRole('button', { name: 'Use candidate' })).toHaveCount(0)
    await showStep(page, 'design')
    expect(
      (await optionLabels(page.getByLabel('Active assessment landform'))).filter((label) =>
        label.includes('VLI 1668 · R (established)'),
      ),
    ).toHaveLength(1)
    expect(liveVliCalls).toBe(0)
  })

  test('says so plainly where the inventory has no coverage', async ({ page }) => {
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await stubInventory(page, 'empty')
    await stubHarvest(page)
    await stubForestCover(page)
    await openPage(page)

    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'Look up this view' }).click()
    await expect(page.getByText('No inventory boundaries intersect this map extent', { exact: false })).toBeVisible()
  })

  test('drives the corridor from eye level and reports what that point sees', async ({ page }) => {
    // Now that the stubbed style loads, this really does switch on 3D terrain
    // and render it on SwiftShader, which the 30 s default does not cover.
    test.setTimeout(180_000)
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await openPage(page)

    await setNumberField(page, 'Eye height above the road m', '500')
    await setNumberField(page, 'Max view distance km', '40')
    await confirmScenarioAssumptions(page)
    await showStep(page, 'design')
    await page.getByRole('button', { name: 'Run visibility' }).click()
    await expect(page.getByText('Alteration in perspective view', { exact: true })).toBeVisible({
      timeout: 120_000,
    })

    await showStep(page, 'visit')
    await page.getByRole('button', { name: 'Look from the road' }).click()
    // The status line over the map carries the share of the block in view.
    await expect(page.locator('[data-ground-visible]')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Road view controls' })).toBeVisible()

    // Assert the map, not the copy: an eye-level view of flat sidebar text would
    // pass just as well with terrain switched off entirely.
    await expect.poll(async () => (await readMapState(page))?.terrain, { timeout: 60_000 }).toBe(true)
    expect((await readMapState(page))?.hillshade).toBe(true)
    // The road view is a map of its own: the plan map beside it stays flat and marks where it looks.
    expect((await readMapState(page, 'plan'))?.terrain).toBe(false)
    await expect.poll(async () => (await readMapState(page, 'plan'))?.viewerCone).toBe(true)
    // The summary reads the road view's station, each share named by its scale.
    const summary = page.getByRole('complementary', { name: 'Viewpoint summary', exact: true })
    await expect(summary.locator('[data-metric="viewpoint"]')).toContainText('along')
    await expect(summary.locator('[data-metric="perspective"]')).toContainText('perspective scale')
    // A horizon target kilometres away clips nearby trees even at the right altitude.
    await expect.poll(async () => (await readMapState(page))?.zoom, { timeout: 60000 }).toBeGreaterThan(18)

    // Playback lives on the road-view panel over the map, not in the sidebar.
    await expect(
      page.getByRole('region', { name: 'Road view controls' }).getByRole('button', { name: 'Play', exact: true }),
    ).toBeVisible()
    await page
      .getByRole('region', { name: 'Road view controls' })
      .getByRole('button', { name: 'Return to map' })
      .click()
    await expect(page.getByText(/Standing on the road ·/)).toHaveCount(0)
    // Leaving the drive closes the road view's map; the plan map is still a flat basemap.
    await expect(page.getByTestId('visuals-road-view').locator('.maplibregl-map')).toHaveCount(0)
    await expect.poll(async () => (await readMapState(page))?.terrain, { timeout: 30_000 }).toBe(false)
  })

  /**
   * On a phone the sheet covers the map, so opening the road view with it up
   * reads as nothing happening, and the drive's own controls used to float
   * over the sidebar instead of sitting in the map layer.
   */
  test('clears the phone sheet out of the road view and drives from the map', async ({ page }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await openPage(page)

    const handle = page.locator('[data-map-mobile-sheet-handle]')
    await handle.press('End')
    await confirmScenarioAssumptions(page)
    await showStep(page, 'design')
    await page.getByRole('button', { name: 'Run visibility' }).click()
    await expect(page.getByText('Alteration in perspective view', { exact: true })).toBeVisible({ timeout: 120_000 })

    await showStep(page, 'visit')
    // The road view opens from the plan map's own tool, which the phone reaches below the sheet.
    await takePlanTool(page, 'Look from the road')
    // 0 is the collapsed peek: the sheet stays out of the way of the road view.
    await expect(handle).toHaveAttribute('aria-valuenow', '0')

    const controls = page.getByRole('region', { name: 'Road view controls' })
    await expect(controls).toBeInViewport()
    // In the map layer, so the sheet is what covers it — not the other way round.
    const overlapWithSheet = () =>
      page.evaluate(() => {
        const panel = document.querySelector('[role="region"][aria-label="Road view controls"]')!
        const sheet = document.querySelector('[data-map-mobile-sheet="true"]')!
        return Math.round(Math.max(0, panel.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top))
      })
    await expect.poll(overlapWithSheet).toBeLessThanOrEqual(1)

    // Playback is reachable while the view is: the sidebar's own control is
    // behind the peek.
    await controls.getByRole('button', { name: 'Play', exact: true }).click()
    await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
    await controls.getByRole('button', { name: 'Pause', exact: true }).click()

    await controls.getByRole('button', { name: 'Return to map' }).click()
    await expect(page.getByText(/Standing on the road ·/)).toHaveCount(0)
    // And the sidebar comes back rather than leaving the phone on a bare map.
    await expect(handle).toHaveAttribute('aria-valuenow', '2')
  })

  test('stands the timber up around the viewpoint', async ({ page }) => {
    // Placing forty thousand stems and rendering them in software is slow here.
    test.setTimeout(240_000)
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await openPage(page)

    await confirmScenarioAssumptions(page)
    await showStep(page, 'design')
    await page.getByRole('button', { name: 'Run visibility' }).click()
    await expect(page.getByText('Alteration in perspective view', { exact: true })).toBeVisible({ timeout: 120_000 })

    // Preview defaults to forward-facing driving and illustrative timber.
    await showStep(page, 'visit')
    await page.getByRole('button', { name: 'Look from the road' }).click()
    const viewOptions = await openViewOptions(page)
    await expectSelected(viewOptions.getByLabel('Where to look'), '')
    // Closing a dropdown inside the panel, by a press elsewhere in the panel or by Escape, closes the dropdown only;
    // switching tabs never closes the panel. The next Escape closes the panel.
    const whereToLook = viewOptions.getByLabel('Where to look')
    const panelBox = (await viewOptions.getByRole('tabpanel').boundingBox())!
    await whereToLook.click()
    await expect(page.getByRole('listbox').last()).toBeVisible()
    // Radix's list takes outside presses only from a listener it adds in a timer after it opens, and the browser runs
    // input ahead of timers: on a busy page an immediate press landed before it and was never seen. One timer's turn,
    // queued after Radix's, lets it listen.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)))
    // A press on the panel's own padding, by its place: with the list open the page's body takes no pointer events
    // (Radix's modal select), so a locator click would wait for an element that cannot be hit.
    await page.mouse.click(panelBox.x + 4, panelBox.y + 4)
    await expect(page.getByRole('listbox')).toHaveCount(0)
    await expect(viewOptions).toBeVisible()
    await whereToLook.click()
    await expect(page.getByRole('listbox').last()).toBeVisible()
    await expect(async () => {
      await page.keyboard.press('Escape')
      await expect(page.getByRole('listbox')).toHaveCount(0, { timeout: 1_000 })
    }).toPass()
    await expect(viewOptions).toBeVisible()
    await viewOptions.getByRole('tab', { name: 'Trees', exact: true }).click()
    await expect(viewOptions.getByLabel('Tree shading', { exact: true })).toBeVisible()
    await viewOptions.getByRole('tab', { name: 'General', exact: true }).click()
    await page.keyboard.press('Escape')
    await expect(viewOptions).toBeHidden()
    await openDrawnTimber(page)
    await expect(page.getByRole('button', { name: 'Baked from 3D', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // The region's mature median height from VRI (REGIONAL_STAND).
    await expect(page.getByLabel(/Stand height/)).toHaveValue('25')
    await expect(page.getByLabel(/Cleared width/)).toBeVisible()

    // The layer reports what it drew, so a shader, buffer or atlas failure shows
    // up here as a count of zero or an error rather than a silently empty view.
    // The count follows the stand as its patches arrive, core first (ab0fe6af): its first figure can be one patch.
    const stemLine = page.getByText(/^[\d,]+ stems · /)
    await expect(stemLine).toBeVisible({ timeout: 90_000 })
    await expect
      .poll(async () => Number((await stemLine.innerText()).match(/^[\d,]+/)![0].replace(/,/g, '')), {
        timeout: 60_000,
      })
      .toBeGreaterThan(1000)
    await expect.poll(async () => (await readMapState(page))?.treeCount, { timeout: 60000 }).toBeGreaterThan(1000)
    await expect.poll(async () => (await readMapState(page))?.nearTreeCount, { timeout: 60000 }).toBeGreaterThan(50)
    expect((await readMapState(page))?.forestError).toBeNull()
    expect((await readMapState(page))?.forestReach).toBeGreaterThan(10000)
    // No separate close mesh may appear inside the persistent foreground.
    const forest = await readMapState(page)
    // Four bands: stem for stem to 300 m, then coarser shells holding the same closure. (The layer
    // count is not the band count: slash and the stopped view's detailed meshes are layers too.)
    expect(forest?.forestDistanceRanges).toHaveLength(4)
    expect(forest?.forestDistanceRanges?.[0]).toEqual([-2, -1, 250, 300])
    expect(forest?.forestDistanceRanges?.slice(1).every((range) => range[0] >= 250)).toBe(true)
    // The default is cards baked from the detailed meshes: drawn from the silhouettes until the bake
    // is ready, then the same stand again from the baked atlas.
    await expect.poll(async () => (await readMapState(page))?.forestBakedCards, { timeout: 60_000 }).toBe(true)
    await page.screenshot({ path: test.info().outputPath('forest-baked.png') })
    // The same test exercises the drawn silhouettes, the billboard fallback and cleanup.
    await page.getByRole('button', { name: 'Stable silhouettes', exact: true }).click()
    await expect.poll(async () => (await readMapState(page))?.forestBakedCards, { timeout: 60_000 }).toBe(false)
    await expect.poll(async () => (await readMapState(page))?.nearTreeCount, { timeout: 60_000 }).toBeGreaterThan(50)
    expect((await readMapState(page))?.forestError).toBeNull()
    await page.getByRole('button', { name: 'Billboards', exact: true }).click()
    await expect.poll(async () => (await readMapState(page))?.treeCount, { timeout: 60000 }).toBeGreaterThan(1000)
    expect((await readMapState(page))?.nearTreeCount).toBe(0)
    expect((await readMapState(page))?.treeLayer).toBe(true)

    // Back to the baked cards: already made, so the stand is drawn from them at once, with no
    // shader, buffer or atlas failure.
    await page.getByRole('button', { name: 'Baked from 3D', exact: true }).click()
    await expect.poll(async () => (await readMapState(page))?.forestBakedCards, { timeout: 60_000 }).toBe(true)
    await expect.poll(async () => (await readMapState(page))?.treeCount, { timeout: 60_000 }).toBeGreaterThan(1000)
    await expect.poll(async () => (await readMapState(page))?.nearTreeCount, { timeout: 60_000 }).toBeGreaterThan(50)
    expect((await readMapState(page))?.forestError).toBeNull()

    // The trees' light, their shadows and the moving resolution are display settings: none of them
    // regrows the stand or stops it drawing.
    const stemsBefore = (await readMapState(page))?.treeCount
    await page.keyboard.press('Escape')
    const looks = await openViewOptions(page, 'Trees')
    await choose(looks.getByLabel('Tree light', { exact: true }), 'site')
    await choose(looks.getByLabel('Tree shadows', { exact: true }), 'off')
    await choose(looks.getByLabel('While moving', { exact: true }), 'reduced')
    await expectSelected(looks.getByLabel('Tree light', { exact: true }), 'site')
    await page.keyboard.press('Escape')
    expect((await readMapState(page))?.forestError).toBeNull()
    // The stand may still be filling in its far patches: it only ever gains stems, never starts over.
    expect((await readMapState(page))?.treeCount).toBeGreaterThanOrEqual(stemsBefore ?? 0)
    expect((await readMapState(page))?.forestBakedCards).toBe(true)

    await openDrawnTimber(page)
    const timber = page.getByLabel('Draw standing timber')
    await expect(timber).toBeChecked()
    await timber.uncheck()
    await expect(timber).not.toBeChecked()
    await expect(page.getByLabel(/Stand height/)).toHaveCount(0)
    await expect.poll(async () => (await readMapState(page))?.treeLayer, { timeout: 30_000 }).toBe(false)
  })

  test.describe('TreeGen preview', () => {
    // Render fewer pixels on software WebGL. The checks read the actual layer on the eye map.
    test.use({ deviceScaleFactor: 0.5, viewport: { width: 1080, height: 700 } })
    test('roadside demo applies TreeGen mortality only to the preview', async ({ page }) => {
      test.setTimeout(360_000)
      await stubBasemap(page)
      await stubTerrain(page)
      await stubVegetation(page)
      await openPage(page)
      await showStep(page, 'identify')
      await page.getByRole('button', { name: 'Roadside demo drive', exact: true }).click()
      await expect(page.getByRole('region', { name: 'Road view controls' })).toBeVisible({ timeout: 60000 })
      await expect.poll(async () => (await readMapState(page))?.nearTreeCount, { timeout: 60000 }).toBeGreaterThan(0)
      const options = await openViewOptions(page, 'Trees')
      const toggle = options.getByText('Preview TreeGen forest', { exact: true })
      await toggle.click()
      await options.locator('summary').filter({ hasText: 'TreeGen & mortality' }).click()
      await choose(options.getByLabel('TreeGen species', { exact: true }), 'westernLarch')
      await options.getByText('Use Sentinel-2 changes', { exact: true }).click()
      await expect(options.getByText(/paired .* plots/)).toBeVisible()
      await choose(options.getByLabel('Annual mortality', { exact: true }), '100')
      const preview = async () => (await readMapState(page))?.preview
      await expect.poll(async () => (await preview())?.state, { timeout: 60000 }).toBe('ready')
      await expect.poll(async () => (await preview())?.snags, { timeout: 60000 }).toBeGreaterThan(0)
      const result = await preview()
      expect(result?.snags).toBe(result?.trees)
      await toggle.click()
      await expect.poll(preview).toBeNull()
      await expect.poll(async () => (await readMapState(page))?.nearTreeCount, { timeout: 60000 }).toBeGreaterThan(0)
    })
  })
  test('compares a roadside opening before and after harvest from the same eye', async ({ page }) => {
    test.setTimeout(180_000)
    // Opt in for an additional screenshot/acceptance run against live terrain.
    if (process.env.PGMAPS_FORESTRY_LIVE !== '1') {
      await stubBasemap(page)
      await stubTerrain(page)
      await stubVegetation(page)
    }
    await openPage(page)
    // The demo has no landform (its block stands on the valley floor), so it
    // goes straight into the road view rather than through the assessment steps.
    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'Roadside demo drive', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Road view controls' })).toBeVisible({ timeout: 60000 })
    await expect(page.getByText(/Opening on your right in 150 m/)).toBeVisible()
    const controls = page.getByRole('region', { name: 'Road view controls' })
    await showRoadOptions(controls)
    await page.getByRole('button', { name: 'View opening', exact: true }).click()
    await expect(controls.getByLabel('Route position', { exact: true })).toHaveValue('600')
    await expect.poll(async () => (await readMapState(page))?.nearTreeCount, { timeout: 60000 }).toBeGreaterThan(100)
    await expect.poll(async () => Math.abs((await readMapState(page))?.camera.bearing ?? 0)).toBeGreaterThan(150)
    const after = await readMapState(page)
    const ratio = await page.locator('[data-ground-visible]').innerText()
    await page.screenshot({ path: test.info().outputPath('cutblock-after.png') })
    await controls.getByRole('button', { name: 'Before harvest', exact: true }).click()
    await expect(controls.getByRole('button', { name: 'Before harvest', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect
      .poll(async () => (await readMapState(page))?.nearTreeCount, { timeout: 60000 })
      .toBeGreaterThan(after!.nearTreeCount + 100)
    expect((await readMapState(page))?.camera).toEqual(after?.camera)
    // The drawn trees never move the number.
    expect(await page.locator('[data-ground-visible]').innerText()).toBe(ratio)
    await page.screenshot({ path: test.info().outputPath('cutblock-before.png') })
    const before = await readMapState(page)
    await controls.getByRole('button', { name: 'After harvest', exact: true }).click()
    await expect
      .poll(async () => (await readMapState(page))?.nearTreeCount, { timeout: 60000 })
      .toBeLessThan(before!.nearTreeCount)
    expect((await readMapState(page))?.nearTreeCount).toBeGreaterThan(100)
    expect((await readMapState(page))?.camera).toEqual(after?.camera)
    expect((await readMapState(page))?.forestError).toBeNull()
    await page.getByRole('button', { name: 'Replay approach', exact: true }).click()
    await expect(controls.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
    await expectSelected((await openViewOptions(page)).getByLabel('Where to look'), '')
    await page.keyboard.press('Escape')
    await controls.getByRole('button', { name: 'Pause', exact: true }).click()
    await expect(page.getByText(/Opening on your right in/)).toBeVisible()
  })

  test('previews and saves a comparison without opening the assessment steps', async ({ page }) => {
    // A saved view's capture runs about 35 s on software WebGL (SwiftShader) before the road view sleeps again.
    // Under load it can take the capture's whole 240 s budget.
    test.setTimeout(720_000)
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await page.goto(PAGE_PATH)
    await expect(page.locator('[data-via-step="rate"]')).toHaveAttribute('aria-selected', 'false')
    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'Roadside demo drive', exact: true }).click()
    const controls = page.getByRole('region', { name: 'Road view controls' })
    await expect(controls).toBeVisible({ timeout: 60000 })
    await showRoadOptions(controls)
    await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60000 })
    await choose(controls.getByLabel('Driving speed'), '5')
    await expectSelected(controls.getByLabel('Driving speed'), '5')
    const previousPosition = Number(await controls.getByLabel('Route position').inputValue())
    await controls.getByRole('button', { name: 'Forward 10 m', exact: true }).click()
    await expect(controls.getByLabel('Route position')).toHaveValue(String(previousPosition + 10))
    await controls.getByRole('button', { name: 'Back 10 m', exact: true }).click()
    await expect(controls.getByLabel('Route position')).toHaveValue(String(previousPosition))
    await page.getByRole('button', { name: 'View opening', exact: true }).click()
    // A save waits for the whole stand (`saveBlocker`); on software WebGL under load it took past 60 s.
    await expect(controls.getByRole('button', { name: 'Save viewpoint', exact: true })).toBeEnabled({
      timeout: 180_000,
    })
    await page.getByTestId('visuals-road-view').locator('canvas.maplibregl-canvas').press('ArrowRight')
    await controls.getByRole('button', { name: 'Save viewpoint', exact: true }).click()
    // A saved view is named by its planning-note caption, "View from <road> going <direction>".
    await expect(controls.getByText(/Saved View from .+ (going|looking) [a-z]+/)).toBeVisible()
    // A view saved by hand is listed with the views of interest, in step 2, and its row reopens it.
    await showStep(page, 'visit')
    const reopenSaved = async () => {
      const row = page.locator('li[data-view-of-interest]').first()
      await expect(row).toContainText(/View from .+ (going|looking) [a-z]+/)
      const toggle = row.getByRole('button').first()
      if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
      await row.getByRole('button', { name: 'Reopen saved', exact: true }).click()
    }
    await expect(page.locator('li[data-view-of-interest]')).toHaveCount(1)
    // The save ends with its analysis sheet's framed capture, which stands the eye camera on the landform's frames and
    // puts it back after (`captureFramed`). The row reads screenshot-only as soon as the screenshot is in, while that
    // capture still holds the camera, so wait for the save's own last word before reading or moving the camera.
    await expect(
      controls.getByText(/Saved View from .+(analysis sheet is ready|analysis sheet could not be drawn)/),
      // The capture's own budget, both tries, is FRAMED_CAPTURE_DEADLINE_MS (240 s).
    ).toBeVisible({ timeout: 250_000 })
    await expect(page.locator('li[data-view-of-interest] [data-capture-state]')).toHaveAttribute(
      'data-capture-state',
      /captured|no-figure|screenshot-only/,
    )
    const savedCamera = (await readMapState(page))?.camera
    await controls.getByLabel('Route position', { exact: true }).press('End')
    await reopenSaved()
    await expect(controls.getByLabel('Route position', { exact: true })).toHaveValue('600')
    await expect.poll(async () => (await readMapState(page))?.camera.bearing).toBeCloseTo(savedCamera!.bearing!, 4)
    await expect(controls.getByRole('button', { name: 'Download image', exact: true })).toBeEnabled({ timeout: 60000 })
    const imageDownload = page.waitForEvent('download')
    await controls.getByRole('button', { name: 'Download image', exact: true }).click()
    const downloadedImage = await imageDownload
    await downloadedImage.saveAs(test.info().outputPath('saved-view.png'))
    const imageBytes = await readFile((await downloadedImage.path())!)
    expect(imageBytes.subarray(1, 4).toString()).toBe('PNG')
    await showStep(page, 'visit')
    // A save listed with the views leaves nothing beside them: step 2 has no Saved views section of its own.
    await expect(page.getByRole('region', { name: 'Saved views not listed' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Open saved preview', exact: true })).toHaveCount(0)
    // What goes in: the view, with the settings it was saved with, and the landform it is read against.
    const dialog = await openVisualsExport(page, 'Saved views')
    const views = dialog.getByRole('region', { name: 'Saved views' })
    await expect(views.getByRole('listitem')).toHaveCount(1)
    await expect(views.getByText('Harvest phase', { exact: true })).toBeVisible()
    // The roadside demo has no landform, and the dialog says where one is chosen.
    await expect(dialog.getByRole('region', { name: 'Landform' }).getByText(/None chosen/)).toBeVisible()
    const preview = await downloadVisualsExport(page, 'Saved views')
    await closeVisualsExport(page)
    const json = JSON.parse(await readFile((await preview.path())!, 'utf8'))
    expect(json.views).toHaveLength(1)
    expect(json.scene.settings.greenAreaConfirmed).toBe(false)
    // The site's picture and analysis sheet are kept in this browser (the site checkpoint) and come back on reload:
    // the view's capture does not fall back to "no picture".
    const captureState = page.locator('li[data-view-of-interest] [data-capture-state]')
    const capturedAs = await captureState.getAttribute('data-capture-state')
    await expect(page.getByTestId('visuals-site-checkpoint')).toHaveText(/Kept in this browser/, { timeout: 30000 })
    await page.reload()
    await showStep(page, 'visit')
    await expect(page.getByTestId('visuals-site-checkpoint')).toHaveText(/Brought back from this browser/, {
      timeout: 30000,
    })
    await expect(captureState).toHaveAttribute('data-capture-state', capturedAs!)
    await reopenSaved()
    await expect(controls).toBeVisible({ timeout: 60000 })
    await expect(controls.getByLabel('Route position', { exact: true })).toHaveValue('600')
    await expect.poll(async () => (await readMapState(page))?.camera.bearing).toBeCloseTo(savedCamera!.bearing!, 4)
    await expect(page.locator('[data-via-step="rate"]')).toHaveAttribute('aria-selected', 'false')
    await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60000 })
    await page.screenshot({ path: test.info().outputPath('preview-workflow.png') })
    await controls.getByRole('button', { name: 'Return to map' }).click()
    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'New site', exact: true }).click()
    // The site this browser kept comes back from step 1, beside Open a project…, which reads a Saved views file too.
    await expect(page.getByRole('button', { name: 'Reopen previous site', exact: true })).toBeVisible()
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Open a project…', exact: true }).click()
    await (
      await chooser
    ).setFiles({ name: 'preview.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(json)) })
    // The line is shown in step 1 and, while it is fresh, in the header, wherever the sidebar stands.
    const opened = /Opened preview\.json: the scene and one saved view\./
    await expect(page.getByTestId('visuals-header-notice')).toHaveText(opened)
    await expect(page.getByRole('status').filter({ hasText: opened })).toHaveCount(2)
    await showStep(page, 'visit')
    await reopenSaved()
    await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60000 })
    await expect(controls.getByLabel('Route position', { exact: true })).toHaveValue('600')
    await expect.poll(async () => (await readMapState(page))?.camera.bearing).toBeCloseTo(savedCamera!.bearing!, 4)
  })

  test('keeps each site’s files and views to itself, and brings the last site back', async ({ page }) => {
    // A saved view's capture runs about 35 s on software WebGL (SwiftShader); keeping the site waits behind it.
    test.setTimeout(420_000)
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await page.goto(PAGE_PATH)
    // Site A: the roadside demo, one saved view and one file of the reviewer's.
    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'Roadside demo drive', exact: true }).click()
    const controls = page.getByRole('region', { name: 'Road view controls' })
    await expect(controls).toBeVisible({ timeout: 60000 })
    await showRoadOptions(controls)
    await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60000 })
    await page.getByRole('button', { name: 'View opening', exact: true }).click()
    await expect(controls.getByRole('button', { name: 'Save viewpoint', exact: true })).toBeEnabled({ timeout: 60000 })
    await controls.getByRole('button', { name: 'Save viewpoint', exact: true }).click()
    await expect(controls.getByText(/Saved View from .+ (going|looking) [a-z]+/)).toBeVisible()
    await page.getByRole('button', { name: 'Project files (0)' }).click()
    const files = page.getByRole('dialog', { name: 'Project attachments' })
    const attach = page.waitForEvent('filechooser')
    await files.getByRole('button', { name: 'Attach files…' }).click()
    await (await attach).setFiles({ name: 'site-a-notes.txt', mimeType: 'text/plain', buffer: Buffer.from('A') })
    await expect(files.getByText('site-a-notes.txt')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Project files (1)' })).toBeVisible()
    const savedViews = () =>
      page.evaluate(() => {
        const views = (window as unknown as { __visualsSavedViews?: { saved: unknown[]; shelved: unknown[] } })
          .__visualsSavedViews
        return { saved: views?.saved.length ?? 0, shelved: views?.shelved.length ?? 0 }
      })
    await expect.poll(savedViews).toEqual({ saved: 1, shelved: 0 })

    // Site B, from a Saved views file of another place: none of A's files or views come with it.
    const savedFile = await downloadVisualsExport(page, 'Saved views')
    const siteA = JSON.parse(await readFile((await savedFile.path())!, 'utf8'))
    await closeVisualsExport(page)
    const shift = (point: [number, number]) => [point[0] + 0.05, point[1] + 0.02]
    const siteB = {
      ...siteA,
      scene: {
        ...siteA.scene,
        viewpoint: { ...siteA.scene.viewpoint, coordinates: siteA.scene.viewpoint.coordinates.map(shift) },
      },
      views: siteA.views.map((view: { id: string }) => ({ ...view, id: `${view.id}-b` })),
    }
    await showStep(page, 'identify')
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Open a project…', exact: true }).click()
    await (
      await chooser
    ).setFiles({ name: 'site-b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(siteB)) })
    // Keeping site A to reopen writes it as a project first: about 20 s while its capture finishes on software WebGL.
    await expect(page.getByTestId('visuals-header-notice')).toHaveText(/Opened site-b\.json/, { timeout: 60000 })
    await expect(page.getByRole('button', { name: 'Project files (0)' })).toBeVisible()
    await expect.poll(savedViews).toEqual({ saved: 1, shelved: 0 })

    // A was kept as it was left: reopening it swaps the two sites.
    await page.getByRole('button', { name: 'Reopen previous site', exact: true }).click()
    await expect(page.getByTestId('visuals-header-notice')).toHaveText(/Opened the previous site: 1 saved view/)
    await expect(page.getByRole('button', { name: 'Project files (1)' })).toBeVisible()
    await expect.poll(savedViews).toEqual({ saved: 1, shelved: 0 })

    // New site, then a reload: the site left is still there to reopen, with its file.
    await page.getByRole('button', { name: 'New site', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Project files (0)' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reopen previous site', exact: true })).toBeVisible()
    await page.reload()
    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'Reopen previous site', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Project files (1)' })).toBeVisible()
    await expect.poll(savedViews).toEqual({ saved: 1, shelved: 0 })
  })

  test('keeps the simple setup, drawing and drive controls reachable on a phone', async ({ page }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await page.goto(PAGE_PATH)
    const handle = page.locator('[data-map-mobile-sheet-handle]')
    await expect(handle).toHaveAttribute('aria-valuenow', '2')
    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'New site', exact: true }).click()
    // The road is drawn with the plan map's own tool; its card holds the drawing's controls.
    await takePlanTool(page, 'Draw the road')
    await expect(handle).toHaveAttribute('aria-valuenow', '0')
    const drawing = page.getByTestId('plan-tool-card')
    await expect(drawing).toBeInViewport()
    // The card's close button carries the same name; the drawing's own Cancel is the action in its row.
    await drawing.getByRole('button', { name: 'Cancel drawing' }).filter({ hasText: 'Cancel' }).click()
    await expect(handle).toHaveAttribute('aria-valuenow', '2')
    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'Roadside demo drive', exact: true }).click()
    const controls = page.getByRole('region', { name: 'Road view controls' })
    await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60000 })
    await expect(handle).toHaveAttribute('aria-valuenow', '0')
    // On a phone the panel opens folded to one bar, leaving the view clear.
    await expect(controls.getByRole('button', { name: 'Before harvest', exact: true })).toBeHidden()
    await controls.getByRole('button', { name: 'Show options', exact: true }).click()
    await page.getByRole('button', { name: 'View opening', exact: true }).click()
    await controls.getByRole('button', { name: 'Before harvest', exact: true }).click()
    await controls.getByRole('button', { name: 'After harvest', exact: true }).click()
    await controls.getByRole('button', { name: 'Play', exact: true }).click()
    await controls.getByRole('button', { name: 'Pause', exact: true }).click()
    await showRoadOptions(controls)
    await expect(controls.getByRole('button', { name: 'Save viewpoint', exact: true })).toBeEnabled({ timeout: 60000 })
    await controls.getByRole('button', { name: 'Save viewpoint', exact: true }).click()
    await controls.getByRole('button', { name: 'Hide options', exact: true }).click()
    await expect(controls.getByRole('button', { name: 'Before harvest', exact: true })).toBeHidden()
    await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeInViewport()
    await page.screenshot({ path: test.info().outputPath('phone-preview.png') })
    await controls.getByRole('button', { name: 'Show options', exact: true }).click()
    await expect(controls.getByRole('button', { name: 'Before harvest', exact: true })).toBeVisible()
    await controls.getByRole('button', { name: 'Return to map', exact: true }).click()
    await expect(handle).toHaveAttribute('aria-valuenow', '2')
    await expect(page.locator('[data-via-step="rate"]')).toHaveAttribute('aria-selected', 'false')
  })

  test('opens a preliminary forest before a slow source, applies updates on pause, and reuses the prepared view', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const requests: string[] = []
    page.on('request', (request) => {
      if (/MapServer\/(4|20|27)\/query/.test(request.url())) requests.push(request.url())
    })
    await page.route('**/bcgw_pub_whse_forest_vegetation/MapServer/20/query**', async (route) => {
      await held
      await route.fulfill({
        json: {
          features: [
            inventoryFeature(
              {
                OBJECTID: 3,
                ACTIVITY_TREATMENT_UNIT_ID: 3,
                ATU_COMPLETION_DATE: Date.UTC(2021, 5, 1),
                SILV_TREE_SPECIES_CODE: 'SX',
                NUMBER_PLANTED: 10000,
              },
              0,
            ),
          ],
        },
      })
    })
    await page.goto(PAGE_PATH)
    await showStep(page, 'identify')
    const firstStart = Date.now()
    await page.getByRole('button', { name: 'Roadside demo drive', exact: true }).click()
    const controls = page.getByRole('region', { name: 'Road view controls' })
    await expect(controls).toBeVisible()
    const firstViewMs = Date.now() - firstStart
    try {
      await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 15000 })
      const playableMs = Date.now() - firstStart
      await expect(controls.getByText(/Preliminary forest/)).toBeVisible()
      await showRoadOptions(controls)
      expect((await readMapState(page))?.terrain).toBe(true)
      expect((await readMapState(page))?.treeCount).toBeGreaterThan(0)
      await expect(controls.getByRole('button', { name: 'Save viewpoint', exact: true })).toBeDisabled()
      await choose(controls.getByLabel('Driving speed'), '5')
      await controls.getByRole('button', { name: 'Play', exact: true }).click()
      release()
      await expect(controls.getByText('New forest records are ready. Pause to apply them.')).toBeVisible()
      await controls.getByRole('button', { name: 'Pause', exact: true }).click()
      await showStep(page, 'visit')
      await expect(
        page.locator('[aria-label="Existing forest and regrowth"]').getByText(/1 planting estimates/),
      ).toBeVisible()
      // SwiftShader still prepares the full ~150k-stem stand after nearby playback is ready.
      await expect(controls.getByRole('button', { name: 'Save viewpoint', exact: true })).toBeEnabled({
        timeout: 60000,
      })
      const requestCount = requests.length
      const treesBefore = (await readMapState(page))?.treeCount
      expect(treesBefore).toBeGreaterThan(0)
      await controls.getByRole('button', { name: 'Return to map' }).click()
      const reopenStart = Date.now()
      await page.getByRole('button', { name: 'Look from the road', exact: true }).click()
      await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeEnabled()
      const reopenMs = Date.now() - reopenStart
      expect(requests).toHaveLength(requestCount)
      const reopened = await readMapState(page)
      expect(reopened?.terrain).toBe(true)
      expect(reopened?.treeCount).toBe(treesBefore)
      expect(reopened?.reusedPatches).toBeGreaterThan(0)
      expect(reopened?.forestError).toBeNull()
      const timingsPath = test.info().outputPath('preview-timings.json')
      await writeFile(
        timingsPath,
        JSON.stringify(
          {
            firstViewMs,
            playableMs,
            reopenMs,
            forestRequests: requests.length,
            reusedPatches: reopened?.reusedPatches,
          },
          null,
          2,
        ),
      )
      await test.info().attach('preview-timings.json', { path: timingsPath, contentType: 'application/json' })
      await page.screenshot({ path: test.info().outputPath('preview-reused.png') })
    } finally {
      release()
    }
  })

  test('loads existing forest automatically and recovers a missing planting source', async ({ page }) => {
    test.setTimeout(480_000)
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    const requests: string[] = []
    page.on('request', (request) => {
      if (/MapServer\/(4|20|27)\/query/.test(request.url())) requests.push(request.url())
    })
    await stubHarvest(page, [
      inventoryFeature({ OBJECTID: 1, HARVEST_MID_YEAR_CALENDAR: 2020, PERCENT_CLEARCUT: 100 }, 0),
    ])
    await stubForestCover(page, [
      inventoryFeature({ OBJECTID: 2, I_SPECIES_HEIGHT_1: 8, I_SPECIES_CODE_1: 'PL', REFERENCE_YEAR: 2015 }, 0),
    ])
    await page.route('**/bcgw_pub_whse_forest_vegetation/MapServer/20/query**', (route) =>
      route.fulfill({ status: 503, body: 'Unavailable' }),
    )
    await page.goto(PAGE_PATH)
    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'Roadside demo drive', exact: true }).click()
    const controls = page.getByRole('region', { name: 'Road view controls' })
    await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60000 })
    // The records the timber is drawn from are in step 2's road view section.
    await showStep(page, 'visit')
    const forest = page.locator('[aria-label="Existing forest and regrowth"]')
    await expect(
      forest.getByText('0 recorded heights · 1 projected heights · 0 planting estimates · 1 harvest-age estimates', {
        exact: true,
      }),
    ).toBeVisible()
    await expect(forest.getByRole('button', { name: 'Retry forest data' })).toBeVisible()
    await page.unroute('**/bcgw_pub_whse_forest_vegetation/MapServer/20/query**')
    await page.route('**/bcgw_pub_whse_forest_vegetation/MapServer/20/query**', (route) =>
      route.fulfill({
        json: {
          type: 'FeatureCollection',
          features: [
            inventoryFeature(
              {
                OBJECTID: 3,
                ACTIVITY_TREATMENT_UNIT_ID: 3,
                ATU_COMPLETION_DATE: Date.UTC(2021, 5, 1),
                SILV_TREE_SPECIES_CODE: 'SX',
                NUMBER_PLANTED: 10000,
              },
              0,
            ),
          ],
        },
      }),
    )
    await forest.getByRole('button', { name: 'Retry forest data' }).click()
    await expect(
      forest.getByText('0 recorded heights · 1 projected heights · 1 planting estimates · 1 harvest-age estimates', {
        exact: true,
      }),
    ).toBeVisible({ timeout: 60000 })
    await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeEnabled({ timeout: 60000 })
    // Each source is read by fixed grid cells round the road (69f729cb, FOREST_HISTORY_CELL_DEGREES): every cell once,
    // and the failed planting source once more on Retry, never the sources that answered.
    const cellsRead = (layer: number) =>
      requests
        .filter((url) => url.includes(`/MapServer/${layer}/query`))
        .map((url) => new URL(url).searchParams.get('geometry'))
        .sort()
    const cells = cellsRead(4)
    expect(cells.length).toBeGreaterThan(0)
    expect(new Set(cells).size).toBe(cells.length)
    expect(cellsRead(27)).toEqual(cells)
    expect(cellsRead(20)).toEqual(cells.flatMap((cell) => [cell, cell]))
    await forest.getByLabel('Project older heights to visual year', { exact: true }).uncheck()
    await expect(
      forest.getByText('1 recorded heights · 0 projected heights · 1 planting estimates · 1 harvest-age estimates', {
        exact: true,
      }),
    ).toBeVisible()
    await forest.getByLabel('Project older heights to visual year', { exact: true }).check()
    await expect.poll(async () => (await readMapState(page))?.nearTreeCount).toBeGreaterThan(0)
    await forest.getByLabel('Assumed height growth', { exact: true }).fill('0.5')
    await forest.getByText('Height sources and dates', { exact: true }).click()
    const expectedHeight = (0.3 + (new Date().getFullYear() - 2021) * 0.5).toFixed(1)
    await expect(
      forest.getByText(`planting estimate · ${expectedHeight} m · 2021 · planting-3`, { exact: true }),
    ).toBeVisible()
    await showRoadOptions(controls)
    // A new growth rate changes every stem's height, so the whole stand grows again, and a save waits for it
    // (`saveBlocker`): about 200 s on software WebGL under load, measured, so 60 s was too tight.
    await expect(controls.getByRole('button', { name: 'Save viewpoint', exact: true })).toBeEnabled({
      timeout: 300_000,
    })
    await controls.getByRole('button', { name: 'Save viewpoint', exact: true }).click()
    const download = await downloadVisualsExport(page, 'Saved views')
    await closeVisualsExport(page)
    const data = JSON.parse(await readFile((await download.path())!, 'utf8'))
    expect(data.views[0].growthMetersPerYear).toBe(0.5)
    expect(data.scene.targets.filter((t: { role: string }) => t.role === 'harvested')).toHaveLength(0)
    expect(data.scene.settings.greenAreaConfirmed).toBe(false)
    await page.screenshot({ path: test.info().outputPath('dynamic-forest.png') })
  })

  test('cancels preparation and can start again', async ({ page }) => {
    test.setTimeout(120_000)
    await stubBasemap(page)
    await stubVegetation(page)
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/elevation-tiles-prod/terrarium/**', async (route) => {
      await held
      await route.fulfill({ status: 200, contentType: 'image/png', body: FLAT_TILE }).catch(() => {})
    })
    await page.goto(PAGE_PATH)
    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'Roadside demo drive', exact: true }).click()
    await page.getByRole('button', { name: 'Cancel preparation', exact: true }).click()
    await showStep(page, 'visit')
    await expect(page.getByRole('button', { name: 'Look from the road', exact: true })).toBeEnabled()
    release()
    await expect(page.getByRole('region', { name: 'Road view controls' })).toHaveCount(0)
    await showStep(page, 'visit')
    await page.getByRole('button', { name: 'Look from the road', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Road view controls' })).toBeVisible({ timeout: 60000 })
  })

  test('imports a road and cutblock and recovers from failed preparation', async ({ page }) => {
    test.setTimeout(180_000)
    await stubBasemap(page)
    await stubVegetation(page)
    await page.route('**/elevation-tiles-prod/terrarium/**', (route) =>
      route.fulfill({ status: 503, body: 'Unavailable' }),
    )
    await page.goto(PAGE_PATH)
    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'New site', exact: true }).click()
    // With no road yet, the map's Look from the road asks for a road the basemap draws.
    await page.getByRole('button', { name: 'Look from the road', exact: true }).click()
    const pick = page.getByTestId('map-pick-hint')
    await expect(pick).toContainText('Click a road on the map to look from it')
    await pick.getByRole('button', { name: 'Cancel', exact: true }).click()
    const importGeometry = async (button: string, name: string, geometry: unknown) => {
      const chooser = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: button, exact: true }).click()
      await (
        await chooser
      ).setFiles({
        name,
        mimeType: 'application/geo+json',
        buffer: Buffer.from(JSON.stringify({ type: 'Feature', properties: { name }, geometry })),
      })
    }
    await showStep(page, 'identify')
    await importGeometry('Import road', 'my-road.geojson', {
      type: 'LineString',
      coordinates: [
        [-122.64, 53.91],
        [-122.62, 53.91],
      ],
    })
    await importGeometry('Import', 'my-block.geojson', {
      type: 'Polygon',
      coordinates: [
        [
          [-122.635, 53.9098],
          [-122.625, 53.9098],
          [-122.625, 53.907],
          [-122.635, 53.907],
          [-122.635, 53.9098],
        ],
      ],
    })
    await showStep(page, 'visit')
    await page.getByRole('button', { name: 'Look from the road', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible({ timeout: 60000 })
    await expect(page.getByRole('region', { name: 'Road view controls' })).toHaveCount(0)
    await page.unroute('**/elevation-tiles-prod/terrarium/**')
    await stubTerrain(page)
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Road view controls' })).toBeVisible({ timeout: 60000 })
    await expect.poll(async () => (await readMapState(page))?.terrain).toBe(true)
    await expect(page.locator('[data-via-step="rate"]')).toHaveAttribute('aria-selected', 'false')
  })

  test('says which roads see the block, or that none on screen do', async ({ page }) => {
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await openPage(page)

    // The stubbed basemap draws no roads, which is the same answer a real one
    // gives when zoomed out past where it draws them.
    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'Find them on screen' }).click()
    await expect(page.getByText(/No roads in view to test against|No road on screen can see it/)).toBeVisible({
      timeout: 120_000,
    })
  })

  /**
   * The layout hands a section one fixed-height sidebar slot that does not
   * scroll, so everything the sidebar renders has to sit inside the shell's own
   * scroll container. Stacked beside it, the assessment panel pushed the shell
   * — and the bottom of its scroll port — off the screen, and no amount of
   * scrolling brought the last sections back.
   */
  for (const [device, viewport] of [
    ['desktop', { width: 1440, height: 900 }],
    ['phone', { width: 390, height: 844 }],
  ] as const) {
    test(`keeps every sidebar section reachable and inside the panel width on ${device}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await stubBasemap(page)
      await stubTerrain(page)
      await stubVegetation(page)
      await openPage(page)

      if (device === 'phone') await page.locator('[data-map-mobile-sheet-handle]').press('End')

      // One scroll container: the assessment panel is inside it, not above it.
      const scroll = page.locator('[data-map-sidebar-scroll]')
      await expect(scroll.locator('section[aria-label="Assessment landform"]')).toHaveCount(1)

      const measure = () =>
        page.evaluate(() => {
          const slot = document.querySelector('[data-map-mobile-sheet-content]')!
          const port = document.querySelector('[data-map-sidebar-scroll]')!
          return {
            pastTheSlot: slot.scrollHeight - slot.clientHeight,
            pastTheWidth: port.scrollWidth - port.clientWidth,
            portBelowTheScreen: Math.round(port.getBoundingClientRect().bottom - window.innerHeight),
          }
        })

      // The phone sheet springs into place, so let it land before measuring.
      await expect.poll(async () => (await measure()).portBelowTheScreen).toBeLessThanOrEqual(1)
      // Every step, each on its own tab, fits the panel's width.
      for (const id of ['identify', 'visit', 'design', 'assess', 'rate'] as const) {
        await showStep(page, id)
        const fit = await measure()
        expect(fit.pastTheSlot, id).toBeLessThanOrEqual(1)
        expect(fit.pastTheWidth, id).toBeLessThanOrEqual(1)
      }

      // The last section is reachable by scrolling, not merely present: step 5's last section (the legal check,
      // under the package) ends inside the scroll port, on screen.
      await showStep(page, 'rate')
      await scroll.evaluate((element) => {
        element.scrollTop = element.scrollHeight
      })
      const lastBottomInPort = () =>
        scroll.evaluate((port) => {
          const last = port.querySelector('[data-via-panel="rate"]')!.lastElementChild!.getBoundingClientRect()
          const box = port.getBoundingClientRect()
          return last.bottom <= box.bottom + 1 && last.bottom > box.top && box.bottom <= window.innerHeight + 1
        })
      await expect.poll(lastBottomInPort).toBe(true)
      // And the package's opener above it scrolls into view.
      const opener = page.getByRole('button', { name: 'Rate and package…' })
      await opener.scrollIntoViewIfNeeded()
      await expect(opener).toBeInViewport({ ratio: 1 })
    })
  }

  test('leaves a drawn corridor alone when no road is near it', async ({ page }) => {
    await stubBasemap(page)
    await stubTerrain(page)
    await stubVegetation(page)
    await openPage(page)

    await showStep(page, 'identify')
    await page.getByRole('button', { name: 'Snap to the nearest road' }).click()
    await expect(page.getByText(/No roads drawn at this zoom|Nothing within 250 m/)).toBeVisible()
    // The corridor is untouched, so the run it feeds is unchanged.
    await expect(page.getByText(/points · .* km/)).toBeVisible()
  })
})

/** A small, reproducible assessment keeps tool interaction checks independent of live sources. */
/** Views of interest in the tool scene: the viewpoints its runs and photographs are filed under. */
const toolViews = (names: string[]) =>
  names.map((name, index) => ({
    id: `voi-tool-${index + 1}`,
    name,
    source: { kind: 'map' },
    lng: -122.62,
    lat: 53.9 - index * 0.004,
    blockId: 'tool-block',
    facing: { kind: 'block' },
    focalMm: 50,
    framing: 'landform',
  }))

/** Opens a view of interest's row in step 2, on one of its tabs (its fields show a tab at a time). */
async function openViewRow(page: Page, name: string, tab: 'View' | 'Record' | 'Field' | 'Report' = 'View') {
  await showStep(page, 'visit')
  const row = page.locator('li[data-view-of-interest]').filter({ hasText: name })
  const toggle = row.getByRole('button').first()
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  await row.getByRole('button', { name: tab, exact: true }).click()
  await expect(row.locator(`[data-view-tab="${tab.toLowerCase()}"]`)).toBeVisible()
  return row
}

async function openToolScene(page: Page, views: string[] = []) {
  await stubBasemap(page)
  await stubTerrain(page)
  await stubVegetation(page)
  const polygon = (a: number, b: number, c: number, d: number) => ({
    type: 'Polygon',
    coordinates: [
      [
        [a, b],
        [c, b],
        [c, d],
        [a, d],
        [a, b],
      ],
    ],
  })
  const scene = {
    version: 1,
    assessmentYear: 2026,
    activeLandformId: 'tool-land',
    viewpoint: { id: 'tool-view', name: 'Public viewpoint', mode: 'spot', coordinates: [[-122.62, 53.9]] },
    ...(views.length ? { viewsOfInterest: toolViews(views) } : {}),
    targets: [
      {
        id: 'tool-land',
        name: 'Reviewed hillside',
        role: 'landscape',
        geometry: polygon(-122.6, 53.89, -122.58, 53.91),
        objectiveId: 'partial-retention',
        source: 'Reviewed test landform',
        harvestYear: null,
        clearcutPercent: null,
      },
      {
        id: 'tool-block',
        name: 'Proposed block',
        role: 'block',
        geometry: polygon(-122.595, 53.895, -122.585, 53.905),
        objectiveId: 'partial-retention',
        source: 'Test proposal',
        harvestYear: null,
        clearcutPercent: null,
      },
    ],
    settings: {
      demZoom: 12,
      observerHeightMeters: 100,
      targetOffsetMeters: 0,
      stationSpacingMeters: 150,
      maxViewDistanceMeters: 12000,
      sampleBudget: 400,
      greenUpAgeYears: 20,
      screeningEnabled: false,
      minCrownClosurePercent: 30,
      greenAreaConfirmed: true,
      existingDisturbanceConfirmed: true,
    },
  }
  await page.addInitScript((value) => {
    localStorage.clear()
    localStorage.setItem('pgmaps.forestry-visual-quality.v1', JSON.stringify(value))
  }, scene)
  await page.goto(PAGE_PATH)
  await openAllSteps(page)
  await page.getByRole('button', { name: 'Run visibility', exact: true }).click()
  await expect(page.getByText('Scenario numerical fields available')).toBeVisible({ timeout: 60_000 })
}

test.describe('forestry assessment workspace tools', () => {
  test('saves independent design comparisons, field evidence and reviewed workspace exports', async ({ page }) => {
    test.setTimeout(180_000)
    await openToolScene(page, ['Public road turnout'])
    await page.getByLabel('Design alternative name', { exact: true }).fill('Design A')
    await page.getByRole('button', { name: 'Save current design alternative', exact: true }).click()
    await page.getByLabel('Design alternative name', { exact: true }).fill('Design B')
    await page.getByRole('button', { name: 'Save current design alternative', exact: true }).click()
    await page.getByRole('button', { name: 'Compare designs at current station', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Open and review assessment', exact: true })).toHaveCount(2, {
      timeout: 90_000,
    })
    await expect(page.getByText(/Scenario estimate available · measured class/)).toHaveCount(2)
    // The view's record and its field photo are both in its row.
    const row = await openViewRow(page, 'Public road turnout', 'Record')
    await row
      .getByLabel('Why Public road turnout was chosen')
      .fill('Public stopping place with a clear view of the hillside.')
    await openViewRow(page, 'Public road turnout', 'Field')
    await row
      .getByLabel('Add a field photo of Public road turnout', { exact: true })
      .setInputFiles({ name: 'field-reference.png', mimeType: 'image/png', buffer: FLAT_TILE })
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByLabel('Field date', { exact: true }).fill('2026-09-30')
    await page.getByLabel('Longitude', { exact: true }).fill('-122.62')
    await page.getByLabel('Latitude', { exact: true }).fill('53.90')
    await page.getByLabel('True-north bearing (°)', { exact: true }).fill('90')
    await page.getByLabel('Horizontal field of view (°)', { exact: true }).fill('60')
    await page.getByLabel('Camera elevation above sea level (m)', { exact: true }).fill('900')
    await page.getByLabel('Camera elevation reference').fill('Same test datum as terrain')
    await page.getByLabel('Field and design notes').fill('Ridge and drainage checked in the field.')
    await page
      .locator('svg[aria-label="Photo annotations and projected proposal samples"]')
      .click({ position: { x: 80, y: 80 } })
    await page.getByLabel('I checked the camera record and image alignment against field evidence.').check()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await showStep(page, 'design')
    // By role: a label around the trigger also reads its selected option, so an exact label match misses it.
    await choose(page.getByRole('combobox', { name: /^Sightline target/ }), 'tool-block')
    await page.getByRole('button', { name: 'Trace selected sightline', exact: true }).click()
    await expect(
      page.getByRole('slider', { name: 'Sightline profile: elevation in metres by distance from the viewing station' }),
    ).toBeVisible({ timeout: 60_000 })
    // The evidence record is made in Save & export, beside the package it goes into.
    const evidence = await openVisualsExport(page, 'VIA evidence package')
    await choose(evidence.getByRole('combobox', { name: /^Assessment evidence viewpoint/ }), {
      label: 'Public road turnout',
    })
    await evidence.getByRole('button', { name: 'Record current assessment', exact: true }).click()
    const workspace = await downloadVisualsExport(page, 'Assessment workspace'),
      body = JSON.parse(await readFile((await workspace.path())!, 'utf8'))
    expect(body.views[0].notes).toBe('Public stopping place with a clear view of the hillside.')
    expect(body.options).toHaveLength(2)
    expect(body.fields).toHaveLength(1)
    expect(body.runs).toHaveLength(3)
    expect(body.currentScene.activeLandformId).toBe('tool-land')
    expect(body.fields[0]).toMatchObject({ bearing: 90, alignmentChecked: true, captured: '2026-09-30' })
    expect(body.fields[0].annotations).toHaveLength(1)
    // Filed under the view of interest, by its id.
    expect(body.fields[0].viewId).toBe('voi-tool-1')
    const pdf = await downloadVisualsExport(page, 'VIA evidence package', { format: 'PDF' })
    expect(pdf.suggestedFilename()).toBe('forestry-via-evidence.pdf')
    expect((await readFile((await pdf.path())!)).subarray(0, 5).toString()).toBe('%PDF-')
    await pdf.saveAs('/private/tmp/pgmaps-forestry-tools-evidence.pdf')
    const printable = await downloadVisualsExport(page, 'VIA evidence package', { format: 'Printable HTML' })
    expect(await readFile((await printable.path())!, 'utf8')).toContain('matching simulation image missing')
    await closeVisualsExport(page)
    await page.reload()
    await openAllSteps(page)
    await expect(page.getByRole('button', { name: 'Remove Design A', exact: true })).toBeVisible()
    const reopened = await openViewRow(page, 'Public road turnout', 'Record')
    await expect(reopened.getByLabel('Why Public road turnout was chosen')).toHaveValue(
      'Public stopping place with a clear view of the hillside.',
    )
    await openViewRow(page, 'Public road turnout', 'Field')
    await expect(reopened.getByText('field-reference.png · photo')).toBeVisible()
    // Import replaces records and restores the current scene, without treating stored summaries as new calculations.
    const workspaceExport = await openVisualsExport(page, 'Assessment workspace')
    await workspaceExport.getByLabel('Import assessment workspace', { exact: true }).setInputFiles({
      name: 'workspace.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(body)),
    })
    await openVisualsExport(page, 'VIA evidence package')
    await expect(page.getByRole('button', { name: 'Record current assessment', exact: true })).toBeDisabled()
  })
  test('imports local GeoTIFF terrain, survives reload and classifies retained patches', async ({ page }) => {
    test.setTimeout(180_000)
    await openToolScene(page)
    // Masks and local surfaces are a card the plan map opens from its control stack. On a short plan an open legend
    // reaches over the stack's lower buttons, so fold it first.
    const openSources = async () => {
      const plan = page.getByTestId('visuals-plan-map')
      const fold = page
        .getByTestId('visual-quality-legend')
        .getByRole('button', { name: 'Collapse legend', exact: true })
      if (await fold.isVisible()) await fold.click()
      await plan.getByRole('button', { name: 'Masks and local surfaces', exact: true }).click()
    }
    await openSources()
    await page.getByLabel('Vertical reference and units', { exact: true }).fill('CGVD2013, metres')
    const { writeArrayBuffer } = await import('geotiff')
    const bytes = writeArrayBuffer(Array(64).fill(900), {
      width: 8,
      height: 8,
      GeographicTypeGeoKey: 4326,
      GTRasterTypeGeoKey: 1,
      ModelPixelScale: [0.01, 0.01, 0],
      ModelTiepoint: [0, 0, 0, -122.63, 53.95, 0],
      BitsPerSample: [32],
      SampleFormat: [3],
      StripByteCounts: [256],
    })
    await page.getByLabel('Import local raster', { exact: true }).setInputFiles({
      name: 'survey-dem.tif',
      mimeType: 'image/tiff',
      buffer: (() => {
        const fixture = Buffer.alloc(bytes.byteLength + 192)
        Buffer.from(bytes).copy(fixture)
        for (let i = 0; i < 64; i++) fixture.writeFloatBE(900, 1000 + i * 4)
        return fixture
      })(),
    })
    await expect(page.getByText('survey-dem.tif · terrain', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Run visibility', exact: true }).click()
    await expect(page.getByText('Scenario numerical fields available')).toBeVisible({ timeout: 60_000 })
    await page.reload()
    await openAllSteps(page)
    await openSources()
    await expect(page.getByText('survey-dem.tif · terrain', { exact: true })).toBeVisible()
    await choose(page.getByRole('combobox', { name: /^Assessment mask classification/ }), 'retained')
    const mask = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Retained patch' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [-122.595, 53.895],
                [-122.585, 53.895],
                [-122.585, 53.905],
                [-122.595, 53.905],
                [-122.595, 53.895],
              ],
            ],
          },
        },
      ],
    }
    await page.getByLabel('Import assessment masks', { exact: true }).setInputFiles({
      name: 'retained.geojson',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(mask)),
    })
    await expectSelected(page.getByLabel('Classification of Retained patch'), 'retained')
    await page.getByRole('button', { name: 'Run visibility', exact: true }).click()
    await expect(page.getByText('Scenario numerical fields available')).toBeVisible({ timeout: 60_000 })
    await showStep(page, 'rate')
    const promise = await downloadVisualsExport(page, 'Assessment workspace')
    const saved = JSON.parse(await readFile((await promise.path())!, 'utf8'))
    await closeVisualsExport(page)
    expect(saved.localRasterPool[0].raster.values).toEqual(Array(64).fill(900))
    expect(saved.currentScene.masks[0].kind).toBe('retained')
    expect(saved.localRasterPool[0].raster.sha256).toHaveLength(64)
  })
})

test('runs viewpoint matrix, sensitivity and recovery jobs, then cancels a pending batch', async ({ page }) => {
  test.setTimeout(180_000)
  // The views of interest are the viewpoints the matrix runs from.
  await openToolScene(page, ['Road turnout', 'Community view'])
  await showStep(page, 'design')
  for (const name of ['Road turnout', 'Community view', 'Reviewed hillside'])
    await page.getByRole('checkbox', { name, exact: true }).check()
  await page.getByRole('button', { name: 'Run independent assessments', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Open and review assessment', exact: true })).toHaveCount(2, {
    timeout: 60_000,
  })
  await page.getByRole('button', { name: 'Run sensitivity comparisons', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Open and review assessment', exact: true })).toHaveCount(6, {
    timeout: 60_000,
  })
  await expect(page.getByText('Vegetation screening comparison', { exact: true })).toBeVisible()
  await page.getByLabel('Planned harvest year for Proposed block', { exact: true }).fill('2028')
  await page.getByLabel('Assessment years, separated by commas', { exact: true }).fill('2027,2028,2038')
  await page.getByLabel('Height–age curve: age,height in metres per line', { exact: true }).fill('0,0\n10,10')
  await page.getByLabel('Height–age curve source', { exact: true }).fill('Reviewer supplied test curve')
  await page.getByRole('button', { name: 'Run recovery timeline', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Open and review assessment', exact: true })).toHaveCount(3, {
    timeout: 60_000,
  })
  await showStep(page, 'rate')
  const download = await downloadVisualsExport(page, 'Assessment workspace')
  const workspace = JSON.parse(await readFile((await download.path())!, 'utf8'))
  await closeVisualsExport(page)
  expect(workspace.runs.map((r: { year: number }) => r.year)).toEqual([2027, 2028, 2038])
  expect(workspace.runs[0].scene.targets.some((t: { role: string }) => t.role === 'block')).toBe(false)
  expect(workspace.runs[2].scene.targets.find((t: { id: string }) => t.id === 'tool-block')).toMatchObject({
    role: 'harvested',
    recoveryPercent: 100,
  })
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY/ows**', async (route) => {
    await hold
    void route.fulfill({ json: { type: 'FeatureCollection', features: [], numberMatched: 0 } }).catch(() => {})
  })
  await showStep(page, 'design')
  await page.getByRole('button', { name: 'Run independent assessments', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Cancel tool run', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel tool run', exact: true }).click()
  release()
  await expect(page.getByRole('button', { name: 'Cancel tool run', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open and review assessment', exact: true })).toHaveCount(3)
  // The worker's cancelled request may no longer have a browser-side receiver.
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
