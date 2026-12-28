/* global window */
// The corridor twin's ground page (/dev/corridor?page=ground). The classes are one canvas painted from terrain
// tiles read once for the site: a tab or the clock repaints it in place. Follow it through the camera journey,
// then through each tab and a jump of the clock.
//   --url 'http://127.0.0.1:5199/dev/corridor?page=ground' --setup scripts/map-loading/setups/corridor-twin.mjs
export async function setup({ page }) {
  const found = await page.waitForFunction(
    () => {
      const { layers, sources } = window.__m.getStyle()
      const matches = layers.filter(({ source }) => sources[source]?.type === 'canvas')
      return matches.length === 1 && matches.map(({ id }) => id)
    },
    undefined,
    { timeout: 60_000 },
  )
  return { layers: await found.jsonValue() }
}

const press =
  (role, name) =>
  ({ page }) =>
    page.getByRole(role, { name, exact: true }).click()

export const actions = [
  { name: 'saturation', run: press('tab', 'Saturation'), holdMs: 2000 },
  { name: 'slope', run: press('tab', 'Slope'), holdMs: 2000 },
  { name: 'stability', run: press('tab', 'Stability'), holdMs: 2000 },
  { name: 'a day on', run: press('button', '24 h'), holdMs: 2000 },
]
