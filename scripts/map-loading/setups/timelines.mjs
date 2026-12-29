// The timelines page over Esri Wayback (/dev/timelines?timeline=loaded-track): follow the
// release on the map through the gestures, then step to earlier releases as the arrow keys do.
export async function setup({ page }) {
  // The scrubber lists the releases that change the spot once Wayback has answered.
  await page.getByRole('button', { name: /that change here$/ }).waitFor({ timeout: 60_000 })
}

const step = (name, key) => ({
  name,
  holdMs: 2000,
  async run({ page }) {
    await page.getByRole('slider', { name: 'Loaded track timeline' }).press(key)
  },
})

export const actions = [step('earlier', 'ArrowLeft'), step('earlier-again', 'ArrowLeft'), step('back', 'ArrowRight')]
