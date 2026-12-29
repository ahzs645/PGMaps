import type { AreaMeasure, AreaMeasureSet } from '@/lib/areaMeasures/areaMeasures'
import { TRAVELLERS } from './travellers'

const WITH: Record<string, { words: string; short: string }> = {
  wheelchair: { words: 'in a manual wheelchair', short: 'wheelchair' },
  powered: { words: 'in a power chair or on a scooter', short: 'power chair' },
  pram: { words: 'with a stroller, walker or cane', short: 'stroller' },
}

const paths: AreaMeasure[] = TRAVELLERS.flatMap(({ id, grade, width }): AreaMeasure[] => {
  const { words, short } = WITH[id]
  return [
    {
      key: `${id}.barrier`,
      label: `Sidewalks near home with a barrier ${words}`,
      shortLabel: `Barrier, ${short}`,
      description: `Share of the paths within 400 m of home that are over ${grade.barrier}% for 12 m, or under ${width.barrier} m wide.`,
      format: 'percent',
      direction: 'higherIsWorse',
      directionLabel: 'more means more barriers',
    },
    {
      key: `${id}.hard`,
      label: `Sidewalks near home that are hard or have a barrier ${words}`,
      shortLabel: `Hard, ${short}`,
      description: `Share of the paths within 400 m of home that are over ${grade.harder}% for 12 m, or under ${width.harder} m wide.`,
      format: 'percent',
      direction: 'higherIsWorse',
      directionLabel: 'more means harder going',
      parts: [`${id}.barrier`],
    },
  ]
})

export const SIDEWALK_MEASURES: AreaMeasureSet = {
  id: 'sidewalks',
  label: 'Sidewalks',
  page: '/dev/sidewalks',
  source: 'PGMaps Sidewalks',
  freshness: 'City sidewalks, 2024 ground heights, 2017 survey on foot',
  caveat:
    'Worked out by PGMaps from the city’s sidewalks and measured ground. It covers slope and width, not curbs, cracks or snow. Shares leave out paths that could not be measured, and homes with under 100 m of path or main street nearby, or 500 m of surveyed path, have none. The survey is from 2017, and some of what it found will have been fixed.',
  boundarySource: 'census',
  boundaryLevels: ['da', 'db'],
  requirement: 'Worked out only for Prince George’s dissemination areas and blocks (Census).',
  files: ['/data/sidewalks/prince-george-areas.json'],
  measures: [
    ...paths,
    {
      key: 'noSidewalk',
      label: 'Main streets near home with no sidewalk',
      shortLabel: 'No sidewalk',
      description: 'Share of the arterials and collectors within 400 m of home with no sidewalk on either side.',
      format: 'percent',
      direction: 'higherIsWorse',
      directionLabel: 'more means more main streets without one',
    },
    {
      key: 'pathKm',
      label: 'Kilometres of sidewalk and walkway near home',
      shortLabel: 'Sidewalk km',
      description: 'Length of the city’s sidewalks and walkways within 400 m of home.',
      format: 'count',
      direction: 'higherIsBetter',
      directionLabel: 'more means more places to walk',
    },
    {
      key: 'ramps2017',
      label: 'Curb ramps missing or poor near home, 2017, per km surveyed',
      shortLabel: 'Poor ramps 2017',
      description:
        'Places within 400 m of home where the city’s 2017 survey found no curb ramp or one below standard, for each km of path it walked there.',
      format: 'count',
      direction: 'higherIsWorse',
      directionLabel: 'more means more ramps to fix',
    },
    {
      key: 'blocked2017',
      label: 'Poles and signs in the way near home, 2017, per km surveyed',
      shortLabel: 'In the way 2017',
      description:
        'Poles, signs and hydrants within 400 m of home that the city’s 2017 survey found in the way, for each km of path it walked there.',
      format: 'count',
      direction: 'higherIsWorse',
      directionLabel: 'more means more in the way',
    },
  ],
}
