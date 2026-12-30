/**
 * An invented long weekend, to try the page with and to show how a planner becomes a trip-options file: list the
 * decisions, price one whole plan in `evaluate`, and `buildTripOptions` does the rest. Places are real, prices are not.
 */
import { buildTripOptions, type EvaluatedDay } from './build'
import type { CostItem, LngLat, TripDecision, TripJourney, TripOptions, TripPlace } from './model'

const AREA = 'Barkerville and Bowron'
const PLACES: Record<string, TripPlace> = {
  pg: { name: 'Prince George', at: [-122.7497, 53.9171], kind: 'sight', area: 'Prince George' },
  quesnel: { name: 'Quesnel', at: [-122.4926, 52.9784], kind: 'food', area: 'Quesnel' },
  wells: { name: 'Wells', at: [-121.5669, 53.1019], kind: 'sight', area: AREA },
  barkerville: { name: 'Barkerville', at: [-121.5172, 53.0661], kind: 'sight', area: AREA },
  bowron: { name: 'Bowron Lake', at: [-121.41, 53.241], kind: 'sight', area: AREA },
  stop: { name: 'Wells bus stop', at: [-121.5631, 53.1027], kind: 'station', area: AREA },
}
const at = (id: string): LngLat => PLACES[id].at
const STAYS: Record<string, { place: string; price: number; toTown: number; breakfast: boolean }> = {
  hotel: { place: 'wells', price: 180, toTown: 10, breakfast: true },
  cabin: { place: 'bowron', price: 145, toTown: 35, breakfast: false },
  campsite: { place: 'barkerville', price: 35, toTown: 5, breakfast: false },
}
const DECISIONS: TripDecision[] = [
  {
    id: 'stay',
    title: 'Where to sleep',
    kind: 'stay',
    question: 'One place for both nights: in town, by the lake, or in a tent?',
    day: 0,
    nights: 2,
    area: AREA,
    options: [
      {
        id: 'hotel',
        title: 'Small hotel in Wells',
        detail: 'Queen room',
        sleeps: 2,
        badge: 'Shortest drive',
        summary: 'Breakfast is included and Barkerville is ten minutes away.',
        place: 'wells',
        at: at('wells'),
        cancel: 'Free cancellation up to three days before',
        freeUntil: '2027-07-28',
      },
      {
        id: 'cabin',
        title: 'Cabin at Bowron Lake',
        sleeps: 6,
        unit: 'cabin',
        summary: 'On the water, with a kitchen, and a longer drive each day.',
        place: 'bowron',
        at: at('bowron'),
      },
      {
        id: 'campsite',
        title: 'Campsite near Barkerville',
        sleeps: 4,
        unit: 'site',
        summary: 'The least money, if it does not rain.',
        place: 'barkerville',
        at: at('barkerville'),
      },
    ],
  },
  {
    id: 'saturday',
    title: 'Saturday',
    kind: 'activity',
    question: 'The historic town all day, or half a day and a paddle?',
    day: 1,
    options: [
      { id: 'town', title: 'All day in Barkerville', at: at('barkerville') },
      { id: 'paddle', title: 'Morning in town, afternoon canoe', at: at('bowron') },
    ],
  },
  {
    id: 'show',
    title: 'Theatre show',
    kind: 'activity',
    day: 1,
    appliesWhen: { decision: 'saturday', options: ['town'] },
    options: [
      { id: 'no', title: 'Skip it' },
      { id: 'yes', title: 'Afternoon show' },
    ],
  },
]

const clock = (minutes: number) =>
  [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, '0')).join(':')

/** The journeys each day can use, from and to by road. */
const ROADS = [
  { from: 'pg', to: 'wells', minutes: 150, km: 200, via: ['quesnel'] },
  { from: 'pg', to: 'bowron', minutes: 175, km: 228, via: ['quesnel', 'wells'] },
  { from: 'pg', to: 'barkerville', minutes: 155, km: 206, via: ['quesnel', 'wells'] },
  { from: 'wells', to: 'barkerville', minutes: 10, km: 8, via: [] },
  { from: 'bowron', to: 'barkerville', minutes: 35, km: 28, via: [] },
]

/** Another way to go that no day uses, to compare with the drive. */
const SHUTTLE: TripJourney = {
  from: 'wells',
  to: 'barkerville',
  minutes: 27,
  title: 'Shuttle bus',
  fare: 6,
  departures: ['09:30', '11:30', '13:30', '15:30'],
  note: 'Saturdays in summer.',
  steps: [
    { mode: 'walk', label: 'Walk to the stop', minutes: 5 },
    { mode: 'wait', label: 'Be there early', minutes: 10 },
    {
      mode: 'ride',
      label: 'Shuttle to Barkerville',
      minutes: 12,
      line: 'Shuttle bus',
      colour: '#9333ea',
      vehicle: 'bus',
      from: 'stop',
      to: 'barkerville',
      path: ROADS.length,
    },
  ],
}

