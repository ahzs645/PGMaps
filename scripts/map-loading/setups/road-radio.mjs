import process from 'node:process'

// Panel mount can precede MapLibre style readiness. Sample real sources only.
export async function setup({ page }) {
  const pack = process.env.RADIO_GEOMETRY
  if (pack) {
    await page.getByRole('tab', { name: 'Layers' }).click()
    await page.locator('input[type=file][accept*=".geojson"]').setInputFiles(pack)
    await page.getByText(/shapes loaded/).waitFor({ timeout: 60000 })
  }
  const handle = await page.waitForFunction(
    (includeGeometry) => {
      const style = globalThis.__m?.getStyle()
      if (!style?.layers) return false
      const ids = {}
      for (const { id, source, type } of style.layers) {
        const p = style.sources[source]?.data?.features?.[0]?.properties
        if (!p) continue
        if (type === 'circle' && p.category != null) ids.label ??= id
        if (includeGeometry && p.kind === 'zone' && type === 'fill') ids.zone ??= id
        if (includeGeometry && p.kind === 'road' && type === 'line') ids.road ??= id
      }
      return ids.label && (!includeGeometry || (ids.zone && ids.road)) ? Object.values(ids) : false
    },
    !!pack,
    { timeout: 60000, polling: 250 },
  )
  return { layers: await handle.jsonValue() }
}
