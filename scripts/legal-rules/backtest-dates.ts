/**
 * Reassess externally kept case evidence on its permit and harvest dates with the planner's own
 * date selection, answer transfer and evaluator. Inputs and outputs stay outside the repository.
 * Usage: npx tsx scripts/legal-rules/backtest-dates.ts /private/cases.json /private/results.json
 */
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { assess, ENGINE_VERSION } from '../../packages/legal-rules/engine/evaluate'
import { factSetSchema, parseFacts, parsePack, releaseKey, type Pack } from '../../packages/legal-rules/src/contract'
import profile from '../../packages/legal-rules/forestry-profile.json'
import type { ReviewCase } from '../../src/pages/block-planning/plan'
import { changeReviewDate, covers } from '../../src/pages/block-planning/review/releaseHistory'

const reviewSchema = z.strictObject({
  selected: z.array(z.string().min(1)).min(1),
  date: z.iso.date(),
  sets: z.record(z.string(), factSetSchema),
})
const passSchema = z.strictObject({ block: reviewSchema, crossings: z.array(reviewSchema).optional() })
export const datedBacktestSchema = z.strictObject({
  format: z.literal('pgmaps-dated-backtest/v1'),
  cases: z
    .array(
      z.strictObject({
        caseNumber: z.number().int().positive(),
        dates: z
          .strictObject({ permit: z.iso.date().optional(), harvest: z.iso.date().optional() })
          .refine((dates) => !!dates.permit || !!dates.harvest, 'At least one recorded date is required'),
        passes: z.strictObject({ record: passSchema, reviewer: passSchema.optional() }),
      }),
    )
    .min(1),
})

type Finding = ReturnType<typeof assess>['releases'][number]['findings'][number]
const exceptionSummary = (finding: Finding | undefined) =>
  finding && 'exception' in finding && finding.exception
    ? { id: finding.exception.id, standing: finding.exception.standing }
    : null

