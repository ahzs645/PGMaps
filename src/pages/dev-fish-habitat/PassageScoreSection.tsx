import { useState } from 'react'
import { NullableNumberField, SelectField } from '@/components/ui/form-field'
import { KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import {
  scorePassage,
  suggestCrossingFix,
  type CrossingType,
  type MissingRule,
  type PassageMeasurements,
} from '@/lib/watershed/pscisScore'

const EMPTY: PassageMeasurements & { fillDepthM: number | null } = {
  crossingType: 'CBS',
  diameterM: null,
  lengthM: null,
  embedded: null,
  embedmentDepthM: null,
  outletDropM: null,
  slopePercent: null,
  channelWidthM: null,
  fillDepthM: null,
}

const LABELS = {
  streamWidthRatio: 'Stream width ratio',
  length: 'Length',
  embedment: 'Embedment',
  outletDrop: 'Outlet drop',
  slope: 'Slope',
} as const

const RESULT_TONE = {
  Passable: 'text-success',
  Potential: 'text-warning',
  Barrier: 'text-danger',
  Unknown: '',
} as const

/**
 * The province's Phase 1 fish passage score for one structure, from a crew's measurements or a
 * planned culvert's (`pscisScore.ts`, after fpr). A screen of the structure, never a fish status.
 */
export function PassageScoreSection({ channelWidthM }: { channelWidthM?: number | null }) {
  const [m, setM] = useState(EMPTY)
  const [rule, setRule] = useState<MissingRule>('province')
  const set = (patch: Partial<typeof m>) => setM((prev) => ({ ...prev, ...patch }))
  const score = scorePassage(m, rule)
  const fix = suggestCrossingFix(score.result, m.channelWidthM, m.fillDepthM)
  const num = (label: string, key: keyof typeof m, suffix: string, step = 0.1) => (
    <NullableNumberField
      label={label}
      value={m[key] as number | null}
      onValueChange={(value) => set({ [key]: value })}
      min={0}
      step={step}
      suffix={suffix}
    />
  )
  return (
    <SidebarSection title="Fish passage score" data-testid="passage-score">
      <p className="text-xs text-muted-foreground">
        The province's Phase 1 score of a closed-bottom structure (PSCIS): enter a crew's measurements, or a planned
        culvert's, to see how the protocol reads it.
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <SelectField
          label="Structure"
          value={m.crossingType}
          onChange={(e) => set({ crossingType: e.target.value as CrossingType })}
        >
          <option value="CBS">Closed bottom (culvert)</option>
          <option value="OBS">Open bottom</option>
          <option value="OTHER">Other</option>
        </SelectField>
        <SelectField
          label="Embedded"
          value={m.embedded === null ? '' : m.embedded ? 'yes' : 'no'}
          onChange={(e) => set({ embedded: e.target.value === '' ? null : e.target.value === 'yes' })}
        >
          <option value="">Not recorded</option>
          <option value="yes">Yes, continuous</option>
          <option value="no">No</option>
        </SelectField>
        {num('Diameter or span', 'diameterM', 'm')}
        {num('Length', 'lengthM', 'm', 0.5)}
        {num('Embedment depth', 'embedmentDepthM', 'm', 0.05)}
        {num('Outlet drop', 'outletDropM', 'm', 0.05)}
        {num('Culvert slope', 'slopePercent', '%')}
        {num('Channel width downstream', 'channelWidthM', 'm')}
        {num('Fill depth', 'fillDepthM', 'm', 0.5)}
        <SelectField label="Missing measurements" value={rule} onChange={(e) => setRule(e.target.value as MissingRule)}>
          <option value="province">Moderate (published PSCIS)</option>
          <option value="fpr">Low (fpr)</option>
        </SelectField>
      </div>
      {channelWidthM != null && m.channelWidthM === null && (
        <button
          type="button"
          className="mt-1 text-2xs text-primary underline"
          onClick={() => set({ channelWidthM: Math.round(channelWidthM * 100) / 100 })}
        >
          Use bcfishpass's modelled width at the point ({channelWidthM} m)
        </button>
      )}
      <KeyValueRows
        variant="grid"
        className="mt-3 gap-y-1 text-xs tabular-nums"
        rows={[
          ...Object.entries(LABELS).map(([key, label]) => ({
            key,
            label,
            value: `${score.scores[key as keyof typeof LABELS]}${score.missing.includes(key as keyof typeof LABELS) ? ' (missing)' : ''}`,
          })),
          {
            key: 'final',
            label: 'Final score',
            value: (
              <span data-testid="passage-final">
                {score.final} ·{' '}
                <span className={RESULT_TONE[score.result]} data-testid="passage-result">
                  {score.result}
                </span>
              </span>
            ),
          },
          ...(fix.fix ? [{ key: 'fix', label: "fpr's first suggestion", value: `${fix.fix}, ${fix.spanM} m` }] : []),
        ]}
      />
      <p className="mt-2 text-2xs text-muted-foreground">
        Under 15 passable, 15 to 19 a potential barrier, over 19 a barrier (MoE 2011). Tested against all 1,086
        published PSCIS scores in New Graph's Fraser 2025 report: the moderate rule for a missing measurement reproduces
        every one; fpr's low rule 916. The suggestion is fpr's planning rule, not a design.
      </p>
    </SidebarSection>
  )
}
