import { expect, test, type Page } from '@playwright/test'
import type { Map as MapLibre } from 'maplibre-gl'
import { contourGaps, nearshore } from './src/shore'
import { nameOpacity, glossOpacity, printedCurve, sizeAt } from './src/surveyText'
import { vegetationScale } from './src/vegetation'
import { chapterTiming, travelTime } from './src/timing'
import { frame, home, lngLat, screen, segments, sheet, zoom as mapZoom, type Atlas } from './src/model'

const errors: string[] = []
test.beforeEach(({ page }) => {
  errors.length = 0
  page.on('pageerror', (error) => errors.push(error.message))
})
test.afterEach(() => expect(errors).toEqual([]))
async function open(page: Page, query = '') {
  await page.goto('/?inspect' + query)
  await expect(page.locator('.reveal')).toHaveCount(0)
  await expect(page.locator('.maplibregl-canvas')).toBeVisible()
  await settled(page)
}
async function settled(page: Page) {
  await expect(page.locator('.sheet')).toHaveAttribute('data-terrain', 'ready')
  await expect(page.locator('.annotations')).toHaveAttribute('data-letters', 'ready')
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const option = (page: Page, name: string) => page.getByRole('option', { name, exact: true })
async function routes(page: Page) {
  return page.locator('.geo-map').evaluate((element) => {
    const map = (element as HTMLElement & { atlasMap: MapLibre }).atlasMap
    if (!map.loaded()) return null
    const layers = map
      .getStyle()
      .layers.filter((l) => l.id.startsWith('route-layer-'))
      .map((l) => l.id)
    return { layers, rendered: layers.length ? map.queryRenderedFeatures({ layers }).length : 0 }
  })
}

test('all chapter and stop frames and survey coordinates', async ({ request }) => {
  const data: Atlas = await (await request.get('/atlas.json')).json()
  expect(data.overview.bands).toHaveLength(27)
  expect(data.overview.bands.every((b) => b.path.startsWith('M') && b.alpha > 0 && b.width > 0)).toBe(true)
  expect(data.peakRatios).toHaveLength(27)
  expect(data.peakRatios.every((r) => r > 0 && Number.isFinite(r))).toBe(true)
  const plates = data.overview.plates
  for (const id of ['base-rhov-mountains-of-mirkwood', 'base-rhov-rhun-wood']) {
    const plate = plates.find((p) => p.ids.includes(id))!
    expect(plate.levels.length).toBeGreaterThan(1)
    for (const { z, rect } of plate.levels) {
      expect(rect.slice(2)).toEqual(plate.bounds.slice(2).map((n) => Math.round(n * z)))
    }
  }
  expect(data.features.some((f) => f.kind === 'area' && f.webs?.length)).toBe(true)
  expect(data.features.filter((f) => f.kind === 'line' && f.type === 'road' && f.major)).toHaveLength(11)
  expect(data.features).toHaveLength(1606)
  const woods = new Set(data.features.flatMap((f) => (f.kind === 'area' && f.type === 'forest' ? [f.wood] : [])))
  expect(woods).toEqual(new Set([0, 1, 2, 3, 4]))
  expect(data.landmarks).toHaveLength(64)
  expect(data.landmarks.find((l) => l.name === 'Minas Tirith')?.zMax).toBe(30)
  expect(data.journeys.flatMap((j) => j.stops)).toHaveLength(172)
  expect(data.books.map((b) => b.chapters.length)).toEqual([19, 22, 21, 19])
  for (const line of data.features) {
    if (line.kind !== 'line' || !Array.isArray(line.travel)) continue
    const sections = segments(line, 'foot')
    expect(sections).toHaveLength(line.travel.length)
    expect(sections.flatMap((part, i) => part.pts.slice(i ? 1 : 0))).toEqual(line.pts)
    expect(sections.every((s) => s.pts.length >= 2)).toBe(true)
  }
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ]) {
    for (const journey of data.journeys) {
      for (const road of journey.roads)
        expect(data.features.some((f) => f.kind === 'line' && f.id === road.id && f.pts.length > 1)).toBe(true)
      for (const [i, stop] of journey.stops.entries()) {
        const view = frame({ journey, step: i + 1 }, width, height)
        const [x, y] = screen(view, stop.at)
        expect(x).toBeGreaterThan(0)
        expect(x).toBeLessThan(width)
        expect(y).toBeGreaterThan(0)
        expect(y).toBeLessThan(height - 75)
        const point = sheet(...lngLat(stop.at))
        expect(point[0]).toBeCloseTo(stop.at[0], 7)
        expect(point[1]).toBeCloseTo(stop.at[1], 7)
      }
    }
    for (const book of data.books)
      for (const [i] of book.chapters.entries()) {
        const view = frame({ book, step: i + 1 }, width, height)
        expect([...view.at, view.scale].every(Number.isFinite)).toBe(true)
        expect(view.scale).toBeGreaterThan(0)
      }
  }
})

