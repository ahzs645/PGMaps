/* global window */
// The tree change page's single trees, dots from a PMTiles file on this site: only presence and requests mean anything,
// since most of the ground between dots is rightly empty.
//   --url 'http://127.0.0.1:42320/dev/tree-change' --host prince-george.pmtiles --no-isolate
//   --center -122.79,53.905 --zoom 15.5
export async function setup({ page }) {
  const found = await page.waitForFunction(
    () => {
      const { layers, sources } = window.__m.getStyle()
      const trees = layers.filter(
        ({ type, source }) => type === 'circle' && String(sources[source]?.url).includes('prince-george.pmtiles'),
      )
      return trees.length > 0 && trees.map(({ id }) => id)
    },
    undefined,
    { timeout: 60_000 },
  )
  return { layers: await found.jsonValue() }
}
