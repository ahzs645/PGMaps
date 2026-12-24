import { sizeBefore, sizeEnding, type LogoSize } from './logoSizes'

const logos = import.meta.glob<string>('./logos/*.{svg,webp,png}', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
})

/** Addresses in place of the project's own while the campus editor has changes. `null` has no picture of its own. */
export type LogoOverlay = Readonly<Record<string, Partial<Record<LogoSize, string | null>>>>

/** A logo's own picture for one size, if it has one. */
export function ownLogoUrl(name: string, size: LogoSize, changed?: LogoOverlay): string | undefined {
  const now = changed?.[name]?.[size]
  if (now !== undefined) return now ?? undefined
  const file = './logos/' + name + sizeEnding[size]
  return logos[file + '.svg'] || logos[file + '.webp'] || logos[file + '.png']
}

/** Where a logo is, for the size it is shown at. A size without its own picture takes the next larger one's. */
export function logoUrl(name: string | undefined, size: LogoSize = 'page', changed?: LogoOverlay): string | undefined {
  for (let own: LogoSize | undefined = size; name && own; own = sizeBefore[own]) {
    const url = ownLogoUrl(name, own, changed)
    if (url) return url
  }
  return undefined
}

/** Every logo in the project. The ones for lists and the map only go with it. */
export const logoNames = Object.keys(logos)
  .map((path) => path.replace(/^.*\/|\.\w+$/g, ''))
  .filter((name) => !/-(mark|map)$/.test(name))
