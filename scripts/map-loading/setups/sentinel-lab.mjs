// The bounded scene and its dim surround stay on both maps throughout a camera gesture.
//   --url http://127.0.0.1:42320/dev/sentinel-lab --host 127.0.0.1
export async function setup({ page }) {
  await page.getByTestId('sentinel-original').waitFor()
  // Move the handle away from the centre where the measurement sends its wheel events.
  await page.getByTestId('map-swipe-slider').press('PageDown')
  return { layers: ['sentinel-context', 'sentinel-scene'] }
}
