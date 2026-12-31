/**
 * Fewer, plainer indoor steps. The visitor says every bend of 30 degrees or more. A person following a hallway
 * needs words only where they could go another way, so this reads the walked line again with what lies round it
 * (`stepMap.ts`) and says those turns, the side a door or lift is on, and how a hallway turns by itself.
 *
 * Lifts, stairs, steps, ramps, thresholds and anything else not known here are passed on word for word. No DOM.
 */
import type { Storey } from './mapFloors'
import liftDoors from './lift-doors.json'
import { apart, headingOf, type Spot, type StepMap } from './stepMap'

export interface Said {
  message: string
  metres: number
  floor: Storey
  /** The part of the walked line it covers. */
  points: Spot[]
}
export interface PlainStep {
  message: string
  metres: number
  /** Positions of the visitor's own steps it stands for, in order. */
  from: number[]
  points: Spot[]
}
type Lift = { floors: string[]; at?: number[]; out: number[] }
/** Which way a person faces on leaving a lift, as a heading. Nothing where the drawings do not settle it. */
export type LiftFacing = (floor: Storey, landing: Spot) => number | undefined
export const facingFrom =
  (lifts: readonly Lift[]): LiftFacing =>
  (floor, [x, z]) => {
    const lift = lifts.find(({ floors, at }) => at && floors.includes(floor) && apart([at[0], at[1]], [x, z]) < 0.1)
    return lift && headingOf([0, 0], [lift.out[0], lift.out[1]])
  }
type Join = 'door' | 'lift' | 'steps' | 'ramp'
/** What a walk comes from or goes on to, and the heading a person has there where it is known. */
export type Beside = { by: Join; heading?: number; door?: string }
const besideName = ({ by, door }: Beside) => (by === 'door' && door ? 'door ' + door : 'the ' + by)
/** What lies either side of these steps on a longer trip. Nothing where they are its own start or end. */
export type Around = { before?: Beside; after?: Beside }

const joinOf = (message: string): Join | undefined =>
  /\b(lift|elevator)\b/.test(message)
    ? 'lift'
    : /\bramp\b/.test(message)
      ? 'ramp'
      : /\b(steps|stairs?)\b/.test(message)
        ? 'steps'
        : undefined

/** Metres and degrees. Measured on 1,500 trips between rooms picked at random. */
const rules = {
  /** The line is straightened by this much before its bends are read, so that a small jog is no bend. */
  jog: 1,
  /** Bends closer than this are one turn, as long as all of it fits in `span`. */
  together: 5,
  span: 6,
  /** The least turn said, as the visitor's own. */
  turn: 30,
  /** Down to this at a fork where the visitor said something too. */
  fork: 20,
  /** Under this a bend is "Bear", over `around` it is "Turn around". */
  bear: 60,
  around: 150,
  /** With no other way a bend under this needs no word. */
  gentle: 45,
  /** More than this from the way ahead is not beside a person. */
  beside: 135,
  /** Shorter side lines are alcoves and doors, and about straight ahead even less is a way to go wrong. */
  branch: 6,
  ahead: 4,
  /** This much open floor is another way, whether or not a line follows it. */
  open: 8,
  /** Lines this close to a bend leave from it. */
  at: 2,
  /** A shift to the side by this much is not said when the way on is in sight. */
  shift: 2,
  /** The way out of a door or into one, out of a lift or off steps, and the turns that only lead up to an end. */
  door: 3,
  landing: 6,
  last: 5,
  /** Less floor than this ahead is the end of a hallway. */
  end: 5,
  /** A building left again within this is only passed through. */
  through: 25,
  /** Two bends the same way no further apart are told as one. */
  again: 8,
  /** What is further off is not "just ahead". */
  near: 15,
}
const known = /^(Start |Arrive |Turn (left|right|around)$|Bear (left|right)$|Head straight$|Continue into building )/
const starts = /^Start (on the hallway pathway near |in the hallway center near |outside |near )?/
const turned = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180
const side = (degrees: number) => (degrees > 0 ? 'left' : 'right')
const lower = (words: string) => words[0].toLowerCase() + words.slice(1)
const turnWords = (degrees: number) =>
  Math.abs(degrees) > rules.around
    ? 'Turn around'
    : (Math.abs(degrees) < rules.bear ? 'Bear ' : 'Turn ') + side(degrees)