function evaluate(chosen: Record<string, string>): EvaluatedDay[] {
  const stay = STAYS[chosen.stay]
  const road = ROADS.findIndex(({ from, to }) => from === 'pg' && to === stay.place)
  const daily = ROADS.findIndex(({ from, to }) => from === stay.place && to === 'barkerville')
  const { minutes, km } = ROADS[road]
  const paddle = chosen.saturday === 'paddle'
  const food = (label: string, amount: number): CostItem => ({ category: 'Food', label, amount, basis: 'estimate' })
  const fuel = (distance: number): CostItem => ({
    category: 'Transport',
    label: `Fuel, ${distance} km`,
    amount: Math.round(distance * 0.18),
    basis: 'estimate',
    covers: 5,
  })
  const [out, back] = [10 * 60 - stay.toTown, 17 * 60]
  const drive = (from: number, long: number, label: string) =>
    ({ from: clock(from), to: clock(from + long), kind: 'travel', label }) as const
  return [
    {
      plan: {
        title: `Drive to ${PLACES[stay.place].name}`,
        timeline: [
          drive(9 * 60, minutes, 'Drive by Quesnel'),
          { from: clock(9 * 60 + minutes), to: '18:00', kind: 'visit', label: 'Settle in and walk', place: stay.place },
        ],
        journeys: [{ journey: road, depart: '09:00' }],
      },
      costs: {
        lodging: [{ category: 'Lodging', label: 'Two nights', amount: stay.price * 2, decision: 'stay' }],
        transport: [fuel(km)],
        food: [food('Lunch in Quesnel', 40), food('Supper', stay.breakfast ? 60 : 30)],
      },
    },
    {
      plan: {
        title: paddle ? 'Barkerville and a canoe' : 'A day in Barkerville',
        timeline: [
          drive(out, stay.toTown, 'To Barkerville'),
          {
            from: '10:00',
            to: paddle ? '13:00' : '17:00',
            kind: 'visit',
            label: 'Walk the historic town',
            place: 'barkerville',
          },
          ...(paddle
            ? [
                drive(13 * 60, 35, 'To Bowron Lake'),
                { from: '13:35', to: '17:00', kind: 'visit', label: 'Canoe', place: 'bowron' } as const,
              ]
            : [drive(back, stay.toTown, 'Back')]),
        ],
        journeys: daily < 0 ? [] : [{ journey: daily, depart: clock(out) }],
      },
      costs: {
        tickets: [
          { category: 'Tickets', label: 'Town admission', amount: 50, buy: 'admission' },
          ...(paddle
            ? [
                {
                  category: 'Tickets',
                  label: 'Canoe rental',
                  amount: 60,
                  covers: 2,
                  buy: 'canoe',
                  decision: 'saturday',
                },
              ]
            : []),
          ...(!paddle && chosen.show === 'yes'
            ? [{ category: 'Tickets', label: 'Theatre show', amount: 44, buy: 'show', decision: 'show' }]
            : []),
        ],
        food: [food('Meals', stay.breakfast ? 80 : 65)],
      },
    },
    {
      plan: {
        title: 'Home by Quesnel',
        timeline: [
          drive(10 * 60, minutes, 'Drive home'),
          { from: clock(10 * 60 + minutes), to: '14:00', kind: 'visit', label: 'Home', place: 'pg' },
        ],
        journeys: [{ journey: road, depart: '10:00' }],
      },
      costs: { transport: [fuel(km)], food: [food('Lunch on the way', 40)] },
    },
  ]
}

export function sampleTrip(previous?: unknown): TripOptions {
  return buildTripOptions({
    source: {
      id: 'sample-long-weekend',
      title: 'Long weekend (example)',
      description: 'An invented trip to try the page with. The prices are made up.',
      startDate: '2027-07-31',
      party: 2,
      currency: 'CAD',
      reserve: 100,
      generator: 'src/lib/tripOptions/sample.ts',
      decisions: DECISIONS,
      places: PLACES,
      paths: [...ROADS.map(({ from, to, via }) => [from, ...via, to].map(at)), ['stop', 'barkerville'].map(at)],
      journeys: [
        ...ROADS.map(
          ({ from, to, minutes, km }, index): TripJourney => ({
            from,
            to,
            minutes,
            km,
            steps: [
              { mode: 'ride', label: 'Drive', line: 'Car', colour: '#2563eb', vehicle: 'car', minutes, path: index },
            ],
          }),
        ),
        SHUTTLE,
      ],
      presets: [
        {
          id: 'easy',
          title: 'Easy',
          note: 'Hotel, a full day and the show',
          chosen: { stay: 'hotel', saturday: 'town', show: 'yes' },
        },
        {
          id: 'cheap',
          title: 'Least money',
          note: 'Tent and no show',
          chosen: { stay: 'campsite', saturday: 'town', show: 'no' },
        },
      ],
    },
    chosen: { stay: 'hotel', saturday: 'town', show: 'no' },
    evaluate,
    previous,
    checks: 60,
  }).trip
}
