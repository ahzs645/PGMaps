import { Atom } from 'effect/reactivity'

/** Something the campus model shows that can be left out, remembered in this browser. It shows unless it was turned off. */
const shownAtom = (what: string) => {
  const key = `pgmaps-campus-${what}`
  return Atom.writable(
    () => {
      try {
        return localStorage.getItem(key) !== 'off'
      } catch {
        return true
      }
    },
    (ctx, on: boolean) => {
      try {
        if (on) localStorage.removeItem(key)
        else localStorage.setItem(key, 'off')
      } catch {
        // It still holds until the page is left.
      }
      ctx.setSelf(on)
    },
  ).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:' + what))
}
export const signsShownAtom = shownAtom('signs')
export const fencesShownAtom = shownAtom('fences')
