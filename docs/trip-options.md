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

`party` in the file is how many people its prices are for. `work.party` is how many are going, any number from 1 to 100, set with the + and − under **Trip settings**. Rooms, totals and the cost by day are all worked out from it (`party.ts`):

- A cost grows by how many of it the party needs. `covers` on a cost says how many people one is for: 1 for a ticket or a meal (the default), 2 for a private bath, 5 for a car.
- A stay's option says how many one of it `sleeps` and what it is called (`unit`). A pod sleeps 1, so three people need three pods. A double sleeps 2, so they need two rooms with a bed spare.
- A stay priced that way for another number is marked an estimate. **Set price** records what somebody saw for that many instead.
- `onlyForParty` on a decision hides a question that fits only some numbers, such as how two people split between two pod areas. `appliesWhen` takes one rule, or a list of which any will do.

**Who shares a room** is `work.groups`, such as `[2, 1]` for a couple and a single. A double is shared only within a group, so 3 people as a couple and a single take two rooms. The receipt splits every cost by it (`shares` in `receipt.ts`): what each person in a couple pays, what a single pays, and an even split beside it, for the trip and by day.

## Bookings and the receipt

**Book** lists what is reserved and what is not (`receipt.ts`): every stay and transport option in the plan, any option marked `booked`, and costs with a `buy` id, which are things to buy ahead such as timed tickets. Costs with the same id are one purchase. A booking recorded on the page goes in `work.bookings` with its price, what is paid and for how many. When more people join, it says how many rooms or pods are still missing. `due` on a booking is the day the rest is charged, and the row shows it.

`payments.ts` holds who paid. Those who pay are the groups that share rooms, by position, and `work.payers` names them. `work.paidBy` says for each booking which group paid, `own` for each their own part, or an amount for each. **Who paid** adds it up and says what one owes the other for what is paid so far: each group carries its own rooms, and everything else goes by person. It moves no money.

**Receipt** has the estimated total, what is paid, what is left at a price somebody saw and what is a guess (`basis: 'estimate'` on a cost), and each kind of cost. The rest is folded under it: each person's part, other group sizes, rates, notes and changes. **Whole bill** opens every line in a window (`BillWindow.tsx`), by kind or by day, with each person's part and the CSV. A stay is spread over its nights by day. The Days table's **Charged** column has the whole stay on the day it starts.

## Money

A price keeps the currency it was found in: `currency` on a cost, rule, booking or checked price, the trip's own when left out. The trip adds up in `trip.currency`, and the page and the receipt can be read in any other (`work.show`). See `currency.ts`.

`work.rates` holds what 1 of a currency costs in the trip's, with its date and source. The page fetches them once a day (`web/useDailyRates.ts`) from the Bank of Canada, or the European Central Bank through frankfurter.dev when that does not answer. The request holds no trip data. A rate set by hand stays until **Use daily rate**. With no connection the last rates are used, with their date. Card fees are not in them. The switch and the rates are under **Trip settings**, the gear in the head of the page, with the travellers and the file's sources. The comparison dialog has the switch too, and a table shows the price as it was found under the converted one.

## Places, travel and stations

A trip opens on **What we'll do** (`view=todo`, `toDo.ts`): every place the days go to and everything starred, once each, without the hours. It is grouped by city in the order the trip gets there, under a country or region where the trip has several, or by kind. The number beside a thing is its day and opens it, and a city's name takes the map to it. Stations, check-ins and errands are left out, and a stay is listed only where it is all there is, such as an inn with a bath.

The **Area** picker at its top keeps the list and the map to one city (`area` in the address), also after a day opened from it is closed.

Nothing else is on that page: no head, figures, tabs or settings. A day, a way or a decision opened from it stands alone too (`brief=1` in the address), and the back arrow returns to the list. The back arrow on the list itself opens the planning, with everything else, and **What we'll do** at the top of the planning goes back to it. A trip that has nothing to do yet opens on the planning.

