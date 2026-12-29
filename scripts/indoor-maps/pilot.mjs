/**
 * Evaluation fixtures, never an application data source. The only venue is fictional, in local metres.
 * Neither client imports this module. The equipment rehearsal has no connection to a public venue.
 */
import { createOutdoorRouter } from '@pgmaps/geo-toolkit/indoor'
import { doorState } from '../../src/pages/dev-indoor-maps/campusRules.ts'
import { CAMPUS_ZONE, isOpen } from '../../src/pages/dev-indoor-maps/openHours.ts'

const hours = (open, close) => ({ week: { tue: [[open, close]] } })
const desk = 'group/reception'
const publicDoors = ['entry/main', 'entry/east']

// Only explicitly measured public connections are candidates. A point on the drawing creates no edge.
function publicPaths(venue) {
  const edges = [
    ['main', 'pickup', 5],
    ['pickup', 'lower', 5],
    ['east', 'lower', 10],
    ['lower', 'upper', 3],
    ['upper', 'desk', 5],
  ].map(([from, to, lengthMetres]) => ({ id: from + '-' + to, from, to, lengthMetres }))
  return createOutdoorRouter(edges, (edge) =>
    edge.id !== 'lower-upper' ||
    venue.climbs.some((c) => c.id === 'lift:Public lift' && c.floors.includes('1') && c.floors.includes('2'))
      ? 'public'
      : 'closed',
  )
}

/** A deliberate allowlist. No opaque source feature, private attribute or draft connection can reach the directory.
 * @returns {import('../../src/pages/dev-indoor-maps/venue/places').Venue}
 */
export function sampleClinic(revision = 1) {
  const places = [
    { id: publicDoors[0], name: 'Main entrance', floor: '1', at: [0, 0], walk: 'main', listed: true },
    { id: publicDoors[1], name: 'East entrance', floor: '1', at: [20, 0], walk: 'east', listed: true },
    { id: desk, name: 'Reception', floor: '2', at: [10, revision === 1 ? 5 : 6], walk: 'desk', listed: true },
    { id: 'group/pickup', name: 'Wheelchair pickup', floor: '1', at: [5, 0], walk: 'pickup', listed: true },
    { id: 'room/1/new', name: 'New waiting area', floor: '1', at: [7, 4], listed: true },
    { id: 'room/1/private', name: 'Staff only', floor: '1', at: [9, 4], walk: 'private', listed: false },
  ]
  return {
    format: 'pgmaps-venue',
    version: 1,
    id: 'sample-clinic',
    name: 'Sample clinic · fictional',
    timeZone: CAMPUS_ZONE,
    directory: '2026-12-29',
    up: 0,
    buildings: { clinic: 'Sample clinic' },
    places: places
      .filter((p) => p.listed)
      .map(({ id, name, floor, at, walk }) => ({
        id,
        name,
        floor,
        at,
        kind: id.startsWith('group/') ? 'service' : 'room',
        type: id.startsWith('entry/') ? 'Entrance' : 'Public place',
        building: 'clinic',
        ...(walk && { walk }),
      })),
    climbs: [
      { id: 'lift:Public lift', at: { lift: 'Public lift' }, kind: 'lift', label: 'Public lift', floors: ['1', '2'] },
    ],
  }
}

/** Source-supplied time bounds in the fixture. Unchecked, expired or contradictory evidence is unknown. */
function verified(check, at) {
  if (!check?.owner?.trim() || !check.source?.trim()) return
  const checked = Date.parse(check.checked)
  const expires = Date.parse(check.expires)
  if (!(checked <= at.getTime() && at.getTime() < expires)) return
  return check.state
}

/** Look up exactly the published sign and reception, with no fallback to a different entrance. */
export function clinicVisit(venue, sign, at, { checks, mainClosure, returning = false } = {}) {
  const [site, id] = sign.split('#')
  const place = (key) => venue.places.find((p) => p.id === key)
  if (
    site !== venue.id ||
    sign !== site + '#' + id ||
    !publicDoors.includes(id) ||
    !place(id)?.walk ||
    !place(desk)?.walk
  ) {
    throw Error('Unrecognized public sign or desk')
  }
  const rule =
    id === publicDoors[0] ? { hours: hours('07:00', '18:00'), closed: mainClosure } : { hours: hours('06:00', '20:00') }
  const door = verified(checks?.[id], at)
  const lift = verified(checks?.['lift:Public lift'], at) ?? 'unknown'
  const service = verified(checks?.[desk], at)
  const doorOpen = door && door === 'public' && doorState(rule, at).open
  const serviceOpen = service && service === 'staffed' && isOpen(hours('09:00', '16:00'), at)
  const entrance = { node: place(id).walk }
  const reception = { node: place(desk).walk }
  const route = publicPaths(venue)(returning ? reception : entrance, returning ? entrance : reception, {
    closed: new Set(lift === 'available' ? [] : ['lower-upper']),
  })
  const blocked = !doorOpen
    ? 'Entrance unavailable'
    : lift !== 'available'
      ? 'Lift ' + lift
      : !route
        ? 'No public connection'
        : !returning && !serviceOpen
          ? 'Check reception hours'
          : undefined
  return {
    serviceOpen,
    doorOpen,
    blocked,
    help: blocked ? 'Contact reception' : undefined,
    walk: blocked ? undefined : [returning ? reception.node : entrance.node, ...route.links.map((link) => link.to)],
    metres: blocked ? undefined : route.metres,
  }
}

