import { pixel } from './alignment'
import type { Destination, Journey, Request } from './campusJourney'
import { lowerHall, onCampus, type Hall } from './lowerFloors'
import type { FloorLine } from './mapFloors'
import { distanceText, type XY } from './walking'

type Step = Journey['steps'][number]
type Landing = Hall['transfers'][number]

function metres(points: XY[]) {
  return points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - points[i][0], y - points[i][1]), 0)
}

// Each of the three independent corridor networks is a tree. Go up to
// the common junction, keeping all bends and door centres along the way.
function passage(hall: Hall, from: string, to: string): XY[] {
  function branch(id: string) {
    const path: string[] = []
    let node: string | undefined = id
    while (node) {
      path.push(node)
      node = hall.nodes[node][2]
    }
    return path
  }
  const a = branch(from),
    b = branch(to)
  while (a.length > 1 && b.length > 1 && a.at(-2) === b.at(-2)) {
    a.pop()
    b.pop()
  }
  return [...a, ...b.slice(0, -1).reverse()].map((id) => {
    const [x, y] = hall.nodes[id]
    return [x, y]
  })
}

export function lowerLine(hall: Hall, floor: 'B' | '1', path: XY[]): FloorLine {
  const height = floor === '1' && hall.building === '05' ? 1.1 : 0.1
  return { storey: floor, points: path.map((p) => [...onCampus(hall, p), height]) }
}

function walk(hall: Hall, floor: 'B' | '1', path: XY[], target: string): Step {
  const length = metres(path)
  return {
    floor,
    lower: lowerLine(hall, floor, path),
    metres: length,
    message: 'Follow the corridor to ' + target + ' · ' + distanceText(length),
  }
}

function transfer(hall: Hall, connection: Landing, number: string, up: boolean): Step[] {
  const { stairs, via, foot, upper } = connection
  const bottom = passage(hall, number, foot)
  const name = stairs ? stairs + ' stairs' : 'the lift'
  const first = up ? bottom : [...upper].reverse()
  const last = up ? upper : bottom.reverse()
  const start = up ? 'B' : '1'
  const end = up ? '1' : 'B'
  return [
    walk(hall, start, first, name),
    {
      floor: start,
      message: 'Take ' + name + ' to ' + (up ? 'Floor 1' : 'the basement'),
      lower: lowerLine(hall, start, [first.at(-1)!]),
      arrival: lowerLine(hall, end, [last[0]]),
    },
    walk(hall, end, last, up ? via : number),
  ]
}

function approach(req: Request, place: Destination, other: Destination, up: boolean) {
  const hall = lowerHall(place)
  if (!hall) return { anchor: place, steps: [], usesLift: false }
  const usable = hall.transfers.filter((t) => !t.stairs || req.profile === 'walk')
  const out = ({ stairs, lift }: Landing) => !!req.limits?.out?.(stairs ? { stairs } : { lift: lift ?? '' })
  const choices = usable.filter((t) => !out(t))
  if (!choices.length) throw Error('The lift or stairs to ' + place.name + ' are out of service.')
  const byDistance = (t: Landing) => metres(passage(hall, place.name, t.foot)) + metres(t.upper)
  // Honour an explicitly selected stair or upper landing. Otherwise use
  // the closest connection, with lifts only for the avoid-stairs profile.
  const landing =
    choices.find((t) => t.stairs === place.name) ??
    choices.find((t) => t.via === other.name) ??
    choices.sort((a, b) => byDistance(a) - byDistance(b))[0]
  const anchor = req.campus.directory.pick(landing.via, '1')
  if (!anchor) throw Error('Recheck the upper landing for ' + place.name + '.')
  return { anchor, steps: transfer(hall, landing, place.name, up), usesLift: !landing.stairs }
}

export async function lowerJourney(
  req: Request,
  signal: AbortSignal,
  route: (request: Request, signal: AbortSignal) => Promise<Journey>,
  project: () => (point: XY) => XY,
): Promise<Journey> {
  if (req.profile === 'strict') throw Error('Step-free access on the lower floor has not been verified.')
  const { from, to } = req
  const hall = lowerHall(from)
  if ('key' in from && 'key' in to && from.key === to.key) throw Error('Choose two different destinations.')
  const access = 'Lower floors may require permission. Confirm access on site.'
  if (hall && hall === lowerHall(to) && !req.outside) {
    const step = walk(hall, 'B', passage(hall, from.name, to.name), to.name)
    return { steps: [step], metres: step.metres!, warnings: [access], show() {} }
  }
  const a = approach(req, from, to, true),
    b = approach(req, to, from, false)
  const same = !req.outside && 'key' in a.anchor && 'key' in b.anchor && a.anchor.key === b.anchor.key
  const base: Journey = same
    ? { steps: [], metres: 0, warnings: [], show() {} }
    : await route({ ...req, from: a.anchor, to: b.anchor }, signal)
  signal.throwIfAborted()
  const added = [...a.steps, ...b.steps]
  const extra = added.reduce((sum, s) => sum + (s.metres ?? 0), 0)
  const shift = a.steps.length
  const warnings = new Set([access, ...base.warnings])
  if (a.usesLift || b.usesLift) warnings.add('Confirm that the lift serves the lower floor before travelling.')
  let overview = base.overview
  if (overview) {
    const forward = project()
    const lines = added.flatMap((s) =>
      s.lower && s.lower.points.length > 1 ? [s.lower.points.map(([x, z]) => forward(pixel(x, z)))] : [],
    )
    overview = {
      ...overview,
      indoor: [...overview.indoor, ...lines],
      indoorMetres: overview.indoorMetres + extra,
      extent: [...overview.extent, ...lines.flat()],
      doors: overview.doors.map((d) => ({ ...d, index: d.index + shift })),
      sections: Object.fromEntries(Object.entries(overview.sections).map(([i, v]) => [Number(i) + shift, v])),
    }
  }
  return {
    steps: [...a.steps, ...base.steps, ...b.steps],
    metres: base.metres + extra,
    warnings: [...warnings],
    overview,
    show(index, guide) {
      if (index === undefined) base.show()
      else if (index >= shift && index < shift + base.steps.length) base.show(index - shift, guide)
    },
  }
}