**Explore**, beside **Our plan**, leaves the days out (`explore=1`, `explore.ts`, `ExplorePanel.tsx`). It lists every place, thing and located guide card of the trip in the area by what it is, planned or not, and the map has them in the colour of their category without the plan's routes. A chip turns a category off in the list and on the map. **All**, **Planned** and **Not planned** narrow both to what a day goes to or to what no day goes to (`plannedIds`). The small dots, all in one colour that no category has, are places near by that are not in the trip, the best known first ([OpenStreetMap on a map](openstreetmap-live.md#places)): a click opens a card with its photo and **Add to trip**, and the best known of the area are listed under **Well known, not in the trip**. The legend names what is in view: each category, those dots, and the transit lines when they are on. A star adds a place to **Our plan**. One the trip has already, by name or within 40 m, is not shown twice, and lends the trip's place its photo. A category such as "City day" says how a day is spent, so the place goes by its own `category`, or else its kind, instead.

An open place, thing or near-by card has a **Google Maps** button (reviews, hours) with a menu of the rest: its website, a picture search and Wikipedia (`PlaceLinks`, `placeLinks.ts`). They are plain links: nothing is sent to those sites until one is opened, and then only the place's name, city and point, without what follows " · " in a name.

**Transit** and **Buses** on the map draw every line of the city in view under the trip's own routes ([OpenStreetMap on a map](openstreetmap-live.md)). The trip's routes are switched under **Layers**.

`/trips` lists these trips with the shared ones, and **All trips** goes there. `/dev/trip-options` alone is where a package is opened or a trip is started.

A place has an `area` (or takes that of the nearest one that has) and a `kind`. **Places** lists an area's. A star marks one as wanted (`work.wants`), and the area's stays are then ordered by their average one-way time to the wanted ones, or to all of them until one is. That time comes from `places.ts` in this order: a journey in the file, one from a place next door, then an estimate by distance, always written "about".

**Travel** shows every way between two places: one-way time, walking, waiting, fare, steps and sailings. A line on the map opens its way. Stations come from the ends of the journeys' rides, so they show the lines this trip uses there and not every line that stops. People and agents can add places and ways.

### Looking up trains and buses

