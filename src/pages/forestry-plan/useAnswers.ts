import { useMemo } from 'react'
import { useLibrary } from '@/components/legal/CaseReview'
import { readTexts, useFspTexts } from '@/components/legal/useFspTexts'
import { defaults } from '@/lib/legal/library'
import { useMyDefaults } from '@/lib/forestry/myDefaults/web'
import { recordIdsOf } from '../block-planning/acquire/record'
import { shapeSignature } from '../block-planning/records'
import type { Plan } from '../block-planning/plan'
import { blockAnswers, withRulings, type Given } from './answers'
import { factsFor, type BlockFacts } from './auto/facts'
import { planGaps } from './auto/gaps'
import { netArea } from './auto/notes'
import { textIdFor } from './commitments'
import type { Ruling } from './rulings'
import { currentNotes, roadFor, selection, type Note } from './selection'

/** Every block's answers under one schedule, with the reviewer's own laid over them. */
export function useAnswers(
  plan: Plan,
  rows: Note[],
  facts: BlockFacts[],
  rulings: Ruling[],
  scheduleId: string,
): ReadonlyMap<string, Given[]> {
  const library = useLibrary(defaults)
  const { assume, fsp } = useMyDefaults()
  const planIds = useMemo(() => {
    const ids = new Set(plan.blocks.flatMap((b) => recordIdsOf(plan, b.id).fsp?.id ?? []))
    for (const { ground } of facts)
      for (const row of ground?.instruments ?? [])
        if (row.instrument === 'fsp-forest-development-unit')
          for (const f of row.features) ids.add(f.identifiers.find((i) => i.label === 'FSP')?.value ?? '')
    return [...new Set([...ids].map(textIdFor))]
  }, [plan, facts])
  const loaded = useFspTexts(planIds)
  return useMemo(() => {
    const texts = readTexts(loaded, planIds)
    const gap = planGaps(plan, scheduleId, assume.beside)
    return new Map(
      plan.blocks.map((block) => {
        const { pick, shape } = selection(plan, block.id, scheduleId)!
        const signature = shapeSignature(shape.geometry)
        const notes = currentNotes(rows, plan, pick)
        const road = roadFor(notes, pick)
        const answers = blockAnswers({
          plan,
          blockId: block.id,
          scheduleId,
          library,
          facts: factsFor(facts, block.id, signature),
          allFacts: facts,
          notes,
          gap,
          net: netArea(shape.geometry, road, assume.roadWidth),
          hasRoad: Boolean(road),
          hasWidth: Boolean(road?.width || assume.roadWidth),
          texts,
          assume,
          usualFsp: fsp,
        })
        return [block.id, withRulings(answers, rulings, block.id, signature)]
      }),
    )
  }, [plan, rows, facts, rulings, scheduleId, library, loaded, planIds, assume, fsp])
}
