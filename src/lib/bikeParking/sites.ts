/** Chooses where bike parking goes. No DOM and no files: the builder and the tests hand it walking distances. */
export type Doors = {
  /** How many trips each door draws beside the others. */
  weight: number[]
  /** Metres on foot from each possible site to each door. */
  metres: Float64Array[]
}

/** How much of a door's trade a site this far away serves: all of it up to `near` metres, none from `far`. */
export const served = (metres: number, near: number, far: number) =>
  metres <= near ? 1 : metres >= far ? 0 : (far - metres) / (far - near)

export type Walk = { near: number; far: number }

/** Share of the doors' trade served by the nearest of the sites. */
export function coverage({ weight, metres }: Doors, sites: number[], { near, far }: Walk) {
  let [sum, all] = [0, 0]
  weight.forEach((part, door) => {
    all += part
    sum += part * sites.reduce((best, site) => Math.max(best, served(metres[site][door], near, far)), 0)
  })
  return all ? sum / all : 0
}

/**
 * Adds `count` sites to the ones `held` that together serve the most: one at a time, then moving each while that
 * helps, since the best place for one is seldom one of the best three.
 */
export function chooseSites(doors: Doors, held: number[], count: number, walk: Walk): number[] {
  const chosen: number[] = []
  const best = (others: number[]) => {
    let [top, score] = [-1, -1]
    for (let site = 0; site < doors.metres.length; site++) {
      const value = coverage(doors, [...others, site], walk)
      if (value > score + 1e-9) [top, score] = [site, value]
    }
    return { top, score }
  }
  for (let i = 0; i < count; i++) chosen.push(best([...held, ...chosen]).top)
  for (let moved = true; moved; ) {
    moved = false
    for (let i = 0; i < count; i++) {
      const others = [...held, ...chosen.filter((_, j) => j !== i)]
      const { top, score } = best(others)
      if (score > coverage(doors, [...others, chosen[i]], walk) + 1e-9) {
        chosen[i] = top
        moved = true
      }
    }
  }
  // The one that serves the most alone comes first.
  const alone = (site: number) => coverage(doors, [...held, site], walk)
  return chosen.sort((a, b) => alone(b) - alone(a))
}