/** One turn, of one or more bends. Headings are those of the straight stretches either side of it. */
type Turn = {
  from: number
  to: number
  /** Where most of it is. */
  main: number
  net: number
  bends: number[]
  before: number
  after: number
  /** It only leads out of a door, or up to the end. */
  start?: boolean
  stop?: boolean
}
type Telling = {
  at: number
  words?: string
  turn?: Turn
  degrees?: number
  /** The hallway's own turn, told before a person gets to it. */
  corner?: Turn
  building?: string
  /** Which side the end is on. 0 is straight ahead. */
  beside?: number
}

/** Positions of the corners left once the line is straightened (Douglas-Peucker). */
function cornersOf(line: readonly Spot[], from: number, to: number): number[] {
  const [a, b] = [line[from], line[to]]
  const length = apart(a, b)
  let far = rules.jog
  let corner = -1
  for (let i = from + 1; i < to; i++) {
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]]
    const t = length ? Math.max(0, Math.min(1, ((line[i][0] - a[0]) * dx + (line[i][1] - a[1]) * dz) / length ** 2)) : 0
    const away = apart(line[i], [a[0] + t * dx, a[1] + t * dz])
    if (away > far) [far, corner] = [away, i]
  }
  return corner < 0 ? [from, to] : [...cornersOf(line, from, corner), ...cornersOf(line, corner, to).slice(1)]
}

