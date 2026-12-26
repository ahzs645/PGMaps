import { Atom } from 'effect/reactivity'

/** Something the campus model shows that can be left out, remembered in this browser. It is left out until it is turned on. */
const shownAtom = (what: string) => {
  const key = `pgmaps-campus-${what}`
  return Atom.writable(
    () => {
      try {
        return localStorage.getItem(key) === 'on'
      } catch {
        return false
      }
    },
    (ctx, on: boolean) => {
      try {
        if (on) localStorage.setItem(key, 'on')
        else localStorage.removeItem(key)
      } catch {
        // It still holds until the page is left.
      }
      ctx.setSelf(on)
    },
  ).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:' + what))
}
export const signsShownAtom = shownAtom('signs')
export const fencesShownAtom = shownAtom('fences')
