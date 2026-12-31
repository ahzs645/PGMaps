/**
 * A run owns its physical state. No wall clock, browser API, renderer or film
 * time can advance it. A paused run is safe to keep while replaying the film.
 */
import { object, bool, int, list, oneOf } from '@/lib/jsonGuards'
import { practiceAction, unloaded, workOn, type Work } from './fieldwork'
import { initialKit, jobFor, searchFor, supplies, type Item } from './jobs'
import { clamp, mix, locate, station, filmAt } from './route'
import { center, course, grade, roadWidth } from './trail'
import { chapters, FIRST_STOP, indexOf, LAST_STOP, stops, TEAM_END } from './trip'

export type Keys = { forward: boolean; brake: boolean; left: boolean; right: boolean }
export const restKeys = (): Keys => ({ forward: false, brake: false, left: false, right: false })
export type Gear = 'N' | 'L' | 'D'
export type Run = Work & {
  distance: number
  gear: Gear
  on: boolean
  speed: number
  lateral: number
  velocity: number
  steering: number
  impact: number
  task: boolean
  step: number
  pitched: boolean
  fire: boolean
  water: number
  energy: number
  fuel: number
  condition: number
  kit: Item[]
  towing: boolean
  packed: boolean
  helped: boolean
  seconds: number
  cold: number
  repairs: number
  camps: number
  finds: number
  pickups: number
  stumbles: number
  message: string
  remaining: number
  finished: boolean
}

export const solo = (r: Run) => r.index > TEAM_END
export const terrainOf = (r: Run) => chapters[stops[r.index].chapter][3]
export const position = (r: Run) => locate(r.index, stops[r.index].approach ? r.distance / stops[r.index].approach : 1)
export const movieTime = (r: Run) => filmAt(r.index, position(r).fraction)
export const gameMetres = (r: Run) => station[r.index] - stops[r.index].approach + r.distance
export const gauge = (n: number) => clamp(n, 0, 100)

function add(r: Run, item: Item) {
  if (!r.kit.includes(item)) r.kit.push(item)
}
function inform(r: Run, message: string, seconds = 3.5) {
  r.message = message
  r.remaining = seconds
}

export function freshRun(): Run {
  return {
    index: FIRST_STOP,
    distance: 0,
    gear: 'N',
    on: false,
    speed: 0,
    lateral: 0,
    velocity: 0,
    steering: 0,
    impact: 0,
    ...unloaded,
    task: true,
    step: 0,
    pegs: 0,
    pitched: false,
    fire: false,
    water: 88,
    energy: 92,
    fuel: 100,
    condition: 100,
    kit: [...initialKit],
    towing: false,
    packed: false,
    helped: false,
    seconds: 0,
    cold: 0,
    repairs: 0,
    camps: 0,
    finds: 0,
    pickups: 0,
    stumbles: 0,
    message: '',
    remaining: 0,
    finished: false,
  }
}

function advance(r: Run) {
  const previous = stops[r.index]
  r.task = false
  r.step = 0
  r.fire = false
  r.pitched = false
  r.pegs = 0
  Object.assign(r, unloaded)
  if (r.index >= LAST_STOP) {
    r.remaining = 0
    r.cold = 0
    r.finished = true
    r.speed = 0
    r.on = false
    r.gear = 'N'
    return
  }
  const next = stops[++r.index]
  r.distance = 0
  if (previous.chapter !== next.chapter || next.approach === 0) {
    r.lateral = 0
    r.steering = 0
    r.velocity = 0
    r.speed = 0
  }
  if (next.id === 'return') {
    r.water = 100
    r.energy = 100
    r.fuel = 100
    r.condition = 100
    inform(r, 'Two years later · Back in Beatty, this time alone', 5)
  }
  if (previous.id === 'storm') r.cold = 65
  if (previous.id === 'frozen') r.cold = 0
  if (previous.id === 'epoxy') inform(r, 'Test the pulley • The patch is holding', 4)
  if (!next.approach) arrive(r)
}