test('survey clearances, canopy marks and lettering follow the captured zoom decisions', async ({ request }) => {
  const data: Atlas = await (await request.get('/atlas.json')).json()
  const labels = data.features.filter((f) => f.kind === 'label')
  const label = (id: string) => labels.find((l) => l.id === id)!
  const names = data.features.filter((f) => f.kind === 'label' || f.kind === 'place')
  const offshore = names.filter((f) => !f.hidden && !f.omitted && f.clearance)
  expect(offshore).toHaveLength(16)
  // A water classification alone does not clear the contours. As the
  // type shrinks, more lines fit over the lake without hitting the shore.
  const lake = label('base-eriador-name-nenuial')
  expect(lake.style).toBe('water')
  expect([2.5, 4, 6].map((z) => contourGaps(lake, z).length)).toEqual([0, 1, 3])
  const haven = offshore.find((f) => f.id === 'south-cobas-haven')!
  expect(haven.kind).toBe('place')
  expect(contourGaps(haven, 32)).toHaveLength(0)
  expect(contourGaps(haven, 48)).toHaveLength(1)
  const himling = label('base-eriador-name-himling')
  expect(himling.style).toBe('feature')
  expect(contourGaps(himling, 1)).toEqual([[300.43, 110, 352.695, 126.5]])
  expect(contourGaps(himling, 4)[0][0]).toBeCloseTo(315.346, 2)
  expect(contourGaps(himling, 24)).toEqual([])
  expect(contourGaps(label('base-eriador-name-eryn-vorn'), 4)).toEqual([])
  expect(contourGaps(label('base-rhov-sea-of-name'), 2.5)).toHaveLength(2)
  // Boxes sampled from the reference's typeset runs, including 0.2 caps
  // of clearance on each edge. They do not scale about a fixed centre.
  const seas = label('base-eriador-name-sundering-seas')
  expect(contourGaps(seas, 1.25)).toEqual([[195.326, 537.142, 428.067, 717.46]])
  expect(contourGaps(seas, 4)).toEqual([[278.698, 592.874, 351.068, 649.042]])
  expect(nearshore(2)).toHaveLength(0)
  expect(nearshore(9)).toEqual([
    { gap: 1, alpha: 0.84 },
    { gap: 2, alpha: 0.6 },
    { gap: 3, alpha: 0.54 },
  ])
  const realm = label('rhov-woodland-realm')
  expect(nameOpacity(realm, 2)).toBe(0)
  expect(nameOpacity(realm, 2.09)).toBeCloseTo(0.0804, 3)
  expect(nameOpacity(realm, 2.2)).toBeCloseTo(0.33088, 4)
  expect(nameOpacity(realm, 2.5)).toBeCloseTo(0.94)
  expect(nameOpacity(label('rhov-vales-of-anduin'), 4)).toBe(0)
  expect(label('base-rhov-dol-name').typeface?.upright).toBe(true)
  expect(label('base-rhov-loeg-ningloron-name').typeface?.upright).toBe(false)
  expect(glossOpacity(label('base-rhov-loeg-ningloron-name'), 2)).toBe(0)
  expect(glossOpacity(label('base-rhov-mountains-of-mirkwood-name'), 5)).toBe(1)
  const gladden = label('base-rhov-sir-ninglor-name')
  const curve = printedCurve(gladden)
  expect(curve({ ...home(1280, 800), scale: 2 }, [], sizeAt(gladden, 2))).toHaveLength(0)
  expect(curve({ ...home(1280, 800), scale: 3, at: gladden.at }, [], sizeAt(gladden, 3))).toHaveLength(27)
  const areas = data.features.filter((f) => f.kind === 'area')
  for (const [id, count] of [
    ['base-eriador-area-eryn-vorn', 16],
    ['base-rhov-gladden-fields', 12],
  ] as const) {
    const samples = areas.find((a) => a.id === id)!.samples!
    const variants = new Set<number>()
    let last = -Infinity,
      visible = 0
    for (let i = 0; i < samples.length; i += 6) {
      if (samples[i] < last || samples[i + 5] <= 0) throw Error('Unsorted or submerged mark at ' + i)
      last = samples[i]
      if (last < 1000 * vegetationScale(9.2).level) visible++
      variants.add(samples[i + 3])
    }
    expect(variants.size).toBe(count)
    expect(visible).toBeGreaterThan(20)
  }
  const mixed = areas.find((a) => a.id === 'base-rhov-mirkwood')!
  expect(mixed.samples!.length / 6).toBeGreaterThan(40000)
  expect(mixed.samples!.some((v, i) => i % 6 === 3 && v % 512 > 278)).toBe(true)
})

