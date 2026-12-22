import { Atom } from 'effect/reactivity'
import { decodeReliefLens, type ReliefLensState } from '@/features/relief-lens/reliefLensState'

/** Everything the page's controls change; the link's own state is put in when the page mounts. */
export const lensAtom = Atom.make<ReliefLensState>(decodeReliefLens(null)).pipe(
  Atom.keepAlive,
  Atom.withLabel('relief-lens:state'),
)
