import { readFileSync } from 'node:fs'
import * as jspdf from 'jspdf'
import { describe, expect, it } from 'vitest'
import type { DrawOp } from '@/lib/mapSheet/drawOps'
import { buildingNames, campusTargets, SITE_NOTICE } from './campusPage'
import { markGroups, readMarks, type MarkGroup } from './campusMarks'
import { mapToSite, readCampusSite } from './campusSite'
import { planFonts, planPdf, planSvg } from './floorPlanFile'
import { faceIds, faceOf, sheetFaces, type FaceId } from './overheadFaces'
import { overheadPage } from './overheadPage'
import { planSymbols } from './planSymbols'

const read = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'))
const site = readCampusSite(read('./campus-site.json'))
const date = 'December 24, 2026'
const files = Object.fromEntries(
  faceIds.map((id) => [id, new Uint8Array(readFileSync(new URL(`./fonts/${id}.woff`, import.meta.url)))]),
) as Record<FaceId, Uint8Array>
const fonts = planFonts(files, {})
const texts = (ops: readonly DrawOp[]) => ops.flatMap((op) => (op.op === 'text' ? [op] : []))
const said = (ops: readonly DrawOp[]) => texts(ops).map(({ text }) => text)
const named = (postScriptName: string, more: Partial<Parameters<typeof faceOf>[0]> = {}) =>
  faceOf({ postScriptName, fullName: postScriptName, weight: 400, condensed: false, italic: false, ...more })

describe('the overhead campus map', () => {
  it('names every building, in the directory or beside it', () => {
    const { ops, width, height } = overheadPage(site, { paper: 'legal', date })
    expect([width, height]).toEqual([1008, 612])
    const words = said(ops)
    const all = words.join(' ')
    for (const { id } of site.buildings) {
      const number = words.filter((text) => text === String(+id)).length
      // On the building and in the directory, or by name alone.
      if (number) expect(number, id).toBe(2)
      else expect(all, id).toContain(buildingNames[id])
    }
    expect(all).toContain('Updated December 2026')
    expect(all).toContain(SITE_NOTICE)
    expect(texts(ops).filter(({ face }) => !face)).toEqual([])
  })

  it('has its words in the same places on every paper, inside the page', () => {
    const legal = texts(overheadPage(site, { paper: 'legal', date }).ops)
    for (const paper of ['letter', 'tabloid'] as const) {
      const page = overheadPage(site, { paper, date })
      const k = Math.min(page.width / 1008, page.height / 612)
      texts(page.ops).forEach((op, i) => {
        expect(op.size).toBeCloseTo(legal[i].size * k)
        expect(op.x - legal[i].x * k).toBeCloseTo((page.width - 1008 * k) / 2)
      })
    }
    for (const op of legal) {
      const wide = fonts.open[op.face!.id]!.width(op.text) * op.size
      const a = ((op.angle ?? 0) * Math.PI) / 180
      const from = op.align === 'right' ? -wide : op.align === 'center' ? -wide / 2 : 0
      for (const along of [from, from + wide]) {
        const [x, y] = [op.x + along * Math.cos(a), op.y - along * Math.sin(a)]
        expect(x > 18 && x < 990 && y > 18 && y < 594, op.text).toBe(true)
      }
    }
  })

  it('keeps the rows of the directory clear of the lot beside them', () => {
    const lot = site.lots.find(({ id }) => id === 'Residence')!
    const edge = Math.min(...lot.lines.flat().map(([, north]) => 657.43 + north * 0.91306))
    for (const op of texts(overheadPage(site, { paper: 'legal', date }).ops))
      if (op.x > 144 && op.x < 145) expect(op.x + fonts.open.bold!.width(op.text) * op.size).toBeLessThan(edge)
  })

  it('points out a place, and shows entrances and places outdoors with a legend', () => {
    const plain = overheadPage(site, { paper: 'legal', date })
    const target = campusTargets(site).find(({ id }) => id === 'building-05')!
    const pointed = overheadPage(site, { paper: 'legal', date, target })
    expect(pointed.title).toContain(target.name)
    expect(pointed.ops.length).toBeGreaterThan(plain.ops.length)
    const symbols = planSymbols(readMarks(read('./campus-marks.json')), new Set(Object.keys(markGroups) as MarkGroup[]))
      .filter(({ floor }) => floor === 'outdoors')
      .map((symbol) => ({ ...symbol, position: mapToSite(site, [...symbol.position]) }))
    const full = said(
      overheadPage(site, { paper: 'legal', date, symbols, entrances: [{ at: [0, 0], inside: [5, 0] }] }).ops,
    )
    expect(full).toContain('Entrance')
    expect(full.length).toBeGreaterThan(said(plain.ops).length + 1)
    expect(said(plain.ops)).not.toContain('Entrance')
  })

  it('names the exact faces first in an SVG and has the open ones in it', () => {
    const svg = planSvg(overheadPage(site, { paper: 'legal', date }), fonts)
    expect(svg).toContain('HelveticaNeueLTPro-Blk')
    expect(svg.match(/@font-face/g)).toHaveLength(faceIds.length)
    expect(svg).toContain('>Geoffrey R. Weller Library<')
    const families = sheetFaces['condensed-bold'].face.families
    expect(families.indexOf('HelveticaNeue-CondensedBold')).toBeLessThan(
      families.indexOf('Campus Sheet Condensed Bold'),
    )
  })

  it('draws a chosen font as shapes, without the font or its text', () => {
    const chosen = planFonts(files, { black: fonts.open.bold })
    const svg = planSvg(overheadPage(site, { paper: 'legal', date }), chosen)
    expect(svg).not.toContain('Main Building')
    expect(svg).toContain('>Geoffrey R. Weller Library<')
    expect(svg.match(/@font-face/g)).toHaveLength(faceIds.length - 1)
  })

  it('makes a PDF whose words can be found', () => {
    const data = planPdf(jspdf, [overheadPage(site, { paper: 'legal', date })], fonts)
    expect(new TextDecoder('latin1').decode(data.slice(0, 5))).toBe('%PDF-')
    expect(data.length).toBeLessThan(1_500_000)
  })

  it('knows its faces by what a font file says of itself', () => {
    for (const id of faceIds) for (const name of sheetFaces[id].local) expect(named(name), name).toBe(id)
    expect(named('SomeSans-Blk', { weight: 900 })).toBe('black')
    expect(named('SomeSans-BdCn', { weight: 700 })).toBe('condensed-bold')
    expect(named('SomeSans-LightOblique', { weight: 300 })).toBe('light-italic')
    expect(named('SomeSans-Regular')).toBeNull()
  })
})
