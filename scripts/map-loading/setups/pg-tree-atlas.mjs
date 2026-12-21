// Canvas contains the basemap as well as points. Sample saturated tree colours
// on the same forested journey before and after adding prediction layers.
export const webglCanvas = '#map'
export async function setup({ page }) {
  await page.locator('#splash').waitFor({ state: 'hidden' })
  if (process.env.PG_ATLAS_MODE) await page.selectOption('#source', process.env.PG_ATLAS_MODE)
  await page.evaluate(() => {
    position(4100, 15400, 0.36)
    const map = document.getElementById('map'),
      small = document.createElement('canvas')
    small.width = 90
    small.height = 75
    const ctx = small.getContext('2d', { willReadFrequently: true })
    window.__samples = []
    window.__mark = (mark) => window.__samples.push({ mark, t: performance.now() })
    const sample = () => {
      ctx.drawImage(map, 0, 0, 90, 75)
      const rgba = ctx.getImageData(0, 0, 90, 75).data
      let n = 0
      for (let i = 0; i < rgba.length; i += 4) {
        const r = rgba[i],
          g = rgba[i + 1],
          b = rgba[i + 2]
        if (Math.max(r, g, b) - Math.min(r, g, b) > 65 && Math.max(r, g, b) < 228) n++
      }
      window.__samples.push({ t: performance.now(), layers: n ? 1 : 0, sources: n ? 1 : 0, empty: 1 - n / 6750 })
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
}
export async function settle({ page }) {
  const t = Date.now()
  await page.waitForTimeout(180)
  return { how: 'idle', ms: Date.now() - t }
}
