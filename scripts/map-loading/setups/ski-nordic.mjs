// Run ski:otway-demo first. Use --layer ski-run --layer ski-run-closed --host nordic-pulse.com --host otway
// on /dev/ski-hills/?hill=otway&view=2d. A colour change must keep the GeoJSON source.
export async function setup({ page }) {
  await page.getByRole('group', { name: 'Trail colours' }).getByRole('button', { name: 'Groomed' }).waitFor()
  await page.waitForFunction(() => globalThis.__m.getSource('ski-runs'))
  // The longer grooming legend otherwise sits under the pointer at the start of the drag.
  const legend = page.getByRole('button', { name: 'Collapse legend' })
  if (await legend.isVisible()) await legend.click()
  await page.evaluate(() => {
    globalThis.__trails = globalThis.__m.getSource('ski-runs')
    globalThis.__m.once('dragstart', () => {
      globalThis.__dragged = true
    })
  })
}

export const actions = ['Trackset', 'Status', 'Difficulty', 'Groomed'].map((label) => ({
  name: label.toLowerCase(),
  async run({ page }) {
    const button = page.getByRole('group', { name: 'Trail colours' }).getByRole('button', { name: label })
    await button.click()
    await page.waitForFunction((key) => {
      const { __m: map, __samples, __dragged, __trails } = globalThis
      if (__samples.some((s) => s.mark === 'drag') && !__dragged) throw Error('Map drag intercepted')
      if (__trails !== map.getSource('ski-runs')) throw Error('Trail source replaced')
      const paint = map.getPaintProperty('ski-run', 'line-color')
      return key === 'difficulty' ? paint[0] === 'match' : paint[0] === 'get' && paint[1] === key
    }, label.toLowerCase())
  },
  holdMs: 500,
}))
