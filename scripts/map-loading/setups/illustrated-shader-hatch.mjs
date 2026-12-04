// The illustrated map workshop's hatch drawn by the GPU (trial): `--layer illustrated-shader-hatch`.
//   --url 'http://127.0.0.1:42320/dev/illustrated-map?view=live' --center -128.3,52.6 --zoom 9.5
// Switches on *Hatch follows the ground*; the action switches the hatch style, which only changes
// the layer's uniforms and must leave it on screen.
export async function setup({ page }) {
  await page.waitForSelector('[data-testid="live-hatch-map"] .maplibregl-canvas', { timeout: 120_000 })
  await page.getByRole('button', { name: /^Hatch follows the ground/ }).click()
  await page.waitForTimeout(1500)
}

export const actions = [
  {
    name: 'page-8-style',
    holdMs: 3000,
    async run({ page }) {
      await page.getByRole('combobox', { name: 'Hatch style' }).click()
      await page.getByRole('option', { name: 'Page 8 · patches' }).click()
    },
  },
]
