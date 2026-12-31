// The city poster's own map (/dev/poster): follow its water, then change what the style shows.
// With --no-isolate, since a theme change replaces every colour the isolation would hide.
export async function setup() {}

const press = (name) => ({
  name: name.toLowerCase().replace(/[^a-z]+/g, '-'),
  holdMs: 1500,
  run: ({ page }) => page.getByRole('button', { name: new RegExp(`^${name}`) }).click(),
})

export const actions = [press('Noir & gold'), press('Atlas'), press('Finest')]
