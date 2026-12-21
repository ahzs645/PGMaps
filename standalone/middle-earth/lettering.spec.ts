import { expect, test } from '@playwright/test'
import type { Map as MapLibre } from 'maplibre-gl'
import { type Atlas, type Point, lngLat, zoom } from './src/model'
import { nameOpacity, printedCurve, sizeAt } from './src/surveyText'

test('the unselected map keeps surveyed type, alternate names and landmarks', async ({ request }) => {
  const atlas: Atlas = await (await request.get('/atlas.json')).json()
  const labels = [...atlas.features.filter((f) => f.kind === 'label'), ...atlas.inscriptions]
  const find = (id: string) => labels.find((l) => l.id === id)!
  expect(atlas.inscriptions).toHaveLength(32)
  expect(find('rhov-taur-e-ndaedelos').display).toBe('(TAUR-E-NDAEDELOS)')
  expect(labels.filter((l) => l.display === l.text.toUpperCase() && l.text !== l.display)).toHaveLength(30)
  expect(find('rhov-entwives').display?.split('\n')).toEqual(['Here of old were', 'the gardens of the', 'Entwives'])
  expect(find('base-eriador-name-hills-of-evendim').omitted).toBe(true)
  const brown = find('base-rhov-the-brown-name')
  expect(brown.glyphs).toHaveLength(9)
  expect((brown.glyphs![8][0] - brown.glyphs![0][0]) * 7.6).toBeCloseTo(387.1, 1)
  expect(nameOpacity(brown, 14)).toBe(0)
  const places = atlas.features.filter((f) => f.kind === 'place')
  expect(places.filter((p) => p.alt)).toHaveLength(23)
  const row = places.find((p) => p.id === 'eriador-bagshot-row')!
  expect(nameOpacity(row, 93.8)).toBeGreaterThan(0.9)
  expect(row.offsets![26][0]).toBeGreaterThan(0)
  expect(places.filter((p) => p.crossing)).toHaveLength(23)
  expect(places.filter((p) => p.crossing?.caption)).toHaveLength(8)
  expect(atlas.landmarks.find((m) => m.id === 'last-bridge')?.presentation?.start).toBeCloseTo(10.8)
  expect(places.filter((p) => p.symbol === 'harbour' && p.unit && p.limit)).toHaveLength(6)
  const woods = atlas.features.filter((f) => f.kind === 'area' && f.type === 'forest')
  expect(woods.filter((f) => f.kind === 'area' && f.forestGrid)).toHaveLength(33)
  expect(woods.filter((f) => f.kind === 'area' && f.openWood)).toHaveLength(11)
})

test('the view chooses a legible reach of the Celduin and a second anchor for the Misty Mountains', async ({
  request,
}) => {
  const { features }: Atlas = await (await request.get('/atlas.json')).json()
  const labels = features.filter((f) => f.kind === 'label')
  const river = labels.find((f) => f.id === 'base-rhov-celduin-name')!
  const position = printedCurve(river)
  const view = (at: Point, scale: number) => ({ at, width: 1280, height: 800, scale })
  // Measured first-letter centres in three 12.5× views. These are
  // deliberately well away from the original engraved anchor.
  for (const [x, y, u, v] of [
    [1475, 420, 244.48, 28.47],
    [1500, 424, 41.99, 96.52],
    [1526, 419, 31.93, 219.73],
  ]) {
    const boxes = position(view([x, y], 12.5), [], sizeAt(river, 12.5))
    expect(boxes).toHaveLength(Array.from(river.display!).length)
    expect(boxes[0].x).toBeCloseTo(u, 1)
    expect(boxes[0].y).toBeCloseTo(v, 1)
  }
  const range = labels.find((f) => f.id === 'base-rhov-misty-mts-name')!
  const curve = printedCurve(range)
  const camera = view([1027, 355], 6)
  const size = sizeAt(range, 6)
  const [preferred] = curve(camera, [], size)
  const shifts = [1, -1, 2, -2].map((i) => curve(camera, [], size, false, i)[0])
  expect(shifts.some((b) => b && preferred.y - b.y > 145 && preferred.y - b.y < 162)).toBeTruthy()
})

test('a distant jump refreshes the paper behind the forest caption and both harbour marks', async ({ page }) => {
  await page.goto('/?inspect')
  await expect(page.locator('.reveal')).toHaveCount(0)
  const sheet = page.locator('.sheet')
  await expect(sheet).toHaveAttribute('data-terrain', 'ready')
  async function jump(at: Point, scale: number) {
    await page.locator('.geo-map').evaluate(
      (el, options) => {
        const map = (el as HTMLElement & { atlasMap: MapLibre }).atlasMap
        map.jumpTo(options)
      },
      {
        center: lngLat(at),
        zoom: zoom(scale),
      },
    )
    await expect(sheet).toHaveAttribute('data-scale', scale.toFixed(4))
    await expect(sheet).toHaveAttribute('data-terrain', 'ready')
  }
  await jump([1205, 318], 10)
  const ink = page.locator('.annotations')
  const coverage = () =>
    ink.evaluate((el) => {
      const c = (el as HTMLCanvasElement).getContext('2d')!
      const data = c.getImageData(500, 392, 280, 16).data
      let paper = 0,
        letters = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 165) continue
        if (data[i] < 95) letters++
        else if (data[i] > 180) paper++
      }
      return { paper, letters }
    })
  const first = await coverage()
  expect(first.letters).toBeGreaterThan(220)
  expect(first.paper).toBeGreaterThan(2200)
  await jump([500, 300], 6)
  const hulls = await ink.evaluate((el) => {
    const c = (el as HTMLCanvasElement).getContext('2d')!
    return [
      [643, 361],
      [676, 430],
    ].map(([x, y]) => {
      const data = c.getImageData(x - 6, y - 6, 12, 12).data
      let ink = 0,
        paper = 0
      for (let i = 0; i < data.length; i += 4)
        if (data[i + 3] > 125) {
          if (data[i] < 120) ink++
          else paper++
        }
      return { ink, paper }
    })
  })
  for (const hull of hulls) {
    expect(hull.ink).toBeGreaterThan(10)
    expect(hull.ink).toBeLessThan(65)
    expect(hull.paper).toBeGreaterThan(15)
  }
  const panel = page.locator('.player .panel, .player.panel').first()
  expect(await panel.evaluate((el) => getComputedStyle(el, '::before').backgroundImage)).toContain('/paper.jpg')
  await jump([1205, 318], 10)
  expect(await coverage()).toEqual(first)
})
