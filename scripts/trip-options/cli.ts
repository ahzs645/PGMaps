/**
 * Trip options on the command line: the page's own library, for an agent or a person with only files
 * (docs/trip-options.md). `bundle.mjs` packs it into one file that runs with Node alone, which a trip package carries.
 */
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AGENT_GUIDE,
  GUIDE_FILE,
  PLAN_FILE,
  TRIP_OPTIONS_FILE,
  addDecision,
  addNote,
  addOption,
  addPlace,
  addResearch,
  addGuide,
  addThings,
  addWay,
  cancelBooking,
  checkDays,
  chooseAll,
  chooseOption,
  createTripOptions,
  describeArea,
  describeBookings,
  describeComparison,
  describeDay,
  describeDecision,
  describeGroups,
  describePreview,
  describeReceipt,
  describeStations,
  describeThing,
  describeThings,
  describeTrip,
  describeWays,
  exportTripPackage,
  fetchRates,
  markOption,
  openTripPackage,
  placeThings,
  planThing,
  readResearchText,
  readSharing,
  receiptCsv,
  recordBooking,
  rateWords,
  removePlace,
  removeThing,
  resetPlaced,
  removeWay,
  researchBrief,
  requireDecision,
  setBookingNeeded,
  setDay,
  setNeed,
  setParty,
  setPrice,
  setRate,
  setStatus,
  showIn,
  takeRates,
  thingsBrief,
  guideBrief,
  removeGuide,
  tripAreas,
  tripGuides,
  tripJson,
  tripMarkdown,
  usedCurrencies,
  wantPlace,
  wantThing,
  type DecisionKind,
  type PlaceKind,
  type TripOptions,
  type Vehicle,
} from '../../src/lib/tripOptions'

export * from '../../src/lib/tripOptions'

