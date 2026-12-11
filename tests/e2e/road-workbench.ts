import { expect, type Page } from '@playwright/test'

/**
 * Open the linked engineering interface exercised by the road workflow suites. The designer
 * opens straight into an interface (no chooser), and a fresh browser has no stored choice, so
 * the workbench is the default; the URL names it anyway so a suite never depends on that.
 */
export async function openWorkbench(page: Page, url: string) {
  const target = new URL(url, 'http://localhost')
  if (!target.searchParams.has('interface')) target.searchParams.set('interface', 'workbench')
  await page.goto(`${target.pathname}${target.search}${target.hash}`)
  await selectWorkbench(page)
}

/** Wait for the workbench after a reload or a navigation that reopens the designer. */
export async function selectWorkbench(page: Page) {
  await expect(page.getByTestId('road-workspace')).toHaveAttribute('data-interface', 'workbench')
}

/**
 * Starts the plan on the standard road-plan symbols for suites that read its legend text. The plan
 * defaults to block-sheet symbols; this fills the stored choice only when the browser has none, so a
 * choice the test itself makes still survives a reload.
 */
export async function startOnStandardPlanSymbols(page: Page) {
  await page.addInitScript(() => {
    try {
      if (!localStorage.getItem('pgmaps-road-symbol-style'))
        localStorage.setItem('pgmaps-road-symbol-style', 'road-plan')
    } catch {
      /* No storage: the test sees the default. */
    }
  })
}

/**
 * The plan's regional relief: the Terrarium tiles its contours and shading are traced from, and NRCan's
 * 1 m hillshade. Since 9ad296dc the plan draws both over the whole map whatever project is open, so a suite
 * that counts the public data a feature reads aborts these as display tiles rather than counting them.
 */
export function isPlanReliefTile(url: URL) {
  return (
    (url.hostname === 's3.amazonaws.com' && url.pathname.startsWith('/elevation-tiles-prod/terrarium/')) ||
    (url.hostname === 'datacube.services.geo.ca' && url.pathname.includes('/elevation-hrdem-mosaic'))
  )
}