**Travel** has **Look up trains and buses** for the two chosen places (`doorToDoor.ts`, `DoorToDoor.tsx`): ways by the timetable of a day from [Transitous](https://transitous.org), any of which can be added to the trip. It is a trial.

- Transitous is free, run by volunteers and meant for light, open-source, non-commercial use. It is asked only when somebody presses **Look up**, never for a list of places or as the page opens, and its sources stay linked.
- The two places and the time are sent there, and the page says so.
- It knows what companies publish. On 31 December 2026 it had the trains of Tokyo, Kyoto, Osaka and Hakone, the subways and the Shinkansen, and nothing for the city buses of Kyoto. Some lines there have a number for a name, so they are named by their company or by where they go.

### Clicking through it

Whatever is somewhere can be clicked, in the lists and on the map, and each finds the other. `marks.ts` says what a row stands for: a place, a journey or one step of it, or a day. `Pointing.tsx` holds the one that is picked and the one under the pointer, and `MarkButton` is the row. The pointer on a row lights it on the map, a click goes there, and a second click goes back to the whole view. A click on the map leaves the map where it is and brings the row into view.

- **Places**: a row opens the place, with the time from your stay, the days that go there and the ways.
- **Travel**: each step of a way is a stretch on the map. A line's name opens the line (`line` in the address) with the stations this trip uses on it. A station opens with the stays and places on foot from it.
- **Days**: an hour is a place or a stretch, matched by the clock (`hourMark`), since a day only says when each journey leaves. On the map of the whole trip a line opens its day. An open day starts short: the hours it takes to get somewhere are one row (`dayRows.ts`) that opens into its steps, also when one of them is clicked on the map, and the note, the costs and what is left to sort out are folded. A place has the number of its pin, and the stations of an open journey have the letters they have on the map (`stopsOnWay`). **Chart** puts each day in one bar from 6:00 to midnight, and this browser remembers it.
- **Book** and **Decide** show the stay, or the day it falls on. **Receipt** opens a category into what it is made of, and each of those opens its decision or its day. The figures at the top open Receipt, Book and Days.

The legend lists only what is in view at that moment (`mapLegend.ts`), and more than nine lines are one row until the map comes closer: each line by its name, or each day by its colour with the whole trip shown, and each kind of pin. A pin looks the same on the map and in the legend because both are `MapPin`, so a new kind of pin gets its look there and its words in `mapLegend.ts`.

**Layers** on the map turns the train, bus and boat routes, walks, stations and sights on and off, those of them the trip has. A ride without a `vehicle` is a train. Under **Places** the routes are those of the plan, drawn behind the pins without moving the map to them (`backdrop`). A way or a line opened in **Travel** is drawn whatever is off. **Trip settings**, **Display** has the same switches and the figures to show at the top of the page. All of it is kept in this browser and never in the trip (`display.ts`).

A new row for something with a point or a line uses `MarkButton`. A row that opens something else takes `usePointAt`, so it still lights up.

### Trains by the clock

A package can hold the departures of its rides on its dates (`trains`), and an open journey is then told by the clock (`trains.ts`): the train it gets, its platform, the ones before and after, and the arrival against the plan. Leaving later, or taking another train, moves every connection after it. A train the step names (`Skyliner 38`, `09:38 departure`) is the planned one, and the row says so when it is missed. Without times it shows the hours of the file.

```sh
node scripts/trip-options/add-times.mjs trip-options.json --gtfs japan.zip --signs signs.json --out timed.json
```

The timetable is one national GTFS file read on this computer, so nothing of the trip is sent anywhere. `lines-japan.json` tells the trains of a line from others between the same stations. The signs file has platforms, directions and buses the timetable leaves out, and it gives the trip away: keep it out of the repository. Look at a few rides against the operator's own page, because the feed cuts some through trains in two.

`sights` are things to look out for from a train: a point, and for each ride the minutes after leaving, the side facing forward and the seats. Work the minutes out from the stops around it on that very train. A steady speed over the whole ride puts Mt Fuji ten minutes out.

### Another way for a leg

A journey with an `id` between the same two places as a planned one can be taken in its place. The open leg lists it with how much sooner it gets there by that day's trains and the difference in fare, the closed one names the soonest and the cheapest, and **Use this** puts it in `work.ways` (`from/to` to the `id`). `ways.ts` then changes the hours of that leg, starts the next stop when you arrive, and swaps the costs named in `replaces` for the journey's own `costs`. **Go back** restores the plan. Nothing takes one by itself, however much quicker it is. Add these journeys at the end of the list, since a day names its journeys by position.

### Lines on the map

`TripLines.tsx` draws every line from one GeoJSON source and marks one by its paint only. What it draws are the package's `paths`, so a line is only as true as its points: with one every few hundred metres it cuts the corners once you zoom in, and a walk of two points goes through the buildings. `trace-lines.mjs` lays them along the tracks, roads and footpaths of OpenStreetMap, which the map under them is drawn from too:

```sh
node scripts/trip-options/trace-lines.mjs trip-options.json --cache <folder> --out traced.json --report report.json
```

It downloads whole grid squares and works out the routes on this computer, so no address or name of the trip is sent anywhere. Paths keep their number and place in the list, because the journeys name them by position. A ride keeps to the track that has its line's name where there is one (`namesAlong`), since other companies run beside it for miles. A bus takes any road, a boat keeps the line it had, and a walk is the shortest sensible way, which need not be the one a timetable had in mind. In the report `off` is how far the old points lie from the new line, in metres. Look at any ride above about 150. Most are a station whose one point stands for several lines.

A ride that runs back along another one of its journey, such as one stop back to where the express calls, is drawn beside it (`sideBySide`).

Open the new file over the trip that is there and press **Keep mine**: the lines and times change and your choices stay. A booking recorded in the file after the last thing you did here comes along, with who paid for it.

## Voting

Options, places and things to do have a thumb up and a thumb down (`votes.ts`, `Votes.tsx`). The first press asks who is voting. Votes are in the trip (`work.voters`, `work.votes`), and who this browser votes as is kept in the browser.

There is no server. Everyone opens the same zip, votes in their own browser and copies a link with their votes under **Trip settings, Travellers**. Opening that link, or pasting it there, puts them in this copy in place of that person's earlier votes. The votes sit behind the `#` of the link (`#votes=v1.`), which browsers do not send. **Most votes** is an order of the options once there are any. A vote chooses nothing by itself.

## Research: anything else to decide

A phone plan, insurance or a rail pass is the same thing: options, prices that depend on the trip, and a need they have to meet. `research.ts` handles all of them, with nothing to code:

1. `researchBrief(trip, topic)` writes the question for any agent: the dates, days, nights by area, people and money of this trip, and the format to answer in.
2. The answer is a `trip-research` file. An option's price is `rules` over the trip's facts (`per: 'days'`, `'nights'`, `'people'`, `'nights:<area>'`, with `every` and `covers`) and what it `gives` is held against the decision's `needs`, such as 1 GB a day each. So it follows when the trip gets longer or more people join.
3. `addResearch` checks all of it and lists every problem at once. The same `id` again updates it and keeps the choice.

An adapter can read the same files from a package's `research/` folder.

A rule's `who` is one each when left out, `party`, `others`, or a number of people. That is how two can take one phone plan and two another: **One for each of you** (`mix.ts`, `MixPicker.tsx`) lets everybody pick, prices the mix as one option and keeps it beside the others. It gives each need the least that anyone gets, and a wish is met when somebody has it. An option only some can get, such as a perk of a bank card, says so in `ifYouHave`: it can be chosen, but is never named as the cheapest.

When more than four options say how much they give of a need, **Chart** (`OptionChart.tsx`) shows the least you pay for each amount and every option as a point, price against amount.

A decision with more than four options that have facts but are nowhere on the map opens in a dialog, as a table (`CompareTable.tsx`). Its columns are the needs and the facts most options have. Any other decision has **Compare side by side** for the same.

A decision with three or more places that have photos is looked through in a window instead (`PlaceBrowser.tsx`): every place in a list, the open one in full with its photos and what goes for all of its rates, and each rate in a column beside that (below it when the window is narrower than 940 px, or when no place has more than one rate). The middle can be a map of them all instead, and the window can also show every rate as a table, or what was found out. Places the filters leave out stay at the end of the list with the reason, and can still be opened. **Display** keeps, in this browser, whether the list has photos and how large the open place’s are, and holds the currency. Its filters are the facts that sort the options into a few kinds (`factFilters`): short values without numbers, known of at least half of them. So to filter by something, give every option that fact with the same few words, such as `["Bath", "In the room"]`. A place’s row in the list shows those words without the label, so write ones that say it alone: `"No tattoos"`, not `"Not allowed"`. A place says the facts, links and photos most of its rates have, also when the rate booked was added later without them. `window: true` on a decision opens it there at once.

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

## Guides and options

The book in the head of the page, and **See everything** under **Decide**, open one window with all there is to read, whether or not it was decided: the guides, the comparisons, every decision with all of its options, what was found out, the things to do and the whole trips. `tripLibrary` in `library.ts` makes the list and `searchLibrary` finds a word in any option, fact or finding, and a hit opens on that option. It does not search inside the guide pages. The window lies over the page as the settings do (`?library=index`, or `decision/<id>/<option>`).

A **guide** is a list of `parts`, each of a known kind that the page draws itself, so every guide looks and works like the rest of the page, follows the number of people and the currency shown, and holds nobody's program. `guideParts.ts` has the kinds, their limits and the one reader:

| `type` | What it holds |
| --- | --- |
| `text`, `note` | Markdown; a note stands out, with a `tone` of `good`, `check` or `bad` |
| `facts`, `steps` | Pairs of words; things in order, with how you travel, a price and links |
| `cards` | Places, days or offers with photos, facts, steps and a price, chosen by `filters` and shown as a list or on a map |
| `table`, `chart` | Amounts side by side; bars or lines drawn by GraphKit |
| `sum` | A price with switches that add to it or take from it |
| `photos`, `see` | Pictures; doors to a decision, an option, a thing to do or another guide |

```json
"guides": [{
  "id": "baths", "title": "Baths", "summary": "Which ones take tattoos", "checked": "2030-05-01",
  "parts": [
    { "type": "text", "text": "The night is booked at [the inn](trip:decision/stay/inn)." },
    { "type": "cards", "title": "Baths", "filters": ["Tattoos"], "cards": [
      { "title": "Forest bath", "badge": "Tattoos welcome", "tone": "good", "price": { "amount": 1800 },
        "facts": [["Tattoos", "Allowed"]], "at": [139.09, 35.23] },
      { "see": "decision/stay/inn" }
    ] }
  ]
}]
```

- A card with `see` takes its name, words, photos, place and price from the option or thing it is about, so what the trip knows is written once and cannot go out of date. `trip:` links in Markdown lead to the same paths.
- Any part with a title can be `"fold": true`: closed until it is opened. Fold what few will read.
- **New guide** in the window copies a brief for any agent (`guideBrief`), and takes the answer in: a `trip-guide` file, which `readGuideFile` refuses with every problem at once. A part of an unknown kind, HTML, or a path the trip does not have is an error there. Agents have `trip_guide_brief`, `trip_read_guide` and `trip_add_guide`, and the command line `guides`, `guide-brief`, `add-guide` and `remove-guide`.
- A guide added on the page is kept in `work.guides`, and stands in for the one of the file with the same `id`.
- To draw something new, add a kind to `guideParts.ts` (its type, its reader and its words for the brief) and its drawing to `GuideParts.tsx`. Never let a guide bring its own markup.

A guide can also be, or still have, a page of the package: `"file": "travel/Baths.html"`. With parts too, the page is behind **Original page**; without them the window offers a brief to have it made again out of parts (**Have it rebuilt**).

`file` is a path from the trip file to an `.html`, `.md` or `.txt` file. A guide from a package is someone else's program, so an HTML one runs in a frame with no origin of its own (`guides.ts`): it cannot read what this browser keeps, and may load pictures from the web but nothing else. Its own pictures are written into it, and it forgets what was set in it. A link to another guide opens that guide, one to any other page of the package opens it in place with a way back, and one to any other file offers a copy. Never add `allow-same-origin` to `GUIDE_SANDBOX`. A trip opened from bare JSON has no pages, and the window says so.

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

The download button in the head of the page has three ways out. **Export package** gives back the zip that was opened with only those three files replaced. **JSON only** gives the trip file. **Send to Trips** makes a day-by-day list on `/trips` to tick off and share.

### Booking details and reminders

Book has one list for each status, in date order: **Decide first** (questions with no answer yet), **Still to book**, **Partly booked**, **Booked** and **No booking needed**. Expand a row to see the itinerary, listing and booking actions. The copy icon takes that row alone, including cancellation terms and any outstanding balance. A question has nothing to copy: its row gives the question and what its options do to the trip total. A transport option that costs nothing, such as walking or a bag the fare includes, leaves nothing to book.

Rows in **Decide** and **Book** are `TripRowFace` in `StatusSection`s (`TripRow.tsx`): an icon and colour for the kind (stay, transport, ticket, order, other), and one word, icon and colour for each status. Add a kind or status there, never in one panel. A ticket purchase normally takes one amount. Stays and partial bookings can track a deposit.

A decision can set `purchase` to the `buy` id whose day tables it controls. Price each leg in those tables for each choice. Put exchange instructions in each cost's `note` and its purchase page in `link`. Keep discounts in the leg prices so recording the actual total replaces them exactly once. The booking row lists each date, with a link to the corresponding day. A checked price's link takes priority.

**No booking needed** moves an unpaid reminder to its own list. The costs and itinerary stay in place. Restore it there or use Undo. An unanswered decision uses its own id in `work.noBooking` and stops prompting for a choice or deadline. A specific option uses `decision/option` and a purchase uses `buy/id`. Changing the choice brings back the reminder. Use `trip_set_booking_needed` with a key from `trip_list_bookings`, or `skip-booking` and `restore-booking` on the command line.

### Checking the browser connection

The unit tests call the trip handlers directly. To check native WebMCP registration and invocation, start the local website, then run this test with a recent Chrome for Testing executable. The test uses an isolated profile and the example trip. It enables WebMCP only in the test process.

```sh
PGMAPS_E2E_BASE_URL=http://127.0.0.1:5173 \
PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH="/path/to/chrome" \
npm run e2e -- tests/e2e/webmcp-trip-options.spec.ts --reporter=line
```

A separate browser connection must support WebMCP too. In a compatible Chrome browser, check **Application → WebMCP** for `trip_list`, then open a trip and check for `trip_list_bookings`. Chrome's [DevTools for agents](https://developer.chrome.com/docs/devtools/application/webmcp) exposes `list_webmcp_tools` and `execute_webmcp_tool` with `--categoryExperimentalWebmcp`. A fresh profile or different site origin has its own trip store. Open a copy of the package there first.
