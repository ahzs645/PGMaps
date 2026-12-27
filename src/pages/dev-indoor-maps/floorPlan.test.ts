import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync, unzipSync } from 'fflate'
import * as jspdf from 'jspdf'
import { beforeAll, describe, expect, it } from 'vitest'
import { visitorDirectory } from '../../../scripts/indoor-maps/directory/rooms.mjs'
import type { DrawOp } from '@/lib/mapSheet/drawOps'
import { fitCampus, original } from './alignment'
import {
  floorPage,
  outlines,
  PLAN_NOTICE,
  planOrder,
  readPlan,
  sitePage,
  type PlanExit,
  type PlanFloor,
  type Site,
} from './floorPlan'
import { planPdf, planSvgs } from './floorPlanFile'
import { planExits, planSite } from './floorPlanSource'
import { facilityFloorScene, mainFloorScene, venueFrame, venueOf, type DisplayStorey } from './mapFloors'
import { modelRooms } from './modelNumbers'
import { readDetails } from './roomAreas'
import { readFacilityFloors } from './visitorFloors'
import visitor from './visitor.json'
import { createWalking } from './walking'

const read = (name: string) => readFileSync(new URL(name, import.meta.url))
const json = (name: string) => JSON.parse(read(name).toString())
const date = 'December 23, 2026'

let main: PlanFloor
let facility: PlanFloor
let site: Site
let exits: PlanExit[]
beforeAll(async () => {
  const visitors = await visitorDirectory()
  const { directory } = visitors
  const numbers = modelRooms(json('./model-numbers.json'), visitor.sha256, directory)
  const network = createWalking(json('./trails.json'), json('./campus-paths.json'), json('./approaches.json'))
  exits = planExits(network)
  const fit = fitCampus(original)
  const [tile] = Object.values(
    unzipSync(read('../../../scripts/indoor-maps/visitor.zip'), {
      filter: ({ name }) => /^assets\/1-.*\.bin$/.test(name),
    }),
  )
  const details = readDetails(
    read('./floor-details-1.bin'),
    createHash('sha256').update(tile).digest('hex'),
    numbers.filter(({ floor }) => floor === '1'),
  )
  main = readPlan(
    mainFloorScene(
      '1',
      { ...decodeOpenIndoorDrawing(gunzipSync(tile)), details },
      directory,
      venueFrame('main', fit),
      false,
      { showRooms: true, framePassages: false },
    ),
    exits,
  )
  const packet = readFacilityFloors(json('./facility-cells.json'))
  const level = packet.buildings.flatMap(({ floors }) => floors).find(({ id }) => id === '14-2')!
  facility = readPlan(facilityFloorScene('14-2', level, venueFrame('14', fit), false), exits)
  site = planSite({ network, modelRooms: numbers }, fit, json('./unbc-roads.geojson'))
}, 60_000)

type Text = Extract<DrawOp, { op: 'text' }>
const words = (ops: readonly DrawOp[]) => ops.filter((op): op is Text => op.op === 'text')
const said = (ops: readonly DrawOp[]) => words(ops).map(({ text }) => text)

describe('a floor plan page', () => {
  it('has the floor, the campus, the day, a scale, a legend and what it is not', () => {
    for (const paper of ['letter', 'tabloid'] as const) {
      const page = floorPage(main, { paper, date, page: 2, pages: 11 })
      const all = said(page.ops).join('\n')
      expect([page.width, page.height].sort((a, b) => a - b)).toEqual(paper === 'letter' ? [612, 792] : [792, 1224])
      for (const part of ['Floor 1', 'UNBC Prince George', date, 'N', 'Stairs', 'Lift', 'Door', 'Entrance and exit'])
        expect(all, part).toContain(part)
      expect(all.replace(/\n/g, ' ')).toContain(PLAN_NOTICE)
      expect(all).toMatch(/\d+ m/)
    }
  })

  it('names rooms, with their numbers, and shows more of them on bigger paper', () => {
    const count = (paper: 'letter' | 'tabloid') =>
      said(floorPage(main, { paper, date }).ops).filter((text) => /\d{3}/.test(text)).length
    expect(said(floorPage(main, { paper: 'tabloid', date }).ops).join('\n')).toMatch(/Rotunda/)
    expect(count('letter')).toBeGreaterThan(100)
    expect(count('tabloid')).toBeGreaterThan(count('letter'))
  })

  it('has every way out it knows on that floor', () => {
    expect(main.exits.length).toBeGreaterThan(5)
    expect(facility.exits.length).toBeGreaterThan(0)
  })

  it('stays on the paper', () => {
    for (const plan of [main, facility]) {
      const page = floorPage(plan, { paper: 'letter', date })
      for (const { x, y, text } of words(page.ops)) {
        expect(x >= 0 && x <= page.width && y >= 0 && y <= page.height, text).toBe(true)
      }
    }
  })

  it('adds symbols for its floor only, once in the legend for each kind', () => {
    const at = (position: [number, number], floor: DisplayStorey) => ({
      kind: 'aed',
      label: 'Defibrillator',
      icon: 'D',
      position,
      floor,
    })
    const middle: [number, number] = [main.bounds.x + main.bounds.w / 2, main.bounds.y + main.bounds.h / 2]
    const plain = said(floorPage(main, { paper: 'letter', date }).ops)
    const some = said(
      floorPage(main, { paper: 'letter', date, symbols: [at(middle, '1'), at(middle, '1'), at(middle, '2')] }).ops,
    )
    const count = (all: string[], text: string) => all.filter((other) => other === text).length
    expect(count(plain, 'Defibrillator')).toBe(0)
    expect(count(some, 'Defibrillator')).toBe(1)
    // Two on the floor and one in the legend.
    expect(count(some, 'D') - count(plain, 'D')).toBe(3)
  })
})

