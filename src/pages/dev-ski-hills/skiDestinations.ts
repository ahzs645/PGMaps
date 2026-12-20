/** Trail maps and their matching simulator packages, shared by the website and Field. */
export const skiDestinations = {
  revelstoke: {
    id: 'revelstoke',
    name: 'Revelstoke Mountain Resort',
    place: 'Revelstoke, BC',
    // How hard the slopes are shaded, 0 to 1. Steeper ground needs less.
    shading: 0.24,
    exaggeration: 1.5,
    ride: { package: 'revelstoke', forest: 'ICH' },
  },
  hart: {
    id: 'hart',
    name: 'Hart Ski Hill',
    place: 'Prince George, BC',
    shading: 0.5,
    // A small hill needs more for its slopes to read as slopes.
    exaggeration: 2.5,
    ride: { package: 'hart-highlands', forest: 'SBS' },
  },
} as const

export type SkiId = keyof typeof skiDestinations
