// Cross the campus-to-room threshold twice without panning the building off screen.
export async function setup({ page }) {
  await page.waitForFunction(() => globalThis.__m.getLayer('unbc-building-187676') != null)
  await page.evaluate(() => {
    globalThis.__m.jumpTo({ center: [-122.81444, 53.8931], bearing: -67, pitch: 38, zoom: 16.1 })
  })
}

const zoom = (name, zoom) => ({
  name,
  holdMs: 450,
  run: ({ page }) =>
    page.evaluate(
      (zoom) =>
        new Promise((resolve) => {
          globalThis.__m.once('moveend', () => resolve())
          globalThis.__m.easeTo({ zoom, duration: 520 })
        }),
      zoom,
    ),
})

export const actions = [zoom('in', 17.65), zoom('out', 16.1), zoom('in-again', 17.65), zoom('out-again', 16.1)]
