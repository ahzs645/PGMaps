import { describe, expect, it } from 'vitest'
import {
  linkedFactGroups,
  parsePack,
  releaseKey,
  splitFactRef,
  type Pack,
  type Scalar,
} from '../../../../packages/legal-rules/src/contract'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { FOLLOW_ON_ENTRIES, followOns } from './followOns'
import { readCase } from './caseReading'
import { emptyReviewCase, type ReviewCase } from './reviewCase'

const library = Object.values(
  import.meta.glob('../../../../packages/legal-rules/packs/*.json', { eager: true, import: 'default' }),
).map(parsePack)
const latest = (keys: string[]) => {
  const ids = new Set<string>()
  return keys.filter((k) => {
    const id = k.split('@')[0]
    return ids.has(id) ? false : !!ids.add(id)
  })
}
const block = latest(profile.blockReleases)
const packOf = (id: string) => library.find((p) => block.includes(releaseKey(p)) && p.id === id)!
const TIMBER_SALE = 'BC Timber Sales, under a timber sale licence'

function review(answers: Record<string, Scalar>, releases = block, date = profile.assessmentDate): ReviewCase {
  const base = emptyReviewCase(releases, date)
  for (const [ref, value] of Object.entries(answers)) {
    const { pack: id, fact } = splitFactRef(ref)
    const pack = library.find((p) => p.id === id && releases.includes(releaseKey(p)))!
    const set = (base.sets[releaseKey(pack)] ??= {
      format: 'pgmaps-legal-facts/v1',
      pack: id,
      version: pack.version,
      source: 'test',
      facts: [],
    })
    set.facts.push({ id: fact, value })
  }
  return base
}
const read = (r: ReviewCase) =>
  readCase({
    library,
    instruments: r.selected.map((k) => k.split('@')[0]),
    review: r,
    measurements: [],
    measures: [],
    enteredIn: 'the test',
  })
const asked = (r: ReviewCase) =>
  read(r).list.open.flatMap((g) => g.questions.map((q) => `${g.pack.id}:${q.question.fact.id}`))

