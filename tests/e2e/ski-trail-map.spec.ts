import { readFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'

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

async function stubPoster(page: Page, height: number, ground = () => true) {
  const tile = flatGround(height).toString('base64')
  await page.route('https://**', (route) => route.abort())
  // Requests made inside a worker are not routed, so the painter's script is given its ground tiles, or none.
  await page.route(/poster\.worker/, async (route) => {
    const reply = await route.fetch()
    const tiles = ground() ? `fetch('data:image/png;base64,${tile}')` : `Promise.reject(new Error('No ground'))`
    const stub = `{ const fetch = self.fetch.bind(self); self.fetch = (url, init) => String(url).startsWith('https://') ? ${tiles} : fetch(url, init) }\n`
    await route.fulfill({ response: reply, body: stub + (await reply.text()) })
  })
}

test('the poster is painted in the browser, can be tried again, and is saved', async ({ page }) => {
  let ground = false
  await stubPoster(page, 700, () => ground)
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

test('Troll has an editable three-foot sign and downloads the selected layout and resolution', async ({ page }) => {
  test.setTimeout(180_000)
  let ground = true
  await stubPoster(page, 1000, () => ground)
  await page.goto('/dev/ski-hills?hill=troll&view=2d')
  await page.getByRole('button', { name: /Export trail map/ }).click()
  await expect(page).toHaveURL(/picture=sign/)
  const map = page.getByTestId('ski-trail-map')
  const edit = map.getByRole('button', { name: 'Edit sign' })
  const save = map.getByRole('button', { name: 'Export', exact: true })
  await expect(map).toHaveAttribute('data-layout', 'sign', { timeout: 60_000 })
  await edit.click()
  const editor = page.getByRole('dialog', { name: 'Edit sign' })
  const logo = editor.getByLabel('Sign logo', { exact: true })
  await logo.setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
  await expect(editor.getByText(/not a PNG/)).toBeVisible()
  await logo.setInputFiles({
    name: 'logo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><rect width="120" height="60" fill="navy"/></svg>',
    ),
  })
  await expect(editor.getByRole('button', { name: 'Remove logo' })).toBeVisible()
  const preview = editor.getByRole('button', { name: 'Place on the sign' })
  const box = (await preview.boundingBox())!
  const place = (x: number, y: number) => preview.click({ position: { x: box.width * x, y: box.height * y } })
  await editor.getByRole('textbox', { name: 'Name' }).fill('My place & test')
  await place(0.43, 0.78)
  await editor.getByRole('button', { name: 'Callout', exact: true }).click()
  await editor.getByRole('textbox', { name: 'Name' }).fill('Sample building')
  for (const name of ['Tickets', 'Parking', 'Rentals']) await editor.getByRole('checkbox', { name }).check()
  await place(0.53, 0.76)
  await expect(editor.getByRole('button', { name: 'Add callout' })).toBeDisabled()
  await place(0.59, 0.84)
  await editor.getByRole('button', { name: 'Add callout' }).click()
  await editor.getByRole('button', { name: 'Trail', exact: true }).click()
  await editor.getByLabel('Trail type').click()
  await page.getByRole('option', { name: 'Future development' }).click()
  await editor.getByRole('textbox', { name: 'Name' }).fill('Sample line')
  await place(0.24, 0.55)
  await expect(editor.getByRole('button', { name: 'Apply changes' })).toBeDisabled()
  await place(0.38, 0.62)
  await editor.getByRole('button', { name: 'Undo point' }).click()
  await expect(editor.getByRole('button', { name: 'Finish trail' })).toBeDisabled()
  await place(0.38, 0.66)
  await editor.getByRole('button', { name: 'Finish trail' }).click()
  const draftDownload = page.waitForEvent('download')
  await editor.getByRole('button', { name: 'Download draft' }).click()
  const draft = await draftDownload
  expect(draft.suggestedFilename()).toBe('troll-trail-sign.json')
  await editor.getByRole('button', { name: 'Apply changes' }).click()
  await save.click()
  await expect(page.getByText(/36 by 36 inches/)).toBeVisible()
  const download = async (ext: string) => {
    const saving = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download', exact: true }).click()
    const saved = await saving
    expect(saved.suggestedFilename()).toBe('troll-trail-sign.' + ext)
    return readFileSync(await saved.path())
  }
  const choose = async (format: string) => {
    await page.getByLabel('Format').click()
    await page.getByRole('option', { name: format }).click()
  }
  await choose('SVG (editable)')
  const svg = (await download('svg')).toString('utf8')
  for (const text of [
    'width="2592pt" height="2592pt"',
    'Runs and lifts',
    'Approximate model extent',
    'Terrain park',
    'Top of Silver Lift',
    'My place &amp; test',
    'Sample building',
    'Tickets',
    'Rentals',
    'Key to additions',
    'Parking',
    'Proposed · Sample line',
    'Your logo',
    'Personal draft',
  ])
    expect(svg.includes(text), text).toBe(true)
  expect(svg.match(/>Parking</g)).toHaveLength(1)
  expect(svg.includes('>TROLL<')).toBe(false)
  await choose('PDF')
  const pdf = (await download('pdf')).toString('latin1')
  expect(pdf.includes('%PDF')).toBe(true)
  expect(pdf.includes('/FontFile2')).toBe(true)
  expect(/\/MediaBox\s*\[0\.?0* 0\.?0* 2592\.?0* 2592\.?0*\]/.test(pdf)).toBe(true)
  await choose('PNG image')
  for (const side of [2700, 5400]) {
    if (side === 5400) {
      await page.getByLabel('PNG resolution').click()
      await page.getByRole('option', { name: /Print ·/ }).click()
    }
    const png = await download('png')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([side, side])
    expect(png.readUInt32BE(png.indexOf('pHYs') + 4)).toBe(Math.round(side / 36 / 0.0254))
  }
  await page.keyboard.press('Escape')
  // A failed change must retain the last picture and never export it under the new sheet's name.
  ground = false
  await map.getByText('Poster', { exact: true }).click()
  await expect(map.getByTestId('ski-poster-status')).toContainText('Could not paint the poster', { timeout: 30_000 })
  await expect(map).toHaveAttribute('data-layout', 'sign')
  await expect(save).toBeDisabled()
  await map.getByText('Sign', { exact: true }).click()
  await expect(save).toBeEnabled()
  ground = true
  // The edited copy never enters the cache of clean artwork.
  await map.getByText('Whole hill', { exact: true }).click()
  await expect(map).toHaveAttribute('data-picture', 'hill', { timeout: 30_000 })
  await page.getByTestId('ski-trail-toggle').click()
  await expect(map).toHaveCount(0)
  await page.getByRole('button', { name: 'Tour, picture and full view' }).click()
  await page.getByRole('menuitem', { name: /Export trail map/ }).click()
  await expect(map).toHaveAttribute('data-layout', 'sign')
  await save.click()
  await choose('SVG (editable)')
  const clean = (await download('svg')).toString('utf8')
  expect(clean.includes('Sample line')).toBe(false)
  expect(clean.includes('Your logo')).toBe(false)
  expect(clean.includes('>TROLL<')).toBe(true)
  await page.keyboard.press('Escape')
  await edit.click()
  await editor.getByLabel('Sign draft', { exact: true }).setInputFiles({
    name: draft.suggestedFilename(),
    mimeType: 'application/json',
    buffer: readFileSync(await draft.path()),
  })
  await expect(editor.getByRole('button', { name: 'Remove logo' })).toBeVisible()
  await expect(editor.getByText('My place & test', { exact: true })).toBeVisible()
  await expect(editor.getByText('Proposed · Sample line', { exact: true })).toBeVisible()
  await editor.getByRole('button', { name: 'Edit Sample building' }).click()
  await expect(editor.getByRole('checkbox', { name: 'Tickets' })).toBeChecked()
  await editor.getByRole('checkbox', { name: 'Tickets' }).uncheck()
  await editor.getByRole('button', { name: 'Undo point' }).click()
  await place(0.64, 0.83)
  await editor.getByRole('button', { name: 'Update callout' }).click()
  await editor.getByRole('button', { name: 'Edit My place & test' }).click()
  await editor.getByRole('textbox', { name: 'Name' }).fill('Renamed place')
  await editor.getByRole('button', { name: 'Update place' }).click()
  await expect(editor.getByText('Renamed place', { exact: true })).toBeVisible()
  await expect(editor.getByText('My place & test', { exact: true })).toHaveCount(0)
  await editor.getByRole('button', { name: 'Edit Proposed · Sample line' }).click()
  await editor.getByRole('button', { name: 'Undo point' }).click()
  await expect(editor.getByRole('button', { name: 'Update trail' })).toBeDisabled()
  await editor.getByRole('button', { name: 'Discard edit' }).click()
  await expect(editor.getByText('Proposed · Sample line', { exact: true })).toBeVisible()
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click()
  await edit.click()
  await expect(editor.getByRole('button', { name: 'Add logo' })).toBeVisible()
  await expect(editor.getByText('My place & test', { exact: true })).toHaveCount(0)
})