test('survey lettering, shoreline gaps and the dotted road stay aligned at different scales', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 2093, height: 1323 })
  await open(page)
  const ink = async (selector: string, x: number, y: number, width: number, height: number, red: number) =>
    page.locator(selector).evaluate(
      (el, [x, y, width, height, red]) => {
        const c = (el as HTMLCanvasElement).getContext('2d')!
        const pixels = c.getImageData(x, y, width, height).data
        let count = 0
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > red && pixels[i + 3] > 120) count++
        return count
      },
      [x, y, width, height, red],
    )
  // Sample the underlying terrain separately from the lettering and player.
  // The upper right of the Sundering Seas name used to contain three arcs.
  expect(await ink('.sheet', 450, 584, 80, 83, 75)).toBeLessThan(5)
  expect(await ink('.annotations', 970, 1208, 55, 40, 130)).toBeGreaterThan(130)
  async function focus(x: number, y: number, z: number) {
    await page.locator('.geo-map').evaluate(
      (el, camera) => {
        const map = (el as HTMLElement & { atlasMap: MapLibre }).atlasMap
        map.jumpTo(camera)
      },
      { center: lngLat([x, y]), zoom: mapZoom(z) },
    )
    await expect(page.locator('.sheet')).toHaveAttribute('data-scale', z.toFixed(4))
    await expect(page.locator('.sheet')).toHaveAttribute('data-centre', x.toFixed(2) + ',' + y.toFixed(2))
    await settled(page)
  }
  const fit = home(2093, 1323).scale
  await focus(1000 + 40 / fit, 625, fit)
  expect(await ink('.sheet', 410, 584, 80, 83, 75)).toBeLessThan(5)
  expect(await ink('.annotations', 930, 1208, 55, 40, 130)).toBeGreaterThan(130)
  // Himling is a land feature surrounded by water. Check that the
  // nearby contours stop at the lettering and resume at the lower edge.
  await focus(326, 117.5, 4)
  expect(await ink('.sheet', 1009, 651, 79, 24, 75)).toBeLessThan(4)
  expect(await ink('.sheet', 1009, 678, 79, 8, 75)).toBeGreaterThan(12)
  expect(await ink('.annotations', 1000, 649, 95, 25, 130)).toBeGreaterThan(60)
  // Eryn Vorn's eastern shore. The three fine bands must be separate
  // and the water between each pair must contain no tree tips.
  await focus(570, 530, 9.2)
  expect(await ink('.sheet', 925, 420, 190, 365, 130)).toBeGreaterThan(4500)
  // Sample the centres at y=660. The bands slope across the five rows,
  // so a sample too far left counts the top edge of the same contour as water.
  for (const x of [1173, 1182, 1191]) {
    expect(await ink('.sheet', x - 2, 658, 5, 5, 70)).toBeGreaterThan(2)
    expect(await ink('.sheet', x + 3, 658, 4, 5, 70)).toBe(0)
  }
  // At Rhûn only the part under the letters disappears. The arc on the
  // right is part of the reference and must survive the knockout.
  await focus(1590, 468, 2.5)
  expect(await ink('.sheet', 1028, 645, 36, 34, 75)).toBeLessThan(4)
  expect(await ink('.sheet', 1080, 644, 25, 35, 75)).toBeGreaterThan(12)
  expect(await ink('.annotations', 1018, 644, 56, 35, 130)).toBeGreaterThan(100)
  // The small peaks at Erebor have filled faces even after the overview fades.
  await focus(1189, 250.5, 2)
  expect(await ink('.annotations', 1171, 530, 9, 12, 130)).toBeGreaterThan(50)
  await focus(1189, 250.5, 5)
  // Both the range name and the smaller pair of names beneath it are live text.
  expect(await ink('.annotations', 940, 654, 214, 16, 130)).toBeGreaterThan(250)
  expect(await ink('.annotations', 974, 675, 145, 13, 130)).toBeGreaterThan(90)
  // Follow the surveyed road through the cleared canopy and count distinct dots.
  const dots = await page.locator('.sheet').evaluate((el) => {
    const c = (el as HTMLCanvasElement).getContext('2d')!
    const pixels = c.getImageData(780, 792, 120, 3).data
    let count = 0,
      previous = false
    for (let x = 0; x < 120; x++) {
      let bright = false
      for (let y = 0; y < 3; y++) if (pixels[(120 * y + x) * 4] > 160) bright = true
      if (bright && !previous) count++
      previous = bright
    }
    return count
  })
  expect(dots).toBeGreaterThan(16)
  expect(dots).toBeLessThan(26)
})

test('the fitted sheet moves only along the spare axis and releases after zooming in', async ({ page }) => {
  await open(page)
  const terrain = page.locator('.sheet')
  const centre = async (x: number, y: number) =>
    expect(terrain).toHaveAttribute('data-centre', x.toFixed(2) + ',' + y.toFixed(2))
  async function drag(dx: number, dy: number) {
    await page.mouse.move(600, 400)
    await page.mouse.down()
    await page.mouse.move(600 + dx, 400 + dy, { steps: 3 })
    // Hold at the end so the release does not add inertia.
    await page.waitForTimeout(180)
    await page.mouse.up()
  }
  // Measured on the reference at 1280 × 800. The fitted height leaves
  // just under 64 px of horizontal travel on each side.
  await drag(0, 150)
  await centre(1000, 625)
  await drag(-170, 0)
  await centre(1114, 625)
  await drag(300, -250)
  await centre(886, 625)
  await page.keyboard.press('ArrowDown')
  await centre(886, 625)
  await page.mouse.move(640, 400)
  await page.mouse.wheel(0, -130)
  await expect(terrain).toHaveAttribute('data-scale', '0.7643')
  await drag(0, -180)
  await centre(886, 816.63)
  await page.mouse.move(738, 245)
  await page.mouse.wheel(0, 5000)
  await centre(886, 625)
  await page.setViewportSize({ width: 1024, height: 900 })
  await expect(terrain).toHaveAttribute('data-scale', '0.4971')
  await drag(160, 150)
  await centre(1000, 434.73)
  await drag(300, -250)
  await centre(1000, 815.27)
  await page.mouse.move(512, 450)
  await page.mouse.wheel(0, -130)
  await expect(terrain).toHaveAttribute('data-scale', '0.6791')
  await centre(1000, 815.27)
  await page.mouse.move(610, 295)
  await page.mouse.wheel(0, 5000)
  await expect(terrain).toHaveAttribute('data-scale', '0.4971')
  await centre(1000, 815.27)
})

