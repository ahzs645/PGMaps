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
