// The Brazil page's fires, over the unseen circles whose source GeoToolkit names.
//   --url 'http://127.0.0.1:42320/dev/brazil-infrastructure?lng=-44.5&lat=-4.5&z=8.5'
//   --host /data/brazil-infrastructure/
// Reduced motion, because the dashes along the lines never let the map go idle, which the script waits for.
export const beforeMap = ({ page }) => page.emulateMedia({ reducedMotion: 'reduce' })

export async function setup({ page }) {
  await page.waitForFunction(
    () => window.__m.getLayer('brazil-fires') && window.__m.queryRenderedFeatures({ layers: ['brazil-fires'] }).length,
    undefined,
    { timeout: 60_000 },
  )
  // Folded, or the drag starts on the legend instead of the map.
  await page.getByRole('button', { name: 'Line loading' }).click()
  return { layers: ['brazil-fires'] }
}
export const actions = [
  {
    name: 'previous-half-hour',
    run: ({ page }) =>
      page
        .getByRole('button', { name: /^previous/i })
        .first()
        .click(),
    holdMs: 1000,
  },
]
