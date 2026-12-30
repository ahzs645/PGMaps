// Use ?view=forests&mode=loss&scale=bc --host canopy-loss --no-isolate.
// A time change replaces decoded pixels in place. It must not fetch an asset.
const id = 'resource-loss-overview'
export async function setup({ page }) {
  await page.waitForFunction(
    (image) => {
      const map = globalThis.__m
      return map.getLayer(image) && map.getSource(image) && map.isSourceLoaded(image)
    },
    id,
    { timeout: 90_000 },
  )
  return { layers: [id] }
}
export const actions = [
  {
    name: 'baseline',
    async run({ page }) {
      await page.getByRole('button', { name: '2000 canopy', exact: true }).click()
    },
    holdMs: 1500,
  },
  {
    name: 'loss-peak',
    async run({ page }) {
      await page.getByRole('button', { name: 'Peak · 2023', exact: true }).click()
    },
    holdMs: 1500,
  },
]
