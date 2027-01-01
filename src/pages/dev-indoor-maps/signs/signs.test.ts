import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import raw from '../campus-marks.json'
import { readMarks } from '../campusMarks'
import { fromHall, hallFaces, type Hall } from '../hallFrames'
import { halls } from '../indoorMaterials'
import { palette } from '../indoorPalette'
import { outsideFaces, toPlan } from '../outside'
import { outsideGroups } from '../outsideGroups'
import { cutShape, turning } from './cutShape'
import {
  designBounds,
  designProblems,
  formatDesigns,
  itemBounds,
  layersOf,
  patchesOf,
  readDesigns,
  trianglesOf,
  type SignDesign,
  type SignItem,
  type Spot,
} from './signArt'
import { designOf, signDesigns } from './signDesigns'
import {
  changeSigns,
  freshSignId,
  ontoSigns,
  redoSigns,
  signChanges,
  signProblems,
  startSigns,
  undoSigns,
} from './signDraft'
import {
  asShape,
  freshItem,
  handlesOf,
  itemNames,
  keptPlates,
  movedItem,
  pulledItem,
  withoutPoint,
  withPoint,
} from './signEdit'
import { BOARDS, designSvg } from './signFile'
import { signUses } from './signUses'
import { straight } from './straight'

const marks = readMarks(raw)
const uses = signUses(marks, outsideGroups, halls)
const plain: SignDesign = {
  id: 'plain',
  name: 'Plain',
  group: 'road',
  items: [{ type: 'rect', x: -0.3, y: 2, w: 0.6, h: 0.4, fill: '#ffffff', plate: true }],
}
const sizeOf = (triangles: readonly Spot[]) => {
  let sum = 0
  for (let i = 0; i < triangles.length; i += 3) sum += Math.abs(turning(triangles.slice(i, i + 3))) / 2
  return sum
}

describe('the sign designs', () => {
  it('can all be read, drawn and written back as they are', () => {
    const text = readFileSync(new URL('./sign-designs.json', import.meta.url), 'utf8')
    expect(formatDesigns(readDesigns(JSON.parse(text)))).toBe(text)
    for (const design of signDesigns) {
      expect(designProblems(design), design.id).toEqual([])
      const spots = layersOf(design).flatMap(({ patches }) => trianglesOf(patches))
      // The plaque of the pillar is its frame's.
      expect(spots.length > 0 || !!design.frame, design.id).toBe(true)
      expect(spots.flat().every(Number.isFinite), design.id).toBe(true)
      const { l, r, low, high } = designBounds(design)
      expect(r - l, design.id).toBeLessThan(13)
      expect(high - low, design.id).toBeLessThan(5)
    }
  })

  it('are each used somewhere, and everything on campus has one', () => {
    const used = new Set(uses.map(({ design }) => design))
    expect([...used].filter((id) => !designOf(id))).toEqual([])
    expect(signDesigns.filter(({ id }) => !used.has(id)).map(({ id }) => id)).toEqual([])
    expect(signProblems(signDesigns, used)).toEqual([])
    expect(signProblems([plain], new Set(['stop']))).toHaveLength(1)
  })

  it('have the other side that they name', () => {
    const [stop, yields] = [designOf('stop')!, designOf('yield')!]
    const file = (back: string) => ({ format: 'sign-designs', version: 1, designs: [{ ...stop, back }, yields] })
    expect(readDesigns(file('yield'))).toHaveLength(2)
    expect(() => readDesigns(file('nowhere'))).toThrow('no sign "nowhere"')
    expect(signProblems([{ ...stop, back: 'nowhere' }], new Set()).map(({ id }) => id)).toEqual(['stop'])
  })
  it('have the figure of a crossing walk onto its road, from both sides', () => {
    const roads = JSON.parse(readFileSync(new URL('../unbc-roads.geojson', import.meta.url), 'utf8')) as {
      features: { geometry: { coordinates: Spot[] } }[]
    }
    const crossings = marks.filter(({ id }) => id.startsWith('road-crossing'))
    expect(crossings).toHaveLength(14)
    for (const { id, at, faces, shape } of crossings) {
      const metres = ([lng, lat]: readonly number[]): Spot => [(lng - at[0]) * 65_600, (lat - at[1]) * 111_320]
      const nearest = roads.features
        .flatMap(({ geometry: { coordinates: line } }) =>
          line.slice(1).map((end, i): Spot => {
            const [[x, y], [p, q]] = [metres(line[i]), metres(end)]
            const long = (p - x) ** 2 + (q - y) ** 2 || 1
            const t = Math.max(0, Math.min(1, -(x * (p - x) + y * (q - y)) / long))
            return [x + t * (p - x), y + t * (q - y)]
          }),
        )
        .reduce((a, b) => (Math.hypot(...b) < Math.hypot(...a) ? b : a))
      // To the right of somebody who reads it.
      const turn = ((faces! - 90) * Math.PI) / 180
      const right = nearest[0] * Math.sin(turn) + nearest[1] * Math.cos(turn) > 0
      expect(shape, id).toBe(right ? 'crossing' : 'crossing-right')
    }
    const head = (id: string) => itemBounds(designOf(id)!.items.at(-1)!)
    expect(head('crossing').l).toBeGreaterThan(0)
    expect(head('crossing-right').r).toBeLessThan(0)
    expect([designOf('crossing')!.back, designOf('crossing-right')!.back]).toEqual(['crossing-right', 'crossing'])
  })
  it('say what is wrong with one', () => {
    const [item] = plain.items
    for (const change of [
      { id: 'Plain sign' },
      { name: ' ' },
      { group: 'toString' },
      { frame: 'gold' },
      { post: -1 },
      { extra: 1 },
      { items: [{ ...item, fill: 'red' }] },
      { items: [{ ...item, w: 0 }] },
      { items: [{ ...item, type: 'star' }] },
      { items: [{ ...item, onclick: 'x' }] },
      { items: [{ type: 'text', text: 'ʔəkʷ', x: 0, y: 0, size: 0.1, fill: '#000000' }] },
      { blocks: [{ w: 1, thick: 0.1, low: 2, high: 1, fill: '#000000' }] },
    ])
      expect(designProblems({ ...plain, ...change }).length, JSON.stringify(change)).toBeGreaterThan(0)
    expect(() => readDesigns({ format: 'sign-designs', version: 1, designs: [plain, plain] })).toThrow('Two signs')
  })
})

