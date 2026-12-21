import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import {
  clock,
  csv,
  difference,
  documented,
  evidenceSummary,
  groupedEvidence,
  pickupStatus,
  setClaim,
  importManifests,
  type Project,
  ledgerCsv,
  manifestExample,
  offers,
  plan,
  planned,
  publicCsv,
  record,
  review,
  sum,
  totals,
  type Batch,
} from './model'
import type { Facility } from './TraceMap'
import { journeyDetails, loadIds } from './journeys'
import { routePosition } from '@/components/map/routePosition'
const initial: Project = JSON.parse(readFileSync(new URL('./project.json', import.meta.url), 'utf8'))
const geo: Facility[] = JSON.parse(readFileSync(new URL('./geosampa.json', import.meta.url), 'utf8'))

describe('Trace cooperative project', () => {
  it('keeps pending declarations out of paired comparisons, including an explicit zero', () => {
    expect(evidenceSummary(initial.batches)).toMatchObject({
      delta: -35,
      declared: 1300,
      received: 1045,
      missing: 2,
      pendingKg: 220,
      documented: 4,
    })
    const grouped = groupedEvidence(initial.batches, 'material')
    expect(grouped.find((r) => r.key === 'metal')).toMatchObject({ delta: null, received: null, pendingKg: 160 })
    expect(grouped.find((r) => r.key === 'plastic')).toMatchObject({ delta: -15, received: 245, pendingKg: 60 })
    expect(evidenceSummary([{ ...initial.batches[3], received: { unit: 'kg', value: 0 } }])).toMatchObject({
      delta: -160,
      received: 0,
      pendingKg: 0,
    })
    expect(publicCsv(initial)).toContain('"60","-15"')
  })
  it('uses the manifest date and starts weeks on Monday across year boundaries', () => {
    const batches = ['2026-12-31', '2027-01-03', '2027-01-04'].map((date) => ({ ...initial.batches[0], date }))
    expect(groupedEvidence(batches, 'day')).toHaveLength(3)
    expect(groupedEvidence(batches, 'week')).toMatchObject([
      { key: '2027-01-04', batches: 1 },
      { key: '2026-12-28', batches: 2 },
    ])
    expect(groupedEvidence(batches, 'month').map((r) => r.key)).toEqual(['2027-01', '2026-12'])
    expect(groupedEvidence(batches, 'year').map((r) => r.key)).toEqual(['2027', '2026'])
  })
  it('makes claims reversible without changing the planned routes or the municipal data', () => {
    const claimed = setClaim(initial, 's11', true)
    expect(pickupStatus(initial, initial.stops[10])).toBe('open')
    expect(pickupStatus(claimed, claimed.stops[10])).toBe('claimed')
    expect(plan(initial).km).toBe(plan(claimed).km)
    expect(publicCsv(initial)).toBe(publicCsv(claimed))
    const released = setClaim(claimed, 's11', false)
    expect(pickupStatus(released, released.stops[10])).toBe('open')
    expect(setClaim(initial, 'unknown', true)).toBe(initial)
  })
  it('keeps estimates, unknowns and zeroes separate', () => {
    const rows = totals(initial)
    expect(sum(rows.map((r) => r.planned))).toBe(1800)
    expect(sum(rows.map((r) => r.received ?? 0))).toBe(1045)
    expect(rows.find((r) => r.material === 'metal')?.received).toBeNull()
    expect(difference(initial.batches[0])).toBe(-20)
    expect(initial.batches.filter(review)).toHaveLength(4)
    expect(initial.batches.filter(documented)).toHaveLength(4)
    expect(offers(initial, 'metal').every((b) => b.net === null && !b.eligible)).toBe(true)
    const zero = { ...initial.batches[3], received: { value: 0, unit: 'kg' as const }, receiptRef: 'R-0' }
    expect(documented(zero)).toBe(true)
    expect(review(zero)).toBe(true)
    expect(review({ ...zero, notes: 'Scale checked' })).toBe(false)
    expect(offers(record(initial, zero), 'metal')[0].stock).toBe(0)
  })
  it('weighs a pickup once, revises its original batch and recomputes buyer eligibility', () => {
    const stop = initial.stops[10]
    const batch: Batch = {
      ...initial.batches[3],
      id: 'new',
      source: stop.name,
      stopId: stop.id,
      manifest: 'LOCAL-S11',
      received: { value: 120, unit: 'kg' },
      receiptRef: 'DEMO-R-012',
    }
    const p = record(setClaim(initial, stop.id, true), batch)
    expect(pickupStatus(p, p.stops[10])).toBe('recorded')
    expect(setClaim(p, stop.id, true)).toBe(p)
    expect(planned(p)).toHaveLength(11)
    expect(offers(p, 'metal')[0]).toMatchObject({ eligible: true, gross: 504, net: 414 })
    expect(offers(p, 'metal')[1].eligible).toBe(false)
    expect(record(p, batch)).toEqual(p)
    expect(() => record(p, { ...batch, id: 'duplicate', manifest: 'LOCAL-2' })).toThrow()
    const corrected = record(p, { ...batch, received: { value: 80, unit: 'kg' } })
    expect(offers(corrected, 'metal')[0]).toMatchObject({ eligible: false, stock: 80 })
    expect(publicCsv(p)).not.toMatch(/Bridge Repair|LOCAL-S11|DEMO-R-012|Mosaic Market/)
    expect(ledgerCsv(p)).toContain('DEMO-R-012')
    expect(csv([['=1+1', '"abc"', null]])).toContain(`"'=1+1","""abc""",""`)
  })
  it('combines overlapping declarations without overwriting receipts or counting a tonne twice', () => {
    const first = importManifests(initial, manifestExample)
    expect(first).toMatchObject({ added: 1, duplicates: 2 })
    expect(first.project.batches[0].systems).toEqual(['SIGOR', 'SINIR'])
    expect(first.project.batches[0].receiptRef).toBe(initial.batches[0].receiptRef)
    expect(importManifests(first.project, manifestExample).project).toEqual(first.project)
    expect(offers(first.project, 'metal')[0].stock).toBeNull()
    expect(() => importManifests(initial, manifestExample.replace('180,kg', '181,kg'))).toThrow('conflict')
    expect(() => importManifests(initial, manifestExample.replace('180,kg', '180,g'))).toThrow('invalid')
    expect(initial.batches).toHaveLength(6)
    expect(initial.batches[0].systems).toEqual(['SIGOR'])
  })
  it('compares the same capacity-constrained loads in both orders and includes service time', () => {
    const p = { ...initial, vehicles: initial.vehicles.map((v) => ({ ...v, capacityKg: 500 })) }
    const a = plan(p, false),
      b = plan(p, true)
    expect(b.km).toBeLessThanOrEqual(a.km)
    expect(b.unserved.length).toBeGreaterThan(0)
    expect(b.unserved).toEqual(a.unserved)
    b.routes.forEach((r, i) => {
      expect(r.load).toBeLessThanOrEqual(r.vehicle.capacityKg)
      expect(new Set(r.stops)).toEqual(new Set(a.routes[i].stops))
      expect(r.minutes).toBeGreaterThan(r.arrivals[r.stops.length - 1])
      expect(r.arrivals[1] - r.arrivals[0]).toBeGreaterThanOrEqual(r.stops[0].serviceMinutes)
    })
    expect(clock(75)).toBe('09:15')
    expect(clock(1000)).toBe('00:40 (+1)')
  })
  it('isolates the fixed public facility inventory', () => {
    expect(geo.filter((f) => f.type === 'cooperative')).toHaveLength(24)
    expect(geo.filter((f) => f.type === 'ecoponto')).toHaveLength(128)
    expect(new Set(geo.map((f) => f.id)).size).toBe(152)
    expect(geo.every((f) => !('material' in f) && !('received' in f))).toBe(true)
  })
})