describe('answers that follow', () => {
  it('names only facts and answers the stored releases hold', () => {
    const releasesOf = (id: string) => library.filter((p) => p.id === id)
    const takes = (p: Pack, fact: string, v: Scalar) => {
      const f = p.facts.find((x) => x.id === fact)
      return f?.type === 'choice' ? f.choices!.includes(String(v)) : f?.type === typeof v
    }
    for (const e of FOLLOW_ON_ENTRIES)
      for (const [ref, v] of [
        ...e.when.flatMap((c) => c.in.map((x) => [c.fact, x] as const)),
        ...e.then.map((x) => [x.fact, x.value] as const),
      ]) {
        const { pack, fact } = splitFactRef(ref)
        expect(
          releasesOf(pack).some((p) => takes(p, fact, v)),
          `${e.id}: ${ref} = ${v}`,
        ).toBe(true)
      }
    expect(new Set(FOLLOW_ON_ENTRIES.map((e) => e.id)).size).toBe(FOLLOW_ON_ENTRIES.length)
  })

  it('never answers a question linked to another instrument’s, which is copied instead', () => {
    const linked = new Set(linkedFactGroups(library).flatMap((g) => g.map((m) => `${m.pack.id}:${m.fact.id}`)))
    for (const e of FOLLOW_ON_ENTRIES) for (const x of e.then) expect(linked.has(x.fact), x.fact).toBe(false)
  })

  it('never gives one question two answers, whatever single answers start it', () => {
    const packs = block.map((k) => library.find((p) => releaseKey(p) === k)!)
    const starts = FOLLOW_ON_ENTRIES.map((e) => e.when)
    for (const a of starts)
      for (const b of starts) {
        const answers = new Map<string, Scalar>()
        for (const c of [...a, ...b]) if (!answers.has(c.fact)) answers.set(c.fact, c.in[0])
        const usable = [...answers].filter(([ref]) => {
          const { pack, fact } = splitFactRef(ref)
          return packs.some((p) => p.id === pack && p.facts.some((f) => f.id === fact))
        })
        const sets = Object.values(review(Object.fromEntries(usable)).sets)
        // The order the entries are read in must not matter.
        const seen = (entries: typeof FOLLOW_ON_ENTRIES) =>
          Object.fromEntries(
            followOns(packs, sets, undefined, entries)
              .follows.map((f) => [`${f.pack.id}:${f.fact.id}`, f.value] as const)
              .sort(([x], [y]) => x.localeCompare(y)),
          )
        expect(seen([...FOLLOW_ON_ENTRIES].reverse())).toEqual(seen(FOLLOW_ON_ENTRIES))
      }
  })

  it('settles what a timber sale licence settles, and takes it back with the answer', () => {
    const before = review({ 'bc.fppr:applicable': true, 'bc.forest-permits:landscape-area': 'No' })
    const after = review({
      'bc.fppr:applicable': true,
      'bc.forest-permits:landscape-area': 'No',
      'bc.forest-permits:tenure': TIMBER_SALE,
    })
    expect(asked(before)).toContain('bc.fppr:holder')
    expect(asked(after)).not.toContain('bc.fppr:holder')
    const follows = Object.fromEntries(read(after).follows.map((f) => [`${f.pack.id}:${f.fact.id}`, f.value]))
    expect(follows).toMatchObject({
      'bc.fppr:holder': true,
      'bc.fppr:minor': false,
      'bc.fppr:minor-rmz': false,
      'bc.fppr:fibre': false,
      'bc.mineral-tenure:holder-cuts': false,
    })
    // A timber sale licence's holder can owe the report too, so this is left to the reviewer.
    expect(follows).not.toHaveProperty('bc.fppr-reporting:reporter')
    // The case itself holds only what the reviewer answered.
    expect(after.sets['bc.fppr@1.5.0'].facts.map((f) => f.id)).toEqual(['applicable'])
  })

  it('stops asking the FPPR on private land outside a licence area', () => {
    const r = review({ 'bc.land-status:land': 'Private land', 'bc.land-status:licence-area': 'None of these' })
    expect(asked(r).filter((q) => q.startsWith('bc.fppr:') || q.startsWith('bc.fppr-reporting:'))).toEqual([])
  })

  it('lets the reviewer’s own answer stand, and says where it disagrees', () => {
    const r = read(review({ 'bc.forest-permits:tenure': TIMBER_SALE, 'bc.fppr:minor': true }))
    expect(r.follows.some((f) => f.fact.id === 'minor')).toBe(false)
    expect(r.releases.find((x) => x.pack.id === 'bc.fppr')!.facts.facts.find((f) => f.id === 'minor')!.value).toBe(true)
    expect(r.atOdds).toMatchObject([{ fact: { id: 'minor' }, given: true, value: false }])
  })

  it('leaves a question to the reviewer when two answers would settle it differently', () => {
    const r = read(
      review({
        'bc.land-status:land': 'Private land',
        'bc.land-status:licence-area': 'None of these',
        'bc.forest-permits:tenure':
          'A forest licence, tree farm licence, community forest agreement, timber licence or major licence to cut',
      }),
    )
    expect(r.follows.some((f) => f.fact.id === 'reporter')).toBe(false)
  })

  it('counts every question it keeps from the list', () => {
    const { list, follows } = read(review({ 'bc.fppr:applicable': true, 'bc.forest-permits:tenure': TIMBER_SALE }))
    expect(list.counts.follows).toBe(follows.length)
    expect(list.counts.answered).toBe(2)
  })

  it('reads one crossing as one structure', () => {
    const releases = latest(profile.crossingReleases)
    const r = read(
      review(
        {
          'bc.water-crossings:stream-changes': true,
          'bc.water-crossings:route-listed': true,
          'bc.water-crossings:listed-culvert': true,
        },
        releases,
      ),
    )
    expect(Object.fromEntries(r.follows.map((f) => [f.fact.id, f.value]))).toEqual({
      structure: 'Culvert',
      'listed-bridge': false,
      'listed-ford': false,
      'listed-winter': false,
    })
  })

  it('asks what each release’s own answers leave open, for every release', () => {
    expect(packOf('bc.fppr')).toBeTruthy()
    expect(asked(review({}))).toContain('bc.land-status:land')
  })
})
