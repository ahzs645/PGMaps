/** An invented road trip through two provinces, to try the page with. The places are real, the prices are made up. */
import { emptyWork, readTripOptions, type LngLat, type TripOptions } from './model'

const PLACES: Record<string, { name: string; area: string; at: LngLat; kind: 'stay' | 'sight' }> = {
  kamloops: { name: 'Kamloops motel', area: 'Kamloops', at: [-120.3273, 50.6745], kind: 'stay' },
  clearwater: { name: 'Clearwater cabin', area: 'Clearwater', at: [-120.0381, 51.651], kind: 'stay' },
  jasper: { name: 'Jasper lodge', area: 'Jasper', at: [-118.0814, 52.8737], kind: 'stay' },
  golden: { name: 'Golden guesthouse', area: 'Golden', at: [-116.9631, 51.2961], kind: 'stay' },
  revelstoke: { name: 'Revelstoke hotel', area: 'Revelstoke', at: [-118.1957, 50.9981], kind: 'stay' },
}

const NIGHTS = [
  { id: 'kamloops', day: 0, nights: 1, price: 120 },
  { id: 'clearwater', day: 1, nights: 2, price: 280 },
  { id: 'jasper', day: 3, nights: 2, price: 420 },
  { id: 'golden', day: 5, nights: 1, price: 150 },
  { id: 'revelstoke', day: 6, nights: 1, price: 165 },
]

const each = (label: string, amount: number) => [{ label, amount }]

export const roadTripSample = (): TripOptions =>
  readTripOptions({
    format: 'trip-options',
    version: 1,
    id: 'sample-road-trip',
    title: 'Mountain road trip (example)',
    description: 'An invented trip to try the page with. The prices are made up.',
    startDate: '2030-07-06',
    dayCount: 8,
    party: 2,
    currency: 'CAD',
    byCar: true,
    generator: 'src/lib/tripOptions/roadTripSample.ts',
    places: PLACES,
    areas: [
      { name: 'Kamloops', within: 'British Columbia' },
      { name: 'Clearwater', within: 'British Columbia' },
      { name: 'Jasper', within: 'Alberta' },
      { name: 'Golden', within: 'British Columbia' },
      { name: 'Revelstoke', within: 'British Columbia' },
    ],
    decisions: NIGHTS.map(({ id, day, nights, price }) => ({
      id,
      title: `${PLACES[id].area}, ${nights === 1 ? '1 night' : `${nights} nights`}`,
      kind: 'stay',
      day,
      nights,
      area: PLACES[id].area,
      options: [
        {
          id: 'room',
          title: PLACES[id].name,
          sleeps: 2,
          place: id,
          at: PLACES[id].at,
          costs: [{ category: 'Lodging', label: PLACES[id].name, amount: price, basis: 'estimate' }],
        },
      ],
    })),
    things: [
      {
        id: 'helmcken',
        title: 'Helmcken Falls',
        category: 'Outdoors',
        minutes: 180,
        areas: ['Clearwater'],
        at: [-120.1787, 51.9575],
        summary: 'A high waterfall in Wells Gray Park, a day out from Clearwater.',
      },
      {
        id: 'maligne',
        title: 'Maligne Canyon walk',
        category: 'Outdoors',
        minutes: 150,
        areas: ['Jasper'],
        at: [-117.9945, 52.9185],
        summary: 'Bridges over a narrow gorge, close to Jasper.',
      },
      {
        id: 'robson',
        title: 'Mount Robson viewpoint',
        category: 'Outdoors',
        minutes: 60,
        onTheWay: true,
        at: [-119.231, 53.0352],
        travel: { minutes: 0 },
        rules: each('Free', 0),
        summary: 'The highest peak in the Canadian Rockies, seen from beside the highway.',
      },
      {
        id: 'icefield',
        title: 'Glacier tour',
        category: 'Outdoors',
        minutes: 150,
        onTheWay: true,
        at: [-117.2243, 52.2201],
        travel: { minutes: 0 },
        open: '10:00',
        close: '17:00',
        ahead: true,
        rules: [{ label: 'Ticket', amount: 95, basis: 'estimate' }],
        summary: 'On the ice, halfway down the parkway from Jasper.',
      },
      {
        id: 'rogers',
        title: 'Rogers Pass stop',
        category: 'Museum',
        minutes: 45,
        onTheWay: true,
        at: [-117.5203, 51.3014],
        travel: { minutes: 0 },
        summary: 'The top of the pass between Golden and Revelstoke.',
      },
    ],
    work: {
      ...emptyWork(),
      chosen: Object.fromEntries(NIGHTS.map(({ id }) => [id, 'room'])),
      placed: { helmcken: 2, maligne: 4 },
    },
  })
