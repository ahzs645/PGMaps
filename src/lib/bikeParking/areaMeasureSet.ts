import type { AreaMeasure, AreaMeasureSet } from '@/lib/areaMeasures/areaMeasures'

/** The longest ride looked for, in minutes: `limitMinutes` in the city's City access configuration. */
export const LONGEST_RIDE = 90

/** By the centres' ids in the city's file. New ones go in a set after this one. */
const CENTRES: [id: string, name: string, short: string][] = [
  ['downtown', 'downtown', 'Downtown'],
  ['unbc', 'UNBC', 'UNBC'],
  ['cnc', 'CNC', 'CNC'],
  ['hospital', 'the hospital', 'Hospital'],
]

const ride = (key: string, to: string, short: string): AreaMeasure => ({
  key,
  label: `Minutes by calm cycling to bike parking ${to}`,
  shortLabel: `Ride, ${short}`,
  description: `A calm ride to the nearest of the first three sites suggested there. ${LONGEST_RIDE} means ${LONGEST_RIDE} minutes or more.`,
  format: 'minutes',
  direction: 'higherIsWorse',
  directionLabel: 'more minutes means a longer ride',
  cap: LONGEST_RIDE,
})

export const BIKE_PARKING_MEASURES: AreaMeasureSet = {
  id: 'bikeParking',
  label: 'Bike parking',
  page: '/dev/bike-parking',
  source: 'PGMaps Bike parking',
  freshness: 'October 2026 streets, 2021 census',
  caveat:
    'Worked out by PGMaps for sites it suggests: none of them is built. It says how far a ride is on calm streets, not how many people ride.',
  boundarySource: 'census',
  boundaryLevels: ['da', 'db'],
  requirement: 'Worked out only for Prince George’s dissemination areas and blocks (Census).',
  files: ['/data/bike-parking/prince-george-areas.json'],
  measures: [
    {
      ...ride('nearest', '', 'nearest'),
      label: 'Minutes by calm cycling to the nearest suggested bike parking',
      description: `A calm ride to the nearest of the first sites suggested downtown, at UNBC, at CNC and at the hospital. ${LONGEST_RIDE} means ${LONGEST_RIDE} minutes or more.`,
      parts: CENTRES.map(([id]) => id),
    },
    ...CENTRES.map(([id, name, short]) => ride(id, id === 'downtown' ? name : `at ${name}`, short)),
  ],
}
