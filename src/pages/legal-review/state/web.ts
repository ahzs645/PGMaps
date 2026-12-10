/**
 * The legal review tool's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**): the browser's
 * review store, given to the portable atoms through `ToolState`, and the case colours, which read the page's status
 * tokens from the document. Everything else in `state/` is portable.
 */
import { useAtomValue } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { CASE_FALLBACK, CASE_TOKENS, tokenColour, type CaseColourKey } from '../colors'
import { storeReview } from '../store'
import { reviewStoreAtom, type ReviewStore } from './review'

const browserStore: ReviewStore = { keep: storeReview }

/** The browser's bindings, as `ToolState`'s initial values. */
export const reviewWebBindings = [[reviewStoreAtom, browserStore]] as const

/** The case colours as concrete values, read from the status tokens on the root element. */
export function readCaseColours(): Record<CaseColourKey, string> {
  const style = getComputedStyle(document.documentElement)
  return Object.fromEntries(
    (Object.keys(CASE_TOKENS) as CaseColourKey[]).map((k) => [
      k,
      tokenColour(style.getPropertyValue(CASE_TOKENS[k])) ?? CASE_FALLBACK[k],
    ]),
  ) as Record<CaseColourKey, string>
}

/**
 * The case colours for the map, read again when the theme or the colour mode changes on the root element (a class, an
 * inline style or a data attribute), as the toolkit's selection colour is. The observer runs only while something
 * reads the colours, and a change that leaves every colour the same updates nothing.
 */
export const caseColoursAtom = Atom.make((get) => {
  const first = readCaseColours()
  let key = JSON.stringify(first)
  const observer = new MutationObserver(() => {
    const next = readCaseColours()
    const nextKey = JSON.stringify(next)
    if (nextKey === key) return
    key = nextKey
    get.setSelf(next)
  })
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'style', 'data-theme', 'data-interface-theme'],
  })
  get.addFinalizer(() => observer.disconnect())
  return first
}).pipe(Atom.withLabel('legal-review:case-colours'))

export const useCaseColours = () => useAtomValue(caseColoursAtom)