describe('a sign on a building or in a hall', () => {
  const near = (corners: readonly number[][], spot: readonly number[], design: string) => {
    const { l, r, low, high } = designBounds({ ...designOf(design)!, blocks: undefined, post: undefined })
    const reach = Math.max(Math.abs(l), Math.abs(r)) + 0.5
    for (const [t, u, h] of corners) {
      expect(Math.hypot(t - spot[0], u - spot[1]), design).toBeLessThan(reach)
      expect(h - spot[2], design).toBeGreaterThan(low - 0.01)
      expect(h - spot[2], design).toBeLessThan(high + 0.01)
    }
  }
  // One that only the walk has is on no floor of the map.
  const facesOf = (hall: Hall, part: Hall['parts'][number]) =>
    hallFaces({ ...hall, parts: [{ ...part, floors: undefined }] }, Object.keys(hall.floors)[0])
  it('is drawn once, where it says', () => {
    const counted = (design: string) =>
      layersOf(designOf(design)!).flatMap(({ patches }) => trianglesOf(patches)).length
    for (const { parts } of outsideGroups)
      for (const part of parts) {
        if (part.shape !== 'sign') continue
        const faces = outsideFaces(part, part.only ?? 'real')
        near(
          faces.flatMap(({ corners }) => corners),
          part.spot,
          part.design,
        )
        expect(faces.filter(({ corners }) => corners.length === 3).length * 3, part.design).toBe(counted(part.design))
      }
    for (const hall of halls)
      for (const part of hall.parts) {
        if (part.shape !== 'sign') continue
        const faces = facesOf(hall, part)
        expect(faces.length, part.design).toBeGreaterThan(0)
        near(
          faces.flatMap(({ corners }) => corners),
          part.spot,
          part.design,
        )
        for (const { material } of faces) expect(palette, part.design).toHaveProperty(material)
      }
  })

  it('has its paint and its edge on the side that people read, which is where they are sent to stand', () => {
    const held = (key: string, design: string, points: number[][], spot: number[], right: number[]) => {
      // Somebody who looks north has the east on their right, and the sign looks south at them. On the plan: east, south.
      const long = Math.hypot(right[0], right[1])
      const ahead = [-right[1] / long, right[0] / long]
      const out = points.map((p) => (p[0] - spot[0]) * ahead[0] + (p[1] - spot[1]) * ahead[1])
      expect(Math.min(...out), design).toBeGreaterThan(-0.001)
      const { stand } = uses.find((use) => use.key === key)!
      const bearing = ((Math.atan2(-ahead[0], ahead[1]) * 180) / Math.PI + 360) % 360
      const off = Math.abs(bearing - stand!.bearing!) % 360
      expect(Math.min(off, 360 - off), design).toBeLessThan(25)
    }
    for (const hall of halls)
      hall.parts.forEach((part, i) => {
        if (part.shape !== 'sign') return
        const at = ([t, u]: readonly number[]) => fromHall(hall, t, u)
        const [from, to] = [at(part.spot), at([part.spot[0] + part.right[0], part.spot[1] + part.right[1]])]
        const points = facesOf(hall, part).flatMap(({ corners }) => corners.map(at))
        const right = [to[0] - from[0], to[1] - from[1]]
        held(`${hall.id} ${i}`, part.design, points, from, right)
        expect(uses.find(({ key }) => key === `${hall.id} ${i}`)!.stand!.floor, part.design).toBeTruthy()
      })
    for (const group of outsideGroups)
      group.parts.forEach((part, i) => {
        if (part.shape !== 'sign') return
        const at = (spot: readonly number[]) => toPlan(group, spot)
        const [from, to] = [at(part.spot), at([part.spot[0] + part.right[0], part.spot[1] + part.right[1]])]
        const points = outsideFaces(part, part.only ?? 'real').flatMap(({ corners }) => corners.map(at))
        held(`${group.id} ${i}`, part.design, points, from, [to[0] - from[0], to[1] - from[1]])
      })
  })
})

