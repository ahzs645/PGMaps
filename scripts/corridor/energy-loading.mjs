// With scripts/map-loading/measure.mjs, use ?view=energy&mode=future,
// --host future.json --no-isolate. Both calls are visible in the opening year.
export async function setup({ page }) {
  const source = 'circle-shared-resource-sites'
  await page.waitForFunction(
    (source) => {
      const map = globalThis.__m
      return map.getSource(source) && map.isSourceLoaded(source) && map.querySourceFeatures(source).length
    },
    source,
    { timeout: 90000 },
  )
  const id = await page.evaluate(
    (source) =>
      globalThis.__m
        .getStyle()
        .layers.findLast((layer) => layer.source === source && layer.id.startsWith('circle-layer-'))?.id,
    source,
  )
  if (!id) throw Error('Missing project points')
  return { layers: [id] }
}

export const actions = [
  {
    name: 'end-of-projection',
    async run({ page }) {
      await page.getByRole('slider', { name: 'Fiscal year ending March' }).press('End')
    },
    holdMs: 1200,
  },
]
