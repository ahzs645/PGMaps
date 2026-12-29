/**
 * The long builders of a floor (`…Steps`) are generators that stop here and there. The map runs one a few milliseconds
 * at a time (`state/mainFloor.ts`), and what cannot wait runs it in one go. A pause changes nothing in the result.
 *
 * After this many corners, which are 1,024 triangles, a run over a drawing pauses.
 */
export const PAUSE = 3072
