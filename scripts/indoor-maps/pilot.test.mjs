import assert from 'node:assert/strict'
import test from 'node:test'
import { readCampusTime } from '../../src/pages/dev-indoor-maps/openHours.ts'
import { sampleClinic, clinicVisit, equipmentStatus, traceReport, compareRecovery } from './pilot.mjs'

const at = (time) => readCampusTime('2026-12-29T' + time)
const venue = sampleClinic()
const main = 'sample-clinic#entry/main'
const evidence = (state) => ({
  state,
  owner: 'Sample facilities',
  source: 'Rehearsal log',
  checked: at('06:00').toISOString(),
  expires: at('20:00').toISOString(),
})
const checks = {
  'entry/main': evidence('public'),
  'entry/east': evidence('public'),
  'group/reception': { ...evidence('staffed'), owner: 'Sample reception' },
  'lift:Public lift': evidence('available'),
}
const open = { checks }

test('a replacement drawing keeps public signs stable without exposing a restricted or unconnected route', () => {
  const replacement = sampleClinic(2)
  const desk = (v) => v.places.find((p) => p.id === 'group/reception')
  assert.notDeepEqual(desk(venue).at, desk(replacement).at)
  assert.equal(desk(venue).walk, desk(replacement).walk)
  assert.equal(venue.places.find((p) => p.id === 'room/1/new').walk, undefined)
  assert.doesNotMatch(JSON.stringify(venue), /private|staff|equipment|device|readiness/i)
  const kiosk = clinicVisit(venue, main, at('10:00'), open)
  const phone = clinicVisit(JSON.parse(JSON.stringify(replacement)), main, at('10:00'), open)
  assert.deepEqual(kiosk.walk, ['main', 'pickup', 'lower', 'upper', 'desk'])
  assert.equal(kiosk.metres, 18)
  assert.equal(clinicVisit({ ...venue, climbs: [] }, main, at('10:00'), open).walk, undefined)
  const disconnected = sampleClinic()
  desk(disconnected).walk = 'unconnected'
  assert.equal(clinicVisit(disconnected, main, at('10:00'), open).walk, undefined)
  assert.deepEqual(phone, kiosk)
  for (const sign of ['sample-clinic#entry/retired', 'other#entry/main', 'sample-clinic#room/1/new', main + '#extra']) {
    assert.throws(() => clinicVisit(venue, sign, at('10:00'), open), /Unrecognized/)
  }
})

test('both entrances can reach reception and return while the public lift is available', () => {
  for (const id of ['entry/main', 'entry/east']) {
    const sign = venue.id + '#' + id
    const there = clinicVisit(venue, sign, at('14:00'), open)
    const back = clinicVisit(venue, sign, at('14:30'), { ...open, returning: true })
    assert.deepEqual(back.walk, [...there.walk].reverse())
    for (const lift of ['unknown', 'out of service']) {
      const denied = clinicVisit(venue, sign, at('14:00'), {
        checks: { ...checks, 'lift:Public lift': evidence(lift) },
      })
      assert.equal(denied.walk, undefined)
      assert.equal(denied.help, 'Contact reception')
    }
  }
})

test('the door, service, timed notice and lift can have independent states', () => {
  const closure = { from: '2026-12-29T09:00', to: '2026-12-29T11:00', reason: 'Inspection' }
  const closed = clinicVisit(venue, main, at('10:00'), { ...open, mainClosure: closure })
  assert.equal(closed.serviceOpen, true)
  assert.equal(closed.doorOpen, false)
  assert.equal(closed.walk, undefined)
  assert.equal(clinicVisit(venue, main, at('11:15'), { ...open, mainClosure: closure }).doorOpen, true)
  const after = clinicVisit(venue, main, at('17:00'), open)
  assert.equal(after.doorOpen, true)
  assert.equal(after.serviceOpen, false)
  assert.equal(after.walk, undefined)
  assert.ok(clinicVisit(venue, main, at('17:00'), { ...open, returning: true }).walk)
  assert.equal(clinicVisit(venue, main, at('18:30'), open).doorOpen, false)
})

test('only reviewed, in-date public connections reach a staffed desk', () => {
  assert.equal(clinicVisit(venue, main, at('10:00')).doorOpen, undefined)
  for (const key of ['entry/main', 'group/reception', 'lift:Public lift']) {
    for (const change of [
      { owner: '' },
      { source: '' },
      { expires: at('10:00').toISOString() },
      { checked: at('10:01').toISOString() },
      { expires: 'later' },
    ]) {
      const trial = { ...checks, [key]: { ...checks[key], ...change } }
      assert.equal(clinicVisit(venue, main, at('10:00'), { checks: trial }).walk, undefined)
    }
  }
  for (const state of ['locked', 'staff only', 'emergency', 'fob', 'unknown']) {
    const trial = { ...checks, 'entry/main': evidence(state) }
    assert.equal(clinicVisit(venue, main, at('10:00'), { checks: trial }).walk, undefined)
    assert.ok(clinicVisit(venue, 'sample-clinic#entry/east', at('10:00'), { checks: trial }).walk)
  }
})

