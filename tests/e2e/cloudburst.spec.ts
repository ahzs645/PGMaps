import { test, expect } from '@playwright/test'
import { encode } from 'fast-png'

const data = new Uint8Array(256 * 256 * 3)
for (let y = 0; y < 256; y++)
  for (let x = 0; x < 256; x++) {
    const i = 3 * (y * 256 + x)
    data[i] = 130
    data[i + 1] = 100
    data[i + 2] = 255 - x
  }
const tile = Buffer.from(encode({ width: 256, height: 256, channels: 3, data }))

test('rain on the relief, change options, travel and recover from a failed read', async ({ page }) => {
  test.setTimeout(240000)
  await page.setViewportSize({ width: 850, height: 640 })
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  let fail = false
  await page.route('https://s3.amazonaws.com/**', (route) =>
    fail ? route.abort() : route.fulfill({ body: tile, contentType: 'image/png' }),
  )
  await page.route('https://tiles.openfreemap.org/**', (route) =>
    route.request().url().endsWith('planet')
      ? route.fulfill({ json: { tiles: ['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf'] } })
      : route.fulfill({ body: Buffer.alloc(0) }),
  )
  await page.goto('/dev/cloudburst')
  const terrain = page.locator('[data-cloud-terrain]')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const drain = button('Drain rainwater')
  await expect(page).toHaveURL(/#12.40\/53.915039\/-122.790500$/, { timeout: 60000 })
  const settings = button('Settings')
  await settings.click()
  for (const name of ['Place labels', 'Peak labels', 'Water labels', 'Streets', 'Land use', 'Animate water']) {
    const option = button(name)
    const original = await option.getAttribute('aria-pressed')
    await option.click()
    await expect(option).toHaveAttribute('aria-pressed', original === 'true' ? 'false' : 'true')
  }
  await button('Feet').click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('group', { name: 'Elevation range' })).toContainText('ft')
  await button('Face north').click()
  await terrain.focus()
  await page.keyboard.down('Space')
  await page.waitForTimeout(450)
  await expect(drain).toBeDisabled()
  await page.keyboard.up('Space')
  await expect(drain).toBeEnabled()
  await drain.click()
  await expect(drain).toBeDisabled()
  await page.setViewportSize({ width: 390, height: 844 })
  for (const name of ['Pour', 'Soak']) {
    await button(name).click()
    const box = (await terrain.boundingBox())!
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 25, y - 42, { steps: 3 })
    await expect(drain).toBeEnabled()
    await page.mouse.up()
    await drain.click()
  }
  await button('Gallery').click()
  const gallery = page.getByRole('dialog', { name: 'Gallery' })
  await expect(gallery.getByRole('button', { name: /Prince George/ })).toHaveCount(2)
  await gallery.getByPlaceholder(/Gallery, lat/).fill('fuji')
  await expect(gallery.getByRole('button', { name: /Prince George/ })).toHaveCount(0)
  fail = true
  await gallery.getByRole('button', { name: /Mount Fuji/ }).click()
  await expect(page.getByText(/Could not load terrain/)).toBeVisible()
  await expect(page).toHaveURL(/53.915039/)
  await expect(terrain).toBeVisible()
  fail = false
  await button('Retry').click()
  await expect(page).toHaveURL(/#11.80\/35.361000\/138.727000$/)
  expect(errors).toEqual([])
})
