export { beforeMap } from './forsite-drainage.mjs'

// The measurement's MapLibre render listener dies if a view toggle destroys
// the map. Check the pane identities on animation frames as well.
export const actions = [
  {
    name: 'tilt',
    async run({ page }) {
      const toggle = page.getByText('Tilt map', { exact: true })
      await toggle.scrollIntoViewIfNeeded()
      await page.evaluate(() => {
        const panes = [...document.querySelectorAll('.maplibregl-map canvas.maplibregl-canvas')]
        const start = performance.now()
        const sample = () => {
          if (panes.length !== 4 || panes.some((canvas) => !canvas.isConnected)) window.__mapsReplaced = true
          if (performance.now() - start < 1500) requestAnimationFrame(sample)
        }
        sample()
      })
      await toggle.click()
      await page.waitForTimeout(1600)
      if (await page.evaluate(() => window.__mapsReplaced)) throw Error('Tilt replaced comparison canvases')
    },
  },
]
