/**
 * Light or dark: the rules the app's `ThemeProvider` and each entry page's boot script share
 * (`index.html`, `standalone/forestry-road-design/index.html`). The boot script sets the class
 * before the first paint, from the same storage key and the same three values, and puts on the
 * Appearance theme's colours as `interfaceTheme.ts` last applied them (`INTERFACE_PAINT_STORAGE_KEY`);
 * `colourScheme.test.ts` runs it against these functions, so change both together. Free of DOM access: the element and the
 * system's setting are passed in.
 */
export const COLOUR_SCHEMES = ['light', 'dark', 'system'] as const
export type ColourScheme = (typeof COLOUR_SCHEMES)[number]
export type ResolvedScheme = 'light' | 'dark'

/** Where the app keeps the choice: next-themes' key, so a choice made before the switch is kept. */
export const COLOUR_SCHEME_STORAGE_KEY = 'theme'
export const SYSTEM_DARK_QUERY = '(prefers-color-scheme: dark)'

/** A stored value, or `fallback` for nothing stored or anything else. */
export function parseColourScheme(value: string | null | undefined, fallback: ColourScheme): ColourScheme {
  return (COLOUR_SCHEMES as readonly string[]).includes(value ?? '') ? (value as ColourScheme) : fallback
}

export const resolveColourScheme = (scheme: ColourScheme, systemDark: boolean): ResolvedScheme =>
  scheme === 'system' ? (systemDark ? 'dark' : 'light') : scheme

/** What the root element carries: one of the two classes, and the matching `color-scheme`. */
export interface SchemeTarget {
  classList: { add(token: string): void; remove(...tokens: string[]): void }
  style: { colorScheme: string }
}

export function applyColourScheme(target: SchemeTarget, scheme: ResolvedScheme) {
  target.classList.remove('light', 'dark')
  target.classList.add(scheme)
  target.style.colorScheme = scheme
}
