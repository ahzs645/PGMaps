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
  cancelBooking,
  chooseAll,
  chooseOption,
  createTripOptions,
  describeBookings,
  describeDay,
  describeDecision,
  describeGroups,
  describePreview,
  describeReceipt,
  describeTrip,
  exportTripPackage,
  markOption,
  openTripPackage,
  receiptCsv,
  recordBooking,
  requireDecision,
  setDay,
  setParty,
  setPrice,
  setStatus,
  tripJson,
  tripMarkdown,
  type DecisionKind,
  type TripOptions,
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
  groups [<people> ...]                 The same plan for other numbers of people
  plan                                  The plan in words (Markdown)
  presets | scenarios | notes           Those lists
  check                                 Read the file and report its size and gaps

Work (writes the file)
  choose <decision=option> ...          Take options; <decision=> leaves one undecided
  party <people>                        How many are travelling; rooms, tickets and totals follow
  booked <decision/option | buy/id>     Record a booking: [--price] [--paid] [--people]
  unbook <decision/option | buy/id>
  price <decision/option> <amount>      A price seen for everyone now [--link]; "none" forgets it
  preset <id>                           Take a preset's choices
  settle <decision> | reopen <decision>
  shortlist | rule-out | unmark <decision/option>
  note <text> [--about <decision or decision/option>]
  add-decision <title> [--kind stay|transport|activity|order|other] [--day <n>] [--nights <n>]
  add-option <decision> <title> --price <amount> [--detail] [--note] [--link <url>] [--at <lng,lat>]
                                        [--like <option>] [--sleeps <n>] [--unit room|pod|cabin]
  set-day <number> <plan.json>          Write a day by hand; "reset" for the file's own

Files
  new <folder> --title <title> [--start YYYY-MM-DD] [--days <n>] [--party <n>] [--currency CAD]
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

function pairs(words: string[]) {
  if (!words.length) throw Error('Name choices as decision=option.')
  return words.map((word) => {
    const at = word.indexOf('=')
    if (at < 1) throw Error(`"${word}" is not decision=option.`)
    return [word.slice(0, at), word.slice(at + 1)] as const
  })
}

export function runCli(args: string[], say: (text: string) => void = console.log): void {
  const { flags, words } = split(args)
  const [command = 'help', ...rest] = words
  const [first = '', second = ''] = rest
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
      const sizes = rest.map(Number)
      if (sizes.some((size) => !Number.isInteger(size) || size < 1 || size > 100))
        throw Error('Give whole numbers of people from 1 to 100.')
      return show(describeGroups(trip, sizes.length ? sizes : undefined))
    }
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
      return save(setParty(trip, Number(first), author), `Travelling: ${first}.`)
    case 'booked': {
      const [price, paid, party] = ['price', 'paid', 'people'].map((name) => number(flags, name))
      return save(recordBooking(trip, first, { price, paid, party }, author), `Booked ${first}.`)
    }
    case 'unbook':
      return save(cancelBooking(trip, first, author), `${first} is not booked.`)
    case 'price': {
      if (!second) throw Error('Give the amount, or "none".')
      const amount = second === 'none' ? null : Number(second)
      return save(setPrice(trip, first, amount, author, { link: flags.link }), `Price of ${first}: ${second}.`)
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
      return save(addNote(trip, first, flags.about, author), 'Note added.')
    case 'add-decision': {
      const day = number(flags, 'day')
      const added = addDecision(
        trip,
        {
          title: first,
          kind: flags.kind as DecisionKind | undefined,
          day: day === undefined ? undefined : day - 1,
          nights: number(flags, 'nights'),
        },
        author,
      )
      return save(added.trip, `Added decision ${added.decision.id}.`)
    }
    case 'add-option': {
      const at = flags.at?.split(',').map(Number)
      const added = addOption(
        trip,
        first,
        {
          title: second,
          price: number(flags, 'price'),
          sleeps: number(flags, 'sleeps'),
          unit: flags.unit,
          detail: flags.detail,
          note: flags.note,
          basedOn: flags.like,
          links: flags.link ? [{ title: 'Source', url: flags.link }] : undefined,
          at: at && [at[0], at[1]],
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
  try {
    runCli(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
