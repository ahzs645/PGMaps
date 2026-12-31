// Run with --url http://127.0.0.1:5198/mini-maps --layer-prefix mini-app-
// Set PGMAPS_MINI_APP_ZIP to run with a larger local map instead of the two test trails.
import process from 'node:process'
import { URL, fileURLToPath } from 'node:url'

export async function beforeMap({ page }) {
  const zip =
    process.env.PGMAPS_MINI_APP_ZIP ||
    fileURLToPath(new URL('../../../tests/fixtures/example.pgmaps.zip', import.meta.url))
  await page.getByLabel('Mini map ZIP files').setInputFiles(zip)
  await page.getByRole('region', { name: 'Mini map' }).waitFor()
}

export async function setup({ page }) {
  // A long legend can intercept the sampler's first pointer-down.
  const legend = page.getByRole('button', { name: 'Legend', exact: true })
  await legend.waitFor()
  if ((await legend.getAttribute('aria-expanded')) === 'true') await legend.click()
}