test('portrait home fits the height but the minimum scale allows both axes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  const terrain = page.locator('.sheet')
  await expect(terrain).toHaveAttribute('data-scale', '0.5902')
  await page.keyboard.press('ArrowDown')
  await expect(terrain).toHaveAttribute('data-centre', '860.00,625.00')
  await page.mouse.move(195, 422)
  await page.mouse.wheel(0, 5000)
  await expect(terrain).toHaveAttribute('data-scale', '0.3400')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await expect(terrain).toHaveAttribute('data-centre', '1112.35,1151.18')
  await page.keyboard.press('0')
  await expect(terrain).toHaveAttribute('data-centre', '860.00,625.00')
})

test('full zoom follows local detail and paper grain follows the sheet', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await open(page)
  const terrain = page.locator('.sheet')
  const container = page.locator('.geo-map')
  async function magnify(x: number, y: number, limit: number) {
    await container.evaluate(
      (el, camera) => {
        const map = (el as HTMLElement & { atlasMap: MapLibre }).atlasMap
        map.jumpTo(camera)
        map.getCanvas().dispatchEvent(
          new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            clientX: 640,
            clientY: 400,
            deltaY: -3000,
          }),
        )
      },
      { center: lngLat([x, y]), zoom: mapZoom(10) },
    )
    await expect(terrain).toHaveAttribute('data-scale', limit.toFixed(4))
    await settled(page)
  }
  await magnify(1062.76667, 754.0275, 50)
  await magnify(1210.2645833333333, 747.61875, 96)
  // Unmarked patch west of Cair Andros, at the same camera as the reference.
  async function sample(left: number) {
    return terrain.evaluate((el, x) => {
      const pixels = (el as HTMLCanvasElement).getContext('2d')!.getImageData(x, 125, 205, 265).data
      const values: number[] = []
      for (let i = 1; i < pixels.length; i += 28) values.push(pixels[i])
      return values
    }, left)
  }
  const initial = await sample(215)
  const mean = initial.reduce((sum, n) => sum + n, 0) / initial.length
  const deviation = Math.sqrt(initial.reduce((sum, n) => sum + (n - mean) ** 2, 0) / initial.length)
  expect(mean).toBeGreaterThan(36)
  expect(mean).toBeLessThan(43)
  expect(deviation).toBeGreaterThan(5)
  expect(deviation).toBeLessThan(9)
  for (const [offset, left] of [
    [48, 167],
    [-48, 215],
  ]) {
    await container.evaluate((el, dx) => {
      const map = (el as HTMLElement & { atlasMap: MapLibre }).atlasMap
      map.panBy([dx, 0], { duration: 0 })
    }, offset)
    await settled(page)
    const moved = await sample(left)
    const error = moved.reduce((sum, n, i) => sum + Math.abs(n - initial[i]), 0) / initial.length
    expect(error).toBeLessThan(0.5)
  }
})

test('title waits for real assets, ink reveal progresses, flight can be interrupted', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  let unblock!: () => void
  const gate = new Promise<void>((resolve) => {
    unblock = resolve
  })
  await page.route('**/overview.png', async (route) => {
    await gate
    await route.continue()
  })
  await page.goto('/?inspect', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { name: 'Map of Middle-earth' })).toBeVisible()
  await expect(page.locator('.reveal')).toHaveAttribute('data-phase', 'title')
  // Sample on the browser's own animation frames. Polling from the test
  // process can miss the entire reveal when software rendering is busy.
  const ink = page.waitForFunction(
    () => {
      const canvas = document.querySelector<HTMLCanvasElement>('.reveal[data-phase="reveal"] canvas')
      if (!canvas || canvas.width !== innerWidth) return false
      const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
      let transparent = 0
      for (let i = 3; i < pixels.length; i += 400) if (pixels[i] < 120) transparent++
      return transparent > 30 && transparent < pixels.length / 500
    },
    null,
    { polling: 'raf', timeout: 20000 },
  )
  unblock()
  await ink
  await expect(page.locator('.reveal')).toHaveCount(0)
  await button(page, 'Journeys').click()
  await option(page, 'There and Back Again').click()
  const scale = async () => Number(await page.locator('.sheet').getAttribute('data-scale'))
  await expect.poll(scale).toBeGreaterThan(0.65)
  await button(page, 'Next stop').click()
  await expect.poll(scale).toBeGreaterThan(3)
  await page.keyboard.press('Escape')
  await expect.poll(scale).toBeCloseTo(1.763, 2)
})

test('journeys draw real route geometry, step, reverse, dismiss and switch', async ({ page }) => {
  await open(page)
  const routeCanvas = page.locator('.maplibregl-canvas')
  await expect(routeCanvas).toHaveAttribute('width', '160')
  await expect(page.locator('.sheet')).toHaveAttribute('width', '1280')
  await expect(page.locator('.annotations')).toHaveAttribute('width', '1280')
  await button(page, 'Journeys').click()
  await expect(page.getByRole('option')).toHaveCount(17)
  await option(page, 'There and Back Again').click()
  await expect.poll(async () => (await routes(page))?.rendered ?? 0).toBeGreaterThan(0)
  await expect(routeCanvas).toHaveAttribute('width', '1280')
  await expect(button(page, 'Previous stop')).toBeDisabled()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.sheet')).toHaveAttribute('data-scale', '10.0000')
  await expect(page.getByText(/Thorin and Company come to Bag End/)).toBeAttached()
  await button(page, 'Next stop').click()
  await expect.poll(async () => (await routes(page))?.layers).toContain('route-layer-done-hob-j-there')
  await page.keyboard.press('ArrowLeft')
  await expect(button(page, 'There and Back Again, stop 1 of 18')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, 'There and Back Again').click()
  await option(page, 'The Fellowship').click()
  await expect.poll(async () => (await routes(page))?.rendered ?? 0).toBeGreaterThan(0)
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await routes(page))?.layers).toEqual([])
  await expect(routeCanvas).toHaveAttribute('width', '160')
})