function arrive(r: Run) {
  const stop = stops[r.index]
  r.distance = stop.approach
  if (stop.id === 'frozen') r.cold = 0
  if (stop.id === 'fuel') r.fuel = 0
  if (stop.id === 'mud') r.water = Math.max(5, r.water - 26)
  if (stop.id === 'dune') r.water = Math.min(12, r.water)
  if (stop.id === 'market') r.fuel = Math.min(3, r.fuel)
  if (stop.id === 'crest') inform(r, 'Over the crest • Keep left on the descent')
  if (stop.id === 'rainbow') inform(r, 'Double rainbow • Tightened the loose bolts')
  if (stop.id === 'return') r.gear = 'D'
  if (stop.id === 'rejoin') inform(r, 'Back in Minden • Mud has less grip')
  const job = jobFor(r.index)
  if (job) {
    r.task = true
    r.lateral = 0
    r.speed = 0
    r.velocity = 0
    r.steering = 0
    r.step = 0
    r.remaining = 0
    // Running out of fuel leaves the hardware intact.
    if (job.repair && stop.id !== 'fuel') r.condition = Math.min(79, r.condition)
    return
  }
  if (stop.approach > 0 && r.remaining <= 0) inform(r, stop.name, 2.5)
  advance(r)
}

export function jobStep(r: Run) {
  if (!r.task) return null
  let step = jobFor(r.index)?.steps[r.step]
  if (!step) return null
  const part = step.choices.find((c) => c.take)?.take
  // Preserve the diagnosis question. Looking for the missing part starts when
  // the player chooses it, or immediately on a single-action repair.
  if (part && !r.kit.includes(part) && (step.choices.length === 1 || r.helped)) step = searchFor(part, r.work !== 0)
  if (step.choices.some((c) => c.requires))
    step = { ...step, choices: step.choices.filter((c) => !c.requires || r.kit.includes(c.requires)) }
  if (!step.challenge && r.work) {
    return { ...step, choices: step.choices.map((c, i) => (r.work & (1 << i) ? { ...c, checked: true } : c)) }
  }
  return step
}

export function choose(r: Run, answer = 0) {
  const job = jobFor(r.index)
  const step = jobStep(r)
  const choice = step?.choices[step.challenge ? 0 : answer]
  if (!step || !choice || !job || choice.checked) return
  const stop = stops[r.index]
  const setback = (message: string) => {
    inform(r, message, 4)
    r.stumbles++
    r.seconds += 4
  }
  if (choice.wrong) {
    r.work |= 1 << answer
    return setback(choice.wrong)
  }
  r.remaining = 0
  // Diagnostics and searches have separate lists of places already checked.
  // The next task (including a dial or packing challenge) starts clean.
  if (!step.challenge) r.work = 0
  const needs = choice.take
  if (needs && !r.kit.includes(needs)) {
    r.helped = true
    return
  }
  if (step.challenge) {
    const result = workOn(r, step.challenge, answer)
    if (typeof result === 'object') return setback(result.error)
    if (result !== 'done') return
    Object.assign(r, unloaded)
  }
  if (choice.give) add(r, choice.give)
  if (step.search) {
    r.helped = false
    r.finds++
    inform(r, 'Found ' + supplies[step.search].toLowerCase() + ' • +35 points', 2.5)
    return
  }
  if (
    needs &&
    (['alloy', 'fuse', 'bolt', 'wheel', 'chain', 'epoxy', 'ring', 'pin', 'brace', 'disc'] as Item[]).includes(needs)
  )
    r.kit = r.kit.filter((item) => item !== needs)
  r.helped = false
  switch (choice.benefit) {
    case 'start':
      r.on = true
      break
    case 'tow':
      r.towing = true
      r.gear = 'L'
      break
    case 'release':
      r.towing = false
      r.gear = 'D'
      r.condition = 100
      break
    case 'low':
      r.gear = 'L'
      break
    case 'drive':
      r.gear = 'D'
      break
    case 'water':
      r.water = 100
      break
    case 'food':
      r.energy = 100
      break
    case 'fuel':
      r.fuel = 100
      break
    case 'service':
      r.condition = 100
      break
    case 'pitch':
      r.pitched = true
      break
    case 'stoke':
      r.fire = true
      break
    case 'rest':
      r.energy = 100
      r.condition = gauge(r.condition + 25)
      if (stop.kind !== 'camp') {
        r.fuel = 100
        r.water = 100
        r.condition = 100
      }
      if (stop.id === 'playa') r.gear = 'D'
      if (stop.id === 'frozen') r.gear = 'L'
      break
    case 'pack':
      r.packed = true
      r.kit = r.kit.filter((i) => i !== 'tins')
      add(r, 'light')
      break
  }
  if (stop.id === 'rack' && r.step === 0 && choice.benefit === 'service') {
    r.seconds += 180
    r.fuel = gauge(r.fuel - 22)
    r.step++
    inform(r, 'Rack welded • Three minutes added to your run', 4)
  }
  if (++r.step < job.steps.length) return
  if (stop.kind === 'camp') r.camps++
  if (job.repair) r.repairs++
  advance(r)
}

