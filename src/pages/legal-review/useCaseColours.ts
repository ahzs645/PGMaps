import { useSyncExternalStore } from 'react'
import { CASE_FALLBACK, CASE_TOKENS, tokenColour, type CaseColourKey } from './colors'

/**
 * The case colours as concrete values for the map, read from the status tokens on the root
 * element and read again when the theme or the colour mode changes there (a class, an inline
 * style or a data attribute), as the toolkit's selection colour is.
 */
function read(): Record<CaseColourKey, string> {
  const style = getComputedStyle(document.documentElement)
  return Object.fromEntries(
    (Object.keys(CASE_TOKENS) as CaseColourKey[]).map((k) => [
      k,
      tokenColour(style.getPropertyValue(CASE_TOKENS[k])) ?? CASE_FALLBACK[k],
    ]),
  ) as Record<CaseColourKey, string>
}

let current: Record<CaseColourKey, string> | null = null
let key = ''
const listeners = new Set<() => void>()
let observer: MutationObserver | null = null

function refresh() {
  const next = read()
  const nextKey = JSON.stringify(next)
  if (nextKey === key) return false
  current = next
  key = nextKey
  return true
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!observer) {
    refresh()
    observer = new MutationObserver(() => {
      if (refresh()) listeners.forEach((notify) => notify())
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme', 'data-interface-theme'],
    })
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size && observer) {
      observer.disconnect()
      observer = null
    }
  }
}

const snapshot = () => {
  if (!current) refresh()
  return current!
}

export const useCaseColours = () => useSyncExternalStore(subscribe, snapshot, () => CASE_FALLBACK)
