import { useEffect, useMemo, useState } from 'react'
import { Download, Scale } from 'lucide-react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { NullableNumberField, SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { formatArea, formatMeasure, formatPercent } from '@/lib/format'
import type { CitySheet } from '@/lib/pgCity'
import { citySheet } from '@/lib/pgCitySheet'
import type { Catalogue } from '@/maps/bcassessment/bylaws/municipal/model'
import { panelToggle } from '../panels'
import type { Study } from '../types'
import type { LimitRow, Outcome, ZoningResult } from './check'
import { builtZone, zonePortions } from './measure'

type Rules = typeof import('./check')
interface Loaded {
  rules: Rules
  catalogue: Catalogue
  /** Null when the City sheet did not load. A zone can still be chosen by hand. */
  sheet: CitySheet | null
}

const outcomes: Record<Outcome, { label: string; tone: BadgeTone }> = {
  outside: { label: 'Over', tone: 'danger' },
  check: { label: 'Read the clause', tone: 'warning' },
  missing: { label: 'Not measured', tone: 'neutral' },
  within: { label: 'Within', tone: 'success' },
}

async function load(): Promise<Loaded> {
  const rules = await import('./check')
  const [catalogue, sheet] = await Promise.all([rules.loadCatalogue(), citySheet().catch(() => null)])
  return { rules, catalogue, sheet }
}

function Limits({ rows }: { rows: LimitRow[] }) {
  return (
    <ul className="divide-y rounded-md border bg-background">
      {rows.map(({ id, label, detail, outcome, clause, href }) => (
        <li key={id} className="space-y-0.5 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <strong className="font-medium">{label}</strong>
            <Badge tone={outcomes[outcome].tone}>{outcomes[outcome].label}</Badge>
          </div>
          <p className="text-muted-foreground">{detail}</p>
          <ExternalLink href={href}>{clause}</ExternalLink>
        </li>
      ))}
    </ul>
  )
}

