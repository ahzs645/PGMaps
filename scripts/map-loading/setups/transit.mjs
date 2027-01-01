// The transit overlay on /trips: rail lines in squares of 0.25 degrees, fetched when the button is
// pressed. Follow the lines through a drag; the ones on the map must stay.
//   --url 'http://127.0.0.1:42320/trips' --host ovp.dresel.systems --setup scripts/map-loading/setups/transit.mjs
export async function setup({ page }) {
  await page.getByRole('button', { name: 'Transit', exact: true }).click()
  await page.evaluate(() => globalThis.__m.jumpTo({ center: [126.98, 37.55], zoom: 12 }))
  await page.getByRole('button', { name: 'Get the lines of this area' }).click()
  const found = await page.waitForFunction(
    () => {
      const { layers } = globalThis.__m.getStyle()
      const lines = layers.filter(
        ({ id, source }) => source === 'line-shared-transit-rail' && !id.startsWith('line-sel-'),
      )
      return lines.length === 3 && [lines[1].id]
    },
    undefined,
    { timeout: 60_000 },
  )
  await page.getByText('Loading lines…').waitFor({ state: 'hidden', timeout: 60_000 })
  return { layers: await found.jsonValue() }
}
