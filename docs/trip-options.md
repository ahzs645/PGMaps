# Trip options

`/dev/trip-options` works through what a trip still has to decide: which hotel, which order of days, whether to add an extra. Every option is priced through the whole trip, so a hotel with breakfast on a longer train ride shows what it really changes. A trip is a file. The page has nothing about any one trip in it.

**This repository and its site are public. Never commit a real trip**: its dates, hotels, prices paid or bookings. Open its package on the page instead. The page keeps it in that browser and uploads nothing. Tests and the examples use `sample.ts` and `roadTripSample.ts` in `src/lib/tripOptions/`, whose prices are invented.

## Where it lives

| Part                                                                         | Where                                                         |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Format, pricing, edits, builder, packages, summary (pure, core-typechecked)  | `src/lib/tripOptions/`                                        |
| Web storage (IndexedDB `pgmaps-trip-options-v1`), live trip and undo, photos | `src/lib/tripOptions/web/`                                    |
| The page and its panels                                                      | `src/pages/DevTripOptions.tsx`, `src/pages/dev-trip-options/` |
| WebMCP tools                                                                 | `src/pages/dev-trip-options/useTripOptionsTools.ts`           |
| Command line, and the bundle a package carries                               | `scripts/trip-options/`                                       |

## A new trip

Pick the way that fits what you have:

1. **Nothing yet.** Choose **Start a trip** on the page, or run `node trip-options.mjs new <folder> --title "Coast" --days 5`. Add decisions, then options with a price for everyone. Write the days by hand.
2. **A planner that can price a plan.** Write a small adapter (below). The page can then price any combination.

## The format

A package is a zip with one `trip-options.json` in it, in any folder, beside whatever else belongs to the trip (photos, notes, the planner). `model.ts` is the contract, and `readTripOptions` checks every value of a file, which may come from anyone. The file has two halves:

- **Source**: everything outside `work`. Decisions and their options, the `calendar`, places, journeys, presets, scenarios. Written by hand or generated, and safe to generate again.
- **`work`**: what people and agents did. Choices, statuses, shortlists, notes, added decisions and options, days written by hand, and a log of who changed what.

The calendar holds a lookup for each day's plan and each of its cost tables: `needs` names the decisions it depends on, `pick` maps their options to an index in `values`. An option somebody adds has no tables, so it names the option whose travel and meals it borrows (`basedOn`) and brings its own `costs`. A planner can list such options too, for places it knows prices of but has no days for: `evaluate` is never asked about them, so a hundred of them add nothing to the tables.

An option marked `booked` is a real reservation. A plan that leaves it out says so, with what was paid: choosing another option cancels nothing.

## How many are travelling

`party` in the file is how many people its prices are for. `work.party` is how many are going, any number from 1 to 100, set with the + and − on the page. Rooms, totals and the cost by day are all worked out from it (`party.ts`):

- A cost grows by how many of it the party needs. `covers` on a cost says how many people one is for: 1 for a ticket or a meal (the default), 2 for a private bath, 5 for a car.
- A stay's option says how many one of it `sleeps` and what it is called (`unit`). A pod sleeps 1, so three people need three pods. A double sleeps 2, so they need two rooms with a bed spare.
- A stay priced that way for another number is marked an estimate. **Set price** records what somebody saw for that many instead.
- `onlyForParty` on a decision hides a question that fits only some numbers, such as how two people split between two pod areas. `appliesWhen` takes one rule, or a list of which any will do.

**Who shares a room** is `work.groups`, such as `[2, 1]` for a couple and a single. A double is shared only within a group, so 3 people as a couple and a single take two rooms. The receipt splits every cost by it (`shares` in `receipt.ts`): what each person in a couple pays, what a single pays, and an even split beside it, for the trip and by day.

## Bookings and the receipt

**Book** lists what is reserved and what is not (`receipt.ts`): every stay and transport option in the plan, any option marked `booked`, and costs with a `buy` id, which are things to buy ahead such as timed tickets. Costs with the same id are one purchase. A booking recorded on the page goes in `work.bookings` with its price, what is paid and for how many. When more people join, it says how many rooms or pods are still missing.

**Receipt** has the estimated total, what is paid, what is left at a price somebody saw and what is a guess (`basis: 'estimate'` on a cost), the cost by day, and the same plan for other group sizes. A stay is spread over its nights there. The Days table's **Charged** column has the whole stay on the day it starts.