test('four books, scrub, restore, deep link, credits and back', async ({ page }) => {
  await open(page, '&read=hobbit-1')
  await expect(page.getByText('An Unexpected Party')).toBeVisible()
  await button(page, 'Next chapter').click()
  await expect(page).toHaveURL(/read=hobbit-2/)
  await page.reload()
  await expect(page.getByText('Roast Mutton')).toBeVisible()
  const slider = page.getByRole('slider', { name: 'Chapter' })
  await slider.press('End')
  await expect(button(page, 'Next chapter')).toBeDisabled()
  await slider.press('Home')
  await expect(button(page, 'Previous chapter')).toBeDisabled()
  const box = (await slider.boundingBox())!
  await page.mouse.move(box.x + 2, box.y + 6)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.5, box.y + 6, { steps: 3 })
  await page.mouse.up()
  await expect(slider).toHaveAttribute('aria-valuenow', '10')
  await button(page, 'Stop following along').click()
  await expect(page).not.toHaveURL(/read=/)
  await button(page, 'Follow along').click()
  await option(page, 'The Hobbit').click()
  await expect(slider).toHaveAttribute('aria-valuenow', '10')
  for (const [title, index] of [
    ['The Fellowship of the Ring', 22],
    ['The Two Towers', 21],
    ['The Return of the King', 19],
  ] as const) {
    await page.locator('.chapter').click()
    await option(page, title).click()
    await expect(slider).toHaveAttribute('aria-valuemax', String(index))
  }
  await page.getByRole('link', { name: 'Colophon' }).click()
  await expect(page.locator('.gallery img')).toHaveCount(16)
  await page.getByRole('link', { name: 'Return to the map' }).click()
  await expect(page).toHaveURL(/read=king-1$/)
})

test('pan, wheel, keyboard, reset and unit switch', async ({ page }) => {
  await open(page)
  const sheet = page.locator('.sheet')
  const scale = async () => Number(await sheet.getAttribute('data-scale'))
  await expect.poll(scale).toBeCloseTo(0.5594, 3)
  await page.mouse.move(520, 380)
  await page.mouse.wheel(0, -490)
  await expect.poll(scale).toBeGreaterThan(0.8)
  await page.mouse.down()
  await page.mouse.move(700, 400, { steps: 8 })
  await page.mouse.up()
  await expect(sheet).not.toHaveAttribute('data-centre', '1000.00,625.00')
  await page.keyboard.press('0')
  await expect.poll(scale).toBeCloseTo(0.5594, 3)
  await page.keyboard.press('=')
  await expect.poll(scale).toBeCloseTo(0.951, 2)
  await button(page, 'Swap the scale between miles and leagues').click()
  await expect(page.getByText('Leagues')).toBeVisible()
})

test('narrow touch layout keeps controls visible and scrolls the menu', async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  await page.goto('http://127.0.0.1:4319/?inspect')
  await expect(button(page, 'Journeys')).toBeVisible()
  expect(await page.locator('.choose span').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await button(page, 'Journeys').tap()
  await option(page, 'Faramir').tap()
  await button(page, 'Next stop').tap()
  await expect(button(page, 'Faramir, stop 1 of 14')).toBeVisible()
  await button(page, 'Close the journey').tap()
  await button(page, 'Follow along').tap()
  await option(page, 'The Two Towers').tap()
  await page.getByRole('slider').tap()
  await expect(page.locator('.dock')).toBeInViewport({ ratio: 1 })
  await page.close()
})

test('tap an engraved place for its gloss, then dismiss', async ({ page }) => {
  await open(page)
  await page.mouse.click(641, 215)
  await expect(page.getByRole('status')).toContainText('Imladris')
  await page.mouse.click(641, 215)
  await expect(page.locator('.gloss')).toHaveCount(0)
})

test('every journey stop and chapter renders in sequence', async ({ page, request }) => {
  test.setTimeout(360000)
  const data: Atlas = await (await request.get('/atlas.json')).json()
  await open(page)
  const check = async (scale: number) => {
    await expect
      .poll(async () => Number(await page.locator('.sheet').getAttribute('data-scale')), { intervals: [10, 50, 100] })
      .toBeCloseTo(scale, 3)
    await settled(page)
  }
  for (const journey of data.journeys) {
    await button(page, 'Journeys').click()
    await option(page, journey.title).click()
    await check(frame({ journey, step: 0 }, 1280, 800).scale)
    await expect.poll(async () => (await routes(page))?.rendered ?? 0).toBeGreaterThan(0)
    for (const [i, stop] of journey.stops.entries()) {
      await page.keyboard.press('ArrowRight')
      await expect(page.locator('.sr')).toContainText(stop.title)
      await check(frame({ journey, step: i + 1 }, 1280, 800).scale)
    }
    await expect(button(page, 'Next stop')).toBeDisabled()
    await button(page, 'Close the journey').click()
  }
  for (const book of data.books) {
    await button(page, 'Follow along').click()
    await option(page, book.title).click()
    for (const [i, chapter] of book.chapters.entries()) {
      if (i) await page.keyboard.press('ArrowRight')
      await expect(page.locator('.chapter span')).toHaveText(chapter.title)
      await check(frame({ book, step: i + 1 }, 1280, 800).scale)
    }
    await expect(button(page, 'Next chapter')).toBeDisabled()
    await page.keyboard.press('Escape')
  }
})

