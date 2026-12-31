/**
 * Lifts the packaged network calls uncertain that have since been checked on Floors 1 to 3: the shaft is on
 * every floor of the reference drawing, and each landing is at the height of the floor in front of it. Floor 3
 * of Building 06 is 1.7 m above the other buildings', which is what the network took for a conflict. No DOM.
 */
import confirmed from './confirmed-lifts.json'

const settled = new Set(confirmed.map((name) => name + ' has a floor conflict in the source.'))
/** Said of the whole campus when any lift on the way is uncertain. Those above are all of them. */
const unconfirmed = 'Access from the main campus depends on a lift with an unconfirmed landing.'

/** A trip's warnings without those about a lift that has been checked. */
export const withoutConfirmed = (warnings: readonly string[]) =>
  warnings.filter((text) => ![...settled, unconfirmed].some((start) => text.startsWith(start)))
