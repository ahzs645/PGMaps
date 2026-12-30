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
  return { layers: await found.jsonValue(), gestureBox }
}

// The canvas continues under Details and the clock. At 1000 px the old drag began on a list row.
function gestureBox(canvas) {
  const root = canvas.closest('.tw')
  const { x, y, right, bottom } = canvas.getBoundingClientRect()
  const panel = root.querySelector('.tw-panel')?.getBoundingClientRect()
  const clock = root.querySelector('.tw-bottom')?.getBoundingClientRect()
  const width = Math.min(right, panel?.left ?? right) - x
  const height = Math.min(bottom, clock?.top ?? bottom) - y
  if (width <= 0 || height <= 200) throw Error('The Ground drag needs an exposed desktop map over 200 px tall.')
  return { x, y, width, height }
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
