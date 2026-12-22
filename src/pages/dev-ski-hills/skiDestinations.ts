/** Trail maps and their matching simulator packages, shared by the website and Field. */
export const skiDestinations = {
  revelstoke: {
    id: 'revelstoke',
    name: 'Revelstoke Mountain Resort',
    place: 'Revelstoke, BC',
    // How hard the slopes are shaded, 0 to 1. Steeper ground needs less.
    shading: 0.24,
    exaggeration: 1.5,
    // The terrain layers' elevation band to start with: about the alpine, above the trees. Approximate, read
    // from the hill's own heights (514 to 2,326 m) and the usual treeline of the Columbia Mountains, not surveyed.
    terrainBand: { minElevation: 1900, maxElevation: 2350, label: 'alpine, above about 1,900 m (approximate)' },
    // Its trail map tells skiers to stay in bounds; past it is backcountry.
    boundarySign: 'not-patrolled',
    ride: { package: 'revelstoke', forest: 'ICH' },
  },
  hart: {
    id: 'hart',
    name: 'Hart Ski Hill',
    place: 'Prince George, BC',
    shading: 0.5,
    // A small hill needs more for its slopes to read as slopes.
    exaggeration: 2.5,
    // A 50 m hill far below any treeline (712 to 760 m): the band spans the whole hill, so its rise reads as colour.
    terrainBand: { minElevation: 700, maxElevation: 775, label: 'the whole hill, base to top' },
    boundarySign: 'plain',
    ride: { package: 'hart-highlands', forest: 'SBS' },
  },
} as const

export type SkiId = keyof typeof skiDestinations
export type BoundarySign = (typeof skiDestinations)[SkiId]['boundarySign']
