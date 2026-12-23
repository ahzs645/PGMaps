// The trip planner's layers over its finished trip: a WMS drawn in the page's own style, and the hours of a
// forecast (a source swap). TRIP_LAYER picks one: burns (default) or temperature.
//   --url 'http://127.0.0.1:42320/dev/trip-planner?layers=burns' --host openmaps.gov.bc.ca
//   TRIP_LAYER=temperature … --url 'http://127.0.0.1:42320/dev/trip-planner?layers=temperature' --host geo.weather.gc.ca
const layer = process.env.TRIP_LAYER ?? 'burns'

export async function setup({ page }) {
  // Reduced motion shows the legs without their search, so the camera is the measurement's alone.
  await page.getByText('Trip ends').waitFor({ timeout: 60_000 })
  await page.waitForTimeout(8000)
  return { layers: [`trip-${layer}`, `trip-${layer}-handoff`] }
}

export const actions =
  layer === 'temperature'
    ? [
        {
          name: 'next-hours',
          run: async ({ page }) => {
            for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /next/i }).first().click()
          },
          holdMs: 6000,
        },
      ]
    : [
        {
          name: 'other-years',
          run: async ({ page }) => {
            await page.locator('[data-select-trigger]', { hasText: 'years' }).first().click()
            await page.getByRole('listbox').last().getByRole('option').last().click()
          },
          holdMs: 6000,
        },
      ]
