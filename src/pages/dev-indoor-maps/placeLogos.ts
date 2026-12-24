const logos = import.meta.glob<string>('./logos/*.{svg,webp}', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
})

/** Where a group's logo is. `small` prefers a `-mark` file, the logo's own symbol, for where its words are too small. */
export function logoUrl(name: string | undefined, small = false): string | undefined {
  const file = './logos/' + name
  return name ? (small && logos[file + '-mark.svg']) || logos[file + '.svg'] || logos[file + '.webp'] : undefined
}

/** Every logo a group or a place can have. A `-mark` file only goes with one. */
export const logoNames = Object.keys(logos)
  .map((path) => path.replace(/^.*\/|\.\w+$/g, ''))
  .filter((name) => !name.endsWith('-mark'))
