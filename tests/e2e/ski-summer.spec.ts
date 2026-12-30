import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'block', viewport: { width: 1000, height: 750 } })
test.setTimeout(90_000)

test('the trail map changes season in place, with trails for runs and nothing that is only there in winter', async ({
  page,
}) => {
  // Everything the trail map draws is in the build.
  await page.route('https://**', (route) => route.abort())
  await page.goto('/dev/ski-hills?hill=revelstoke&show=trail')
  const map = page.getByTestId('ski-trail-map')
  await expect(map).toHaveAttribute('data-picture', 'hill', { timeout: 30_000 })
  await expect(map).toHaveAttribute('data-season', 'winter')
  // Marked, to see that the map is not made again.
  const canvas = map.locator('canvas.maplibregl-canvas')
  await canvas.evaluate((element) => element.setAttribute('data-same', 'yes'))

  const season = page.getByRole('group', { name: 'Season' })
  await season.getByRole('button', { name: 'Summer' }).click()
  await expect(map).toHaveAttribute('data-season', 'summer')
  await expect(page).toHaveURL(/season=summer/)
  await expect(canvas).toHaveAttribute('data-same', 'yes')
  for (const name of ['Ride', 'Poster', 'Sign', 'Edit sign'])
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Export trail map/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Layers' }).click()
  await expect(page.getByLabel('Moving lifts')).toBeVisible()
  for (const name of ['Skiers', 'Falling snow']) await expect(page.getByLabel(name)).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.getByLabel('Find a trail or lift').fill('Fifty Six')
  await page.getByRole('button', { name: /Fifty Six Twenty/ }).click()
  await expect(page).toHaveURL(/item=trail-fifty-six-twenty/)
  await expect(page.getByText('One way, as mapped')).toBeVisible()
  await page.getByRole('button', { name: 'Back to the list' }).click()

  // A lift stays chosen over the seasons; a trail is not there in winter.
  await season.getByRole('button', { name: 'Winter' }).click()
  await expect(map).toHaveAttribute('data-season', 'winter')
  await expect(page).not.toHaveURL(/season=/)
  await expect(page.getByLabel('Find a run or lift')).toHaveValue('')
})

test('a hill with no summer trail says so, and the ride is still in winter', async ({ page }) => {
  await page.route('https://**', (route) => route.abort())
  await page.goto('/dev/ski-hills?hill=hart&show=trail&season=summer')
  await expect(page.getByTestId('ski-trail-map')).toHaveAttribute('data-season', 'summer', { timeout: 30_000 })
  await expect(page.getByText('No summer trails are mapped here')).toBeVisible()
  await expect(page.getByText('Snow and weather')).toHaveCount(0)
})