describe('cutting a shape', () => {
  it('keeps its size, with hollows and corners that turn in', () => {
    const square: Spot[] = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
    ]
    const hole = (x: number): Spot[] => [
      [x, 1],
      [x + 1, 1],
      [x + 1, 2],
      [x, 2],
    ]
    expect(sizeOf(cutShape(square))).toBeCloseTo(16)
    expect(sizeOf(cutShape(square, [hole(0.5), hole(2.5)]))).toBeCloseTo(14)
    expect(sizeOf(cutShape([...square].reverse(), [hole(1)]))).toBeCloseTo(15)
    const notched: Spot[] = [...square.slice(0, 2), [2, 1], [4, 4], [0, 4]]
    expect(sizeOf(cutShape(notched))).toBeCloseTo(12)
  })
})

describe('a side with more points than it needs', () => {
  it('keeps its corners', () => {
    const ring: Spot[] = [
      [0, 0],
      [1, 0.001],
      [2, 0],
      [2, 1],
      [1, 1.2],
      [0, 1],
    ]
    expect(straight(ring, 0.01)).toEqual(ring.filter((_, i) => i !== 1))
  })
})

describe('changing a shape', () => {
  const kinds = Object.keys(itemNames) as SignItem['type'][]
  it('starts with one that can be drawn, moves it and pulls at it', () => {
    for (const kind of kinds)
      for (const turn of [undefined, 30]) {
        const item = { ...freshItem(kind, [0, 2], 1, '#112233'), ...(turn && { turn }) } as SignItem
        expect(designProblems({ ...plain, items: [item] }), kind).toEqual([])
        const [was, now] = [itemBounds(item), itemBounds(movedItem(item, 0.1, -0.2))]
        expect(now.l - was.l, kind).toBeCloseTo(0.1)
        expect(now.high - was.high, kind).toBeCloseTo(-0.2)
        for (const { id, at } of handlesOf(item)) {
          // Left where it is, nothing changes.
          const same = itemBounds(pulledItem(item, id, at))
          expect(Math.abs(same.l - was.l) + Math.abs(same.high - was.high), `${kind} ${id}`).toBeLessThan(0.006)
          expect(designProblems({ ...plain, items: [pulledItem(item, id, [9, 9])] }), `${kind} ${id}`).toEqual([])
        }
      }
  })
  it('keeps the far corner of a turned box still', () => {
    const item: SignItem = { type: 'rect', x: 0, y: 0, w: 1, h: 0.5, turn: 30, fill: '#112233' }
    const corner = (of: SignItem, id: string) => handlesOf(of).find((handle) => handle.id === id)!.at
    const next = pulledItem(item, 'ne', [1.4, 1.1])
    corner(next, 'sw').forEach((v, k) => expect(v).toBeCloseTo(corner(item, 'sw')[k], 2))
    corner(next, 'ne').forEach((v, k) => expect(v).toBeCloseTo([1.4, 1.1][k], 2))
  })
  it('adds a point on the nearest side and takes it away', () => {
    const shape = asShape(plain.items[0]) as SignItem & { type: 'shape' }
    expect(shape).toMatchObject({ type: 'shape', plate: true, fill: '#ffffff' })
    const more = withPoint(shape, [0.01, 2.41]) as typeof shape
    expect(more.points).toHaveLength(5)
    expect(more.points[3]).toEqual([0.01, 2.41])
    expect(withoutPoint(more, '3')).toEqual(shape)
    const three = withoutPoint(shape, '0')
    expect(withoutPoint(three, '0')).toBe(three)
  })
})

