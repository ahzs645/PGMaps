// Measure the route and its travelled portion over the same georeferenced image.
export async function setup({ page }) {
  await page.locator('video').evaluate((video) => video.pause())
  await page.getByRole('slider', { name: 'Voyage time' }).fill('12.5')
  await page.waitForFunction(() => !!window.__m.getSource('line-shared-voyage-progress'))
  return {
    layers: await page.evaluate(() =>
      window.__m
        .getStyle()
        .layers.filter((layer) => layer.id.startsWith('route-layer-') || layer.id.startsWith('line-layer-'))
        .map((layer) => layer.id),
    ),
  }
}

// The inset leaves wheel gestures to the page.
export const actions = ['Zoom in', 'Zoom out'].map((name) => ({
  name: name.toLowerCase().replace(' ', '-'),
  run: ({ page }) => page.getByRole('button', { name, exact: true }).click(),
}))
