import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { accepts, parsePack, releaseKey, type Pack, type Scalar } from '../../../../packages/legal-rules/src/contract'
import type { ReviewCase } from './reviewCase'
import { answerCarries, askedAlike, EQUIVALENT_ANSWERS, sameQuestion } from './answerEquivalence'
import { carryAnswers } from './releaseHistory'

const dir = new URL('../../../../packages/legal-rules/packs/', import.meta.url)
const library: Pack[] = readdirSync(dir)
  .filter((n) => n.endsWith('.json'))
  .map((n) => parsePack(JSON.parse(readFileSync(new URL(n, dir), 'utf8'))))
const byKey = (key: string) => library.find((p) => releaseKey(p) === key)!
const carry = (fromKey: string, toKey: string, fact: string, value: Scalar) => {
  const from = byKey(fromKey)
  const to = byKey(toKey)
  const review: ReviewCase = {
    selected: [fromKey],
    date: '2026-11-17',
    sets: {
      [fromKey]: {
        format: 'pgmaps-legal-facts/v1',
        pack: from.id,
        version: from.version,
        source: 'test',
        facts: [{ id: fact, value }],
      },
    },
  }
  return carryAnswers(review, from, to).sets[toKey]?.facts.find((f) => f.id === fact)?.value
}

describe('the equivalent answers list', () => {
  it('names only facts that each listed release asks, with the same type, and answers each accepts', () => {
    for (const e of EQUIVALENT_ANSWERS.entries) {
      const [instrument, fact] = e.fact.split(':')
      for (const version of [...e.from, ...e.to]) {
        const pack = byKey(`${instrument}@${version}`)
        expect(pack, `${instrument}@${version}`).toBeDefined()
        const f = pack.facts.find((x) => x.id === fact)
        expect(f, `${e.fact} in ${version}`).toBeDefined()
        expect(f!.type).toBe(byKey(`${instrument}@${e.from[0]}`).facts.find((x) => x.id === fact)!.type)
        for (const v of e.values ?? []) expect(accepts(f!, v), `${e.fact} ${String(v)} in ${version}`).toBe(true)
      }
    }
  })

  it('lists only questions that really are worded differently somewhere among the releases it names', () => {
    for (const e of EQUIVALENT_ANSWERS.entries) {
      const [instrument, fact] = e.fact.split(':')
      const facts = [...e.from, ...e.to].map((v) => byKey(`${instrument}@${v}`).facts.find((x) => x.id === fact)!)
      expect(
        facts.some((f) => !sameQuestion(f, facts[0])),
        e.fact,
      ).toBe(true)
    }
  })
})

describe('an answer carried between releases worded differently', () => {
  const forestLicence =
    'A forest licence, tree farm licence, community forest agreement, timber licence or major licence to cut'

  it('never carries the permit agreement between lists that differ, not even one named in both', () => {
    // A changed list of agreements needs a fresh answer (docs/research/dated-forestry-followup-2026-11-28.md).
    expect(carry('bc.forest-permits@1.4.0', 'bc.forest-permits@1.4.20210311', 'tenure', forestLicence)).toBeUndefined()
    expect(
      carry('bc.forest-permits@1.4.0', 'bc.forest-permits@1.4.20210311', 'tenure', 'Another licence or permit'),
    ).toBeUndefined()
    // Between two releases with the same list, every answer carries as before.
    expect(
      carry('bc.forest-permits@1.4.0', 'bc.forest-permits@1.4.20240715', 'tenure', 'Another licence or permit'),
    ).toBe('Another licence or permit')
  })

  it('carries where the FSP stands only among the releases that ask it under s. 20.23', () => {
    expect(carry('bc.forest-permits@1.4.0', 'bc.forest-permits@1.4.20240715', 'fsp-standing', 'It has expired')).toBe(
      'It has expired',
    )
    expect(
      carry('bc.forest-permits@1.4.0', 'bc.forest-permits@1.4.20210311', 'fsp-standing', 'It has expired'),
    ).toBeUndefined()
    expect(
      carry('bc.forest-permits@1.4.20210311', 'bc.forest-permits@1.4.20240715', 'fsp-standing', 'It has expired'),
    ).toBeUndefined()
  })

  it('carries an OGMA order named in both lists, never "Another order"', () => {
    expect(
      carry('bc.omineca.old-growth@1.2.0', 'bc.omineca.old-growth@1.3.20180101', 'ogma-order', 'No legal OGMA'),
    ).toBe('No legal OGMA')
    expect(
      carry('bc.omineca.old-growth@1.2.0', 'bc.omineca.old-growth@1.3.0', 'ogma-order', 'Another order'),
    ).toBeUndefined()
  })

  it('carries Mackenzie yes forward only, never no, never back, never to the 2008 order', () => {
    expect(carry('bc.mackenzie.biodiversity@1.1.0', 'bc.mackenzie.biodiversity@1.2.20101007', 'applies', true)).toBe(
      true,
    )
    expect(
      carry('bc.mackenzie.biodiversity@1.1.0', 'bc.mackenzie.biodiversity@1.2.20101007', 'applies', false),
    ).toBeUndefined()
    expect(carry('bc.mackenzie.biodiversity@1.2.0', 'bc.mackenzie.biodiversity@1.1.0', 'applies', true)).toBeUndefined()
    expect(
      carry('bc.mackenzie.biodiversity@1.1.0', 'bc.mackenzie.biodiversity@1.2.20080501', 'applies', true),
    ).toBeUndefined()
  })

  it('never carries a question the list does not name, such as the landscape area whose meaning changed', () => {
    expect(carry('bc.forest-permits@1.4.0', 'bc.forest-permits@1.4.20210311', 'landscape-area', 'No')).toBeUndefined()
    expect(carry('bc.forest-permits@1.4.0', 'bc.forest-permits@1.4.20210311', 'fsp-replacement', false)).toBeUndefined()
  })

  it('lets a claim follow only a question whose every answer keeps its meaning', () => {
    const p = (k: string) => byKey(k)
    expect(askedAlike(p('bc.forest-permits@1.4.0'), p('bc.forest-permits@1.4.20240715'), 'fsp-standing')).toBe(true)
    expect(askedAlike(p('bc.omineca.old-growth@1.2.0'), p('bc.omineca.old-growth@1.3.0'), 'ogma-order')).toBe(false)
    expect(
      answerCarries(p('bc.omineca.old-growth@1.2.0'), p('bc.omineca.old-growth@1.3.0'), 'ogma-order', 'No legal OGMA'),
    ).toBe(true)
  })
})
