import { expect, type Page, type Route } from '@playwright/test'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

/**
 * Answers the portal map's own image reads with a blank PNG: its WMS maps and legends, and Esri's satellite and
 * topographic tiles. The portal page opens on the portal's default project (the eDNA map), whose layers and
 * satellite basemap load as soon as the map does, as on the original portal. A spec that counts outside reads calls
 * this first in its catch-all route and counts only what it leaves (`undefined`): identify, REST and other reads.
 */
export function fulfillPortalMapImage(route: Route) {
  const url = new URL(route.request().url())
  if (url.hostname.endsWith('arcgisonline.com')) return route.fulfill({ contentType: 'image/png', body: png })
  const operation = [...url.searchParams].find(([key]) => key.toUpperCase() === 'REQUEST')?.[1].toUpperCase()
  if (operation === 'GETMAP' || operation === 'GETLEGENDGRAPHIC')
    return route.fulfill({ contentType: 'image/png', body: png })
  return undefined
}

/** A portal map tool: its button in the strip or the control stack, else its row under More map tools (a phone). */
export async function useTool(page: Page, name: string) {
  const map = page.locator('[data-nechako-portal-map]')
  const button = map.getByRole('button', { name, exact: true })
  const more = map.getByRole('button', { name: 'More map tools', exact: true })
  await expect(button.or(more).first()).toBeVisible()
  if (await button.isVisible()) return button.click()
  await more.click()
  await page.getByRole('menu', { name: 'More map tools' }).getByRole('menuitemcheckbox', { name, exact: true }).click()
}

/** A portal command: its button in the bar, else its row under More portal actions (a phone). */
export async function useCommand(page: Page, name: string) {
  const bar = page.getByRole('group', { name: 'Portal commands' })
  const button = bar.getByRole('button', { name, exact: true })
  await expect(bar).toBeVisible()
  if (await button.isVisible()) return button.click()
  await bar.getByRole('button', { name: 'More portal actions', exact: true }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}
