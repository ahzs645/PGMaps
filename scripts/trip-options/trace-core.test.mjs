import assert from 'node:assert/strict'
import test from 'node:test'
import { apart, graphOf, lengthOf, namesAlong, simplify, traceRide, traceWalk, unfold } from './trace-core.mjs'

/** A way through points, its nodes named by where they are so that ways meet. */
const way = (tags, ...points) => ({
  id: points.join(' '),
  tags,
  nodes: points.map(String),
  geometry: points.map(([lon, lat]) => ({ lon, lat })),
})
const all = () => 1
/** A track that swings out by about a kilometre, and one of another company that runs straight. */
const bend = [
  [0, 0],
  [0.01, 0.006],
  [0.02, 0.009],
  [0.03, 0.006],
  [0.04, 0],
]
const line = way({ name: 'JR海線', 'name:en': 'Coast Line' }, ...bend)
const rival = way({ name: '山線', 'name:en': 'Hill Line' }, [0, 0.0002], [0.04, 0.0002])

test('a ride follows its own track through the bends, not a shorter one beside its ends', () => {
  const drawn = [
    [0, 0],
    [0.02, 0.009],
    [0.04, 0],
  ]
  const graph = graphOf([line, rival], all)
  assert.deepEqual(namesAlong(graph, drawn, 'JR Coast Line'), ['海線'])
  const found = traceRide(graph, drawn, { called: 'JR Coast Line' })
  assert.ok(apart(bend, found.line) < 1)
  assert.ok(Math.abs(lengthOf(found.line) - lengthOf(bend)) < 5)
})

test('one line under two spellings is one line', () => {
  const [a, b] = [
    way({ name: 'JR成田線（空港支線）' }, [0, 0], [0.01, 0]),
    way({ name: '成田線(空港支線)' }, [0.01, 0], [0.02, 0]),
  ]
  assert.deepEqual(
    namesAlong(graphOf([a, b], all), [
      [0, 0],
      [0.01, 0],
      [0.02, 0],
    ]),
    ['成田線(空港支線)'],
  )
})

test('a bus goes on by a road without a name to where it stops', () => {
  const graph = graphOf([way({ name: 'High Street' }, [0, 0], [0.01, 0]), way({}, [0.01, 0], [0.01, 0.002])], all)
  const drawn = [
    [0, 0],
    [0.005, 0],
    [0.01, 0.002],
  ]
  assert.deepEqual(traceRide(graph, drawn, { byName: false }).line.at(-1), [0.01, 0.002])
})

test('a walk goes round by the street and still starts and ends at its doors', () => {
  const street = way({}, [0, 0], [0, 0.002], [0.002, 0.002], [0.002, 0])
  const [door, gate] = [
    [-0.0002, 0],
    [0.0022, 0],
  ]
  const found = traceWalk(graphOf([street], all), door, gate)
  assert.deepEqual([found.line[0], found.line.at(-1)], [door, gate])
  assert.ok(lengthOf(found.line) > 600)
})

test('a street is only driven the way it goes', () => {
  const street = way({ oneway: 'yes' }, [0, 0], [0.004, 0])
  const graph = graphOf([street], all, ({ oneway }) => (oneway ? 1 : 0))
  assert.ok(
    traceRide(
      graph,
      [
        [0, 0],
        [0.004, 0],
      ],
      { reach: 30 },
    ),
  )
  assert.equal(
    traceRide(
      graph,
      [
        [0.004, 0],
        [0, 0],
      ],
      { reach: 30 },
    ),
    null,
  )
})

test('points that say nothing are left out, and a step back is taken out', () => {
  assert.deepEqual(
    simplify(
      [
        [0, 0],
        [0.001, 0],
        [0.002, 0],
        [0.002, 0.001],
      ],
      1,
    ),
    [
      [0, 0],
      [0.002, 0],
      [0.002, 0.001],
    ],
  )
  assert.deepEqual(
    unfold([
      [0, 0],
      [0.002, 0],
      [0.0015, 0.00001],
      [0.004, 0],
    ]),
    [
      [0, 0],
      [0.004, 0],
    ],
  )
  const corner = [
    [0, 0],
    [0.002, 0],
    [0.002, 0.002],
  ]
  assert.deepEqual(unfold(corner), corner)
})
