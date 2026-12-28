import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { datedRelease } from '../../../scripts/legal-rules/dated-release.mjs'
import { parsePack } from '../../../packages/legal-rules/src/contract'
import { readsPastText, textWindow } from './lawVersions'

const root = new URL('../../../packages/legal-rules/', import.meta.url)
const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'))
const base = read('packs/bc-omineca-old-growth.json')
const spec = { base: 'bc-omineca-old-growth.json', historical: true }
const release = {
  version: '1.3.20221221',
  coverage: { from: '2022-12-21', through: '2026-07-07' },
  texts: {},
  description: 'Test reading of the signed orders after the COFA letter.',
}

describe('a dated release keeps only the questions and evidence of its period', () => {
  it('retains sources cited only as context, and marks a dated fixed-order release as historical', () => {
    const pack = parsePack(datedRelease(base, spec, release, new Map()))
    for (const r of pack.rules)
      for (const c of r.context ?? []) expect(pack.sources.some((s) => s.id === c.source)).toBe(true)
    expect(pack.historical).toEqual({ baseVersion: base.version })
    expect(readsPastText(pack, new Set())).toBe(true)
    expect(readsPastText(base, new Set())).toBe(false)
    expect(
      readsPastText({ sources: [{ url: 'https://example.org/archive' }] }, new Set(['https://example.org/archive'])),
    ).toBe(true)
  })

  it('removes later context without removing its underlying legal rule or mutating the kept release', () => {
    const before = JSON.stringify(base)
    const contextSources = [...new Set(base.rules.flatMap((r) => (r.context ?? []).map((c) => c.source)))]
    expect(contextSources.length).toBeGreaterThan(0)
    const pack = parsePack(datedRelease(base, spec, { ...release, leaveOut: { contextSources } }, new Map()))
    expect(pack.rules.map((r) => r.id)).toEqual(base.rules.map((r) => r.id))
    expect(pack.rules.flatMap((r) => r.context ?? [])).toEqual([])
    expect(pack.sources.map((s) => s.id)).not.toEqual(expect.arrayContaining(contextSources))
    expect(JSON.stringify(base)).toBe(before)
  })

  it('fails closed on a misspelled omitted rule, exception, question or context source', () => {
    for (const leaveOut of [
      { rules: ['not-a-rule'] },
      { exceptions: { [base.rules[0].id]: ['not-an-exception'] } },
      { facts: ['not-a-fact'] },
      { parameters: ['not-a-parameter'] },
      { contextSources: ['not-a-source'] },
    ])
      expect(() => datedRelease(base, spec, { ...release, leaveOut }, new Map())).toThrow(/is not a/)
  })

  it('refuses replacements that silently change a rule or question identifier', () => {
    expect(() =>
      datedRelease(
        base,
        spec,
        { ...release, rules: { [base.rules[0].id]: { ...base.rules[0], id: 'changed' } } },
        new Map(),
      ),
    ).toThrow(/identifier/)
    expect(() =>
      datedRelease(
        base,
        spec,
        { ...release, facts: { [base.facts[0].id]: { ...base.facts[0], id: 'changed' } } },
        new Map(),
      ),
    ).toThrow(/identifier/)
  })
})

describe('dated source identity', () => {
  it('rejects a stored text belonging to another enactment', () => {
    const source = base.sources[0]
    const key = 'bc.unrelated.2024-01-01_2024-12-31'
    const versions = new Map([
      [
        key,
        {
          sourceId: 'bc.unrelated',
          url: 'https://example.org/another-enactment',
          consolidation: { date: '2024-01-01' },
        },
      ],
    ])
    expect(() =>
      datedRelease(
        base,
        spec,
        { ...release, texts: { [source.id]: key } },
        versions,
        spec.base,
        new Map([[source.url, 'bc.land-act']]),
      ),
    ).toThrow(/not the cited source/)
  })
})

describe('whole PDF periods and XML consolidation evidence', () => {
  const history = {
    sourceId: 'bc.test',
    pointInTime: { url: 'https://example.org/pit', xmlSha256: 'test', changes: {} },
    consolidations: [
      { collection: 'loo1', date: '2023-12-31', sections: { 1: 'same-xml' }, documentUrl: 'https://example.org/loo1' },
      {
        collection: 'pit-2024-04-01',
        date: '2024-04-01',
        method: 'point-in-time-pdf',
        inForce: { from: '2024-04-01', through: '2024-07-14' },
        sections: { 1: 'pdf-format' },
        documentUrl: 'https://example.org/pdf',
      },
      { collection: 'loo2', date: '2024-12-31', sections: { 1: 'same-xml' }, documentUrl: 'https://example.org/loo2' },
    ],
  }
  it('uses the period printed in the complete PDF without claiming dates outside it', () => {
    expect(textWindow(history, '2024-04-01', ['1'])).toEqual({
      from: '2024-04-01',
      through: '2024-07-14',
      consolidations: ['pit-2024-04-01'],
    })
  })
  it('does not treat PDF extraction layout as a change to an XML section', () => {
    expect(textWindow(history, '2023-12-31', ['1'])).toEqual({
      from: '2023-12-31',
      through: '2024-12-31',
      consolidations: ['loo1', 'loo2'],
    })
  })
  it('refuses a PDF row that has no valid printed period', () => {
    const invalid = structuredClone(history)
    delete invalid.consolidations[1].inForce
    expect(() => textWindow(invalid, '2024-04-01')).toThrow(/printed PDF window/)
  })
})
