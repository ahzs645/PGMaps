/** Trail maps and their matching simulator packages, shared by the website and Field. */
export const skiDestinations = {
  revelstoke: {
    id: 'revelstoke',
    name: 'Revelstoke Mountain Resort',
    place: 'Revelstoke, BC',
    ride: { package: 'revelstoke', forest: 'ICH' },
  },
  hart: {
    id: 'hart',
    name: 'Hart Ski Hill',
    place: 'Prince George, BC',
    ride: { package: 'hart-highlands', forest: 'SBS' },
  },
} as const

export type SkiId = keyof typeof skiDestinations
