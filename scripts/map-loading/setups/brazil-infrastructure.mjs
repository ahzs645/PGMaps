// The Brazil page's transmission lines, plants and large assets, whose layer ids GeoToolkit assigns. The actions
// repaint the lines in place: the next half-hours, playback, then voltage instead of flow.
//   --url 'http://127.0.0.1:42320/dev/brazil-infrastructure?lng=-46.5&lat=-23&z=7'
//   --host /data/brazil-infrastructure/
// The dashes travelling along the lines never let the map go idle, which the script waits for, so it is measured as
// someone who asked for reduced motion sees it.
export async function setup({ page }) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const sources = ['line-shared-brazil-lines', 'circle-shared-brazil-assets']
  await page.waitForFunction(
    (sources) => sources.every((source) => window.__m.getSource(source) && window.__m.isSourceLoaded(source)),
    sources,
    { timeout: 60_000 },
  )
  // The flows have arrived once a line knows its MW.
  await page.waitForFunction(
    () =>
      window.__m
        .queryRenderedFeatures()
        .some((feature) => feature.source === 'line-shared-brazil-lines' && feature.state.mw !== undefined),
    undefined,
    { timeout: 60_000 },
  )
  return {
    // The first line layer is the one seen; the other is the unseen one that answers the pointer.
    layers: await page.evaluate(() => [
      window.__m.getStyle().layers.find((layer) => layer.source === 'line-shared-brazil-lines').id,
    ]),
  }
}

const press = (page, name) => page.getByRole('button', { name }).first().click()
export const actions = [
  { name: 'next-half-hour', run: ({ page }) => press(page, /^next/i), holdMs: 1000 },
  { name: 'play', run: ({ page }) => press(page, /^play/i), holdMs: 4000 },
  { name: 'pause', run: ({ page }) => press(page, /^pause/i), holdMs: 500 },
  { name: 'voltage', run: ({ page }) => press(page, 'Voltage'), holdMs: 1000 },
]
