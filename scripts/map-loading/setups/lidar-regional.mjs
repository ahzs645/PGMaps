// On /dev/lidar/data/ use the synthetic survey, or set PGMAPS_COPC_FOLDER to a local block directory.
// The map reads the index only. The browser tests check that point data waits for a user action.
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
export async function setup({ page }) {
  const folder =
    process.env.PGMAPS_COPC_FOLDER || fileURLToPath(new URL('../../../tests/fixtures/regional-copc/', import.meta.url))
  await page.locator('input[webkitdirectory]').setInputFiles(folder, { timeout: 90_000 })
  await page.getByRole('button', { name: 'Stream selected block' }).waitFor()
  await page.waitForFunction(() => globalThis.__m.getLayersOrder().some((id) => id.startsWith('fill-layer-')))
  // At the initial fit a drag followed by a zoom can leave the whole survey behind.
  // Exercise movement within its footprint for both real and synthetic block sizes.
  await page.evaluate(() => globalThis.__m.jumpTo({ zoom: Math.min(20, globalThis.__m.getZoom() + 2) }))
  return {
    layers: await page.evaluate(() => globalThis.__m.getLayersOrder().filter((id) => id.startsWith('fill-layer-'))),
  }
}
