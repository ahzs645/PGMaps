// The Brazil page's day and night, a canvas repainted in place as the story's clock moves. The actions step to the next
// scene, which moves the camera and the clock, then drag the hour to the evening.
//   --url 'http://127.0.0.1:42320/dev/brazil-infrastructure?view=story&scene=2'
//   --layer brazil-daylight --host /data/brazil-infrastructure/
// Measured with reduced motion, as the lines are (brazil-infrastructure.mjs), and from the start: with the dashes
// running the style is never settled long enough for the script to find the map.
export const beforeMap = ({ page }) => page.emulateMedia({ reducedMotion: 'reduce' })

export async function setup({ page }) {
  await page.waitForFunction(
    () =>
      window.__m.getLayer('brazil-daylight') &&
      window.__m.getLayoutProperty('brazil-daylight', 'visibility') === 'visible' &&
      window.__m.isSourceLoaded('brazil-daylight'),
    undefined,
    { timeout: 60_000 },
  )
}

const story = (page) => page.getByRole('region', { name: 'The day in scenes' })
export const actions = [
  { name: 'next-scene', run: ({ page }) => story(page).getByRole('button', { name: 'Next' }).click(), holdMs: 3000 },
  {
    name: 'last-hour',
    run: async ({ page }) => {
      await page.locator('[data-map-timeline] [role=slider]').focus()
      await page.keyboard.press('End')
    },
    holdMs: 1500,
  },
]