describe('Porto Alegre examples', () => {
  it('distinguishes a missing scale ticket, a pending delivery and a short receipt', () => {
    expect(journeyDetails('glass').delta).toBe(-2600)
    expect(journeyDetails('glass').steps[1]).toMatchObject({ status: 'missing' })
    expect(journeyDetails('paper').delta).toBe(-100)
    expect(journeyDetails('plastic').delta).toBeNull()
    expect(journeyDetails('plastic').steps.at(-1)).toMatchObject({ status: 'pending' })
    expect(journeyDetails('cardboard')).toMatchObject({ delta: null, litres: 0, co2: 0 })
    for (const id of loadIds) {
      const { routes, places, steps } = journeyDetails(id)
      expect(steps.every((s) => !!places[s.place])).toBe(true)
      const at = routePosition(routes.flatMap((r) => r.path))
      expect(at(0)).toEqual(places[0])
      expect(at(1)).toEqual(places.at(-1))
      expect(Number.isFinite(at(0.5).lat)).toBe(true)
    }
  })
  it('moves by distance over repeated and unevenly spaced vertices', () => {
    const at = routePosition([0, 1, 1, 4].map((lng) => ({ lng, lat: 0 })))
    expect(at(0.5).lng).toBeCloseTo(2)
    expect(at(0.25).lng).toBeCloseTo(1)
    expect(at(-1).lng).toBe(0)
    expect(at(2).lng).toBe(4)
  })
})
