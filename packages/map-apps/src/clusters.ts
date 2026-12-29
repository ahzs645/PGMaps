/**
 * How far apart numbered circles are kept on both clients. A ring is up to 48 px across, and a group
 * is drawn at the middle of its records, so it can sit much nearer to the next one than the distance
 * they were grouped at. At 46 px one ring in twenty touched another over the published maps, and at 68
 * two groups of wells still did with the whole province in view; at 84 hardly any do at any zoom.
 */
export const clusterRadius = 84

/** For one plain colour, small enough to stay apart at that distance: up to 25 px from the middle. */
export const circleClusters = {
  clusterRadius,
  clusterSizes: [16, 20, 25] as [number, number, number],
}

/** Litter reports lie in lines along the streets, which draws neighbouring rings closest together. */
export const litterClusters = { clusterRadius: 100, clusterMaxZoom: 16 } as const
