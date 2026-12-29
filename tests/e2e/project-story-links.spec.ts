import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })

async function fieldHandoff(page: Page, query: string) {
  await page.getByRole('button', { name: 'Main menu', exact: true }).click()
  const href = await page.getByRole('link', { name: 'Open in PGMaps Field' }).getAttribute('href')
  expect(href).toBe('pgmaps-field://map/projects?' + query)
}

test('mobile hands off the active slide and restores it even without automatic URL updates', async ({ page }) => {
  await page.goto('/projects/example-slides')
  await page.getByRole('button', { name: 'OK', exact: true }).click()
  await page.locator('button[aria-label="Next scene"]:visible').first().click()
  await expect(page.locator('[data-field-scene]')).toHaveAttribute('data-field-scene', 'scene-2')
  await fieldHandoff(page, 'project=example-slides&scene=scene-2')
  await page.goto('/projects/example-slides?scene=scene-3')
  await expect(page.getByText('The census path', { exact: true }).first()).toBeVisible()
  await expect(page.locator('[data-field-scene]')).toHaveAttribute('data-field-scene', 'scene-3')
})

test('mobile hands off the Prague slide after scrolling, not the initial URL', async ({ page }) => {
  await page.goto('/projects/example-prague#n-bMeb1v')
  const region = page.locator('#n-WQCHkO')
  await expect(region).toHaveAttribute('data-active-slide', '1')
  await region
    .locator('.editorial-slide')
    .nth(2)
    .evaluate((element) => element.scrollIntoView({ block: 'start' }))
  await expect(page).toHaveURL(/#n-RyPy2v$/)
  await fieldHandoff(page, 'project=example-prague&section=n-RyPy2v')
})

test('mobile uses the same Prague comparison and tour anchors as Field', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 })
  await page.goto('/projects/example-prague#n-iIeE6e')
  await expect(page.locator('#n-JXRUzL')).toHaveAttribute('data-active-slide', '2')
  await fieldHandoff(page, 'project=example-prague&section=n-iIeE6e')
  await page.getByRole('button', { name: 'Main menu', exact: true }).click()
  await page.goto('/projects/example-prague#n-IVQYSN')
  await expect(page.locator('#n-9efetM')).toHaveAttribute('data-active-place', '1')
  // A second restore can run after the destination first becomes active.
  // Let its hashchange, scroll handlers and URL observer finish.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      ),
  )
  await expect(page).toHaveURL(/#n-IVQYSN$/)
  await expect(page.locator('#n-9efetM')).toHaveAttribute('data-active-place', '1')
  const active = page.locator('#n-9efetM').getByRole('button', { name: 'Tour stop 2: Vinohrady', exact: true })
  await expect(active).toHaveAttribute('aria-pressed', 'true')
  await expect(active).toHaveCSS('width', '32px')
  await expect(page.locator('#n-9efetM button[aria-label^="Tour stop 1:"]')).toHaveCSS('width', '27px')
  await fieldHandoff(page, 'project=example-prague&section=n-IVQYSN')
})

test('mobile opens an explicit editorial stop without enabling automatic URL updates', async ({ page }) => {
  await page.goto('/projects/example-native-editorial#coast-step')
  await expect(page.locator('#region-sidecar')).toHaveAttribute('data-active-slide', '2')
  await page.locator('#cariboo-step').evaluate((element) => element.scrollIntoView({ block: 'start' }))
  await expect(page.locator('#region-sidecar')).toHaveAttribute('data-active-slide', '1')
  await expect(page).toHaveURL(/#coast-step$/)
  await fieldHandoff(page, 'project=example-native-editorial&section=cariboo-step')
})

test('mobile keeps a translated chapter through handoff', async ({ page }) => {
  const data = JSON.parse(readFileSync('public/data/projects/example/sidecar-docked.json', 'utf8'))
  data.defaultLocale = 'en'
  data.workspace.options.storyCover = false
  data.scenes[1].id = 'census'
  data.translations = { fr: { 'scenes/census/title': 'Le recensement' } }
  await page.route('**/data/projects/example/sidecar-docked.json?*', (route) => route.fulfill({ json: data }))
  await page.goto('/projects/example-sidecar-docked?scene=census&lang=fr')
  await expect(page.getByTestId('sidecar-chapter-1')).toContainText('Le recensement')
  await fieldHandoff(page, 'project=example-sidecar-docked&scene=census&lang=fr')
})
