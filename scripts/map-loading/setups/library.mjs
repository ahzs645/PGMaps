// The library (/library, /s). Saved items are GeoJSON the page already holds: one source for shapes and
// one clustered source for points, kept mounted, with each choice of what to show repainting them in place.
// The URL opens a share link (the GPX walk in the library tests: a track, a route and waypoints); setup
// saves it, then the actions show one item, the whole list, and one item again.
//   --url 'http://127.0.0.1:42313/s#share=v1.eNqtkt1q3DAQhV_F6Fq7SPKvfNcW2ptcFBpaaNkL2RrbYr2WkZVsl2XfvaM4Tt0f2g0JGIPPnBl_R5ozuSclp2RvBk1K0pvKKXfa9GbyhBKtvCLlmZhQO6jxxipthvZdB_WecTQM6gBYem8dTH6KGusi30H0xbpeh36YamdGb-yALhTuRhwJ-o3HT8FEtuFiw-UtFyVj-GwZY1_RZjwcJlJ-Oy9cR3UarRkCkze-D_-8dcr0HSgdjcqhrQ041gP2kQ9O3UMf9fahQbVh1o6SFuwBvDuFSP40hikfH6fW1jqMhnDBi1himycyp2m8lTznuwslk71zNfacl9RH1e-37fidYLFTU4dSxUUlhUwaXciM1wmW_pXhs4Hjoi3sLyHOmXggjtnVxBAnjCt8JcAqrfV_iN_CUHevRcsX2vRaWtnETV4kBcg6KRoGa1rvVL1fof51KXEn7PgM_hszwCfv5vX6NcSfW0Jzxnb0UU_TOZ1gqHPxpGd8llOaxz_dq5ujebbS09md0TxZzZjNXOLk9En9neTaQ82qOJVJrKu0qLI6E-Syu1x-AMakOYw' --setup scripts/map-loading/setups/library.mjs
const KINDS = ['route', 'track', 'area', 'waypoint', 'note']

const showItem = async (page, index) => {
  await page
    .getByRole('group', { name: 'Library view' })
    .getByRole('button', { name: /^Items/ })
    .click()
  await page.getByTestId('library-item').nth(index).getByTitle('Show on map').click()
}

const showList = async (page) => {
  await page
    .getByRole('group', { name: 'Library view' })
    .getByRole('button', { name: /^Lists/ })
    .click()
  await page.getByTestId('library-list').first().click()
  await page.getByTestId('library-list-detail').getByRole('button', { name: 'Show on map' }).click()
}

export async function setup({ page }) {
  await page.getByTestId('library-import-save').click()
  await page.getByTestId('library-import-preview').waitFor({ state: 'hidden' })
  return {
    layers: await page.evaluate((kinds) => {
      const map = globalThis.__m
      const sources = map.getStyle().sources
      const ours = (source) =>
        (sources[source]?.data?.features ?? []).some((feature) => kinds.includes(feature?.properties?.kind))
      return map
        .getStyle()
        .layers.filter(({ source }) => source && ours(source))
        .map(({ id }) => id)
    }, KINDS),
  }
}

export const actions = [
  { name: 'show-one-item', run: ({ page }) => showItem(page, 0), holdMs: 2500 },
  { name: 'show-list', run: ({ page }) => showList(page), holdMs: 2500 },
  { name: 'show-another-item', run: ({ page }) => showItem(page, 1), holdMs: 2500 },
]