function Results({ result, code, baseline }: { result: ZoningResult; code: string; baseline: boolean }) {
  const [failed, setFailed] = useState(false)
  const { limits, use, over, others, unknownHeights, buildings, numbers } = result
  function save(file: () => string, name: string) {
    try {
      downloadText(file(), name, 'application/json')
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return (
    <>
      <p>
        {baseline ? 'Existing' : 'Proposed'} · {buildings.length} {buildings.length === 1 ? 'building' : 'buildings'} on{' '}
        {formatArea(result.areaM2)}
        {numbers.coverage !== undefined && ` · ${formatPercent(numbers.coverage / 100)} covered`}
        {numbers.far !== undefined && ` · floor area ratio ${numbers.far}`}
      </p>
      {!buildings.length && <InlineAlert>Draw a building in Site plan to compare it with these limits.</InlineAlert>}
      {limits.length ? (
        <Limits rows={limits} />
      ) : (
        <InlineAlert>
          {code} sets no height, coverage or density limit that applies to these choices. Choose a main use if the zone
          has a column for each housing type.
        </InlineAlert>
      )}
      {over.length > 0 && (
        <p>
          Taller than the limit:{' '}
          {over
            .slice(0, 3)
            .map(({ name, heightM }) => `${name} (${formatMeasure(heightM!, 'm', { maximumFractionDigits: 1 })})`)
            .join(', ')}
          {over.length > 3 && ` and ${over.length - 3} more`}.
        </p>
      )}
      {unknownHeights > 0 && (
        <InlineAlert tone="warning">
          {unknownHeights} {unknownHeights === 1 ? 'building has' : 'buildings have'} no height, so the tallest is not
          known.
        </InlineAlert>
      )}
      {use && use.status !== 'missing' && (
        <p>
          <strong className="font-medium">Use.</strong> {use.detail}
        </p>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <TextButton onClick={() => save(() => result.file(), 'urban-zoning-findings.json')}>
          <Download className="size-3.5" aria-hidden /> Findings report
        </TextButton>
        <ExternalLink href="/dev/contract-review">Open a report</ExternalLink>
        <ExternalLink href="/bc-assessment">Check a real parcel</ExternalLink>
      </div>
      {failed && <InlineAlert tone="error">Could not save the findings.</InlineAlert>}
      <p className="text-muted-foreground">
        The report also lists {others} other provisions to check, such as yards, parking and permits.
      </p>
    </>
  )
}

export function useZoning({ study, active, baseline }: { study: Study; active: boolean; baseline: boolean }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<Loaded | 'failed'>()
  const [chosen, setChosen] = useState<string | null>(null)
  const [use, setUse] = useState('')
  const [units, setUnits] = useState<number | null>(null)
  const show = active && open

  useEffect(() => {
    if (!show || data) return
    let current = true
    load().then(
      (value) => {
        if (current) setData(value)
      },
      () => {
        if (current) setData('failed')
      },
    )
    return () => {
      current = false
    }
  }, [show, data])

  const ready = data && data !== 'failed' ? data : null
  const portions = useMemo(() => (show && ready?.sheet ? zonePortions(ready.sheet, study) : []), [show, ready, study])
  const buildings = baseline ? study.baseline : study.proposed
  const built = useMemo(() => builtZone(portions, buildings), [portions, buildings])
  const code = chosen ?? built
  const portion = portions.find((item) => item.code === code) ?? null
  const result = useMemo(() => {
    if (!show || !ready || !code) return null
    const { rules, catalogue } = ready
    return rules.checkZoning({ catalogue, study, baseline, code, portion, zones: portions.length, use, units })
  }, [show, ready, study, baseline, code, portion, portions.length, use, units])
  const uses = useMemo(
    () => (ready && code ? ready.rules.usesFor(ready.catalogue, [code], 'principalUse') : []),
    [ready, code],
  )

  function content() {
    if (data === 'failed')
      return (
        <InlineAlert tone="warning">
          The zoning rules could not be loaded or verified.{' '}
          <TextButton onClick={() => setData(undefined)}>Retry</TextButton>
        </InlineAlert>
      )
    if (!ready) return <InlineAlert loading>Loading zoning rules…</InlineAlert>
    return (
      <>
        {!portions.length && (
          <InlineAlert>
            {ready.sheet
              ? 'No zone is mapped here. The City sheet covers 8 km around downtown.'
              : 'The City’s zoning map could not be loaded.'}{' '}
            Choose a zone to test the buildings against it.
          </InlineAlert>
        )}
        <SelectField label="Zone" value={code ?? ''} onChange={(event) => setChosen(event.target.value)}>
          {!code && <option value="">Choose a zone</option>}
          {portions.length > 0 && (
            <optgroup label="Mapped in the study area">
              {portions.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.code} · {formatPercent(item.areaM2 / study.areaM2)} of the area
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Test another zone">
            {Object.keys(ready.catalogue.zones)
              .filter((key) => !portions.some((item) => item.code === key))
              .map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
          </optgroup>
        </SelectField>
        {code && (
          <div className="grid grid-cols-2 gap-2">
            <SelectField label="Main use" value={use} onChange={(event) => setUse(event.target.value)}>
              <option value="">Not chosen</option>
              {uses.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
            <NullableNumberField
              label="Homes"
              value={units}
              min={0}
              step={1}
              placeholder="Not set"
              updateOn="commit"
              clampOn="commit"
              onValueChange={(value) => setUnits(value === null ? null : Math.round(value))}
            />
          </div>
        )}
        {result && code && (
          <>
            {!portion && portions.length > 0 && (
              <InlineAlert tone="warning">The City maps another zone here. {code} is a what-if.</InlineAlert>
            )}
            <Results result={result} code={code} baseline={baseline} />
          </>
        )}
        <p className="text-muted-foreground">
          Zoning Bylaw 7850 as published {ready.rules.snapshot}. The study area stands in for the lot, streets included:
          draw it round one property before relying on coverage or density. This is not an approval. Confirm with the
          City of Prince George.
        </p>
      </>
    )
  }

  const count = result?.limits.filter(({ outcome }) => outcome === 'outside').length
  return active ? (
    <CollapsibleSection
      icon={Scale}
      label="Zoning check"
      open={open}
      onOpenChange={setOpen}
      toggleProps={{ ...panelToggle('zoning'), 'aria-label': 'Zoning check' }}
      summary={count ? `${count} over` : (code ?? 'Height, coverage and density')}
      summaryWhenCollapsedOnly
      contentClassName="space-y-3 px-3 pb-3 text-xs leading-5"
    >
      {open && content()}
    </CollapsibleSection>
  ) : null
}