const shift = { scope: 'staff-rehearsal', asset: 'fixture-1', connected: true, now: 120, maxAge: 30, zones: ['desk'] }
const position = { asset: shift.asset, kind: 'location', zone: 'desk', time: 119, source: 'simulator' }
const ready = { asset: shift.asset, kind: 'readiness', value: 'ready', time: 105, source: 'manual' }
test('a fresh location never clears a cleaning hold, and a late earlier reading cannot replace a newer one', () => {
  for (const value of ['awaiting cleaning', 'in use', 'out of service']) {
    const events = [{ ...ready, time: 115, value }, position, ready]
    assert.deepEqual(equipmentStatus(events, shift), {
      status: value,
      zone: 'desk',
      updated: 115,
      source: 'manual',
      located: 119,
      locationSource: 'simulator',
    })
  }
  assert.equal(equipmentStatus([position, ready], shift).status, 'ready')
})
test('loss, stale status, absent provenance and an unapproved zone all withhold availability', () => {
  for (const events of [
    [position],
    [ready],
    [position, { ...ready, asset: 'fixture-2' }],
    [ready, position, { ...ready, value: 'in use' }],
    [ready, position, { ...position, zone: 'east' }],
    [ready, { ...position, source: '  ' }],
    [position, { ...ready, time: 89 }],
    [position, { ...ready, time: 140 }],
    [position, { ...ready, source: '' }],
    [{ ...position, zone: 'annex' }, ready],
    [{ ...position, time: 20 }, ready],
  ]) {
    assert.deepEqual(equipmentStatus(events, shift), { status: 'unknown' })
  }
  for (const change of [{ connected: false }, { scope: 'visitor' }, { asset: undefined }, { maxAge: Infinity }])
    assert.deepEqual(equipmentStatus([position, ready], { ...shift, ...change }), { status: 'unknown' })
})

test('surveyed synthetic checkpoints distinguish distance, wrong corridor, wrong floor, delayed cues and signal loss', () => {
  const checkpoint = (time, floor, turn = false) => {
    const actual = { x: time, y: 2, floor, corridor: 'west' }
    const fix = { ...actual, at: time, uncertainty: 1, cueAt: time }
    return { time, turn, ...actual, raw: fix, smoothed: fix, matched: fix }
  }
  const points = [checkpoint(0, 1), checkpoint(2, 1, true), checkpoint(4, 2), checkpoint(6, 2), checkpoint(11, 2)]
  points[1].raw = { ...points[1].raw, x: 6, y: 5, corridor: 'east', cueAt: 5 }
  points[2].raw = { ...points[2].raw, floor: 1 }
  points[1].smoothed = { ...points[1].smoothed, y: 4, cueAt: 4 }
  points[3].raw = undefined
  points[3].smoothed = { ...points[3].smoothed, at: 1 }
  points[3].matched = { ...points[3].matched, uncertainty: 9 }
  const limits = { maxAge: 2, maxUncertainty: 3 }
  const report = (stream) => traceReport(points, stream, limits)
  assert.deepEqual(report('raw'), {
    used: 4,
    wrongFloor: 1,
    wrongCorridor: 1,
    meanMetres: 1.25,
    worstDelay: 3,
    manualFallbacks: 1,
    longestRecovery: 5,
    needsSign: false,
  })
  assert.equal(report('smoothed').meanMetres, 0.5)
  assert.equal(report('matched').manualFallbacks, 1)
  assert.equal(traceReport(points.slice(0, 4), 'matched', limits).needsSign, true)
  assert.equal(traceReport([], 'raw', limits).meanMetres, undefined)
})

test('only correct paired recoveries count toward time saved over a printed sign', () => {
  const correct = (seconds) => ({ correct: true, seconds })
  assert.deepEqual(
    compareRecovery([
      { sign: correct(14), fix: correct(10) },
      { sign: correct(10), fix: correct(12) },
      { sign: correct(11), fix: { correct: false, seconds: 2 } },
      { fix: correct(5) },
      { sign: correct(12) },
    ]),
    { paired: 2, missedSign: 1, missedFix: 2, meanSecondsSaved: 1 },
  )
  assert.equal(compareRecovery([]).meanSecondsSaved, undefined)
  const point = { x: 0, y: 0, floor: 0, corridor: 'lower', time: 1 }
  const limits = { maxAge: 1, maxUncertainty: 2 }
  assert.throws(() => traceReport([point, point], 'raw', limits), /ordered/)
  assert.throws(() => traceReport([], 'raw', { ...limits, maxAge: Infinity }), /finite/)
})
