// The floodplain change page's COG tiles, then a change of source (change → 2017 → 2023 → change).
//   --url 'http://127.0.0.1:42320/dev/floodplains?wsg=NECR' --center -124.0,54.0 --zoom 10
//   --layer floodplain-change --layer floodplain-change-handoff
//   --host stac-floodplains-bc.s3 --executable /opt/pw-browsers/chromium-1243/chrome-linux64/chrome
// The tiles are read in a worker (`pgmaps-floodplain://`), so the request counts are the worker's
// byte ranges to the catalogue's bucket.
export async function setup({ page }) {
  await page.getByRole('group', { name: 'Show' }).waitFor({ timeout: 120_000 })
  await page.waitForTimeout(500)
}

const look =
  (name) =>
  async ({ page }) => {
    await page.getByRole('group', { name: 'Show' }).getByRole('button', { name, exact: true }).click()
  }

export const actions = ['2017', '2023', 'Change'].map((name) => ({
  name: `look-${name}`,
  run: look(name),
  holdMs: 4000,
}))
