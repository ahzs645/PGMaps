import { useAtomValue } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { useNow } from '@/components/ui/light-conditions'
import { useRead } from '@/lib/state/web/hooks'
import { GATE_SHOP, gateIsOpen, momentOf, readGateChoice, type GateChoice } from '../gates'
import { officesAtom } from './web'

const key = 'pgmaps-campus-gate'
/** Whether the folding gate of the Bookstore is shut on the map and on a walk, remembered in this browser. */
export const gateAtom = Atom.writable(
  (): GateChoice => {
    try {
      return readGateChoice(localStorage.getItem(key))
    } catch {
      return 'hours'
    }
  },
  (ctx, next: GateChoice) => {
    try {
      localStorage.setItem(key, next)
    } catch {
      // It still holds until the page is left.
    }
    ctx.setSelf(next)
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:gate'))

const useShopHours = () => useRead(officesAtom).data?.group(GATE_SHOP)?.hours
/** Whether it is open now, on the map and on a walk. */
export function useGateNow() {
  const choice = useAtomValue(gateAtom)
  const now = useNow(choice === 'hours')
  return gateIsOpen(choice, useShopHours(), now)
}
/** Whether it was open when a photo was taken. */
export const useGateThen = (choice: GateChoice, time: string | undefined) =>
  gateIsOpen(choice, useShopHours(), momentOf(time))
