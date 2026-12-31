import assert from 'node:assert/strict'
import test from 'node:test'
import { byService, isOfLine, minutes, rideOn, stopsOf, titled, worthTaking } from './times-core.mjs'

test('a place is its station by name, and only without one the platform beside it', () => {
  const stops = [
    { id: 'jr', name: '浅草', english: 'ASAKUSA', at: [139.797, 35.711] },
    { id: 'far', name: '浅草', english: 'ASAKUSA', at: [139.9, 35.711] },
    { id: 'next', name: '田原町', english: 'TAWARAMACHI', at: [139.79, 35.71] },
  ]
  assert.deepEqual(stopsOf({ name: 'Asakusa · Toei', at: [139.798, 35.711] }, stops), ['jr'])
  assert.deepEqual(stopsOf({ name: 'Station entrance', at: [139.7901, 35.71] }, stops), ['next'])
  assert.deepEqual(stopsOf({ name: 'Elsewhere', at: [138, 35] }, stops), [])
})

test('a train belongs to a line by its name and where it calls', () => {
  const train = { name: '', calls: ['A', 'B'] }
  assert.equal(isOfLine(undefined, train), true)
  assert.equal(isOfLine({}, { ...train, name: 'はるか1号' }), false)
  assert.equal(isOfLine({}, { ...train, name: '新快速' }), true)
  assert.equal(isOfLine({ named: 'はるか' }, { ...train, name: 'はるか1号' }), true)
  assert.equal(isOfLine({ via: ['B'] }, train), true)
  assert.equal(isOfLine({ never: ['B'] }, train), false)
  assert.equal(isOfLine({ only: ['A'] }, train), false)
})

test('a ride boards at the last chance before it gets off', () => {
  const calls = [
    { stop: 'a', dep: 1, arr: 1 },
    { stop: 'a2', dep: 3, arr: 2 },
    { stop: 'b', dep: 6, arr: 5 },
  ]
  assert.deepEqual(rideOn(calls, new Set(['a', 'a2']), new Set(['b'])), { dep: 3, arr: 5 })
  assert.equal(rideOn(calls, new Set(['b']), new Set(['a'])), undefined)
})

test('a train that a later one overtakes is left out, and dates with the same trains share them', () => {
  const runs = [
    { dep: 10, arr: 40 },
    { dep: 15, arr: 30 },
    { dep: 20, arr: 50 },
  ]
  assert.deepEqual(worthTaking(runs), runs.slice(1))
  assert.deepEqual(
    byService([
      ['mon', [1]],
      ['tue', [1]],
      ['sun', [2]],
    ]),
    [
      { dates: ['mon', 'tue'], runs: [1] },
      { dates: ['sun'], runs: [2] },
    ],
  )
})

test('reads a time past midnight and writes a name as people do', () => {
  assert.equal(minutes('24:05:00'), 1445)
  assert.equal(titled('KIYOMIZU-GOJO'), 'Kiyomizu-Gojo')
})