/** No map reads and no new answers: assess only the facts retained in the supplied review. */
export function rerunDatedBacktest(raw: unknown, library: readonly Pack[]) {
  const input = datedBacktestSchema.parse(raw)
  if (new Set(input.cases.map((c) => c.caseNumber)).size !== input.cases.length)
    throw Error('Case numbers must be unique.')
  const byKey = new Map(library.map((p) => [releaseKey(p), p]))
  const readReview = (review: ReviewCase) => {
    const packs = review.selected.map((key) => {
      const pack = byKey.get(key)
      if (!pack) throw Error(`A review names an unavailable release: ${key}`)
      return pack
    })
    for (const [key, facts] of Object.entries(review.sets)) {
      const pack = byKey.get(key)
      if (!pack || `${facts.pack}@${facts.version}` !== key)
        throw Error(`A fact set has no matching stored release: ${key}`)
      parseFacts(facts, pack)
    }
    return assess(
      review.date,
      packs,
      review.selected.flatMap((key) => (review.sets[key] ? [review.sets[key]] : [])),
    )
  }
  const rows = input.cases.flatMap((c) =>
    Object.entries(c.dates).flatMap(([dateKind, date]) =>
      Object.entries(c.passes).flatMap(([pass, evidence]) => {
        if (!evidence) return []
        const cases = [
          { kind: 'block' as const, ordinal: 0, review: evidence.block, entries: profile.blockReleases },
          ...(evidence.crossings ?? []).map((review, i) => ({
            kind: 'crossing' as const,
            ordinal: i + 1,
            review,
            entries: profile.crossingReleases,
          })),
        ]
        return cases.map(({ kind, ordinal, review, entries }) => {
          const before = readReview(review)
          const moved = changeReviewDate(review, date!, entries, library)
          const after = readReview(moved)
          return {
            caseNumber: c.caseNumber,
            dateKind,
            date,
            baselineDate: review.date,
            pass,
            kind,
            ordinal,
            releases: after.releases.map(({ pack, findings, facts }) => {
              const previous = before.releases.find((p) => p.pack.id === pack.id)
              const earlier = new Map(previous?.findings.map((f) => [f.rule, f]) ?? [])
              const current = new Map(findings.map((f) => [f.rule, f]))
              const rules = new Set([...earlier.keys(), ...current.keys()])
              return {
                release: releaseKey(pack),
                baselineRelease: previous ? releaseKey(previous.pack) : null,
                covered: covers(pack, date!),
                window: pack.coverage,
                ruleCount: findings.length,
                answeredFacts: facts.facts.filter((f) => f.value !== null).length,
                findings: findings.map((f) => ({
                  rule: f.rule,
                  status: f.status,
                  ...('exception' in f && f.exception
                    ? { exception: { id: f.exception.id, standing: f.exception.standing } }
                    : {}),
                })),
                changes: [...rules].flatMap((rule) => {
                  const from = earlier.get(rule)?.status ?? 'absent_in_release'
                  const to = current.get(rule)?.status ?? 'absent_in_release'
                  return from === to ? [] : [{ rule, from, to }]
                }),
                exceptionChanges: [...rules].flatMap((rule) => {
                  const from = exceptionSummary(earlier.get(rule))
                  const to = exceptionSummary(current.get(rule))
                  return from?.id === to?.id && from?.standing === to?.standing ? [] : [{ rule, from, to }]
                }),
              }
            }),
          }
        })
      }),
    ),
  )
  return {
    format: 'pgmaps-dated-backtest-result/v1',
    engineVersion: ENGINE_VERSION,
    bindingDecision: false,
    notice:
      'A missing finding, changed question or uncovered date is not a cleared finding. No new evidence was inferred.',
    caseCount: input.cases.length,
    recordedDateCount: input.cases.reduce((n, c) => n + Object.keys(c.dates).length, 0),
    missingDates: input.cases.flatMap((c) =>
      (['permit', 'harvest'] as const)
        .filter((kind) => !c.dates[kind])
        .map((dateKind) => ({ caseNumber: c.caseNumber, dateKind })),
    ),
    rows,
  }
}

function main() {
  const [inputPath, outputPath] = process.argv.slice(2)
  if (!inputPath || !outputPath) throw Error('Provide an external case JSON and an external output JSON path.')
  const repository = realpathSync(fileURLToPath(new URL('../../', import.meta.url)))
  const inputFile = realpathSync(resolve(inputPath))
  const outputFile = existsSync(outputPath)
    ? realpathSync(resolve(outputPath))
    : resolve(realpathSync(dirname(resolve(outputPath))), basename(outputPath))
  for (const file of [inputFile, outputFile]) {
    const inside = relative(repository, file)
    if (!isAbsolute(inside) && inside !== '..' && !inside.startsWith('../'))
      throw Error('Keep back-test case inputs and results outside the repository.')
  }
  if (inputFile === outputFile) throw Error('The output must not overwrite the input cases.')
  const packs = new URL('../../packages/legal-rules/packs/', import.meta.url)
  const library = readdirSync(packs)
    .filter((n) => n.endsWith('.json'))
    .map((n) => parsePack(JSON.parse(readFileSync(new URL(n, packs), 'utf8'))))
  const result = rerunDatedBacktest(JSON.parse(readFileSync(inputFile, 'utf8')), library)
  writeFileSync(outputFile, JSON.stringify(result, null, 2) + '\n')
  console.log(
    `Reviewed ${result.caseCount} numbered cases on ${result.recordedDateCount} recorded dates; ${result.rows.length} block/crossing pass rows. No case identifiers or evidence printed.`,
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch {
    // Validation and filesystem errors may contain supplied identifiers, evidence or private paths.
    console.error(
      'Dated back-test failed. Check the external input, installed releases and output path. Private input details were not printed.',
    )
    process.exitCode = 1
  }
}
