import { readFileSync, writeFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { hideWalls, plainShell, storeyWalls } from './exteriorShell'
import { facesTogether, seenTogether } from './facesTogether'
import { withLawn } from './labLawn'
import { withLoadingBay } from './loadingBay'
import { emptyShell, outsideFaces, withOutside } from './outside'
import { outsideOf } from './outsideGroups'

const file = (name: string) => new Uint8Array(readFileSync(new URL(name, import.meta.url)))
const json = (name: string) => JSON.parse(new TextDecoder().decode(file(name)))
const shell = (name: string) => decodeOpenIndoorDrawing(gunzipSync(file(name)))
type V = readonly [number, number, number]

const drawings = {
  site: emptyShell,
  '11': () => shell('lab-exterior.bin'),
  '14': () => shell('sport-exterior.bin'),
  main: () =>
    withLoadingBay(
      storeyWalls(
        withLawn(
          hideWalls(plainShell(shell('campus-exterior.bin'), json('exterior-walls.json')), json('buried-walls.json')),
        ),
        json('wall-storeys.json'),
      ),
    ),
}

/** What each venue has of them, by the two parts, in square metres. */
function together(venue: keyof typeof drawings) {
  const groups = outsideOf(venue)
  const drawing: ReturnType<typeof withOutside> & { hidden?: number } = withOutside(drawings[venue](), groups, 'real')
  const { positions: p, indices, colors, own, hidden = 0 } = drawing
  const parts = groups.flatMap(({ id, parts }) =>
    parts.flatMap((part) =>
      outsideFaces(part, 'real').flatMap(({ corners }) => corners.map(() => `${id}: ${part.what}`)),
    ),
  )
  const corner = (i: number): V => [p[3 * i], p[3 * i + 1], p[3 * i + 2]]
  const shown = indices.subarray(hidden)
  const triangles = Array.from(
    { length: shown.length / 3 },
    (_, i) => [corner(shown[3 * i]), corner(shown[3 * i + 1]), corner(shown[3 * i + 2])] as const,
  )
  const colour = (i: number) =>
    [0, 1, 2].map((c) => colors[3 * shown[3 * i] + c].toString(16).padStart(2, '0')).join('')
  const kind = (i: number) => own.materials[shown[3 * i] - own.first] ?? `#${colour(i)}`
  const name = (i: number) => parts[shown[3 * i] - own.first] ?? `drawing ${kind(i)}`
  const found: Record<string, number> = {}
  for (const { pair, area } of seenTogether(triangles, facesTogether(triangles, kind))) {
    const key = pair.map(name).sort().join(' | ')
    found[key] = (found[key] ?? 0) + area
  }
  return Object.fromEntries(
    Object.entries(found)
      .sort(([, a], [, b]) => b - a)
      .map(([key, area]) => [key, Math.max(0.1, Math.round(area * 10) / 10)]),
  )
}

/**
 * The ones there were when this check was written. Take a line out when it is mended, and add none: move one of the two
 * faces by a centimetre, or leave out the one behind. `FACES=write` writes the list again.
 */
it('has no new faces in one place, and none in the buildings without a drawing', { timeout: 60_000 }, () => {
  const now = Object.fromEntries((['site', '11', '14', 'main'] as const).map((venue) => [venue, together(venue)]))
  if (process.env.FACES === 'write')
    writeFileSync(new URL('./faces-together.json', import.meta.url), JSON.stringify(now, null, 2) + '\n')
  expect(now.site).toEqual({})
  const known = json('faces-together.json') as typeof now
  for (const venue in now) expect(Object.keys(now[venue]).sort(), venue).toEqual(Object.keys(known[venue]).sort())
})

const wall = (z: number, turned = false): (readonly [V, V, V])[] => {
  const [a, b, c, d]: V[] = [
    [0, 0, z],
    [4, 0, z],
    [4, 3, z],
    [0, 3, z],
  ]
  return turned
    ? [
        [a, d, c],
        [a, c, b],
      ]
    : [
        [a, b, d],
        [b, c, d],
      ]
}
it('finds two walls in one plane whichever way they are cut or turned, and not a centimetre apart', () => {
  const area = (z: number, turned: boolean) =>
    facesTogether([...wall(0), ...wall(z, turned)], (i) => Number(i > 1)).reduce((sum, one) => sum + one.area, 0)
  expect(area(0.001, false)).toBeCloseTo(12, 5)
  expect(area(0.001, true)).toBeCloseTo(12, 5)
  expect(area(0.01, true)).toBe(0)
  expect(facesTogether([...wall(0), ...wall(0, true)], () => 'brick')).toEqual([])
})
it('leaves out what stands behind other walls', () => {
  const pair = [...wall(0), ...wall(0.001, true)]
  const kind = (i: number) => Math.min(2, i >> 1)
  const box = (z: number) => {
    const [x0, x1, y0, y1]: number[] = [-1, 5, -1, 4]
    return [
      [
        [x0, y0, z],
        [x1, y0, z],
        [x1, y1, z],
      ] as const,
      [
        [x0, y0, z],
        [x1, y1, z],
        [x0, y1, z],
      ] as const,
    ] satisfies (readonly [V, V, V])[]
  }
  expect(seenTogether(pair, facesTogether(pair, kind)).length).toBeGreaterThan(0)
  const lid = [
    [
      [-1, 4, -0.2],
      [5, 4, -0.2],
      [5, 4, 0.2],
    ] as const,
    [
      [-1, 4, -0.2],
      [5, 4, 0.2],
      [-1, 4, 0.2],
    ] as const,
  ] satisfies (readonly [V, V, V])[]
  const ends = [-1, 5].flatMap((x) => [
    [
      [x, -1, -0.2],
      [x, -1, 0.2],
      [x, 4, 0.2],
    ] as const,
    [
      [x, -1, -0.2],
      [x, 4, 0.2],
      [x, 4, -0.2],
    ] as const,
  ]) satisfies (readonly [V, V, V])[]
  const shut = [...pair, ...box(-0.2), ...box(0.2), ...lid, ...ends]
  expect(seenTogether(shut, facesTogether(shut, kind))).toEqual([])
})
