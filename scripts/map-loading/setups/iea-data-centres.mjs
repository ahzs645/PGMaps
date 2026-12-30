// Measure the IEA project's live grid with its hubs and fibre paths mounted.
export async function setup({ page }) {
  await page.waitForFunction(() => {
    const map = window.__m
    return (
      map.getSource('circle-shared-explorer-points') &&
      map.getSource('line-shared-explorer-terrestrial') &&
      map.getSource('line-shared-explorer-submarine') &&
      map.getLayer('explorer-lines-grid')
    ) !== undefined
  })
  return { layers: ['explorer-lines-grid'] }
}
