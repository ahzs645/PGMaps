import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parsePack, type Pack } from '../../../packages/legal-rules/src/contract'
import { groundInstrument } from './groundInstruments'
import { orderProvision, orderQuoteFound, parseOrderText } from './orderText'
import { aidHolds, contextBeside, evidenceRows, parseReadingAids, READING_AIDS } from './readingAids'

const root = new URL('../../../packages/legal-rules/', import.meta.url)
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const catalogue = read('catalogue/sources.json').sources as {
  id: string
  kind: string
  signedOn?: string
}[]
const packs: Pack[] = readdirSync(new URL('packs/', root))
  .filter((n) => n.endsWith('.json'))
  .map((n) => parsePack(read('packs/' + n)))

describe('reading aids', () => {
  it('reads every aid, once each', () => {
    expect(READING_AIDS.length).toBeGreaterThan(0)
    expect(new Set(READING_AIDS.map((a) => a.id)).size).toBe(READING_AIDS.length)
  })

  for (const aid of READING_AIDS)
    describe(aid.id, () => {
      const releases = packs.filter((p) => p.id === aid.on.instrument)
      const rules = releases.flatMap((p) => p.rules.filter((r) => r.id === aid.on.rule).map((r) => ({ p, r })))
      const source = catalogue.find((s) => s.id === aid.source)

      it('is read beside a rule a shipped release holds', () => {
        expect(rules.length, `${aid.on.instrument} has no rule ${aid.on.rule}`).toBeGreaterThan(0)
      })

      it('cites a source in the catalogue, made on or before the aid holds', () => {
        expect(source, `${aid.source} is not in the catalogue`).toBeDefined()
        if (source?.signedOn) expect(aid.from >= source.signedOn).toBe(true)
      })

      it('quotes its source word for word', () => {
        const path = `catalogue/orders/${aid.source}.json`
        expect(existsSync(new URL(path, root)), `${aid.source} has no transcription to check the quote by`).toBe(true)
        const provision = orderProvision(parseOrderText(read(path)), aid.provision)
        expect(provision, `${aid.source} has no provision ${aid.provision}`).toBeDefined()
        expect(orderQuoteFound(provision!, aid.quote), aid.quote).toBe(true)
      })

      if (aid.kind === 'context')
        it('is policy or a letter: never a rule’s basis', () => {
          expect(source?.kind).toBe('guidance')
        })

      if (aid.kind === 'evidence') {
        // A release that asked the exception as a question (FPPR 1.1.0) lists none and shows no row.
        it('is evidence for an exception a release lists, and asks a row of its own', () => {
          const listing = rules.flatMap(({ r }) => r.exceptions?.filter((x) => x.id === aid.on.exception) ?? [])
          expect(listing.length, `no release lists ${aid.on.exception} on ${aid.on.rule}`).toBeGreaterThan(0)
          for (const exception of listing) expect(exception.evidence ?? []).not.toContain(aid.label)
        })

        it('offers only ground the catalogue maps for its own source', () => {
          for (const id of aid.ground ?? []) {
            const instrument = groundInstrument(id)
            expect(instrument, `${id} is not in the ground catalogue`).toBeDefined()
            expect(instrument!.statute.source).toBe(aid.source)
          }
        })
      }
    })

  it('holds only from its date, and adds to a release without changing it', () => {
    const fppr = packs.find((p) => p.id === 'bc.fppr' && p.version === '1.3.0')!
    const rule = fppr.rules.find((r) => r.id === 'limit-60')!
    const aid = READING_AIDS.find((a) => a.kind === 'context' && a.on.rule === 'limit-60')!
    expect(aidHolds(aid, aid.from)).toBe(true)
    expect(contextBeside(fppr, rule, aid.from).some((c) => c.aid === aid.id)).toBe(true)
    expect(contextBeside(fppr, rule, '2004-01-01').some((c) => c.aid)).toBe(false)
    const own = rule.exceptions!.find((x) => x.id === 'fsp-result')!.evidence!
    expect(evidenceRows(fppr, rule, 'fsp-result', '2026-11-30').slice(0, own.length)).toEqual(own)
  })

  it('refuses an aid that does not read, never leaving it out', () => {
    const base = { format: 'pgmaps-reading-aids/v1' }
    const aid = {
      id: 'x',
      kind: 'context',
      on: { instrument: 'bc.fppr', rule: 'limit-60' },
      from: '2020-01-01',
      source: 's',
      provision: 'p',
      quote: 'q',
      note: 'n',
    }
    expect(() => parseReadingAids({ ...base, aids: [aid, aid] })).toThrow(/twice/)
    expect(() => parseReadingAids({ ...base, aids: [{ ...aid, kind: 'evidence' }] })).toThrow(/exception/)
    expect(() => parseReadingAids({ ...base, aids: [{ ...aid, on: { ...aid.on, exception: 'e' } }] })).toThrow(
      /no exception/,
    )
    expect(() => parseReadingAids({ ...base, aids: [{ ...aid, through: '2019-01-01' }] })).toThrow(/before/)
  })
})
