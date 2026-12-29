// The live building view (/dev/indoor-maps/live?mode=rooms): floors, the stack and a change of mode, close in on
// the Library. The last floor has to stay until the next one is solid. The street map is under a wash when stacked.
//   node scripts/map-loading/measure.mjs --url "http://127.0.0.1:5173/dev/indoor-maps/live?mode=rooms" \
//     --setup scripts/map-loading/setups/indoor-live.mjs --journey none
export async function setup({ page }) {
  await page.waitForSelector('[data-testid=live-map][data-ready=true]')
  await page.waitForFunction(() => globalThis.__m.getLayer('unbc-live-floors') != null)
  // The other floors come after the first.
  await page.waitForTimeout(2500)
  return { layers: ['unbc-live-floors'] }
}

const press = (name, button, holdMs = 1100) => ({
  name,
  holdMs,
  run: ({ page }) => page.getByRole('button', { name: button, exact: true }).first().click(),
})
export const actions = [
  press('floor-3', '3'),
  press('floor-1', '1'),
  press('stacked', 'Stacked'),
  press('people', 'People'),
  press('3d', '3D'),
]