export function changeGear(r: Run) {
  if (r.task || r.finished) return
  r.gear = r.gear === 'D' ? 'L' : 'D'
  inform(r, r.gear === 'L' ? 'Low gear • More grip' : 'Drive • Higher top speed', 2)
}

/** Roadside assistance is always available. It costs run time, preventing
 * empty gauges, skipped caches and repeated collisions from locking a save. */
export function recover(r: Run) {
  if (r.task || r.finished) return
  r.lateral = 0
  r.speed = 0
  r.velocity = 0
  r.steering = 0
  r.water = Math.max(r.water, 50)
  r.fuel = Math.max(r.fuel, 50)
  r.condition = Math.max(r.condition, 70)
  r.energy = Math.max(70, r.energy)
  r.seconds += 20
  inform(r, 'Back on the trail • 20 seconds added')
}

export function tick(r: Run, keys: Keys, dt: number) {
  if (!(dt > 0) || r.finished) return
  dt = Math.min(dt, 0.1)
  r.remaining = Math.max(0, r.remaining - dt)
  r.impact = Math.max(0, r.impact - dt * 2.8)
  if (r.task || !r.on) return
  if (!keys.forward && r.speed <= 0.02) {
    r.speed = 0
    r.velocity = 0
    if (!r.cold) return
  }
  r.seconds += dt
  if (r.cold > 0) {
    r.cold = Math.max(0, r.cold - dt)
    if (!r.cold) {
      r.energy = Math.max(10, r.energy - 30)
      r.seconds += 30
      inform(r, 'Lost the light • 30 seconds added. Head for the trees.', 5)
    }
  }
  const stop = stops[r.index]
  const { obstacles, pickups } = course[stop.chapter]
  const land = terrainOf(r)
  const s = gameMetres(r)
  const mud = land === 'mud' || land === 'summit'
  const off = Math.abs(r.lateral) > roadWidth(land) - 0.45
  const low = r.gear === 'L'
  const slow = r.fuel <= 0 || r.condition <= 0 || r.water <= 0 || r.energy <= 0
  const limit =
    (low ? 5.7 : 10.3) * (off ? 0.44 : 1) * (r.towing ? 0.78 : 1) * (slow ? 0.38 : 1) * (mud && !low ? 0.72 : 1)
  const slope = (grade(land, s + 1) - grade(land, s - 1)) * 0.5
  const accel = keys.brake ? -8.5 : keys.forward ? (low ? 4.2 : 3.5) - r.speed * 0.12 : -2
  r.speed = clamp(r.speed + dt * (accel - 4 * slope - (r.speed > limit ? 8 : 0)), 0, Math.max(limit, r.speed))
  const steer = Number(keys.right) - Number(keys.left)
  const response = mud && !low ? 2.8 : 7.4
  r.steering = mix(r.steering, steer, 1 - Math.exp(-response * dt))
  // Light lane assist follows the trail's heading. Steering chooses the line
  // within it, with extra slip in the mud and snow.
  const bend = (center(land, s + 2) - 2 * center(land, s) + center(land, s - 2)) * 0.25
  const drift = bend * r.speed * r.speed * (low ? 0.08 : mud ? 0.8 : 0.35)
  const gust = land === 'dune' || land === 'storm' ? Math.sin(s * 0.086) * 0.56 : 0
  const target = r.steering * 3.85 - drift + gust - (steer ? 0 : r.lateral * 0.46)
  r.velocity = mix(r.velocity, target * clamp(r.speed * 0.36), 1 - Math.exp(-response * dt))
  r.lateral = clamp(r.lateral + r.velocity * dt, -5.8, 5.8)
  const dx = clamp(r.velocity * 0.2, -0.75, 0.75)
  const move = Math.min(stop.approach - r.distance, r.speed * dt * Math.cos(dx))
  r.distance += move
  r.fuel = gauge(r.fuel - move * (r.towing ? 0.051 : 0.032))
  r.water = gauge(r.water - move * (r.packed ? 0.025 : 0.034))
  r.energy = gauge(r.energy - move * (off ? 0.088 : 0.037))
  if (off) r.condition = gauge(r.condition - move * 0.12)
  for (const p of pickups) {
    if (p.index !== r.index || r.kit.includes(p.item) || Math.abs(s - p.s) > 1.8 || Math.abs(r.lateral - p.x) > 1.14)
      continue
    add(r, p.item)
    r.finds++
    r.pickups++
    inform(r, 'Found ' + supplies[p.item].toLowerCase() + ' • +25 pickup bonus')
  }
  for (const o of obstacles) {
    if (s >= o.s || s + move < o.s || Math.abs(r.lateral - o.x) > o.size + 0.53) continue
    const hit = o.kind === 'log' || o.kind === 'rock'
    const damage = hit ? (low ? 3 : 11) : low ? 0 : 4
    r.speed *= low ? 0.82 : hit ? 0.28 : 0.45
    r.impact = hit ? 0.85 : 0.48
    r.condition = gauge(r.condition - damage)
    if (damage > 0) {
      r.stumbles++
      inform(r, hit ? 'Hard hit • Steer around rocks' : 'Slipping • Try low gear', 2.1)
    }
  }
  if (r.distance >= stop.approach - 1e-6) arrive(r)
}