## Money

A price keeps the currency it was found in: `currency` on a cost, rule, booking or checked price, the trip's own when left out. The trip adds up in `trip.currency`, and the page and the receipt can be read in any other (`work.show`). See `currency.ts`.

`work.rates` holds what 1 of a currency costs in the trip's, with its date and source. The page fetches them once a day (`web/useDailyRates.ts`) from the Bank of Canada, or the European Central Bank through frankfurter.dev when that does not answer. The request holds no trip data. A rate set by hand stays until **Use daily rate**. With no connection the last rates are used, with their date. Card fees are not in them. The switch and the rates in use are under the totals and in the comparison dialog, and a table shows the price as it was found under the converted one.

## Places, travel and stations

A place has an `area` (or takes that of the nearest one that has) and a `kind`. **Places** lists an area's. A star marks one as wanted (`work.wants`), and the area's stays are then ordered by their average one-way time to the wanted ones, or to all of them until one is. That time comes from `places.ts` in this order: a journey in the file, one from a place next door, then an estimate by distance, always written "about".

**Travel** shows every way between two places: one-way time, walking, waiting, fare, steps and sailings. A line on the map opens its way. Stations come from the ends of the journeys' rides, so they show the lines this trip uses there and not every line that stops. People and agents can add places and ways.

## Research: anything else to decide

A phone plan, insurance or a rail pass is the same thing: options, prices that depend on the trip, and a need they have to meet. `research.ts` handles all of them, with nothing to code:

1. `researchBrief(trip, topic)` writes the question for any agent: the dates, days, nights by area, people and money of this trip, and the format to answer in.
2. The answer is a `trip-research` file. An option's price is `rules` over the trip's facts (`per: 'days'`, `'nights'`, `'people'`, `'nights:<area>'`, with `every` and `covers`) and what it `gives` is held against the decision's `needs`, such as 1 GB a day each. So it follows when the trip gets longer or more people join.
3. `addResearch` checks all of it and lists every problem at once. The same `id` again updates it and keeps the choice.

An adapter can read the same files from a package's `research/` folder.

A decision with more than four options that have facts but are nowhere on the map opens in a dialog, as a table (`CompareTable.tsx`). Its columns are the needs and the facts most options have. Any other decision has **Compare side by side** for the same.

A decision with three or more places that have photos is looked through in a window instead (`PlaceBrowser.tsx`): every place in a list, the open one in full with its photos, what goes for all of its rates and then each rate, all of them on a map, every rate as a table, and what was found out. Its filters are the facts that sort the options into a few kinds (`factFilters`): short values without numbers, known of at least half of them. So to filter by something, give every option that fact with the same few words, such as `["Bath", "In the room"]`. `window: true` on a decision opens it there at once.

What is learned that is not a price goes in a decision's `findings`: `{ "text", "sure", "url" }`, where `sure` is `confirmed` (read at its source), `reported` (somebody says so) or `check` (still to look up). A note with `sure` joins them, so people and agents add to the list as they go. They are in the panel, in `TRIP-PLAN.md` and in what the tools read, with everything still to check listed for the whole trip.

## Things to do, and which day

A theme park, a day in a city, a sight or a bath is a **thing** (`TripThing`): how long it takes, the areas it is a day out from, its price as `rules`, opening times and days it is shut. The file has them in `things`, and people and agents add more in `work.things`. `work.placed` puts one on a day, or takes one off with `null`. Without an entry it stays where the file has it.

**Days** opens them all in a window, by category. For each thing it goes through every day of the trip (`dayChoices` in `thingChecks.ts`) and says one of three things:

- it fits, from what time, and what the trip then costs;
- it fits instead of something, or swaps days with it;
- it cannot go there, and why: the trip sleeps in another area, there is no stretch long enough with the way there and back, it is shut that day, or it closes too early.

`checkDays` holds the plan as it is against the same rules, so a day that stopped working after another choice shows under **Days** too. A choice that belongs to a thing (`thing` on a decision, such as a faster ticket) is only asked while that thing is in the plan. Its `Estimate` or `Price seen` comes from `basis` on each rule.

More things come in as a `trip-things` file, from **Have an agent find more** or `trip_add_things`. `thingsBrief(trip, topic)` writes the question and the format for any agent. Everything wrong with an answer is listed at once, and the same `id` again updates it and keeps its day.