describe('the campus page', () => {
  it('names the buildings and has their entrances', () => {
    const all = said(sitePage(site, { paper: 'letter', date }).ops).join('\n')
    for (const part of ['Northern Sport Centre', 'Enhanced Forestry', 'Charles J. McCaffray', date])
      expect(all).toContain(part)
    for (const id of ['03', '04', '05', '06', '07', '08', '09', '10', '11', '14'])
      expect(
        all.split('\n').filter((text) => text === id),
        id,
      ).toHaveLength(1)
    expect(all.replace(/\n/g, ' ')).toContain(PLAN_NOTICE)
    // Every door of the main building, and the front doors of the other two.
    expect(site.exits).toHaveLength(exits.filter(({ floor }) => venueOf(floor) === 'main').length + 2)
    for (const { name } of site.exits) expect(all, name).toContain(name)
    for (const id of ['11', '14']) expect(site.exits.filter(({ name }) => name.startsWith(id + ', '))).toHaveLength(1)
  })

  it('keeps the symbols outdoors off the doors', () => {
    const [{ at }] = site.exits
    const symbol = { kind: 'bench', label: 'Bench', icon: 'B', position: at, floor: 'outdoors' as const }
    const { ops } = sitePage({ ...site, exits: site.exits.slice(0, 1), symbols: [symbol] }, { paper: 'letter', date })
    const door = ops.find((op) => op.op === 'circle' && op.r === 3)
    const [sign] = words(ops).filter(({ text }) => text === 'B')
    if (door?.op !== 'circle') throw new Error('No door')
    expect(Math.hypot(sign.x - door.x, sign.y - door.y)).toBeGreaterThan(8)
  })
})

describe('the files', () => {
  it('puts the lowest floor first', () => {
    expect(planOrder(['3', '14-3', '1', 'B', '14-1', '11-1'] as DisplayStorey[])).toEqual([
      'B',
      '1',
      '3',
      '14-1',
      '14-3',
      '11-1',
    ])
  })

  it('is a PDF with a page for each, drawn and not a picture', () => {
    const pages = [sitePage(site, { paper: 'letter', date }), floorPage(facility, { paper: 'letter', date })]
    const pdf = Buffer.from(planPdf(jspdf, pages)).toString('latin1')
    expect(pdf.startsWith('%PDF-')).toBe(true)
    expect(pdf.match(/\/Type \/Page\b(?!s)/g)).toHaveLength(2)
    expect(pdf).not.toMatch(/\/Subtype \/Image/)
  })

  it('is an SVG for each, named by its place in the order', () => {
    const pages = [sitePage(site, { paper: 'letter', date }), floorPage(facility, { paper: 'letter', date })]
    const files = planSvgs(pages)
    expect(files.map(({ name }) => name)).toEqual([
      expect.stringMatching(/^1-unbc-.*\.svg$/),
      expect.stringMatching(/^2-unbc-.*main-level.*\.svg$/),
    ])
    const svg = new TextDecoder().decode(files[1].data)
    expect(svg).toMatch(/^(<\?xml[^>]*>\s*)?<svg/)
    expect(svg).toContain('not an official evacuation plan')
    expect(svg).not.toMatch(/<image|<script/)
    expect(planSvgs(pages.slice(1))[0].name).toMatch(/^unbc-/)
  })
})

describe('the outline of a drawn area', () => {
  it('joins triangles that share a side and keeps a hole', () => {
    expect(
      outlines([
        [
          [0, 0],
          [2, 0],
          [2, 2],
        ],
        [
          [0, 0],
          [2, 2],
          [0, 2],
        ],
      ]).map((ring) => ring.length),
    ).toEqual([4])
  })
})
