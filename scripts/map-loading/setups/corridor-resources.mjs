import { URL } from 'node:url'

// Follow the shared source across generated layer IDs, using --no-isolate to retain the map.
//   --url 'http://127.0.0.1:42173/dev/corridor?view=energy' --host grid.json
//   --url 'http://127.0.0.1:42173/dev/corridor?view=forests' --host harvest.json
//   --url 'http://127.0.0.1:42173/dev/corridor?view=forests&mode=fires&fire=perimeters' --host perimeters.json
//   --url 'http://127.0.0.1:42173/dev/corridor?view=forests&mode=fires&fire=season' --host reports-2026.json
//   --url 'http://127.0.0.1:42173/dev/corridor?view=forests&mode=fires&fire=perimeters&minHa=10' --host small-outlines.json
//   --url 'http://127.0.0.1:42173/dev/corridor?view=mining' --host mines.json
function topic(page) {
  const params = new URL(page.url()).searchParams
  const view = params.get('view')
  if (view === 'energy') return { source: 'line-shared-resource-transmission', action: 'Wind' }
  if (view === 'mining') return { source: 'circle-shared-resource-sites', action: 'Bedrock' }
  if (params.get('mode') === 'fires' && params.get('fire') === 'season')
    return { source: 'circle-shared-resource-sites', action: /^Under Control/ }
  if (
    params.get('mode') === 'fires' &&
    params.get('fire') === 'perimeters' &&
    ['10', 'over10'].includes(params.get('minHa'))
  )
    return { source: 'fill-shared-resource-fire-small', action: '2017' }
  if (params.get('mode') === 'fires' && params.get('fire') === 'perimeters')
    return { source: 'fill-shared-resource-fire-perimeters', action: '2017' }
  if (params.get('mode') === 'fires') return { source: 'circle-shared-resource-sites', action: '2017' }
  return { source: 'resource-mapsheets', action: '2013' }
}
export async function setup({ page }) {
  let { source } = topic(page)
  // Provincial tiles simplify out small outlines. The locator rings hand off to polygons at zoom 8.
  if (source === 'fill-shared-resource-fire-small' && (await page.evaluate(() => globalThis.__m.getZoom())) < 8)
    source = 'circle-shared-resource-fire-locators'
  await page.waitForFunction(
    (source) => {
      const map = globalThis.__m
      return map.getSource(source) && map.isSourceLoaded(source) && map.querySourceFeatures(source).length > 0
    },
    source,
    { timeout: 120_000 },
  )
  const id = await page.evaluate(
    (source) => globalThis.__m.getStyle().layers.find((layer) => layer.source === source)?.id,
    source,
  )
  if (!id) throw Error('No visible resource layer for ' + source)
  return { layers: [id] }
}
export const actions = [
  {
    name: 'change-records',
    async run({ page }) {
      await page.getByRole('button', { name: topic(page).action, exact: true }).click()
    },
    holdMs: 1200,
  },
]
