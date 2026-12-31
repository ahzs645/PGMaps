/**
 * An invented long weekend, to try the page with and to show how a planner becomes a trip-options file: list the
 * decisions, price one whole plan in `evaluate`, and `buildTripOptions` does the rest. Places are real, prices are not.
 */
import { buildTripOptions, type EvaluatedDay } from './build'
import type {
  CostItem,
  LngLat,
  TimelineStep,
  TripComparison,
  TripDecision,
  TripGuide,
  TripJourney,
  TripOptions,
  TripPlace,
  TripThing,
} from './model'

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
    thing: 'town',
    options: [
      { id: 'no', title: 'Skip it' },
      { id: 'yes', title: 'Afternoon show' },
    ],
  },
]

/** What there is to do. The days below have the town and the canoe; the rest waits to be put on one. */
const THINGS: TripThing[] = [
  {
    id: 'town',
    title: 'Barkerville',
    category: 'History',
    minutes: 420,
    areas: [AREA],
    place: 'barkerville',
    open: '09:30',
    close: '18:00',
    ahead: true,
    rules: [{ label: 'Town admission', amount: 25, category: 'Tickets' }],
    summary: 'A gold rush town with its streets, shops and people in costume.',
  },
  {
    id: 'canoe',
    title: 'Canoe at Bowron Lake',
    category: 'Outdoors',
    minutes: 205,
    areas: [AREA],
    place: 'bowron',
    open: '09:00',
    close: '19:00',
    rules: [{ label: 'Canoe rental', amount: 60, covers: 2, category: 'Tickets' }],
    ahead: true,
  },
  {
    id: 'sauna',
    title: 'Lakeside sauna',
    category: 'Baths',
    minutes: 90,
    areas: [AREA],
    at: [-121.55, 53.11],
    travel: { minutes: 10 },
    open: '12:00',
    close: '22:00',
    last: '21:00',
    best: '19:30',
    closedWeekdays: [1],
    rules: [{ label: 'Entry', amount: 22, basis: 'estimate' }],
    summary: 'Wood-fired, with a jetty to jump off.',
  },
  {
    id: 'panning',
    title: 'Gold panning contest',
    category: 'History',
    minutes: 120,
    areas: [AREA],
    place: 'barkerville',
    open: '13:00',
    close: '16:00',
    onlyDates: ['2027-08-02'],
    rules: [{ label: 'Free to watch', amount: 0 }],
  },
]