## Trips from place to place

A trip can be a few cities, one base, or a road trip through a province. What holds a day together is the bed before it and the bed after it, so every stay says **where** it is (`area`), and an option carries its own `area` when the choice is between two towns.

- **By car** (`byCar` on the trip): a distance nobody looked up is guessed as a drive and not as a tram, a day that changes beds has its drive even when nothing is written for it, and the map joins the beds with a dashed line. A guess is always called "about", and a journey in the file replaces it.
- **A stop on the way** (`onTheWay` on a thing): it goes on a day whose drive passes it, cuts that drive in two and adds only the detour (`travel` is how far off the road it is, one way). It can still be a day out from a bed within 80 km.
- **Headings** (`areas: [{ name, within }]`): the region, island or country an area is in, in any words. They only group lists, and show once a trip has two of them.

`roadTripSample.ts` is an invented example with all three (`drives.ts` has the rules).

## Pros, cons and ratings

A `comparison` weighs things that are not options to take: which town, or a cheap and a dear version of the trip. Each item has `good`, `bad`, when to `choose` or `leave` it, and a score from 1 to 5 for each of the `criteria` with its reason. `scenario` names the whole trip priced with it, and the scenario's `parts` say what that total is made of. They open from **Plans**, one by one or side by side, and looking changes nothing.

## Growing

Limits are in `model.ts`: 60 days, 60 decisions, 200 options a decision, 5,000 places. A day's costs that change with several decisions at once are stored for every combination, up to 50,000, and the builder names the decisions when there would be more. Give such a cost its own rule instead. Decisions that do not affect each other only add up, so adding one is cheap.

## An adapter for a planner

```bash
node scripts/trip-options/bundle.mjs <package>/scripts/trip-options.mjs
```

That one file has the library and the command line in it and needs only Node. The adapter imports it:

```js
import { buildTripOptions, tripJson } from './trip-options.mjs'

const { trip, dropped } = buildTripOptions({
  source: {
    id: 'coast-2030',
    title: 'Coast',
    startDate: '2030-06-01',
    party: 2,
    currency: 'CAD',
    decisions,
    places,
    journeys,
    paths,
  },
  chosen: { stay: 'cabin' },
  // One whole plan: an option id for each decision in, its days out. The same answer every time.
  evaluate: (chosen) =>
    days.map((day) => ({
      plan: { title, timeline, journeys },
      costs: {
        lodging: [{ category: 'Lodging', label, amount, decision: 'stay' }],
        tickets: [{ category: 'Tickets', label, amount, buy: 'ferry' }],
      },
    })),
  // The last file, so its choices and notes carry over.
  previous,
})
```

`buildTripOptions` asks `evaluate` about combinations to find what each day depends on, stores each distinct day once, then prices hundreds of random plans both ways and throws when one differs. `sample.ts` is a complete adapter in one file.

For things to do that can be moved or dropped, put `thing: '<id>'` on the parts of a day that belong to one: timeline steps, costs and the day's journeys, and on a decision that only matters with it. Give the plan a `bare` title, which is the day's name without them. What is not tagged stays on its day whatever is moved.

**Run the adapter again whenever prices or bookings change.** The source is replaced and `work` is kept. A choice whose option is gone is dropped and named in `dropped`, never swapped for another. Keep `id` the same, since the page uses it to recognise the trip: opening a package whose trip is already in the browser asks whose choices to keep.

## For agents

- **On the page**, WebMCP tools named `trip_*` read the overview, bookings and receipt, compare options and group sizes, preview, choose, mark, note, record bookings and prices, add options and decisions, list and add places and ways, write a research brief and take the answer in, list things to do with the days each fits, plan, swap and drop them, read the comparisons, set needs and currencies, write days and export the package. They use the same edits as the buttons, so each change shows at once, is logged under the agent's name and can be undone. Only a person can open a file.
- **On files**, `node trip-options.mjs help` lists the same work as commands for the JSON file, its folder or the zip.
- Every export writes `TRIP-OPTIONS-AGENTS.md` (`agentGuide.ts`) into the package with these rules, and `TRIP-PLAN.md`, the plan in words. Both are generated: change the source, never the files.

## Exporting

**Export package** gives back the zip that was opened with only those three files replaced. **JSON only** gives the trip file. **Send to Trips** makes a day-by-day list on `/trips` to tick off and share.