export function practice(index: number, atStop = false) {
  const target = Math.round(clamp(index, FIRST_STOP, LAST_STOP))
  const r = freshRun()
  // Same progression rules for chapter starts and practice jumps. No side
  // effects on the real save. Supply searches succeed without guessing.
  for (let n = 0; n < 1000 && r.index < target; n++) {
    if (r.task) {
      const step = jobStep(r)!
      choose(r, step.challenge ? practiceAction(r, step.challenge) : step.choices.findIndex((c) => !c.wrong))
    } else arrive(r)
  }
  r.remaining = 0
  r.seconds = 0
  r.fuel = 100
  r.water = 100
  r.energy = 100
  r.finds = 0
  r.pickups = 0
  r.camps = 0
  r.stumbles = 0
  r.repairs = 0
  if (stops[r.index].id === 'fuel') r.fuel = 3
  if (atStop && !r.task && r.index === target && jobFor(target)) arrive(r)
  return r
}

export function restoreRun(value: unknown): Run {
  const save = object(value, 'Run')
  if (save.version !== 1) throw Error('Unknown trail save')
  const raw = object(save.run, 'Drive')
  const r = freshRun()
  const finite = (key: keyof Run, min: number, max: number) => {
    const n = raw[key]
    if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw Error('Invalid ' + key)
    return n
  }
  r.index = int(raw.index, 'Stop', FIRST_STOP, LAST_STOP)
  // Named stops survive refinements to travel order. Early local v1 saves
  // used only an array index, with the mill between Mina and Tonopah.
  if (save.stop !== undefined) {
    // The poster's Luning detour was replaced by the filmed road near Mina.
    const id = save.stop === 'luning' ? 'table' : save.stop
    const i = stops.findIndex((s) => s.id === id)
    if (i < FIRST_STOP) throw Error('Unknown stop')
    r.index = i
  } else if (r.index >= indexOf('hawthorne') && r.index <= indexOf('table')) {
    r.index = indexOf((['basin', 'hawthorne', 'table', 'mina'] as const)[r.index - indexOf('hawthorne')])
  } else if (r.index === indexOf('tonopah')) r.index = indexOf('ore')
  else if (r.index > indexOf('tonopah') && r.index <= indexOf('ore')) r.index--
  r.distance = finite('distance', 0, stops[r.index].approach)
  r.gear = oneOf(raw.gear, 'Gear', ['N', 'D', 'L'] as const)
  r.lateral = finite('lateral', -5.8, 5.8)
  for (const key of ['on', 'task', 'towing', 'fire', 'packed', 'pitched', 'finished', 'helped'] as const)
    r[key] = bool(raw[key], key)
  for (const key of ['energy', 'condition', 'fuel', 'water', 'cold'] as const) r[key] = finite(key, 0, 100)
  for (const key of ['repairs', 'camps', 'finds', 'stumbles'] as const) r[key] = int(raw[key], key, 0, 1e7)
  r.pickups = int(
    raw.pickups ?? 0,
    'Pickups',
    0,
    Math.min(
      r.finds,
      course.reduce((n, s) => n + s.pickups.length, 0),
    ),
  )
  r.seconds = finite('seconds', 0, 1e10)
  r.step = int(raw.step, 'Task', 0, 10)
  r.pegs = int(raw.pegs, 'Pegs', 0, 4)
  r.work = int(raw.work ?? 0, 'Task position', 0, 90)
  r.pull = int(raw.pull ?? 0, 'Winch progress', 0, 100)
  r.kit = list(raw.kit, 'Inventory', 100).map((v) => oneOf(v, 'Item', Object.keys(supplies) as Item[]))
  const step = jobStep(r)
  const game = step?.challenge
  const starting = r.index === FIRST_STOP
  const stopped = r.distance === stops[r.index].approach
  if (
    (!starting && !r.finished && (!r.on || r.gear === 'N')) ||
    (starting && (!r.task || r.on !== r.step > 0)) ||
    (r.finished && (!stopped || r.task || r.on || r.gear !== 'N')) ||
    (r.task && !stopped) ||
    (!r.task && !r.finished && (stopped || r.step !== 0))
  )
    throw Error('Invalid drive state')
  const dial = game === 'chain' || game === 'pulley' || game === 'spacer'
  // Only failed attempts can be ruled out. Never hide a viable option.
  const checked = step?.choices.reduce((mask, c, i) => (c.wrong ? mask | (1 << i) : mask), 0) ?? 0
  if (
    (game === 'tent' && r.pegs >= 4) ||
    (game === 'pack' && r.work > 63) ||
    (dial && r.work > 11) ||
    (game !== 'pack' && !dial && game !== 'winch' && (r.work & ~checked) !== 0) ||
    (game !== 'winch' && r.pull !== 0) ||
    (game === 'winch' && r.pull === 100)
  )
    throw Error('Invalid task')
  if ((r.task && !step) || (r.finished && r.index !== LAST_STOP)) throw Error('Invalid checkpoint')
  return r
}

export function saveRun(run: Run) {
  return JSON.stringify({ version: 1, stop: stops[run.index].id, run })
}

export const score = (r: Run) =>
  r.repairs * 100 + r.camps * 75 + r.finds * 35 + r.pickups * 25 - r.stumbles * 10 + (r.finished ? 500 : 0)
export const afterRack = indexOf('chili')
