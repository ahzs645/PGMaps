/**
 * A tile layer's choices (`TilesAccess`) as the gallery keeps them: the stored style is the picked options, one
 * `choice=option` pair a choice joined by `&` in the layer's order, read back tolerantly (a choice or option the
 * layer no longer has takes its first). Also every layer's default and known styles, whatever its kind. DOM and
 * network free.
 */
import type { GalleryAccess, TilesAccess } from './types'

/** The picked option of each choice, by choice id; a missing or unknown one is the choice's first. */
export function tileValues(access: TilesAccess, style: string): Record<string, string> {
  const stored = new Map(
    style
      .split('&')
      .map((pair) => pair.split('='))
      .filter((pair): pair is [string, string] => pair.length === 2),
  )
  return Object.fromEntries(
    access.choices.map((choice) => {
      const value = stored.get(choice.id)
      return [choice.id, choice.options.some((o) => o.id === value) ? value! : choice.options[0].id]
    }),
  )
}

/** The stored style of these picks, in the layer's order. */
export function tileStyle(access: TilesAccess, values: Readonly<Record<string, string>>): string {
  const full = tileValues(access, access.choices.map((c) => `${c.id}=${values[c.id] ?? ''}`).join('&'))
  return access.choices.map((c) => `${c.id}=${full[c.id]}`).join('&')
}

/** The tile template MapLibre fills in, with the picked options in place. */
export function tilesUrl(access: TilesAccess, style: string): string {
  const values = tileValues(access, style)
  return access.choices.reduce((url, choice) => url.split(`{${choice.id}}`).join(values[choice.id]), access.url)
}

/** The picked options as a person reads them: "Hybrid spruce · Mesic (C4) · 2041–2060". */
export function tileStyleLabel(access: TilesAccess, style: string): string {
  const values = tileValues(access, style)
  return access.choices.map((c) => c.options.find((o) => o.id === values[c.id])!.label).join(' · ')
}

/** A new layer's style: its first style, or each choice's first option. */
export function defaultStyle(access: GalleryAccess): string {
  return access.kind === 'tiles' ? tileStyle(access, {}) : access.styles[0].id
}

/** Whether a stored style is one the layer still has. */
export function knownStyle(access: GalleryAccess, style: string): boolean {
  return access.kind === 'tiles'
    ? tileStyle(access, tileValues(access, style)) === style
    : access.styles.some((s) => s.id === style)
}
