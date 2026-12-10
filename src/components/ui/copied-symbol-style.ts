/**
 * The look last copied on this page, for pasting onto another layer (`SymbolStyleEditor`'s Copy
 * look and Paste look). An atom of the web app's registry (`docs/state-atoms.md`, **Stores**), so a
 * look copied in one tool pastes in another; kept in memory only, never in a project or this browser.
 */
import { Atom } from 'effect/reactivity'
import { symbolStyleIsEmpty, type SymbolStyle } from '@/lib/mapSheet/symbolStyle'
import { appRegistry, useAppAtomValue } from '@/lib/state/web/appRegistry'

export const copiedSymbolStyleAtom = Atom.make<SymbolStyle | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel('pgmaps:copied-symbol-style'),
)

/** Copies a look; an empty look (or none) clears what was copied. */
export function copySymbolStyle(style: SymbolStyle | null): void {
  appRegistry.set(copiedSymbolStyleAtom, style && !symbolStyleIsEmpty(style) ? { ...style } : null)
}

/** The look copied, live. */
export const useCopiedSymbolStyle = (): SymbolStyle | null => useAppAtomValue(copiedSymbolStyleAtom)
