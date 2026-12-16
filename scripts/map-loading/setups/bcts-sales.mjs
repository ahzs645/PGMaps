// The provincial schedule is read once. Follow its point and polygon layers through the same camera changes.
export async function setup({ page }) {
  await page.waitForFunction(
    () =>
      !document.querySelector('[aria-label="Refresh sales data"]')?.disabled &&
      document.querySelector('[aria-label="Filtered sale blocks"]'),
  )
  return {
    layers: await page.evaluate(() => {
      const map = window.__m
      return map
        .getStyle()
        .layers.filter(({ id, source }) => {
          if (!/^(fill|circle)-layer-/.test(id)) return false
          return map.getStyle().sources[source]?.data?.features?.[0]?.properties?.BLOCK_ID != null
        })
        .map(({ id }) => id)
    }),
  }
}