/** One unbroken walk on one floor, between lifts, stairs and the trip's own ends. */
function walk(said: readonly Said[], first: number, map: StepMap, { before: from, after: goal }: Around) {
  const storey = map.storey(said[0].floor)
  const departs = starts.test(said[0].message)
  const arrival = said.at(-1)!.message.startsWith('Arrive ') ? said.at(-1) : undefined
  const ends = arrival ?? goal
  const line: Spot[] = []
  const owner: number[] = []
  const borders: { at: number; building: string }[] = []
  said.forEach((step, i) => {
    const building = /^Continue into building (\w+)/.exec(step.message)?.[1]
    if (building) borders.push({ at: Math.max(0, line.length - 1), building })
    for (const spot of step.points)
      if (!line.length || apart(line.at(-1)!, spot) > 0.005) {
        line.push(spot)
        owner.push(first + i)
      }
  })
  const end = line.length - 1
  if (storey < 0 || end < 1)
    return said.map(
      (s, i): PlainStep => ({ message: s.message, metres: s.metres, points: s.points, from: [first + i] }),
    )

  const along = [0]
  for (let i = 1; i <= end; i++) along.push(along[i - 1] + apart(line[i - 1], line[i]))
  const total = along[end]
  // The steps' metres are on the ground and the line is in the drawing's, about 0.1% shorter.
  const scale = said.reduce((sum, s) => sum + s.metres, 0) / total
  const headings = line.slice(1).map((spot, i) => headingOf(line[i], spot))
  const spotAt = (metres: number): Spot => {
    const m = Math.max(0, Math.min(total, metres))
    const i = Math.max(
      1,
      along.findIndex((d) => d >= m),
    )
    const t = (m - along[i - 1]) / (along[i] - along[i - 1])
    const [a, b] = [line[i - 1], line[i]]
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
  }
  const seesPast = (from: number, to: number) => map.sees(storey, spotAt(along[from] - 2), spotAt(along[to] + 4))

  // The way out of a door or lift and into the last one are too short for the straightening, so read them first.
  const bends = (i: number) => i > 0 && i < end && Math.abs(turned(headings[i] - headings[i - 1])) >= rules.turn
  const positions = line.map((_, i) => i)
  const out = positions.find(bends)
  const lead = from && from.by !== 'door' ? rules.landing : departs ? rules.door : 0
  const a = out !== undefined && along[out] <= lead ? out : 0
  const into = positions.filter(bends).at(-1)
  const b = ends && into !== undefined && into > a && total - along[into] <= rules.door ? into : end

  const corners = cornersOf(line, a, b)
  const legs = corners.slice(1).map((c, i) => headingOf(line[corners[i]], line[c]))
  const found: { at: number; before: number; after: number; start?: boolean; stop?: boolean }[] = []
  if (a > 0) found.push({ at: a, before: headingOf(line[0], line[a]), after: legs[0], start: true })
  legs.slice(1).forEach((after, i) => found.push({ at: corners[i + 1], before: legs[i], after }))
  if (b < end) found.push({ at: b, before: legs.at(-1)!, after: headingOf(line[b], line[end]), stop: true })

  const turns: Turn[] = []
  for (const { at, before, after, start, stop } of found) {
    const degrees = turned(after - before)
    const size = Math.abs(degrees)
    if (size < 5) continue
    const last = turns.at(-1)
    if (last && !stop && !(last.start && size >= rules.gentle)) {
      const close = along[at] - along[last.to] < rules.together && along[at] - along[last.from] < rules.span
      const net = Math.abs(last.net)
      const bend = last.bends.at(-1)!
      const oneWay = degrees * last.net > 0 || size < rules.fork || net < rules.fork
      const cancels = Math.abs(last.net + degrees) < rules.turn
      const soft = size < rules.bear || Math.abs(bend) < rules.bear
      if (close && (oneWay || cancels) && (soft || (degrees * bend < 0 && seesPast(last.from, at)))) {
        if (size > Math.max(...last.bends.map(Math.abs))) last.main = at
        last.to = at
        last.net += degrees
        last.bends.push(degrees)
        last.after = after
        continue
      }
    }
    turns.push({ from: at, to: at, main: at, net: degrees, bends: [degrees], before, after, start, stop })
  }

  // Turns just before the end are one: the side it is on. Not from round a corner, where it is out of sight.
  if (ends)
    for (let i = 0; i < turns.length; i++) {
      const { from, start, before } = turns[i]
      const left = total - along[from]
      if (start || left > rules.last || (left > rules.door && !map.sees(storey, line[from], spotAt(total - 0.5))))
        continue
      const rest = turns.slice(i)
      const net = turned(rest.at(-1)!.after - before)
      if (Math.abs(net) > rules.beside) continue
      if (Math.abs(net) < rules.turn && !map.sees(storey, spotAt(along[from] - 2), line[end])) continue
      turns.splice(i, rest.length, {
        ...rest[0],
        to: rest.at(-1)!.to,
        net,
        bends: rest.flatMap((t) => t.bends),
        stop: true,
      })
      break
    }

  const nodes = line.map((spot) => map.near(storey, spot, 0.03))
  const walked = new Set(nodes.flat())
  /** What a person could do instead at a turn, in degrees from the way they are going. */
  function otherWays({ from, to, net, before, after }: Turn) {
    const ways: number[] = []
    let ahead = false
    for (let i = 0; i <= end; i++)
      if (along[i] >= along[from] - rules.at && along[i] <= along[to] + rules.at)
        for (const node of nodes[i])
          for (const { heading, to: on } of map.branches(node, walked, rules.ahead)) {
            const degrees = Math.abs(turned(heading - before))
            if (degrees <= 135 && (degrees < Math.abs(net) + 20 || map.leads(node, on, rules.branch)))
              ways.push(degrees)
          }
    for (const i of new Set([from, to])) {
      const going = i === from ? before : headings[i - 1]
      const way = turned(after - going)
      for (let look = -105; look <= 105; look += 15) {
        if (Math.abs(turned(look - way)) < 30 || (i !== from && Math.abs(look) > 75)) continue
        const angle = ((going + look) * Math.PI) / 180
        if (map.clear(storey, line[i], [Math.cos(angle), -Math.sin(angle)], rules.open) < rules.open) continue
        ways.push(Math.abs(turned(going + look - before)))
        if (Math.abs(look) <= 15) ahead = true
      }
    }
    return { any: ways.length > 0, ahead: ahead || ways.some((d) => d < 30), least: Math.min(Infinity, ...ways) }
  }
  /** Whether the visitor turned here too. What it left as straight on is not brought up. */
  const spoken = ({ from, to }: Turn) =>
    said.some(
      ({ message, points }) =>
        /^(Turn|Bear) /.test(message) &&
        [from - 1, from, to, to + 1].some((i) => line[i] && apart(line[i], points[0]) < 1.5),
    )

  const opening: Telling = { at: 0 }
  const told: Telling[] = [opening]
  for (const turn of turns) {
    const size = Math.abs(turn.net)
    if (turn.start) {
      opening.turn = turn
      opening.degrees = size >= rules.turn ? turn.net : 0
      continue
    }
    if (turn.stop) {
      told.at(-1)!.beside = size >= rules.turn ? turn.net : 0
      continue
    }
    const ways = otherWays(turn)
    if (size < rules.turn) {
      const sharp = turn.bends.find((d) => Math.abs(d) >= rules.turn)
      if (sharp !== undefined && turn.bends.length > 1) {
        const [p, q] = [line[turn.from], line[turn.to]]
        const shift = Math.abs(Math.sin(((headingOf(p, q) - turn.before) * Math.PI) / 180)) * apart(p, q)
        if (!ways.any || !spoken(turn) || (shift <= rules.shift && seesPast(turn.from, turn.to))) continue
        const most = Math.sign(sharp) * Math.max(...turn.bends.map((d) => d * Math.sign(sharp)))
        told.push({ at: turn.from, turn, words: `${turnWords(most)}, then ${side(-sharp)} at once` })
        continue
      }
      if (size < rules.fork || !ways.any || ways.least >= size + 45 || !spoken(turn)) continue
    }
    if (!ways.any) {
      if (size < rules.gentle) continue
      // One corner of the hallway may be told in the step before it. A second has its own.
      const last = told.at(-1)!
      if (!last.corner && !(last === opening && from && !opening.turn)) {
        last.corner = turn
        continue
      }
    }
    const most = Math.max(...turn.bends.map((d) => d * Math.sign(turn.net)))
    const last = told.at(-1)!
    // A hallway that bends twice the same way is one turn to a person walking it.
    if (last.degrees && last !== opening && !last.corner && size < rules.bear && Math.abs(last.degrees) < rules.bear)
      if (last.degrees * turn.net > 0 && along[turn.main] - along[last.at] <= rules.again) {
        last.degrees += turn.net
        continue
      }
    told.push({ at: turn.main, turn, degrees: Math.sign(turn.net) * Math.max(size, most) })
  }
  // Halls run through each other's buildings, so one left again at once is not worth a word.
  let inside = departs ? /\b(\d\d)-/.exec(said[0].message)?.[1] : undefined
  const entered = borders.filter(({ at, building }, i) => {
    const next = borders.slice(i + 1).find((b) => b.building === inside)
    if (building === inside || (next && along[next.at] - along[at] < rules.through)) return false
    inside = building
    return true
  })
  for (const { at, building } of entered) told.filter((t) => t.at <= at).at(-1)!.building = building

  // A lift's doors and a doorway are drawn, so which way a person faces there is known. The line on the floor
  // starts in front of them.
  if (from?.heading !== undefined) {
    const ahead = along.findIndex((d) => d >= 1)
    const goes = opening.turn?.after ?? headingOf(line[0], line[ahead < 0 ? end : ahead])
    opening.degrees = turned(goes - from.heading)
    // Along the front of the lift and then round a corner: the way on is not in sight from the door, so one
    // word for both turns would send a person into the wall across from it.
    const { turn } = opening
    if (from.by === 'lift' && turn && along[turn.from] >= rules.shift) {
      const first = turned(turn.before - from.heading)
      const apart = [first, turn.net].every((d) => Math.abs(d) >= rules.turn && Math.abs(d) <= rules.around)
      if (apart && !map.sees(storey, line[0], spotAt(along[turn.to] + 4)))
        opening.words = `${turnWords(first)}, then ${side(turn.net)}${first * turn.net > 0 ? ' again' : ''}`
    }
  }
  if (goal?.heading !== undefined) {
    const last = turns.at(-1)
    const beside = turned(goal.heading - (last?.stop ? last.before : legs.at(-1)!))
    if (Math.abs(beside) <= rules.beside) told.at(-1)!.beside = beside
  }

  function opens() {
    const { degrees, words } = opening
    const straight = !words && degrees !== undefined && Math.abs(degrees) < rules.turn
    const turn = words ?? (degrees === undefined || straight ? '' : turnWords(degrees))
    const leave = from?.by === 'lift' ? 'the lift' : departs && !from ? said[0].message.replace(starts, '') : ''
    if (leave) return 'Leave ' + leave + (turn ? ' and ' + lower(turn) : straight ? ' and go straight ahead' : '')
    if (!turn) return from ? 'Go straight ahead' : 'Continue straight'
    return turn + (from ? ' after ' + besideName(from) : '')
  }
  function where(turn: Turn) {
    const ahead = (turn.before * Math.PI) / 180
    const free = map.clear(storey, line[turn.main], [Math.cos(ahead), -Math.sin(ahead)], rules.end)
    if (free < rules.end && Math.abs(turn.net) >= rules.bear && along[turn.from] >= 8 && !otherWays(turn).ahead)
      return ' at the end of the hallway'
    const mark = map.landmark(storey, line[turn.main])
    // The lift a person has just left is no help.
    return mark && !(mark === 'lift' && from?.by === 'lift' && along[turn.from] < 10) ? ' by the ' + mark : ''
  }
  /** Where the lift, steps or door at the end of this walk is, from the last thing said. */
  function finds(place: Beside, beside: number, metres: number) {
    const name = besideName(place)
    const verb = place.by === 'steps' ? 'are' : 'is'
    if (Math.abs(beside) >= rules.turn) return `: ${name} ${verb} on the ${side(beside)}`
    return metres > rules.near ? `, then follow the hallway to ${name}` : `: ${name} ${verb} just ahead`
  }
  const steps = told.map((telling, i): PlainStep => {
    const to = told[i + 1]?.at ?? end
    const { at, turn, words, degrees, corner, building, beside } = telling
    let message = telling === opening ? opens() : (words ?? turnWords(degrees!) + where(turn!))
    if (building) message += ', on into building ' + building
    const metres = (along[to] - along[at]) * scale
    const ends = i === told.length - 1 && goal && beside !== undefined ? finds(goal, beside, metres) : ''
    // One way on, said once.
    if (corner)
      message += ends.startsWith(', then follow')
        ? ends.replace('hallway', 'hallway ' + side(corner.net))
        : ', then the hallway turns ' + side(corner.net) + ends
    else message += ends
    message = message.replace(/^(Go|Continue) straight( ahead)?, then follow/, 'Follow')
    return {
      message,
      metres,
      from: [...new Set(owner.slice(at + 1, to + 1))],
      points: line.slice(at, to + 1),
    }
  })
  if (arrival && !goal) {
    const { beside } = told.at(-1)!
    steps.push({
      message:
        arrival.message.replace(
          /^Arrive (on the hallway pathway near|in the hallway center near|outside) /,
          'Arrive at ',
        ) + (beside && Math.abs(beside) >= rules.turn ? ', on the ' + side(beside) : ''),
      metres: 0,
      from: [first + said.length - 1],
      points: [line[end]],
    })
  }
  return steps
}

