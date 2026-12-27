import { lazy, Suspense, useMemo } from 'react'
import { sweepProfile } from './sections'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { CheckboxField, NullableNumberField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { ReadoutGrid } from '@/components/ui/readout-grid'
import { number } from '../InventoryDetail'
import type { TreeReview } from '../types'
import { changes, priorities, stemCounts, type StemAssessment } from './assessment'
import type { StemScans } from './useStemScans'

const SectionChart = lazy(async () => ({ default: (await import('../property/Charts')).SectionChart }))

export interface StemItem {
  id: string
  label: string
  stem: StemAssessment
  review: TreeReview
}
const signs = [
  ['recentLean', 'Recent change in lean'],
  ['rootMovement', 'Root or soil movement'],
  ['damage', 'Visible stem damage'],
  ['target', 'Exposed person or asset'],
] as const
const rank = Object.keys(priorities)
export const byPriority = (a: StemItem, b: StemItem) =>
  rank.indexOf(a.stem.priority) - rank.indexOf(b.stem.priority) ||
  (b.stem.alternativeHD ?? b.stem.globalHD ?? 0) - (a.stem.alternativeHD ?? a.stem.globalHD ?? 0) ||
  a.id.localeCompare(b.id)
export const needsVisit = ({ stem: s }: StemItem) => s.priority !== 'clear' && s.priority !== 'unknown'
export const changed = ({ stem: s }: Pick<StemItem, 'stem'>) => s.change === 'added' || s.change === 'removed'
export const signed = (n: number | null) => (n === null ? 'Unavailable' : (n >= 0.05 ? '+' : '') + number(n))
const unit = (n: number | null, units: string, digits = 1) =>
  n === null ? 'Unavailable' : number(n, digits) + ' ' + units

function Details({ stem: s }: Pick<StemItem, 'stem'>) {
  const fit = s.fit
  const offsets = fit && s.sweep !== null ? sweepProfile(fit.sections.filter((p) => p.z !== 1.3)) : []
  const breast = fit?.sections.find((p) => p.z === 1.3)
  return (
    <>
      <KeyValueRows
        variant="divided"
        rows={[
          { label: 'Jucker DBH', value: unit(s.global, 'cm') },
          { label: 'Alternative DBH', value: unit(s.alternative, 'cm') },
          { label: 'Difference', value: s.delta === null ? 'Unavailable' : signed(s.delta) + ' cm' },
          { label: 'Source', value: s.source },
          { label: 'H/D at 100', value: changes[s.change] },
          {
            label: 'Jucker → alternative',
            value:
              (s.globalHD === null ? '—' : number(s.globalHD, 2)) +
              ' → ' +
              (s.alternativeHD === null ? '—' : number(s.alternativeHD, 2)),
          },
          { label: 'Lower lean', value: unit(s.lean, '°', 2) },
          { label: 'Maximum sweep', value: unit(s.sweep, 'cm', 2) },
          { label: 'Midpoint curvature', value: unit(s.curvature, '1/m', 4) },
        ]}
      />
      <div className="space-y-1 text-xs">
        <p className="font-medium">{priorities[s.priority]}</p>
        <p className="text-muted-foreground">{s.reason}</p>
      </div>
      {fit && (
        <div className="space-y-1 text-xs">
          <p>
            {fit.membership} · {fit.nearBreast} returns at 1.15–1.45 m
          </p>
          <p>
            {fit.dbhReason}. {fit.axisReason !== fit.dbhReason && fit.axisReason + '.'}
          </p>
        </div>
      )}
      {offsets.length > 0 && (
        <Suspense fallback={null}>
          <SectionChart
            xTitle="Height above base (m)"
            yTitle="Offset from chord (cm)"
            points={Array.from({ length: 11 }, (_, i) => {
              const z = 1 + i / 2
              return offsets.find((p) => p[0] === z) ?? ([z, null] as const)
            })}
          />
        </Suspense>
      )}
      <CollapsibleSection label="Diameter and section evidence" contentClassName="space-y-2 px-2 pb-2 text-xs">
        <KeyValueRows
          rows={[
            { label: 'BC height and crown', value: unit(s.bc, 'cm') },
            { label: 'BC height only', value: unit(s.heightOnly, 'cm') },
            { label: 'BC reviewed species', value: unit(s.reviewedSpecies, 'cm') },
            { label: 'Fitted DBH', value: unit(s.direct, 'cm', 2) },
            { label: '1.3 m inliers', value: breast ? String(breast.inliers) : '—' },
            { label: 'Angular sectors', value: breast ? breast.sectors + '/16' : '—' },
            { label: 'Enclosing arc', value: breast ? unit(breast.spanDeg, '°') : '—' },
            { label: 'Median residual', value: breast ? unit(breast.residualMm, 'mm', 2) : '—' },
            {
              label: 'Stable half-metre levels',
              value: fit ? fit.sections.filter((p) => p.z !== 1.3).length + '/11' : '—',
            },
            { label: 'Bearing from grid north', value: unit(s.bearing, '°') },
          ]}
        />
        <p>
          Lean uses a 1–6 m chord. Sweep measures the greatest horizontal offset from it. Curvature uses a quadratic at
          3.5 m. Direction is withheld below 5 cm of displacement.
        </p>
      </CollapsibleSection>
    </>
  )
}

export function StemPanel({
  items,
  selected,
  pick,
  review,
  scans,
  property = false,
  factor = 1,
  zoom,
}: {
  items: StemItem[]
  selected: string
  pick: (id: string) => void
  review: (p: Partial<TreeReview>) => void
  scans: StemScans
  property?: boolean
  factor?: number
  zoom?: () => void
}) {
  const active = items.find((t) => t.id === selected)
  const counts = useMemo(() => stemCounts(items.map((t) => t.stem)), [items])
  const next = (test: (t: StemItem) => boolean) => {
    const q = items.filter(test).sort(byPriority)
    if (q.length) pick(q[(q.findIndex((t) => t.id === selected) + 1) % q.length].id)
  }
  return (
    <div className="space-y-3 text-xs" aria-label="Stem comparison">
      <p>
        {property
          ? 'Property stock uses the BC crown model.'
          : 'The saved model is Jucker' + (factor === 1 ? '' : ' × ' + number(factor, 2)) + '.'}{' '}
        Change is the alternative DBH minus Jucker on the same crown. The alternative starts with the BC crown model and
        uses {property ? '' : 'reviewed species, '}a supported stem fit or an entered DBH when available.
      </p>
      <ReadoutGrid
        minColumnWidth="7rem"
        items={[
          { label: 'Paired crowns', value: counts.paired + ' / ' + items.length },
          { label: 'Median change', value: counts.median === null ? '—' : signed(counts.median) + ' cm' },
          { label: 'H/D ≥100 on pairs', value: counts.before + ' → ' + counts.after },
          { label: 'Changed trigger', value: counts.changed },
        ]}
      />
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant="outline" disabled={!counts.changed} onClick={() => next(changed)}>
          Next change
        </Button>
        <Button size="sm" variant="outline" disabled={!counts.inspect} onClick={() => next(needsVisit)}>
          Review queue ({counts.inspect})
        </Button>
      </div>
      <p className="text-muted-foreground">
        <strong>Tree failure review</strong> · {counts.inspect - counts.verify} inspection prompts and {counts.verify}{' '}
        diameter checks. H/D is height divided by diameter in the same units. No safety rating or failure probability.
      </p>
      {scans.busy ? (
        <InlineAlert tone="info" loading>
          Checking stem sections…{' '}
          <Button size="sm" variant="outline" onClick={scans.cancel}>
            Cancel
          </Button>
        </InlineAlert>
      ) : (
        scans.check &&
        !scans.checked && (
          <Button size="sm" variant="outline" onClick={scans.check}>
            Check original returns
          </Button>
        )
      )}
      {scans.error && <InlineAlert tone="error">{scans.error}</InlineAlert>}
      {(scans.checked || scans.imported > 0) && (
        <p role="status">
          {items.filter((t) => t.stem.fit).length} checked in this view · {counts.direct} fitted DBH · {counts.axes}{' '}
          lower {counts.axes === 1 ? 'axis' : 'axes'}
        </p>
      )}
      {!scans.checked && !scans.imported && (
        <p className="text-muted-foreground">
          {property
            ? 'Surface grids contain no stem sections. Match an isolated scan below.'
            : 'Check all cores once to see return counts. Grey means unavailable.'}
        </p>
      )}
      {active ? (
        <div className="space-y-2 border-t pt-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <strong>{active.label}</strong>
            {zoom && (
              <Button size="sm" variant="outline" onClick={zoom}>
                Zoom to tree
              </Button>
            )}
          </div>
          <Details stem={active.stem} />
          <CollapsibleSection label="Field observations" contentClassName="space-y-2 px-2 pb-2">
            <p>
              Record observed signs only. Unchecked conditions are unknown.{' '}
              {property
                ? 'These entries last until the next run and do not change property stock.'
                : 'Reviews save in this browser. Entered DBH also overrides the inventory estimate. Imported fits only affect this comparison.'}
            </p>
            <NullableNumberField
              label="Entered DBH"
              unit="cm"
              min={0.1}
              max={500}
              step={0.1}
              clampOn="never"
              value={active.review.dbh_cm}
              onValueChange={(v) => {
                if (v === null || (v > 0 && v <= 500)) review({ dbh_cm: v })
              }}
            />
            {signs.map(([key, label]) => (
              <CheckboxField
                key={key}
                label={label}
                checked={!!active.review[key]}
                onCheckedChange={(v) => review({ [key]: v })}
              />
            ))}
          </CollapsibleSection>
          <CollapsibleSection label="Match a dense scan" contentClassName="space-y-2 px-2 pb-2">
            <p>
              Attach one isolated stem to <strong>{active.label}</strong>. Check that this is the same tree and survey.
              Use metres east and north with Z measured from the stem base.
            </p>
            <p>
              LAS, LAZ or CSV with <code>x_m,y_m,height_m</code>.{' '}
              {property
                ? 'Match one crown at a time.'
                : 'For multiple trees prefix the CSV header with id, and supply full run-scoped IDs.'}{' '}
              Files stay local. Fits last for this session and are included in tree results.
            </p>
            <FileButton
              label="Match normalized stem scan"
              accept=".las,.laz,.csv"
              disabled={scans.busy}
              onFiles={([file]) => scans.load(file, active.id)}
            >
              Match scan to {active.label}
            </FileButton>
          </CollapsibleSection>
        </div>
      ) : (
        <p>Pick a crown on the map to inspect its evidence.</p>
      )}
      {scans.imported > 0 && (
        <Button size="sm" variant="outline" disabled={scans.busy} onClick={scans.clearImported}>
          Clear matched scans ({scans.imported})
        </Button>
      )}
      <CollapsibleSection label="How the checks work" contentClassName="space-y-2 px-2 pb-2 text-xs">
        <p>
          Alternative minus Jucker. The alternative uses an entered diameter first, then a stable scan, a supported
          reviewed species, or the BC crown equation. Height alone is a sensitivity check. Clipped or unresolved crowns
          and unsupported ranges leave gaps.
        </p>
        <p>
          H/D is height divided by diameter in the same units. Inspect recent changes, root movement or damage first,
          especially near a target. Lower lean over 10° or H/D ≥100 prompts a check. Verify model disagreements in the
          field.
        </p>
        <p>
          Model agreement does not validate a tree. Arrange an arborist assessment for hazards, targets, loading, root
          condition and decay. A longstanding lean may be adaptive.
        </p>
      </CollapsibleSection>
    </div>
  )
}