const COMPARISONS: TripComparison[] = [
  {
    id: 'lakes',
    title: 'Which lake for next time',
    question: 'What each would give and cost instead of this weekend.',
    criteria: [
      { id: 'water', label: 'Swimming' },
      { id: 'quiet', label: 'Quiet' },
      { id: 'drive', label: 'Short drive' },
    ],
    items: [
      {
        id: 'bowron',
        title: 'Bowron Lake',
        planned: true,
        good: ['Wild on every side'],
        bad: ['Cold water'],
        choose: 'you want to paddle for days',
        scores: { water: { score: 2, words: 'Cold' }, quiet: { score: 5 }, drive: { score: 2, words: '2 h 55' } },
        at: PLACES.bowron.at,
      },
      {
        id: 'west',
        title: 'West Lake',
        good: ['Warm by July', 'Half an hour away'],
        bad: ['Busy on weekends'],
        scores: { water: { score: 4 }, quiet: { score: 2, words: 'Busy' }, drive: { score: 5, words: '25 min' } },
        scenario: 'west',
      },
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
  const drive = (from: number, long: number, label: string, thing?: string): TimelineStep => ({
    from: clock(from),
    to: clock(from + long),
    kind: 'travel',
    label,
    ...(thing ? { thing } : {}),
  })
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
        bare: 'By the lakes',
        timeline: [
          drive(out, stay.toTown, 'To Barkerville', 'town'),
          {
            from: '10:00',
            to: paddle ? '13:00' : '17:00',
            kind: 'visit',
            label: 'Walk the historic town',
            place: 'barkerville',
            thing: 'town',
          },
          ...(paddle
            ? [
                drive(13 * 60, 35, 'To Bowron Lake', 'canoe'),
                { from: '13:35', to: '17:00', kind: 'visit', label: 'Canoe', place: 'bowron', thing: 'canoe' } as const,
              ]
            : [drive(back, stay.toTown, 'Back', 'town')]),
        ],
        journeys: daily < 0 ? [] : [{ journey: daily, depart: clock(out), thing: 'town' }],
      },
      costs: {
        tickets: [
          { category: 'Tickets', label: 'Town admission', amount: 50, buy: 'admission', thing: 'town' },
          ...(paddle
            ? [
                {
                  category: 'Tickets',
                  label: 'Canoe rental',
                  amount: 60,
                  covers: 2,
                  buy: 'canoe',
                  decision: 'saturday',
                  thing: 'canoe',
                },
              ]
            : []),
          ...(!paddle && chosen.show === 'yes'
            ? [{ category: 'Tickets', label: 'Theatre show', amount: 44, buy: 'show', decision: 'show', thing: 'town' }]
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

/** A guide with most of the parts there are, to see what one looks like. */
const GUIDE: TripGuide = {
  id: 'barkerville',
  title: 'A day in Barkerville',
  summary: 'What to see in the old town, how long each takes, and what to pack.',
  checked: '2026-12-30',
  parts: [
    {
      type: 'text',
      id: 'short',
      text: 'The town is one long street. **Start at the far end** and work back to the gate. The [canoe afternoon](trip:things/canoe) leaves time for the street alone.',
    },
    {
      type: 'note',
      id: 'cash',
      tone: 'check',
      title: 'Bring some cash',
      text: 'The invented bakery here takes no cards.',
    },
    {
      type: 'cards',
      id: 'stops',
      title: 'What to see',
      filters: ['Good for'],
      cards: [
        {
          id: 'street',
          title: 'The main street',
          label: 'First',
          badge: 'Do not miss',
          tone: 'good',
          text: 'Shops, a church and people in costume.',
          facts: [
            ['Good for', 'Everyone'],
            ['Takes', 'About 2 hours'],
          ],
          at: [-121.5177, 53.0665],
        },
        {
          id: 'gold',
          title: 'Panning for gold',
          text: 'You keep what you find.',
          price: { amount: 12, note: 'a pan' },
          facts: [
            ['Good for', 'Children'],
            ['Takes', '30 minutes'],
          ],
          at: [-121.514, 53.064],
        },
        {
          id: 'ride',
          title: 'Stagecoach ride',
          price: { amount: 40, covers: 4, note: 'a coach' },
          facts: [
            ['Good for', 'Children'],
            ['Takes', '20 minutes'],
          ],
          steps: [
            { by: 'walk', title: 'To the gate', text: 'Tickets are sold at the hut.' },
            { by: 'car', title: 'Round the town', text: 'Sit on the left for the creek.' },
          ],
        },
        { id: 'show', title: '', see: 'decision/show/yes' },
      ],
    },
    {
      type: 'sum',
      id: 'day',
      title: 'What the day costs',
      label: 'Admission and lunch at the bakery',
      price: { amount: 43 },
      choices: [
        { id: 'picnic', label: 'Bring a picnic', text: 'There are tables by the gate.', change: -14 },
        { id: 'pan', label: 'Pan for gold', change: 12 },
      ],
    },
    {
      type: 'chart',
      id: 'busy',
      title: 'How busy it is',
      kind: 'bar',
      unit: 'people an hour',
      labels: ['10:00', '12:00', '14:00', '16:00'],
      series: [{ label: 'People', values: [40, 120, 150, 60] }],
    },
    {
      type: 'steps',
      id: 'pack',
      title: 'Before you leave',
      steps: [{ title: 'Fill up in Quesnel', text: 'It is the last fuel.' }, { title: 'Pack a warm layer' }],
    },
    {
      type: 'table',
      id: 'hours',
      title: 'Opening hours',
      fold: true,
      columns: [{ label: 'What' }, { label: 'Open' }, { label: 'Price', as: 'money' }],
      rows: [
        ['Town', '08:00 to 20:00', 25],
        ['Theatre', '13:00 and 16:00', 22],
      ],
    },
  ],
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
      things: THINGS,
      comparisons: COMPARISONS,
      guides: [GUIDE],
      scenarios: [
        {
          id: 'west',
          group: 'Lakes',
          title: 'West Lake for the weekend',
          total: 290,
          parts: [
            { label: 'Campsite', amount: 90 },
            { label: 'Food', amount: 200 },
          ],
          stays: [{ place: 'West Lake', nights: 2 }],
        },
      ],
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