export function plainSteps(
  steps: readonly Said[],
  map: StepMap,
  facing: LiftFacing = facingFrom(liftDoors),
  around: Around = {},
): PlainStep[] {
  const plain: PlainStep[] = []
  /** A step passed on word for word beside a walk. A person comes out of a lift the way they do not go in. */
  const beside = (step: Said | undefined, floor: Storey, landing: Spot, turn: number): Beside | undefined => {
    const by = step && joinOf(step.message)
    if (!by) return undefined
    const heading = by === 'lift' ? facing(floor, landing) : undefined
    return { by, heading: heading === undefined ? undefined : heading + turn }
  }
  for (let i = 0; i < steps.length; ) {
    if (!known.test(steps[i].message)) {
      const { message, metres, points } = steps[i]
      plain.push({ message, metres, points, from: [i] })
      i++
      continue
    }
    let to = i + 1
    while (
      to < steps.length &&
      known.test(steps[to].message) &&
      steps[to].floor === steps[i].floor &&
      !steps[to - 1].message.startsWith('Arrive ')
    )
      to++
    const { floor, points } = steps[i]
    const last = steps[to - 1].points
    plain.push(
      ...walk(steps.slice(i, to), i, map, {
        before: i ? beside(steps[i - 1], floor, points[0], 0) : around.before,
        after: to < steps.length ? beside(steps[to], floor, last[last.length - 1], 180) : around.after,
      }),
    )
    i = to
  }
  return plain
}
