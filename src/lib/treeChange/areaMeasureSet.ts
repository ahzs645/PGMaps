import type { AreaMeasureSet } from '@/lib/areaMeasures/areaMeasures'

export const TREE_MEASURES: AreaMeasureSet = {
  id: 'treeChange',
  label: 'Tree change',
  page: '/dev/tree-change',
  source: 'PGMaps Tree change',
  freshness: 'LiDAR surveys, summer 2019 and July 2024',
  caveat:
    'Measured by PGMaps from two LiDAR surveys. Canopy is anything 3 m or higher that is not a building, wire or pole, added up by hectare, so a small yard takes in its neighbours. It does not say why trees went.',
  boundarySource: 'census',
  boundaryLevels: ['da', 'db'],
  requirement: 'Worked out only for Prince George’s dissemination areas and blocks (Census).',
  files: ['/data/trees/prince-george-areas.json'],
  measures: [
    {
      key: 'canopy',
      label: 'Tree canopy near home, 2024',
      shortLabel: 'Canopy 2024',
      description: 'Share of the land within 400 m of home under trees 3 m or higher in July 2024.',
      format: 'percent',
      direction: 'higherIsBetter',
      directionLabel: 'more means more trees',
    },
    {
      key: 'canopy2019',
      label: 'Tree canopy near home, 2019',
      shortLabel: 'Canopy 2019',
      description: 'Share of the land within 400 m of home under trees 3 m or higher in summer 2019.',
      format: 'percent',
      direction: 'higherIsBetter',
      directionLabel: 'more means more trees',
    },
    {
      key: 'change',
      label: 'Change in tree canopy near home, 2019 to 2024',
      shortLabel: 'Canopy change',
      description: 'Points of canopy gained or lost within 400 m of home. Below zero is a loss.',
      format: 'percent',
      direction: 'higherIsBetter',
      directionLabel: 'more means canopy grew, below zero that it shrank',
      parts: ['lost', 'gained'],
    },
    {
      key: 'lost',
      label: 'Land near home that lost its trees, 2019 to 2024',
      shortLabel: 'Canopy lost',
      description: 'Share of the land within 400 m of home under trees in 2019 and not in 2024.',
      format: 'percent',
      direction: 'higherIsWorse',
      directionLabel: 'more means more canopy lost',
    },
    {
      key: 'gained',
      label: 'Land near home that gained trees, 2019 to 2024',
      shortLabel: 'Canopy gained',
      description:
        'Share of the land within 400 m of home under trees in 2024 and not in 2019. Much of it is young growth.',
      format: 'percent',
      direction: 'higherIsBetter',
      directionLabel: 'more means more canopy gained',
    },
  ],
}
