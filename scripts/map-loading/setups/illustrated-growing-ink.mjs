// The illustrated map workshop's growing marks (`MapGrowingInkLayer`), one layer a run:
//   --layer illustrated-growing-hatch   or   --layer illustrated-stamps
//   --url 'http://127.0.0.1:42320/dev/illustrated-map?view=live' --center -123.6,50 --zoom 7
// `HATCH=tiles` measures the hatch redrawn at each zoom instead (`--layer illustrated-live-hatch`),
// to compare with. The action makes every stroke again, in another hatch style.
export async function setup({ page }) {
  await page.waitForSelector('[data-testid="live-hatch-map"] .maplibregl-canvas', { timeout: 120_000 })
  if (process.env.HATCH === 'tiles') {
    await page.getByRole('combobox', { name: 'Hatch as the map zooms' }).click()
    await page.getByRole('option', { name: 'Redrawn at each zoom' }).click()
  }
  await page.waitForTimeout(1500)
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