/** Two independent clocks. A location ping never updates cleanliness or readiness. */
export function equipmentStatus(events, { scope, asset, connected, now, maxAge, zones }) {
  // A test boundary only. There is no staff account, network source or client endpoint in this fixture.
  if (
    scope !== 'staff-rehearsal' ||
    !asset ||
    !connected ||
    !Number.isFinite(now) ||
    !Number.isFinite(maxAge) ||
    !(maxAge > 0)
  )
    return { status: 'unknown' }
  const latest = new Map()
  for (const event of events) {
    if (
      event.asset !== asset ||
      !['location', 'readiness'].includes(event.kind) ||
      !Number.isFinite(event.time) ||
      event.time > now
    )
      continue
    const previous = latest.get(event.kind)
    if (previous && previous.time > event.time) continue
    if (
      previous?.time === event.time &&
      (previous.zone !== event.zone || previous.value !== event.value || previous.source !== event.source)
    ) {
      // Two conflicting events at the same time have no defensible order.
      latest.set(event.kind, { time: event.time })
    } else latest.set(event.kind, event)
  }
  const recent = (kind) => {
    const item = latest.get(kind)
    return typeof item?.source === 'string' && item.source.trim() && now - item.time <= maxAge ? item : undefined
  }
  const location = recent('location')
  const state = recent('readiness')
  if (!state || !location || !zones.includes(location.zone)) return { status: 'unknown' }
  const status = ['ready', 'in use', 'awaiting cleaning', 'out of service'].includes(state.value)
    ? state.value
    : 'unknown'
  if (status === 'unknown') return { status }
  return {
    status,
    zone: location.zone,
    updated: state.time,
    source: state.source,
    located: location.time,
    locationSource: location.source,
  }
}

/** All samples are supplied by the evaluator. Surveyed corridor and floor are ground truth, never model inputs. */
export function traceReport(samples, stream, { maxAge, maxUncertainty }) {
  if (!Number.isFinite(maxAge) || maxAge < 0 || !Number.isFinite(maxUncertainty) || maxUncertainty < 0)
    throw Error('Set a finite age and uncertainty limit')
  let previous = -Infinity
  let missed = 0,
    wrongFloor = 0,
    wrongCorridor = 0,
    error = 0,
    turns = 0,
    recovered = 0,
    lostAt
  let longestRecovery = 0,
    worstDelay = 0
  for (const sample of samples) {
    if (
      ![sample.x, sample.y, sample.time].every(Number.isFinite) ||
      sample.time <= previous ||
      sample.floor == null ||
      !sample.corridor
    )
      throw Error('Expected ordered surveyed checkpoints')
    previous = sample.time
    const fix = sample[stream]
    if (
      !fix ||
      ![fix.x, fix.y, fix.at, fix.uncertainty].every(Number.isFinite) ||
      fix.floor == null ||
      !fix.corridor ||
      fix.uncertainty < 0 ||
      fix.uncertainty > maxUncertainty ||
      sample.time - fix.at > maxAge ||
      sample.time < fix.at
    ) {
      missed++
      lostAt ??= sample.time
      continue
    }
    if (lostAt !== undefined) {
      longestRecovery = Math.max(longestRecovery, sample.time - lostAt)
      recovered++
      lostAt = undefined
    }
    wrongFloor += Number(fix.floor !== sample.floor)
    wrongCorridor += Number(fix.floor === sample.floor && fix.corridor !== sample.corridor)
    error += Math.hypot(fix.x - sample.x, fix.y - sample.y)
    if (sample.turn && Number.isFinite(fix.cueAt)) {
      turns++
      worstDelay = Math.max(worstDelay, fix.cueAt - sample.time)
    }
  }
  const used = samples.length - missed
  return {
    used,
    manualFallbacks: missed,
    wrongFloor,
    wrongCorridor,
    meanMetres: used ? error / used : undefined,
    worstDelay: turns ? worstDelay : undefined,
    longestRecovery: recovered ? longestRecovery : undefined,
    needsSign: !used || lostAt !== undefined,
  }
}

/** Pair attempts on the same checkpoint, in seconds. A faster wrong destination is a failure.
 * These descriptive numbers cannot establish a deployment threshold. */
export function compareRecovery(attempts) {
  let paired = 0,
    saved = 0,
    missedSign = 0,
    missedFix = 0
  for (const { sign, fix } of attempts) {
    const valid = (result) => result?.correct === true && Number.isFinite(result.seconds) && result.seconds >= 0
    if (!valid(sign)) missedSign++
    if (!valid(fix)) missedFix++
    if (!valid(sign) || !valid(fix)) continue
    saved += sign.seconds - fix.seconds
    paired++
  }
  return { paired, missedSign, missedFix, meanSecondsSaved: paired ? saved / paired : undefined }
}
