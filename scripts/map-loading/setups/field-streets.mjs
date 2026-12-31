// Exercise the same vector style URL as Field on the Explorer map.
import process from 'node:process'

export async function setup({ page }) {
  return page.evaluate(
    async ({ dark, previous }) => {
      const { onlineStyleUrl } = await import('/apps/mobile/src/basemap/styles.ts')
      const { streetStyles } = await import('/src/lib/mapApps/controls.ts')
      const map = window.__m
      const url = previous ? streetStyles[dark ? 'dark' : 'light'] : onlineStyleUrl(dark)
      await new Promise((resolve) => {
        map.once('style.load', resolve)
        map.setStyle(url, { diff: false })
      })
      return {
        layers: map
          .getStyle()
          .layers.filter((layer) => layer.type === 'line' && /road|highway|transportation/i.test(layer.id))
          .map((layer) => layer.id),
      }
    },
    { dark: process.env.FIELD_DARK === '1', previous: process.env.FIELD_PREVIOUS === '1' },
  )
}
