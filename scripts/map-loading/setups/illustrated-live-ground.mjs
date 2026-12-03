// The illustrated map workshop's ground under the hatch: `--layer illustrated-ground-relief-hillshade`.
//   --url 'http://127.0.0.1:42320/dev/illustrated-map?view=live' --center -124.5,52.5 --zoom 6
//   --host elevation-tiles-prod
// Turns on *Relief and grain*; the action switches the hatch style, which must leave the relief alone.
export async function setup({ page }) {
  await page.waitForSelector('[data-testid="live-hatch-map"] .maplibregl-canvas', { timeout: 120_000 })
  await page.getByRole('combobox', { name: 'Ground under the hatch' }).click()
  await page.getByRole('option', { name: 'Relief and grain', exact: true }).click()
  await page.waitForTimeout(2500)
}

export const actions = [
  {
    name: 'page-8-style',
    holdMs: 4000,
    async run({ page }) {
      await page.getByRole('combobox', { name: 'Hatch style' }).click()
      await page.getByRole('option', { name: 'Page 8 · patches' }).click()
    },
  },
]
