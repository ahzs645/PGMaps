// Use ?view=mining&mode=geology --host bedrock --no-isolate. Follow the same
// GeoToolkit image through a palette change and a tilt onto the terrain.
export async function setup({ page }) {
  const id = 'resource-bedrock'
  await page.waitForFunction(
    (id) => {
      const map = globalThis.__m
      return map.getLayer(id) && map.getSource(id) && map.isSourceLoaded(id)
    },
    id,
    { timeout: 90_000 },
  )
  return { layers: [id] }
}

export const actions = [
  {
    name: 'filter-rock',
    async run({ page }) {
      await page.getByRole('button', { name: /^Volcanic/ }).click()
    },
    holdMs: 1200,
  },
  {
    name: 'tilt-terrain',
    async run({ page }) {
      await page.getByRole('button', { name: '3D terrain', exact: true }).click()
    },
    holdMs: 1500,
  },
]