test('a chapter pauses at its close-up and returns to the route', async ({ page, request }) => {
  const data: Atlas = await (await request.get('/atlas.json')).json()
  const book = data.books[0]
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await open(page, '&read=hobbit-3')
  const scale = async () => Number(await page.locator('.sheet').getAttribute('data-scale'))
  await expect.poll(scale).toBeCloseTo(frame({ book, step: 3 }, 1280, 800).scale, 2)
  await button(page, 'Next chapter').click()
  await expect.poll(scale, { timeout: 21000 }).toBeCloseTo(40, 2)
  await expect.poll(scale).toBeCloseTo(frame({ book, step: 4 }, 1280, 800).scale, 2)
  await expect(page.locator('.chapter span')).toHaveText('Over Hill and Under Hill')
})

test('a missing overview can be retried before the map is revealed', async ({ page }) => {
  await page.route('**/overview.png', (route) => route.fulfill({ status: 503, body: 'Unavailable' }), { times: 1 })
  await page.goto('/?inspect')
  await expect(page.locator('.error')).toBeVisible()
  await expect(page.locator('.player')).toHaveCount(0)
  await button(page, 'Retry').click()
  await expect(page.locator('.sheet')).toHaveAttribute('data-scale', '0.5594')
  await expect(page.locator('.annotations')).toBeVisible()
  await expect(button(page, 'Journeys')).toBeVisible()
})

for (const phone of [false, true]) {
  test.describe(phone ? 'high density touch screen' : 'desktop pointer', () => {
    test.use(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 } : {})
    test('the gloss follows the painted name at town scale', async ({ page }) => {
      await open(page)
      await button(page, 'Journeys').click()
      await option(page, 'The Fellowship').click()
      await button(page, 'Next stop').click()
      await expect(page.locator('.sheet')).toHaveAttribute('data-scale', '10.0000')
      for (const name of ['.sheet', '.annotations']) {
        await expect(page.locator(name)).toHaveAttribute('width', phone ? '780' : '1280')
        await expect(page.locator(name)).toHaveAttribute('height', phone ? '1688' : '800')
      }
      await settled(page)
      // These locations are the rendered text centres. The survey's original
      // engraving at x=926 (481 on mobile) should no longer consume taps.
      if (phone) await page.touchscreen.tap(258, 375)
      else await page.mouse.click(703, 384)
      await expect(page.locator('.gloss')).toContainText('Imladris')
      if (!phone) {
        await page.mouse.click(926, 390)
        await expect(page.locator('.gloss')).toHaveCount(0)
        await page.mouse.click(926, 390)
        await expect(page.locator('.gloss')).toHaveCount(0)
      }
    })
  })
}

test('resetting during the stone giants holds the user camera through the return flight', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await open(page, '&read=hobbit-3')
  await page.waitForFunction(() => Number(document.querySelector<HTMLElement>('.sheet')?.dataset.scale) > 2)
  await button(page, 'Next chapter').click()
  const sheet = page.locator('.sheet')
  await expect(sheet).toHaveAttribute('data-scale', '40.0000', { timeout: 21000 })
  await page.keyboard.press('0')
  await expect(sheet).toHaveAttribute('data-scale', '0.5594')
  // Let the 4.5 s hold and up to 3.4 s return finish before checking ownership.
  await page.waitForTimeout(8200)
  await expect(sheet).toHaveAttribute('data-scale', '0.5594')
  await expect(page.locator('.chapter span')).toHaveText('Over Hill and Under Hill')
})

test('the painted sheet tracks MapLibre route vertices across zoom and resize', async ({ page, request }) => {
  const data: Atlas = await (await request.get('/atlas.json')).json()
  const stops = data.journeys.flatMap((j) => j.stops.map((s) => s.at))
  await open(page)
  const check = async (width: number, height: number) => {
    for (const name of ['.sheet', '.annotations']) {
      await expect(page.locator(name)).toHaveAttribute('width', String(width))
      await expect(page.locator(name)).toHaveAttribute('height', String(height))
    }
    const { pixels, centre, scale } = await page.locator('.geo-map').evaluate((el, vertices) => {
      const map = (el as HTMLElement & { atlasMap: MapLibre }).atlasMap
      const sheet = el.querySelector<HTMLCanvasElement>('.sheet')!
      return {
        pixels: vertices.map((pt) => {
          const { x, y } = map.project(pt)
          return { x, y }
        }),
        centre: sheet.dataset.centre!.split(',').map(Number),
        scale: Number(sheet.dataset.scale),
      }
    }, stops.map(lngLat))
    const view = { at: [centre[0], centre[1]] as [number, number], scale, width, height }
    const errors = pixels.flatMap(({ x, y }, i) => {
      if (x < 0 || x > width || y < 0 || y > height) return []
      const [sx, sy] = screen(view, stops[i])
      return Math.hypot(sx - x, sy - y)
    })
    expect(errors.length).toBeGreaterThan(0)
    // The sheet's diagnostic centre is rounded to 0.01 units.
    expect(Math.max(...errors)).toBeLessThan(0.1)
  }
  await check(1280, 800)
  await button(page, 'Journeys').click()
  await option(page, 'The Fellowship').click()
  await button(page, 'Next stop').click()
  await expect(page.locator('.sheet')).toHaveAttribute('data-scale', '10.0000')
  await check(1280, 800)
  await page.setViewportSize({ width: 850, height: 610 })
  await check(850, 610)
})

