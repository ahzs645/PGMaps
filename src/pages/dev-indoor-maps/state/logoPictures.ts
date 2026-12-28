import { useCallback } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import type { LogoSize } from '../logoSizes'
import { logoNames, logoUrl, type LogoOverlay } from '../placeLogos'

/** The logos changed in the campus editor, while it is open. Everything that shows a logo looks here first. */
export const logoOverlayAtom = Atom.make<LogoOverlay>({}).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:logo-overlay'),
)
/** The logos to choose from, with the ones added in the editor. */
export const logoNamesAtom = Atom.make((get) =>
  [...new Set([...logoNames, ...Object.keys(get(logoOverlayAtom))])].sort(),
).pipe(Atom.withLabel('indoor-maps:logo-names'))

export function useLogoUrl() {
  const changed = useAtomValue(logoOverlayAtom)
  return useCallback((name: string | undefined, size?: LogoSize) => logoUrl(name, size, changed), [changed])
}
