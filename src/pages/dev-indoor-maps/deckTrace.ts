import { fitCampus, original } from './alignment'
import type { XY } from './walking'

export const originalFit = fitCampus(original)

// Intermediate points affect only the line on the deck, without creating routing nodes.
export const deckCorners: Record<string, XY[]> = {
  e0236: [[15.60226, 109.32]], // slab edge 5.85 m beyond the City outline
}
