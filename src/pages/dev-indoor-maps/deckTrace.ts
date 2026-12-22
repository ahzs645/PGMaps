import { fitCampus, original, pixel } from './alignment'
import type { TrailPacket, XY } from './walking'

export const originalFit = fitCampus(original)

// The walking graph is fixed to the original alignment. Follow the exposed
// Revit paving when displaying it, including after a corner adjustment.
export const deckBends: Record<string, XY> = {
  n0259: [-6.55, -49.65], // inside the 08 parapet
  n0315: [-22.02, 48.93], // L18 enters the deck north of the 07 lecture theatre
  n0314: [-19.28, 45.6],
  n0313: [-8.53, 42.45],
  n0330: [0.03, 101.76], // south approach, outside the 06 lobby
  n0331: [6.6, 93.8],
  n0332: [12.1, 98.55],
}
// Intermediate points affect only the line, without creating routing nodes.
export const deckCorners: Record<string, XY[]> = {
  e0236: [[15.60226, 109.32]], // slab edge 5.85 m beyond the City outline
  e0318: [
    [10.8, 93.75],
    [11.75, 94.8],
  ], // clear the 06 vestibule and its return
}

/** Lines round the lecture theatres and the 06 lobby for trips and flat maps, where no model draws the deck. */
export function deckTraces({ edges, nodes }: Pick<TrailPacket, 'edges' | 'nodes'>) {
  const place = ([x, z]: XY) => originalFit.forward(pixel(x, z)) as XY
  const at = (node: string) => (deckBends[node] ? place(deckBends[node]) : nodes[node].coordinate)
  return new Map(
    edges
      .filter(({ from, to }) => deckBends[from] || deckBends[to])
      .map(({ id, from, to }) => [id, [at(from), ...(deckCorners[id] ?? []).map(place), at(to)]]),
  )
}