describe('a drawing that comes back from a file', () => {
  const bare = (items: readonly SignItem[]) => items.map(asShape).map(({ plate: _, ...item }): SignItem => item)
  it('has its plates again', () => {
    for (const id of ['fire-lane', 'drop-off', 'charging', 'round']) {
      const was = designOf(id)!.items
      const back = keptPlates(was, bare(was))
      expect(
        back.map(({ plate }) => !!plate),
        id,
      ).toEqual(was.map(({ plate }) => !!plate))
    }
  })
  it('hangs by its lowest shape when none lies where one lay', () => {
    const now = bare(designOf('stop')!.items).map((item) => movedItem(item, 0, 0.3))
    expect(keptPlates(designOf('stop')!.items, now).map(({ plate }) => !!plate)).toEqual(now.map((_, i) => !i))
  })
})

describe('changes before they are saved', () => {
  const named = (name: string) => [{ ...plain, name }]
  it('go back and forth, and a run of typing is one step', () => {
    let steps = startSigns([plain])
    steps = changeSigns(steps, named('A'), 'name')
    steps = changeSigns(steps, named('AB'), 'name')
    expect(steps.past).toHaveLength(1)
    expect(changeSigns(steps, named('AB'))).toBe(steps)
    expect(undoSigns(steps).now).toEqual([plain])
    expect(redoSigns(undoSigns(steps)).now[0].name).toBe('AB')
    expect(signChanges([plain], steps.now)).toEqual([{ id: 'plain', name: 'AB', did: 'changed' }])
  })
  it('come along to a newer file', () => {
    const other = { ...plain, id: 'other', name: 'Other' }
    const copy = { ...plain, id: freshSignId([plain, other], 'plain') }
    expect(copy.id).toBe('plain-2')
    const file = [plain, { ...other, name: 'Theirs' }]
    const one = ontoSigns([plain, other], [{ ...plain, name: 'Mine' }, other, copy], file)
    expect(one.designs.map(({ name }) => name)).toEqual(['Mine', 'Theirs', 'Plain'])
    expect(one.both).toEqual([])
    expect(ontoSigns([plain, other], [plain, { ...other, name: 'Mine' }], file).both).toEqual(['Mine'])
  })
})

describe('where the signs stand', () => {
  it('lists all of them, outdoors, on buildings and indoors', () => {
    const count = (where: string) => uses.filter((use) => use.where === where).length
    expect(count('Outdoors')).toBe(marks.filter(({ shape }) => shape).length)
    expect(count('On a building')).toBe(7)
    expect(count('Indoors')).toBe(19)
    expect(new Set(uses.map(({ key }) => key)).size).toBe(uses.length)
    for (const { stand, key } of uses.filter(({ stand }) => stand)) {
      expect(Math.abs(stand!.lng + 122.813), key).toBeLessThan(0.02)
      expect(Math.abs(stand!.lat - 53.892), key).toBeLessThan(0.02)
    }
  })
})

describe('the drawing of a sign as a file', () => {
  it('has each shape by its name, in millimetres, and the boards apart', () => {
    const svg = designSvg(designOf('wall-board')!)
    expect(svg).toContain(`<g id="${BOARDS}">`)
    expect(svg).not.toContain('NaN')
    const words = designSvg({
      ...plain,
      items: [...plain.items, { ...freshItem('text', [0, 2.2], 1, '#000000'), text: 'A & B' } as SignItem],
    })
    expect(words).toContain('<title>A &amp; B</title>')
    expect(words).toContain('M-300 -2000L')
    expect(patchesOf(plain.items[0])).toHaveLength(1)
  })
})
