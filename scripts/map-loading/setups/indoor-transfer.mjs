// Start on step two of 10-2014 to 10-3012. The next instruction changes floor.
// --url 'http://127.0.0.1:5173/dev/indoor-maps/?from=10-2014&to=10-3012&instruction=2'
// --journey none --layer-prefix unbc-floor-main- --host 127.0.0.1 --host https://
export async function setup({ page }) {
  await page.getByTestId('indoor-maneuver').waitFor({ timeout: 90000 })
}
const press = (name, label) => ({
  name,
  holdMs: 2100,
  run: ({ page }) => page.getByRole('button', { name: label, exact: true }).click(),
})
export const actions = [
  press('lift', 'Next step'),
  press('back', 'Previous step'),
  press('repeat', 'Next step'),
  press('exit', 'Next step'),
]
