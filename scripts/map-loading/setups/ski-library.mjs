// The library on the ski hills map (/dev/ski-hills?hill=hart). The planner's route is saved twice (summit
// to base, then base to summit), the Library section is opened and one route shown, which mounts
// `MapLibraryLayer`; the actions then show the other route and the first again. Both sources stay
// mounted, so each choice repaints them in place. Showing an item never moves the ski map's camera.
//   node scripts/map-loading/measure.mjs --url 'http://127.0.0.1:42317/dev/ski-hills?hill=hart' --setup scripts/map-loading/setups/ski-library.mjs
const KINDS = ['route', 'track', 'area', 'waypoint', 'note']

const showItem = async (page, index) => {
  await page.getByTestId('library-item').nth(index).getByTitle('Show on map').click()
}

export async function setup({ page }) {
  await page.getByRole('button', { name: 'Open the route planner' }).click()
  const save = page.getByRole('button', { name: 'Save to library' })
  await save.waitFor({ timeout: 120000 })
  await save.click()
  await page.getByText('Saved to your library.').waitFor()
  await page.getByRole('button', { name: 'Swap the start and finish' }).click()
  await page.getByRole('status').filter({ hasText: 'library' }).waitFor({ state: 'detached' })
  await save.click()
  await page.getByText('Saved to your library.').waitFor()
  await page.getByRole('button', { name: 'Close the route planner' }).click()
  await page.getByRole('button', { name: 'Open the library' }).click()
  await page.getByTestId('library-item').nth(1).waitFor({ timeout: 60000 })
  await showItem(page, 0)
  await page.waitForFunction(
    (kinds) =>
      Object.values(globalThis.__m?.getStyle().sources ?? {}).some((source) =>
        (source?.data?.features ?? []).some((feature) => kinds.includes(feature?.properties?.kind)),
      ),
    KINDS,
  )
  return {
    layers: await page.evaluate((kinds) => {
      const map = globalThis.__m
      const sources = map.getStyle().sources
      const ours = (source) =>
        (sources[source]?.data?.features ?? []).some((feature) => kinds.includes(feature?.properties?.kind))
      return map
        .getStyle()
        .layers.filter(({ source }) => source && ours(source))
        .map(({ id }) => id)
    }, KINDS),
  }
}

export const actions = [
  { name: 'show-other-route', run: ({ page }) => showItem(page, 1), holdMs: 2500 },
  { name: 'show-first-route', run: ({ page }) => showItem(page, 0), holdMs: 2500 },
]
