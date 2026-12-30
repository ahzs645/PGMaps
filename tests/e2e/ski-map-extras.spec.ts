import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import type { SkiHill } from '../../src/pages/dev-ski-hills/skiHill'

test.use({ serviceWorkers: 'block', viewport: { width: 1000, height: 750 } })
test.setTimeout(90_000)

const MENU = 'Tour, picture and full view'
const pick = async (page: Page, item: string) => {
  await page.getByRole('button', { name: MENU }).click()
  await page.getByRole('menuitem', { name: item }).click()
}
const trailMap = async (page: Page, hill: string) => {
  // Everything the trail map draws is in the build.
  await page.route('https://**', (route) => route.abort())
  await page.goto(`/dev/ski-hills?hill=${hill}&show=trail`)
  await expect(page.getByTestId('ski-trail-map')).toHaveAttribute('data-picture', 'hill', { timeout: 30_000 })
}

test('a guided tour steps through the hill, and choosing something ends it', async ({ page }) => {
  await trailMap(page, 'revelstoke')
  await pick(page, 'Guided tour')
  const tour = page.getByTestId('ski-tour')
  await expect(tour).toContainText('Revelstoke Mountain Resort')
  await tour.getByRole('button', { name: /next/i }).click()
  await expect(tour).toContainText('The biggest climb')
  // A tour's stops are not the reader's own choice.
  await expect(page).not.toHaveURL(/item=/)
  await page.getByLabel('Find a run or lift').fill('Hysteria')
  await page.getByRole('button', { name: /Hysteria/ }).click()
  await expect(tour).toHaveCount(0)
  await expect(page).toHaveURL(/item=hysteria/)
})

test('the map can be saved as a picture, and shown without its buttons', async ({ page }) => {
  await trailMap(page, 'hart')
  const saving = page.waitForEvent('download')
  await pick(page, 'Save a picture')
  const saved = await saving
  expect(saved.suggestedFilename()).toBe('hart-trail-map.png')
  expect(
    readFileSync(await saved.path())
      .subarray(1, 4)
      .toString('latin1'),
  ).toBe('PNG')

  // Marked, to see that the map is not made again.
  const canvas = page.locator('[data-testid=ski-trail-map] canvas.maplibregl-canvas')
  await canvas.evaluate((element) => element.setAttribute('data-same', 'yes'))
  await pick(page, 'Hide the buttons')
  await expect(page.getByRole('button', { name: MENU })).toHaveCount(0)
  await expect(page.getByLabel('Find a run or lift')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: MENU })).toBeVisible()
  await expect(canvas).toHaveAttribute('data-same', 'yes')
})

test('sunset and falling snow are chosen in the Layers panel', async ({ page }) => {
  await trailMap(page, 'hart')
  const map = page.getByTestId('ski-trail-map')
  await map.getByRole('button', { name: /layers/i }).click()
  const light = page.getByRole('radiogroup', { name: 'Light' }).or(page.getByRole('group', { name: 'Light' }))
  await light.getByText('Sunset', { exact: true }).click()
  await expect(map).toHaveAttribute('data-light', 'sunset', { timeout: 30_000 })
  await expect(page.getByTestId('ski-snowfall')).toHaveCount(0)
  await page.getByLabel(/Falling snow/).check()
  await expect(page.getByTestId('ski-snowfall')).toHaveCount(1)
  await expect(page.getByLabel(/Peaks and places/)).toBeChecked()
})

test('the made-up skiers are off until asked for, and on the map in 3D only', async ({ page }) => {
  await page.route('https://**', (route) =>
    new URL(route.request().url()).hostname === 'basemaps.cartocdn.com'
      ? route.fulfill({
          json: { version: 8, sources: {}, layers: [], glyphs: 'https://x.invalid/{fontstack}/{range}.pbf' },
        })
      : route.abort(),
  )
  const switches = async (count: number) => {
    const control = page.locator('[data-map-layers-control]')
    const button = control.getByRole('button', { name: 'Layers', exact: true })
    await button.click()
    await expect(control.getByLabel('Moving lifts')).toBeVisible()
    // The open panel must leave its button reachable, even with the pointer still on it.
    await button.click({ trial: true })
    await expect(control.getByLabel(/^Skiers/)).toHaveCount(count)
    if (count) {
      await expect(control.getByLabel(/^Skiers/)).not.toBeChecked()
      await control.getByLabel(/^Skiers/).check()
    }
    await page.keyboard.press('Escape')
    await expect(control).toHaveAttribute('data-state', 'closed')
  }
  await page.goto('/dev/ski-hills?hill=hart')
  await switches(1)
  await page.getByTestId('ski-view-toggle').click()
  await expect(page).toHaveURL(/view=2d/)
  await switches(0)
  await trailMap(page, 'hart')
  await switches(0)
})

test('a GPX track is read, replayed on the map and removed', async ({ page }) => {
  const hill = JSON.parse(readFileSync('src/pages/dev-ski-hills/data/hart.json', 'utf8')) as SkiHill
  const lift = hill.lifts.find(({ kind, runs }) => kind !== 'carpet' && runs.length)!
  const [[west, south, low], [east, north, high]] = [lift.line[0], lift.line[lift.line.length - 1]]
  const fixes = Array.from({ length: 31 }, (_, i) => {
    const at = (a: number, b: number) => a + ((b - a) * i) / 30
    const time = new Date(Date.UTC(2026, 11, 28, 18, 0, i * 5)).toISOString()
    return `<trkpt lat="${at(south, north)}" lon="${at(west, east)}"><ele>${at(low, high)}</ele><time>${time}</time></trkpt>`
  })
  const track = (points: string[]) => ({
    name: 'day.gpx',
    mimeType: 'application/gpx+xml',
    buffer: Buffer.from(
      `<gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${points.join('')}</trkseg></trk></gpx>`,
    ),
  })
  await trailMap(page, 'hart')
  const file = page.getByLabel('Open a GPX track of your day')
  await file.setInputFiles(track([]))
  await expect(page.getByRole('alert')).toBeVisible()
  await file.setInputFiles(track(fixes))
  const day = page.getByTestId('ski-day')
  await expect(day).toContainText(lift.name ?? 'lift')
  await day.getByRole('button', { name: 'Replay on the map' }).click()
  const replay = page.getByTestId('ski-day-replay')
  await expect(replay).toBeVisible()
  await replay.getByRole('slider').press('End')
  await replay.getByRole('button', { name: 'Close the replay' }).click()
  await expect(replay).toHaveCount(0)
  await day.getByRole('button', { name: 'Remove' }).click()
  await expect(day).toHaveCount(0)
})

test('the ride keeps its floodlight, skier and cabin choices', async ({ page }) => {
  await page.route('https://**', (route) => route.abort())
  await page.addInitScript(() => localStorage.setItem('pgmaps-ski-ride-renderer', 'own'))
  await page.goto('/dev/ski-hills?hill=revelstoke&show=trail')
  const settings = page.getByRole('group', { name: 'Lights, skiers and cabins' })
  for (const [label, option] of [
    ['Floodlights after dark', 'Every groomed run'],
    ['Other skiers', 'A busy day'],
    ['Gondola cabins', 'Panorama'],
  ]) {
    await settings.getByLabel(label).click()
    await page.getByRole('option', { name: option }).click()
  }
  await page.reload()
  await expect(settings).toContainText('Every groomed run')
  await expect(settings).toContainText('A busy day')
  await expect(settings).toContainText('Panorama')
})
