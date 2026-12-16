import type { Pair } from './surveys'

/** Pinned to the same Plumas tile and acquisition so the only difference is the model. */
export const crownDemos = [
  {
    id: 'crown-fit',
    label: 'Original peaks vs fitted crowns',
    pair: [
      { flight: 1, surface: 'trees', crowns: 'original' },
      { flight: 1, surface: 'trees' },
    ],
  },
  {
    id: 'crown-shape',
    label: 'Circular vs asymmetric crowns',
    pair: [
      { flight: 1, surface: 'trees' },
      { flight: 1, surface: 'trees', crowns: 'asymmetric' },
    ],
  },
] satisfies { id: string; label: string; pair: Pair }[]

export const surveyLinks = [
  { label: 'Compare LiDAR surveys', href: '/dev/lidar/change/' },
  ...crownDemos.map(({ id, label }) => ({ label, href: '/dev/lidar/change/?demo=' + id })),
]
