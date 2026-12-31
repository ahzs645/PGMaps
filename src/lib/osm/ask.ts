/** The question for a square of any kind, and what to make of its answer. Pure and DOM-free. */
import { placesQuery, readPlaces } from './places'
import type { SquareAt } from './squares'
import { readTransit, transitQuery } from './transit'

export const questionFor = ({ kind, x, y }: SquareAt) =>
  kind === 'place' ? placesQuery({ kind, x, y }) : transitQuery({ kind, x, y })

export const readSquare = ({ kind }: SquareAt, answer: unknown) =>
  kind === 'place' ? readPlaces(answer) : readTransit(answer)
