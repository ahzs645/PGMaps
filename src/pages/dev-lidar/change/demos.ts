import type { Flight, Pair, View } from './surveys'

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

// Keep the image date and the structural survey explicit even when they share a year.
function scene(flight: Flight, image: string): View {
  return { surface: 'landscape', flight, image }
}

export const timeDemos = [
  {
    id: 'seasonal',
    label: 'Seasonal',
    pair: [scene(0, '2018-07-24'), scene(0, '2018-09-27')],
    note: 'Summer to fall 2018. Both Sentinel-2 images use the same July LiDAR. Only the imagery changes.',
  },
  {
    id: 'harvest',
    label: 'Harvest',
    pair: [scene(0, '2018'), { ...scene(0, '2018'), harvest: true }],
    note: 'Simulated 1 ha harvest. Both sides keep the original imagery and LiDAR. Only stems inside the square are removed.',
  },
  {
    id: 'wildfire',
    label: 'Wildfire',
    pair: [scene(0, '2021-06-18'), scene(1, '2021-09-21')],
    note: 'June and September 2021 bracket the July burn. LiDAR spans 2018 to 2021, so other changes can also appear.',
  },
  {
    id: 'recovery',
    label: 'Recovery',
    pair: [scene(1, '2021-09-21'), scene(1, '2022-07-13')],
    note: 'After the fire to the next summer. Both sides use November 2021 LiDAR. Greening can include seasonal change.',
  },
] satisfies { id: string; label: string; pair: Pair; note: string }[]

export function timeDemoFor(pair: Pair) {
  const matches = (v: View, p: View) =>
    p.surface === v.surface && p.flight === v.flight && p.image === v.image && !!p.harvest === !!v.harvest
  return timeDemos.find(
    ({ pair: [a, b] }) => (matches(a, pair[0]) && matches(b, pair[1])) || (matches(a, pair[1]) && matches(b, pair[0])),
  )
}

export const surveyLinks = [
  { label: 'Compare LiDAR surveys', href: '/dev/lidar/change/' },
  { label: 'Walk a LiDAR hectare', href: '/dev/lidar/walk/' },
  { label: 'Before and after wildfire', href: '/dev/lidar/change/?demo=wildfire' },
  ...crownDemos.map(({ id, label }) => ({ label, href: '/dev/lidar/change/?demo=' + id })),
]