test('flights and overlapping movement follow the survey clock', async ({ request }) => {
  const data: Atlas = await (await request.get('/atlas.json')).json()
  const book = data.books[0]
  const from = frame({ book, step: 3 }, 1280, 800)
  const to = frame({ book, step: 4 }, 1280, 800)
  const detail = book.chapters[3]
  expect(detail.roadLength).toBeCloseTo(68.9408, 4)
  const sequence = chapterTiming(from, to, detail, true, false)
  expect(sequence.start).toBeCloseTo(sequence.arrive * 0.55)
  expect(sequence.progressAt(sequence.start)).toBe(0)
  expect(sequence.progressAt(sequence.pause)).toBe(0.3)
  expect(sequence.progressAt(sequence.pause + 4500)).toBe(0.3)
  expect(sequence.progressAt(sequence.resume)).toBe(0.3)
  expect(sequence.progressAt(sequence.resume + sequence.duration * 0.1)).toBeCloseTo(0.4)
  expect(sequence.steps.some((s) => s.durationMs === 4500 && !s.camera)).toBe(true)
  const jumped = chapterTiming(home(1280, 800), to, detail, false, false)
  expect(jumped.start).toBeCloseTo(jumped.arrive + 252)
  expect(jumped.steps.filter((s) => s.camera)).toHaveLength(1)
  const still = chapterTiming(from, to, detail, true, true)
  expect(still.progressAt(0)).toBe(1)
  expect(still.steps.filter((s) => s.camera)).toHaveLength(1)
  expect(travelTime(from, from, 'stop')).toBe(560)
  expect(travelTime({ ...from, scale: 40 }, { ...to, scale: 40, at: [0, 0] }, 'stop')).toBe(2600)
  for (const volume of data.books) {
    for (const [index, ch] of volume.chapters.entries()) {
      const view = frame({ book: volume, step: index + 1 }, 1280, 800)
      const timing = chapterTiming(from, view, ch, true, false)
      expect(timing.steps.every((s) => s.durationMs > 0 && Number.isFinite(s.durationMs))).toBe(true)
      expect(timing.progressAt(timing.steps.reduce((t, s) => t + s.durationMs, 0))).toBe(1)
    }
  }
})

test('rapid camera changes settle on the same dark artwork and lettering after resize', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await open(page)
  const sample = async () => {
    await settled(page)
    return page.evaluate(() =>
      ['.sheet', '.annotations'].map((selector) => {
        const canvas = document.querySelector<HTMLCanvasElement>(selector)!
        const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
        let bright = 0,
          dark = 0,
          transparent = 0
        for (let i = 0; i < data.length; i += 16) {
          if (!data[i + 3]) transparent++
          else if (data[i] > 135) bright++
          else if (data[i] < 85) dark++
        }
        return { bright, dark, transparent }
      }),
    )
  }
  const original = await sample()
  expect(original[0].bright).toBeGreaterThan(1000)
  expect(original[0].dark).toBeGreaterThan(150000)
  expect(original[0].transparent).toBe(0)
  expect(original[1].bright).toBeGreaterThan(500)
  // Sample the dark terrain without lettering. Both regions should contain
  // fine pen work. The old solid engraving left large patches of white ink.
  const [rhun, west] = await page.locator('.sheet').evaluate((el) => {
    const ctx = (el as HTMLCanvasElement).getContext('2d')!
    return [
      [845, 185, 295, 231],
      [116, 20, 295, 573],
    ].map(([x, y, w, h]) => {
      const pixels = ctx.getImageData(x, y, w, h).data
      let ink = 0,
        solid = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 120) ink++
        if (pixels[i] > 200) solid++
      }
      return { ink, solid }
    })
  })
  expect(rhun.ink).toBeGreaterThan(1500)
  expect(west.ink).toBeGreaterThan(5500)
  for (const patch of [rhun, west]) expect(patch.solid).toBeLessThan(patch.ink / 4)
  await page.locator('.geo-map').evaluate((element) => {
    const map = (element as HTMLElement & { atlasMap: MapLibre }).atlasMap
    const z = map.getZoom()
    for (let i = 1; i <= 16; i++) {
      map.jumpTo({ zoom: z + 1 + (i % 5), center: [i - 8, 30 - i] })
    }
  })
  await page.setViewportSize({ width: 980, height: 720 })
  await expect(page.locator('.sheet')).toHaveAttribute('width', '980')
  const zoomed = await sample()
  expect(zoomed).not.toEqual(original)
  expect(zoomed[0].transparent).toBe(0)
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.locator('.sheet')).toHaveAttribute('width', '1280')
  await page.keyboard.press('0')
  await expect(page.locator('.sheet')).toHaveAttribute('data-scale', '0.5594')
  expect(await sample()).toEqual(original)
})

