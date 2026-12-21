import { expect, test } from '@playwright/test'
import type { Map as MapLibre } from 'maplibre-gl'
import { lngLat, zoom, type Atlas } from './src/model'
import { riverWidth } from './src/rivers'

test('river profiles follow the surveyed opening and taper along each reach', async ({ request }) => {
  const data: Atlas = await (await request.get('/atlas.json')).json()
  const channels = data.features.filter((f) => f.kind === 'line').filter((f) => ['river', 'stream'].includes(f.type))
  expect(channels).toHaveLength(82)
  for (const line of channels) expect(line.channel?.profile.length, line.id).toBe(line.pts.length)
  const hoarwell = channels.find((f) => f.id === 'base-eriador-river-mitheithel')!
  const end = hoarwell.pts.length - 1
  const middle = Math.floor(end / 2)
  // Reference widths in CSS pixels. At 12× the tributary already has an
  // open mouth, although the narrower upstream reach still looks solid.
  expect(riverWidth(hoarwell, end, 3).inner).toBe(0)
  expect(riverWidth(hoarwell, middle, 12).inner).toBe(0)
  expect(riverWidth(hoarwell, end, 12).inner * 12).toBeCloseTo(5.005, 2)
  expect(riverWidth(hoarwell, end, 96).total * 96).toBeCloseTo(11.222, 2)
  expect(riverWidth(hoarwell, middle, 96).inner * 96).toBeCloseTo(4.92, 2)
})

test('the Hoarwell enters the Gwathló through an open junction and the current respects reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.goto('/?inspect')
  await page.locator('.player').first().waitFor()
  const focus = async (z: number) => {
    await page.locator('.geo-map').evaluate(
      (el, camera) => {
        const map = (el as HTMLElement & { atlasMap: MapLibre }).atlasMap
        map.jumpTo(camera)
      },
      { center: lngLat([884, 376]), zoom: zoom(z) },
    )
    await expect(page.locator('.sheet')).toHaveAttribute('data-scale', z.toFixed(4))
    await expect(page.locator('.sheet')).toHaveAttribute('data-terrain', 'ready')
    await expect(page.locator('.annotations')).toHaveAttribute('data-letters', 'ready')
  }
  await focus(48)
  // The channel through the middle must expose paper while the two
  // flanking strokes remain visible above the junction.
  const banks = await page.locator('.sheet').evaluate((el) => {
    const c = (el as HTMLCanvasElement).getContext('2d')!
    function count(x: number, w: number, h: number) {
      const bytes = c.getImageData(x, 389, w, h).data
      let ink = 0
      for (let i = 0; i < bytes.length; i += 4) if (bytes[i] < 125) ink++
      return ink
    }
    return [count(630, 6, 6), count(637, 5, 13), count(642, 6, 6)]
  })
  expect(banks[0]).toBeGreaterThan(2)
  expect(banks[1]).toBe(0)
  expect(banks[2]).toBeGreaterThan(2)
  const movement = () =>
    page.locator('.annotations').evaluate(async (el) => {
      const c = (el as HTMLCanvasElement).getContext('2d')!
      const sample = () => c.getImageData(555, 250, 170, 300).data
      const a = sample()
      await new Promise((resolve) => setTimeout(resolve, 350))
      const b = sample()
      let changed = 0
      for (let i = 3; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 10) changed++
      return changed
    })
  expect(await movement()).toBe(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await focus(47)
  await expect.poll(movement).toBeGreaterThan(50)
})