const HELP = `Trip options

  node trip-options.mjs <command> [arguments] [--file <path>] [--by <name>]

The file is trip-options.json, a folder that holds one, or a zip package. Default: the current folder.

Read
  overview                              Budget, decisions, deadlines, what is undecided
  decision <id>                         Every option, priced through the whole trip
  day <number>                          One day: timeline and costs
  preview <decision=option> ...         What choices would do, without taking them
  bookings                              Booked, still to book, and the rooms or pods each takes
  receipt [--csv <file>]                The bill by day: paid, price seen or estimate
  groups [<people> ...]                 The same plan for others: 4, or by who shares a room, 2+2 or 2+1+1
  places [<area>]                       An area's places, and its stays by how close they are to the wanted ones
  ways <from> [<to>]                    Every way between two places: one-way time, fare, steps, sailings
  rates                                 The exchange rates used, their date and source
  brief <topic>                         What to give any agent to research something for this trip, and how to answer
  things [<thing>]                      What there is to do and the day each is on; for one, every day it could go on
  things-brief [<what to look for>]     What to give any agent to find more to do, and how to answer
  guides [<guide>]                      Guides to read; for one, its parts as add-guide takes them
  guide-brief [<topic>] [--again <guide>]
                                        What a guide is made of, for a new one or to make one again out of parts
  check-days                            What does not work: closed, too far, no room, booked but dropped
  compare [<comparison>]                Towns or versions of the trip weighed against each other
  stations [<area>]                     Stations and piers, and the lines used there
  plan                                  The plan in words (Markdown)
  presets | scenarios | notes           Those lists
  check                                 Read the file and report its size and gaps

Work (writes the file)
  choose <decision=option> ...          Take options; <decision=> leaves one undecided
  party <people>                        Who is travelling: 4, or by who shares a room, 2+1. Rooms and totals follow
  want <place> | unwant <place>         Places to go to, which the stays of that area are weighed by
  add-research <file.json>              Take in an answer to a brief: a decision with every option. Again to update it
  need <decision> <need> <amount>       How much of a need each person wants, such as GB a day
  plan-thing <thing> <day>              Put it on a day, if it fits [--room yes]: let what is in the way swap or go
                                        [--anyway yes]: put it there although it does not work
  drop-thing <thing>                    Off its day, with its hours, tickets and fares. It stays on the list
  want-thing | unwant-thing <thing>     Star it; one wanted and on no day shows in check-days
  add-things <file.json>                Take in an answer to things-brief. The same ids again update them
  remove-thing <thing> | reset-things   One added here off the list | everything back on the file's days
  add-guide <file.json>                 Take in an answer to guide-brief. The same id again takes its place
  remove-guide <guide>                  One added here; a page that was made again is the page once more
  add-place <name> --at <lng,lat>       [--area] [--kind sight|food|shop|station|pier] [--note] [--link]
  add-way <from> <to> <name> --minutes <n>
                                        [--wait <n>] [--walk <n>] [--fare <each>] [--vehicle train|bus|boat|car]
                                        [--departs 09:45,10:15] [--note] [--link]
  remove-place <place> | remove-way <id>
  booked <decision/option | buy/id>     Record a booking: [--price] [--paid] [--people] [--currency]
  unbook <decision/option | buy/id>
  skip-booking <key> | restore-booking <key>   Change a reminder only, using a key from bookings
  price <decision/option> <amount>      A price seen for everyone now [--link] [--currency]; "none" forgets it
  show-in <currency>                    Give every total in another currency too. Prices stay as they were found
  rate <currency> <amount>              What 1 of it costs in the trip's currency; "daily" goes back to the daily rate
  update-rates                          Fetch the daily rates (Bank of Canada, else the European Central Bank)
  preset <id>                           Take a preset's choices
  settle <decision> | reopen <decision>
  shortlist | rule-out | unmark <decision/option>
  note <text> [--about <decision or decision/option>]
                                        [--sure confirmed|reported|check] [--link <url>]: something found out
  add-decision <title> [--kind stay|transport|activity|order|other] [--day <n>] [--nights <n>]
                                        [--area <town>] [--within <region or country>]
  add-option <decision> <title> --price <amount> [--currency] [--detail] [--note] [--link <url>] [--at <lng,lat>]
                                        [--like <option>] [--sleeps <n>] [--unit room|pod|cabin]
  set-day <number> <plan.json>          Write a day by hand; "reset" for the file's own

Files
  new <folder> --title <title> [--start YYYY-MM-DD] [--days <n>] [--party <n>] [--currency CAD] [--by-car yes]
  export <out.zip>                      The package with the trip as it is now
`

interface Flags {
  [name: string]: string | undefined
}

function split(args: string[]) {
  const flags: Flags = {}
  const words: string[] = []
  for (let i = 0; i < args.length; i++) {
    const [, name, value] = /^--([\w-]+)(?:=([\s\S]*))?$/.exec(args[i]) ?? []
    if (!name) words.push(args[i])
    else {
      flags[name] = value ?? args[++i]
      if (flags[name] === undefined) throw Error(`--${name} needs a value.`)
    }
  }
  return { flags, words }
}

function number(flags: Flags, name: string): number | undefined {
  const value = flags[name]
  if (value === undefined) return undefined
  if (value.trim() === '' || !Number.isFinite(Number(value))) throw Error(`--${name} must be a number.`)
  return Number(value)
}

function point(flags: Flags): [number, number] | undefined {
  if (flags.at === undefined) return undefined
  const [lng, lat] = flags.at.split(',').map((part) => Number(part.trim() || NaN))
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) throw Error('--at must be longitude,latitude.')
  return [lng, lat]
}

function pairs(words: string[]) {
  if (!words.length) throw Error('Name choices as decision=option.')
  return words.map((word) => {
    const at = word.indexOf('=')
    if (at < 1) throw Error(`"${word}" is not decision=option.`)
    return [word.slice(0, at), word.slice(at + 1)] as const
  })
}

