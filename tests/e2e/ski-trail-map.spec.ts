import { readFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'block', viewport: { width: 1000, height: 700 } })
test.setTimeout(90_000)

// Everything the trail map draws is in the build, so it needs no outside host.
test('the trail map opens beside the map, and a hidden run opens the closer picture', async ({ page, baseURL }) => {
  await page.route('https://**', (route) => {
    const url = new URL(route.request().url())
    if (baseURL && url.origin === new URL(baseURL).origin) return route.continue()
    if (url.hostname === 'basemaps.cartocdn.com')
      return route.fulfill({
        json: { version: 8, sources: {}, layers: [], glyphs: 'https://x.invalid/{fontstack}/{range}.pbf' },
      })
    return route.abort()
  })
  await page.goto('/dev/ski-hills?hill=revelstoke&view=2d')
  const map = page.getByTestId('ski-trail-map')
  await page.getByTestId('ski-trail-toggle').click()
  await expect(page).toHaveURL(/show=trail/)
  await expect(map).toHaveAttribute('data-picture', 'hill', { timeout: 30_000 })

  await page.getByLabel('Find a run or lift').fill('Hysteria')
  await page.getByRole('button', { name: /Hysteria/ }).click()
  await expect(page).toHaveURL(/item=hysteria/)
  await expect(map).toHaveAttribute('data-picture', 'closer', { timeout: 30_000 })

  // Back to the whole hill by hand, which keeps the run chosen.
  await map.getByText('Whole hill', { exact: true }).click()
  await expect(map).toHaveAttribute('data-picture', 'hill', { timeout: 30_000 })
  await expect(page).toHaveURL(/item=hysteria/)

  await page.getByTestId('ski-trail-toggle').click()
  await expect(map).toHaveCount(0)
  await expect(page).not.toHaveURL(/show=/)
})

test('the trail map goes dark with the theme or by choice, and its lifts can be stopped', async ({ page }) => {
  await page.route('https://**', (route) => route.abort())
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/dev/ski-hills?hill=revelstoke&show=trail')
  const map = page.getByTestId('ski-trail-map')
  await expect(map).toHaveAttribute('data-light', 'day', { timeout: 30_000 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(map).toHaveAttribute('data-light', 'night', { timeout: 30_000 })

  await map.getByRole('button', { name: /layers/i }).click()
  const light = page.getByRole('radiogroup', { name: 'Light' }).or(page.getByRole('group', { name: 'Light' }))
  await light.getByText('Day', { exact: true }).click()
  await expect(map).toHaveAttribute('data-light', 'day', { timeout: 30_000 })
  const lifts = page.getByLabel(/Moving lifts/)
  await expect(lifts).toBeChecked()
  await lifts.uncheck()
  await page.reload()
  await expect(map).toHaveAttribute('data-light', 'day', { timeout: 30_000 })
  await map.getByRole('button', { name: /layers/i }).click()
  await expect(lifts).not.toBeChecked()
})

/** A height tile of flat ground: a PNG in one colour, as Mapterhorn writes heights (red * 256 + green + blue / 256 - 32768). */
function flatGround(metres: number): Buffer {
  const chunk = (type: string, body: Buffer) => {
    const named = Buffer.concat([Buffer.from(type), body])
    const out = Buffer.alloc(body.length + 12)
    out.writeUInt32BE(body.length, 0)
    named.copy(out, 4)
    out.writeUInt32BE(crc32(named), body.length + 8)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(512, 0)
  head.writeUInt32BE(512, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const value = metres + 32768
  const row = Buffer.alloc(1 + 512 * 3)
  for (let i = 0; i < 512; i++) row.set([value >> 8, value & 255, 0], 1 + i * 3)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: 512 }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test('the poster is painted in the browser, can be tried again, and is saved', async ({ page }) => {
  let ground = false
  const tile = flatGround(700).toString('base64')
  await page.route('https://**', (route) => route.abort())
  // Requests made inside a worker are not routed, so the painter's script is given its ground tiles, or none.
  await page.route(/poster\.worker/, async (route) => {
    const reply = await route.fetch()
    const tiles = ground ? `fetch('data:image/png;base64,${tile}')` : `Promise.reject(new Error('No ground'))`
    const stub = `{ const fetch = self.fetch.bind(self); self.fetch = (url, init) => String(url).startsWith('https://') ? ${tiles} : fetch(url, init) }\n`
    await route.fulfill({ response: reply, body: stub + (await reply.text()) })
  })
  await page.goto('/dev/ski-hills?hill=hart&show=trail&picture=poster')
  const map = page.getByTestId('ski-trail-map')
  const status = page.getByTestId('ski-poster-status')
  await expect(status).toContainText('Could not paint the poster', { timeout: 30_000 })

  ground = true
  await status.getByRole('button', { name: 'Try again' }).click()
  await expect(map).toHaveAttribute('data-picture', 'poster', { timeout: 45_000 })
  await expect(status).toHaveCount(0)
  // The shared sheet export: every format it has, from one form.
  await map.getByRole('button', { name: 'Export' }).click()
  for (const [label, file, begins] of [
    ['PDF', 'hart-trail-map.pdf', '%PDF'],
    ['SVG (editable)', 'hart-trail-map.svg', '<'],
    ['PNG image', 'hart-trail-map.png', '\x89PNG'],
  ]) {
    await page.getByLabel('Format').click()
    await page.getByRole('option', { name: label }).click()
    const saving = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download', exact: true }).click()
    const saved = await saving
    expect(saved.suggestedFilename()).toBe(file)
    const bytes = readFileSync(await saved.path())
    expect(bytes.subarray(0, begins.length).toString('latin1')).toBe(begins)
    if (label.startsWith('SVG')) expect(bytes.toString('utf8')).toContain('Terrain Park'.toUpperCase())
  }
  await page.keyboard.press('Escape')

  await map.getByText('Whole hill', { exact: true }).click()
  await expect(page).not.toHaveURL(/picture=/)
  await expect(map).toHaveAttribute('data-picture', 'hill', { timeout: 30_000 })
})