test('successive mouse wheel notches accumulate at the pointer and reverse', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await open(page)
  const burst = async (deltaY: number) =>
    page.locator('.maplibregl-canvas').evaluate((element, dy) => {
      const map = (element.closest('.geo-map') as HTMLElement & { atlasMap: MapLibre }).atlasMap
      const anchor = map.unproject([610, 336])
      const zoom = map.getZoom()
      for (let i = 0; i < 5; i++)
        element.dispatchEvent(
          new WheelEvent('wheel', { deltaY: dy, clientX: 610, clientY: 336, cancelable: true, bubbles: true }),
        )
      return new Promise<{ offset: number; factor: number }>((resolve) => {
        const finish = () =>
          resolve({
            offset: map.project(anchor).dist(map.project(map.unproject([610, 336]))),
            factor: 2 ** (map.getZoom() - zoom),
          })
        if (map.isMoving()) map.once('moveend', finish)
        else finish()
      })
    }, deltaY)
  for (const delta of [-80, 80]) {
    const { offset, factor } = await burst(delta)
    expect(offset).toBeLessThan(0.1)
    expect(factor).toBeCloseTo(Math.exp(-delta * 5 * 0.0024), 4)
    await settled(page)
  }
  await expect(page.locator('.sheet')).toHaveAttribute('data-scale', '0.5594')
})

// Choose the preference before opening the map. Changing it in the
// middle of a pan can trigger a new selection flight.
async function rivendell(page: Page, reducedMotion: 'reduce' | 'no-preference') {
  await page.emulateMedia({ reducedMotion })
  await open(page)
  await button(page, 'Journeys').click()
  await option(page, 'The Fellowship').click()
  await button(page, 'Next stop').click()
  await expect(page.locator('.sheet')).toHaveAttribute('data-scale', '10.0000')
  await settled(page)
}

test('town lettering stays at a constant offset throughout zoom and pan', async ({ page }) => {
  await rivendell(page, 'no-preference')
  // Measure the centre of the dark pixels in Rivendell's first line against
  // the projected town. A stretched annotations bitmap drifts by ~7px here.
  const samples = await page.locator('.geo-map').evaluate(
    async (element, point) => {
      const map = (element as HTMLElement & { atlasMap: MapLibre }).atlasMap
      const canvas = element.querySelector<HTMLCanvasElement>('.annotations')!
      const c = canvas.getContext('2d')!
      const sample = () => {
        const { x, y } = map.project(point)
        const left = Math.round(x) + 13
        const pixels = c.getImageData(left, Math.round(y) - 3, 98, 19).data
        let sum = 0,
          count = 0
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] > 100 && pixels[i] < 150) {
            sum += left + ((i / 4) % 98)
            count++
          }
        }
        return { offset: sum / count - x, count, x, zoom: map.getZoom() }
      }
      const result = [sample()]
      const zoom = map.getZoom()
      for (let step = 1; step <= 8; step++) {
        await new Promise(requestAnimationFrame)
        map.zoomTo(zoom + step * 0.02, { around: point, duration: 0 })
        result.push(sample())
      }
      map.panBy([31, 0], { duration: 0 })
      result.push(sample())
      return result
    },
    lngLat([975, 293]),
  )
  expect(samples.at(-1)!.zoom - samples[0].zoom).toBeCloseTo(0.16, 4)
  expect(samples[0].x - samples.at(-1)!.x).toBeCloseTo(31, 1)
  expect(Math.min(...samples.map((s) => s.count))).toBeGreaterThan(180)
  const offsets = samples.map((s) => s.offset)
  expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThan(1)
  await settled(page)
  await page.mouse.click(672, 384)
  await expect(page.locator('.gloss')).toContainText('Imladris')
})

test('a name slides to a clear anchor at the viewport edge and respects reduced motion', async ({ page }) => {
  await rivendell(page, 'reduce')
  const sweep = () =>
    page.locator('.geo-map').evaluate((element) => {
      const map = (element as HTMLElement & { atlasMap: MapLibre }).atlasMap
      const canvas = element.querySelector<HTMLCanvasElement>('.annotations')!
      const ctx = canvas.getContext('2d')!
      // Move the town from x=1187 to x=1199. The right-hand caption no
      // longer fits. Sample the real ink at controlled simulation times.
      const sample = () => {
        const pixels = ctx.getImageData(1100, 319, 180, 115).data
        let count = 0,
          sum = 0
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i] < 100 && pixels[i + 3] > 100) {
            sum += 1100 + ((i / 4) % 180)
            count++
          }
        }
        return { x: sum / count, state: canvas.dataset.letters }
      }
      let now = performance.now()
      performance.now = () => now
      try {
        map.panBy([-535, 0], { duration: 0 })
        map.panBy([-12, 0], { duration: 0 })
        const samples = [sample()]
        for (let i = 0; i < 10; i++) {
          now += 40
          map.fire('move')
          samples.push(sample())
        }
        return samples
      } finally {
        Reflect.deleteProperty(performance, 'now')
      }
    })
  const reduced = await sweep()
  expect(reduced.every((s) => s.state === 'ready' && Math.abs(s.x - reduced[0].x) < 1)).toBe(true)
  await rivendell(page, 'no-preference')
  const moving = await sweep()
  expect(moving[0].state).toBe('moving')
  const end = moving.at(-1)!
  expect(moving[0].x - moving[2].x).toBeGreaterThan(10)
  expect(moving[2].x - end.x).toBeGreaterThan(6)
  expect(end.state).toBe('ready')
  expect(Math.abs(end.x - reduced[0].x)).toBeLessThan(1)
  await page.mouse.click(1199, 400)
  await expect(page.locator('.gloss')).toContainText('Imladris')
})
