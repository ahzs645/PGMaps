import { expect, test } from '@playwright/test'
import { choose } from './styled-select'

test.use({ serviceWorkers: 'block' })

const projects = [
  { slug: 'fallout', old: '/dev/fallout', title: 'Fallout Sites', search: 'Search fallout features' },
  { slug: 'msp', old: '/dev/health/msp', title: 'MSP Facility Payments', search: 'Search MSP facilities' },
]

for (const width of [390, 1440]) {
  test(`research maps open from Projects and old links at ${width}px`, async ({ page }) => {
    test.setTimeout(60000)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.setViewportSize({ width, height: 875 })
    await page.route('https://basemaps.cartocdn.com/**', (route) =>
      route.fulfill({
        json: { version: 8, sources: {}, layers: [], glyphs: 'https://map-test.invalid/{fontstack}/{range}.pbf' },
      }),
    )
    await page.route('https://map-test.invalid/**', (route) => route.fulfill({ body: Buffer.alloc(0) }))
    await page.goto('/dev')
    await expect(page.getByRole('heading', { name: 'Development Pages' })).toBeVisible()
    for (const { old } of projects) await expect(page.locator(`a[href="${old}"]`)).toHaveCount(0)

    await page.goto('/projects')
    for (const { slug, old, title, search } of projects) {
      const entry = page.locator(`[data-project-slug="${slug}"]`)
      await expect(entry).toContainText(title)
      await entry.getByRole('button', { name: /^Enter( Project)?$/ }).click()
      await expect(page).toHaveURL('/projects/' + slug)
      if (width === 390) await page.locator('[data-map-mobile-sheet-handle]').press('End')
      await expect(page.getByRole('heading', { name: title })).toBeVisible()
      const input = page.getByRole('textbox', { name: search })
      if (slug === 'fallout') {
        await choose(page.getByRole('combobox', { name: 'Province or region' }), 'Quebec')
        await input.fill('Barrage Bourques')
        const row = page.getByRole('list', { name: 'Fallout features' }).getByRole('button', { name: /FRP NC2/ })
        await row.click()
        await expect(page.getByRole('button', { name: 'Close popup' })).toBeAttached()
      } else {
        await input.fill('Vancouver General Hospital')
        await expect(page.getByRole('list', { name: 'MSP facilities' })).toContainText('$285.3M')
      }
      await page.getByRole('button', { name: 'All projects', exact: true }).click()
      await expect(page).toHaveURL('/projects')
      await expect(entry).toBeVisible()
      await page.goto(old + '?from=bookmark#map')
      await expect(page).toHaveURL('/projects/' + slug + '?from=bookmark#map')
      await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible()
      await page.goBack()
      await expect(page).toHaveURL('/projects')
    }
    expect(errors).toEqual([])
  })
}

for (const width of [390, 1440]) {
  test(`climate and wait maps keep their folder, views and bookmarks at ${width}px`, async ({ page }) => {
    test.setTimeout(60000)
    await page.setViewportSize({ width, height: 880 })
    await page.route('https://basemaps.cartocdn.com/**', (route) =>
      route.fulfill({
        json: { version: 8, sources: {}, layers: [], glyphs: 'https://map-test.invalid/{fontstack}/{range}.pbf' },
      }),
    )
    await page.route('https://map-test.invalid/**', (route) => route.fulfill({ body: Buffer.alloc(0) }))
    const expand = async () => {
      if (width === 390) await page.locator('[data-map-mobile-sheet-handle]').press('End')
    }
    const enter = (slug: string) =>
      page
        .locator(`[data-project-slug="${slug}"]`)
        .getByRole('button', { name: /^Enter( Project)?$/ })
        .click()
    await page.goto('/dev')
    await expect(page.getByRole('heading', { name: 'Development Pages' })).toBeVisible()
    await expect(page.locator('a[href="/dev/climate-vulnerability"], a[href*="/dev/health/wait"]')).toHaveCount(0)
    await page.goto('/projects?collection=bc-climate-health')
    await enter('climate-vulnerability')
    await expand()
    await expect(page.getByRole('heading', { name: 'Climate Vulnerability', exact: true })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Find an FSA or postal code' })).toBeVisible()
    await expect(page.getByText(/Ties can reduce bands/)).toHaveCount(0)
    await page.getByRole('button', { name: 'Back to B.C. Climate & Health' }).click()
    await expect(page).toHaveURL('/projects?collection=bc-climate-health')
    await page.goto('/dev/climate-vulnerability?fsa=V2L&score=observedCvi#map')
    await expect(page).toHaveURL('/projects/climate-vulnerability?fsa=V2L&score=observedCvi#map')
    await page.goto('/projects')
    await enter('wait-times')
    await expand()
    await expect(page.getByRole('textbox', { name: 'Search hospitals' })).toBeVisible()
    await page.getByRole('link', { name: 'Surgery specialist map' }).click()
    await expect(page).toHaveURL('/projects/wait-times?view=specialist')
    await expect(page.locator('input[aria-label="Search facilities, specialists, or procedures"]')).toBeAttached()
    await expand()
    await expect(page.getByRole('textbox', { name: 'Search facilities, specialists, or procedures' })).toBeVisible()
    await page.getByRole('link', { name: 'ER wait map' }).click()
    await expect(page).toHaveURL('/projects/wait-times')
    await expect(page.locator('input[aria-label="Search hospitals"]')).toBeAttached()
    await expand()
    await expect(page.getByRole('textbox', { name: 'Search hospitals' })).toBeVisible()
    await page.getByRole('button', { name: 'All projects', exact: true }).click()
    await expect(page).toHaveURL('/projects')
    for (const old of ['/dev/health/wait', '/dev/wait']) {
      await page.goto(old + '?from=saved#map')
      await expect(page).toHaveURL('/projects/wait-times?from=saved#map')
      await page.goto(old + '/specialist?from=saved#map')
      await expect(page).toHaveURL('/projects/wait-times?from=saved&view=specialist#map')
      await expand()
      await expect(page.getByRole('link', { name: 'ER wait map' })).toBeVisible()
    }
  })
}
