import { useAtomValue } from '@effect/atom-react'
import * as Cause from 'effect/Cause'
import { AsyncResult } from 'effect/reactivity'
import { Button } from '@/components/ui/button'
import { CalculationTable } from '@/components/ui/calculation-results'
import { InlineAlert } from '@/components/ui/map-panels'
import { useOwnedRun } from '@/lib/state/web/hooks'
import type { HarvestRestrictionRead } from '@/lib/forestry/harvestRestrictions/read'
import { HARVEST_RESTRICTION_SOURCES } from '@/lib/forestry/harvestRestrictions/sources'
import type { Block, Plan } from '../plan'
import { groundFootprint } from '../ground/record'
import {
  harvestRestrictionsReadAtom,
  HarvestRestrictionsFailure,
  keptHarvestRestrictionsAtom,
  type KeptHarvestRestrictions,
} from '../state/harvestRestrictions'

/** The kept read when it describes the block's footprint under the schedule as it stands now. */
export function currentHarvestRestrictions(
  plan: Plan,
  block: Block,
  schedule: string,
  kept: KeptHarvestRestrictions | null,
): HarvestRestrictionRead | null {
  if (!kept || kept.block !== block.id || kept.schedule !== schedule) return null
  return kept.footprint === groundFootprint(plan, block, schedule).signature ? kept.read : null
}

const hectares = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const ha = (v: number) => (v > 0 && v < 0.005 ? '<0.01' : hectares.format(v))
const share = (v: number, of: number) => (of > 0 ? `${((v / of) * 100).toFixed(1)}%` : '—')
const describe = (alias: string) => HARVEST_RESTRICTION_SOURCES.find((s) => s.alias === alias)?.description ?? alias

/**
 * Review → *Harvest restrictions*: the province's Generalized Forest Harvesting Restrictions method
 * (bcgov/harvest-restrictions) run on the block's footprint from DataBC's live layers, on the
 * reviewer's click and for the session only. Each hectare is counted once, in the class of the
 * highest-ranked designation over it; every designation over it is kept in the overlaps. A strategic
 * screen, never a legal determination: it answers no review question.
 */
export function HarvestRestrictions({ plan, block, schedule }: { plan: Plan; block: Block; schedule: string }) {
  const kept = useAtomValue(keptHarvestRestrictionsAtom)
  const read = currentHarvestRestrictions(plan, block, schedule, kept)
  const stale = !!kept && kept.block === block.id && kept.schedule === schedule && !read
  const [run, startRead] = useOwnedRun(harvestRestrictionsReadAtom)
  const reading = AsyncResult.isWaiting(run)
  const failed = AsyncResult.isFailure(run) && !reading ? failureText(run.cause) : null
  const summary = read?.summary
  const notRead = read?.sources.filter((s) => s.status === 'failed' || s.status === 'truncated') ?? []
  const files = read?.sources.filter((s) => s.status === 'not-read') ?? []

  return (
    <div className="space-y-2 text-xs" data-testid="block-planning-harvest-restrictions">
      <p className="text-2xs text-muted-foreground">
        The land designations that limit harvesting on the block, read live from DataBC and ranked and classed as in the
        province&apos;s Generalized Forest Harvesting Restrictions (48 designation types in six classes, Protected to No
        Special Restriction). Each hectare counts once, in the class of the highest-ranked designation over it; the
        overlaps list every designation over the same ground. A strategic screen, not a legal determination: the
        designation&apos;s own order says what it allows. Read for this session only.
      </p>
      <Button size="sm" variant="outline" onClick={() => startRead({ plan, block, schedule })} disabled={reading}>
        {reading ? 'Reading 41 DataBC layers…' : read ? 'Read again' : 'Read the harvest restrictions'}
      </Button>
      {stale && (
        <InlineAlert tone="info">The block&apos;s shape changed since the last read. Read it again.</InlineAlert>
      )}
      {failed !== null && <InlineAlert tone="error">{failed}</InlineAlert>}
      {read && summary && (
        <div className="space-y-2">
          {notRead.map((s) => (
            <InlineAlert key={s.alias} tone="warning">
              Not read: {describe(s.alias)}.{' '}
              {s.status === 'failed' ? s.message : 'DataBC holds more records here than the read keeps.'} The classes
              below leave it out.
            </InlineAlert>
          ))}
          <CalculationTable
            caption={`Each hectare once, by its highest-ranked designation · read ${read.readOn} · ${ha(summary.footprintHa)} ha footprint`}
            rows={summary.byClass}
            rowKey={(r) => String(r.classRank)}
            columns={[
              { label: 'Class', render: (r) => `${r.classRank} ${r.className}` },
              { label: 'ha', render: (r) => ha(r.ha) },
              { label: 'Share', render: (r) => share(r.ha, summary.footprintHa) },
            ]}
          />
          {summary.byType.length > 0 && (
            <CalculationTable
              caption="By the designation type that decides the class"
              rows={summary.byType}
              rowKey={(r) => String(r.rank)}
              columns={[
                { label: 'Designation type', render: (r) => `${r.rank}. ${r.description}` },
                { label: 'Class', render: (r) => String(r.classRank) },
                { label: 'ha', render: (r) => ha(r.ha) },
              ]}
            />
          )}
          {summary.overlaps.length > 0 && (
            <CalculationTable
              caption="Overlaps: ground under two or more designations, all kept"
              rows={summary.overlaps}
              rowKey={(r) => r.types.map((t) => t.rank).join(',')}
              columns={[
                { label: 'Designations, highest first', render: (r) => r.types.map((t) => t.description).join(' + ') },
                { label: 'ha', render: (r) => ha(r.ha) },
              ]}
            />
          )}
          {summary.designations.length > 0 && (
            <CalculationTable
              caption="Each designation on the block: all its ground, and the part where it ranks highest"
              rows={summary.designations}
              rowKey={(r) => `${r.ref.rank}|${r.ref.primaryKey}|${r.ref.name}`}
              columns={[
                { label: 'Designation', render: (r) => `${r.ref.description}${r.ref.name ? ` · ${r.ref.name}` : ''}` },
                { label: 'ha', render: (r) => ha(r.grossHa) },
                { label: 'Decides ha', render: (r) => ha(r.decidesHa) },
              ]}
            />
          )}
          <p className="text-2xs text-muted-foreground" data-testid="harvest-restrictions-not-read">
            Not read: {files.filter((s) => s.alias !== 'no_special_restriction').length} designation types the province
            keeps in files rather than on DataBC (
            {files
              .filter((s) => s.alias !== 'no_special_restriction')
              .map((s) => describe(s.alias))
              .join(', ')}
            ). Ground under none of the designations read is class 6; the block stands in for the province&apos;s land
            base. Forest recreation sites are asked in DataBC&apos;s current spelling as well as the source&apos;s.
          </p>
        </div>
      )}
    </div>
  )
}

const failureText = (cause: Cause.Cause<HarvestRestrictionsFailure>): string => {
  const error = Cause.squash(cause)
  return error instanceof HarvestRestrictionsFailure || error instanceof Error ? error.message : 'The read failed.'
}