export async function runCli(args: string[], say: (text: string) => void = console.log): Promise<void> {
  const { flags, words } = split(args)
  const [command = 'help', ...rest] = words
  const [first = '', second = '', third = ''] = rest
  if (command === 'help') return say(HELP)
  const show = (value: unknown) => say(typeof value === 'string' ? value : JSON.stringify(value, null, 2))

  if (command === 'new') {
    if (!first || !flags.title) throw Error('new needs a folder and --title.')
    const file = join(first, TRIP_OPTIONS_FILE)
    if (!existsSync(first)) throw Error(`The folder ${first} does not exist.`)
    if (existsSync(file)) throw Error(`${file} already exists.`)
    const trip = createTripOptions({
      title: flags.title,
      startDate: flags.start,
      dayCount: number(flags, 'days'),
      party: number(flags, 'party'),
      currency: flags.currency,
      byCar: !!flags['by-car'],
    })
    writeFileSync(file, tripJson(trip))
    writeFileSync(join(first, GUIDE_FILE), AGENT_GUIDE)
    return say(`Started ${file}`)
  }

  const given = flags.file ?? '.'
  const path = statSync(given).isDirectory() ? join(given, TRIP_OPTIONS_FILE) : given
  const bytes = new Uint8Array(readFileSync(path))
  const { trip, root } = openTripPackage(bytes)
  const author = { by: flags.by ?? 'Command line' }
  const save = (next: TripOptions, message: string) => {
    if (root === null) {
      writeFileSync(path, tripJson(next))
      const plan = join(path, '..', PLAN_FILE)
      if (existsSync(plan)) writeFileSync(plan, tripMarkdown(next))
    } else writeFileSync(path, exportTripPackage(next, { bytes, root }))
    const { total, remaining, currency } = describeTrip(next).budget
    say(`${message}\nTotal ${total} ${currency}, ${remaining} still to pay.`)
  }

  switch (command) {
    case 'overview':
      return show(describeTrip(trip))
    case 'decision':
      return show(describeDecision(trip, requireDecision(trip, first)))
    case 'day':
      return show(describeDay(trip, Number(first) - 1))
    case 'preview': {
      const choices = Object.fromEntries(pairs(rest))
      return show(describePreview(chooseAll(trip, choices, '', author) && trip, choices))
    }
    case 'bookings':
      return show(describeBookings(trip))
    case 'receipt': {
      if (!flags.csv) return show(describeReceipt(trip))
      if (existsSync(flags.csv)) throw Error(`${flags.csv} already exists.`)
      writeFileSync(flags.csv, '\ufeff' + receiptCsv(trip))
      return say(`Wrote ${flags.csv}`)
    }
    case 'groups': {
      return show(describeGroups(trip, rest.length ? rest.map(readSharing) : undefined))
    }
    case 'places':
      return show(first ? describeArea(trip, first) : tripAreas(trip).map((area) => describeArea(trip, area)))
    case 'ways':
      return show(describeWays(trip, first, second || undefined))
    case 'rates':
      return show(usedCurrencies(trip).map((currency) => rateWords(trip, currency) || `No rate for ${currency}`))
    case 'show-in':
      return save(showIn(trip, first.toUpperCase(), author), `Totals are given in ${first.toUpperCase()} too.`)
    case 'rate': {
      const next = setRate(trip, first.toUpperCase(), second === 'daily' ? null : Number(second || NaN), author)
      return save(next, `Rate of ${first.toUpperCase()}: ${second}.`)
    }
    case 'update-rates': {
      const table = await fetchRates(fetch, trip.currency)
      return save(takeRates(trip, table), `Rates of ${table.date} from the ${table.by}.`)
    }
    case 'brief':
      return show(researchBrief(trip, first))
    case 'add-research': {
      const {
        trip: next,
        decision,
        options,
        updated,
        dropped,
      } = addResearch(trip, readResearchText(readFileSync(first, 'utf8')), author)
      return save(next, [`${updated ? 'Updated' : 'Added'} ${decision}: ${options} options.`, dropped].join(' ').trim())
    }
    case 'need':
      return save(setNeed(trip, first, second, third ? Number(third) : NaN, author), `${second}: ${third}.`)
    case 'things':
      return show(first ? describeThing(trip, first) : describeThings(trip))
    case 'things-brief':
      return show(thingsBrief(trip, first))
    case 'guides': {
      const guides = tripGuides(trip)
      if (!first)
        return show(
          guides.map(({ id, title, summary, file, parts }) => ({ id, title, summary, file, parts: parts?.length })),
        )
      const guide = guides.find(({ id }) => id === first)
      if (!guide) throw Error(`No guide "${first}". Guides: ${guides.map(({ id }) => id).join(', ') || 'none yet'}.`)
      return show(guide)
    }
    case 'guide-brief':
      return show(guideBrief(trip, first, flags.again))
    case 'add-guide': {
      const added = addGuide(trip, readResearchText(readFileSync(first, 'utf8')), author)
      return save(added.trip, `${added.updated ? 'Rewrote' : 'Added'} ${added.id}.`)
    }
    case 'remove-guide':
      return save(removeGuide(trip, first, author), `Removed ${first}.`)
    case 'check-days':
      return show(
        checkDays(trip).map(({ day, ...problem }) => ({ ...problem, ...(day === undefined ? {} : { day: day + 1 }) })),
      )
    case 'compare':
      return show(
        first
          ? describeComparison(trip, first)
          : trip.comparisons.map(({ id, title, question }) => ({ id, title, question })),
      )
    case 'plan-thing': {
      const how = { makeRoom: flags.room === 'yes', anyway: flags.anyway === 'yes' }
      return save(planThing(trip, first, Number(second) - 1, author, how), `${first} is on day ${second}.`)
    }
    case 'drop-thing':
      return save(placeThings(trip, { [first]: null }, author), `${first} is off the plan.`)
    case 'want-thing':
    case 'unwant-thing':
      return save(wantThing(trip, first, command === 'want-thing', author), `${first}: ${command}.`)
    case 'add-things': {
      const added = addThings(trip, readResearchText(readFileSync(first, 'utf8')), author)
      return save(added.trip, `Added ${added.ids.join(', ')}.`)
    }
    case 'remove-thing':
      return save(removeThing(trip, first, author), `Removed ${first}.`)
    case 'reset-things':
      return save(resetPlaced(trip, author), 'Everything is on the days the file has it on.')
    case 'stations':
      return show(describeStations(trip, first || undefined))
    case 'plan':
      return show(tripMarkdown(trip))
    case 'presets':
      return show(trip.presets)
    case 'scenarios':
      return show(trip.scenarios)
    case 'notes':
      return show(trip.work.notes)
    case 'check': {
      const { undecided, bookedButUnused, budget } = describeTrip(trip)
      return show({
        file: path,
        bytes: bytes.length,
        decisions: trip.decisions.length,
        undecided,
        bookedButUnused,
        budget,
      })
    }
    case 'choose': {
      let next = trip
      for (const [decision, option] of pairs(rest)) next = chooseOption(next, decision, option || null, author)
      return save(next, `Chose ${rest.join(', ')}.`)
    }
    case 'party':
      return save(setParty(trip, readSharing(first), author), `Travelling: ${first}.`)
    case 'want':
    case 'unwant':
      return save(wantPlace(trip, first, command === 'want', author), `${first}: ${command}.`)
    case 'add-place': {
      const at = point(flags)
      if (!at) throw Error('Give --at as longitude,latitude.')
      const added = addPlace(
        trip,
        {
          name: first,
          at,
          area: flags.area,
          kind: flags.kind as PlaceKind | undefined,
          note: flags.note,
          url: flags.link,
        },
        author,
      )
      return save(added.trip, `Added place ${added.id} in ${added.place.area ?? 'no area'}.`)
    }
    case 'remove-place':
      return save(removePlace(trip, first, author), `Removed ${first}.`)
    case 'add-way': {
      const added = addWay(
        trip,
        {
          from: first,
          to: second,
          title: third,
          minutes: number(flags, 'minutes') ?? 0,
          wait: number(flags, 'wait'),
          walk: number(flags, 'walk'),
          fare: number(flags, 'fare'),
          vehicle: flags.vehicle as Vehicle | undefined,
          departures: flags.departs?.split(','),
          note: flags.note,
          url: flags.link,
        },
        author,
      )
      return save(added.trip, `Added way ${added.id}.`)
    }
    case 'remove-way':
      return save(removeWay(trip, first, author), `Removed ${first}.`)
    case 'booked': {
      const [price, paid, party] = ['price', 'paid', 'people'].map((name) => number(flags, name))
      const currency = flags.currency?.toUpperCase()
      return save(recordBooking(trip, first, { price, paid, party, currency }, author), `Booked ${first}.`)
    }
    case 'unbook':
      return save(cancelBooking(trip, first, author), `${first} is not booked.`)
    case 'skip-booking':
    case 'restore-booking':
      return save(setBookingNeeded(trip, first, command === 'restore-booking', author), `${command} ${first}.`)
    case 'price': {
      if (!second) throw Error('Give the amount, or "none".')
      const amount = second === 'none' ? null : Number(second)
      const how = { link: flags.link, currency: flags.currency?.toUpperCase() }
      return save(setPrice(trip, first, amount, author, how), `Price of ${first}: ${second}.`)
    }
    case 'preset': {
      const preset = trip.presets.find(({ id }) => id === first)
      if (!preset) throw Error(`No preset "${first}". Presets: ${trip.presets.map(({ id }) => id).join(', ')}.`)
      return save(chooseAll(trip, preset.chosen, `Preset: ${preset.title}`, author), `Took ${preset.title}.`)
    }
    case 'settle':
    case 'reopen':
      return save(
        setStatus(trip, first, command === 'settle' ? 'settled' : 'open', author),
        `${first}: ${command === 'settle' ? 'settled' : 'reopened'}.`,
      )
    case 'shortlist':
    case 'rule-out':
    case 'unmark': {
      const [decision, option = ''] = first.split('/')
      const mark = command === 'shortlist' ? 'shortlist' : command === 'rule-out' ? 'out' : null
      return save(markOption(trip, decision, option, mark, author), `${first}: ${command}.`)
    }
    case 'note':
      return save(addNote(trip, first, flags.about, author, { sure: flags.sure, url: flags.link }), 'Note added.')
    case 'add-decision': {
      const day = number(flags, 'day')
      const added = addDecision(
        trip,
        {
          title: first,
          kind: flags.kind as DecisionKind | undefined,
          day: day === undefined ? undefined : day - 1,
          nights: number(flags, 'nights'),
          area: flags.area,
          within: flags.within,
        },
        author,
      )
      return save(added.trip, `Added decision ${added.decision.id}.`)
    }
    case 'add-option': {
      const added = addOption(
        trip,
        first,
        {
          title: second,
          price: number(flags, 'price'),
          currency: flags.currency?.toUpperCase(),
          sleeps: number(flags, 'sleeps'),
          unit: flags.unit,
          detail: flags.detail,
          note: flags.note,
          basedOn: flags.like,
          links: flags.link ? [{ title: 'Source', url: flags.link }] : undefined,
          at: point(flags),
        },
        author,
      )
      return save(added.trip, `Added option ${added.option.id}.`)
    }
    case 'set-day': {
      const plan = second === 'reset' ? null : (JSON.parse(readFileSync(second, 'utf8')) as unknown)
      return save(setDay(trip, Number(first) - 1, plan, author), `Day ${first} written.`)
    }
    case 'export': {
      if (!first) throw Error('export needs a file name.')
      if (existsSync(first)) throw Error(`${first} already exists.`)
      writeFileSync(first, exportTripPackage(trip, root === null ? undefined : { bytes, root }))
      return say(`Wrote ${first}`)
    }
    default:
      throw Error(`Unknown command "${command}". Run help.`)
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))
  runCli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
