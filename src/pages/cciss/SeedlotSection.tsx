import { useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { DataTable, type DataTableColumn } from '@/components/ui/table-frame'
import {
  CBST_SPECIES,
  cbstSpeciesFor,
  isCbstSpecies,
  minimumShare,
  rankSeedlots,
  unregisteredSources,
  type CbstSpecies,
  type SeedlotRow,
  type TransferRow,
} from '@/lib/forestry/seedTransfer/cbst'
import { CBST_SEEDLOT_DATE, CBST_TOOL_URL, type CbstSelection } from '@/lib/forestry/seedTransfer/source'
import { causeMessage } from '@/lib/state/results'
import { cbstSelectionAtom, cbstVariantAtom, noSelectionAtom, variantPoint } from './state/seedlots'

const percent = (share: number) => `${(share * 100).toFixed(2)}%`

const SOURCE_COLUMNS: DataTableColumn<TransferRow>[] = [
  { key: 'seed', label: 'Seed BEC', value: (row) => row.seed },
  { key: 'htp', label: 'Predicted height', unit: '% of local', value: (row) => +(row.htp * 100).toFixed(2) },
  {
    key: 'suit',
    label: 'Species at seed BEC',
    value: (row) => (row.suitableAtSeed ? 'Suitable' : 'Not suitable'),
  },
]

const SEEDLOT_COLUMNS: DataTableColumn<SeedlotRow>[] = [
  { key: 'seedlot', label: 'Seedlot', value: (row) => row.seedlot },
  { key: 'class', label: 'Class', value: (row) => row.geneticClass },
  { key: 'gw', label: 'GW', value: (row) => row.gw },
  { key: 'orchard', label: 'Orchard', value: (row) => row.orchard },
  { key: 'seed', label: 'Seed BEC', value: (row) => row.seed },
  { key: 'htp', label: 'Height', unit: '%', value: (row) => +(row.htp * 100).toFixed(2) },
]

function Results({ selection }: { selection: CbstSelection }) {
  const seedlots = rankSeedlots(selection.seedlots)
  const without = unregisteredSources(selection.seedlots)
  const site = selection.sites.join(' + ')
  return (
    <div className="mt-3 space-y-3">
      {selection.sources.length === 0 ? (
        <InlineAlert tone="warning">
          No seed BEC variant reaches {percent(minimumShare(selection.species))} of local height for {selection.species}{' '}
          at {site}: the tool lists nothing here.
        </InlineAlert>
      ) : (
        <DataTable
          label={`Acceptable seed sources, ${selection.species} at ${site}`}
          caption={`Seed BEC variants for ${selection.species} planted at ${site}`}
          rows={selection.sources}
          columns={SOURCE_COLUMNS}
          rowKey={(row) => row.seed}
          compact
          maxHeight="max-h-48"
          noun={['seed variant', 'seed variants']}
          csvFileName={`cbst-sources-${selection.species}-${site}`}
          word={false}
        />
      )}
      {seedlots.length > 0 && (
        <DataTable
          label={`Registered seedlots, ${selection.species} at ${site}`}
          caption="Registered seedlots: class A first, then GW"
          rows={seedlots}
          columns={SEEDLOT_COLUMNS}
          rowKey={(row) => `${row.seedlot}|${row.seed}`}
          compact
          maxHeight="max-h-64"
          noun={['seedlot', 'seedlots']}
          csvFileName={`cbst-seedlots-${selection.species}-${site}`}
          word={false}
        />
      )}
      {without.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Acceptable seed variants with no registered seedlot in the tool’s data: {without.join(', ')}.
        </p>
      )}
    </div>
  )
}

function SeedlotLookup({ point, ccissSpecies }: { point: [number, number]; ccissSpecies: string }) {
  const [chosen, setChosen] = useState<CbstSpecies | null>(null)
  const variantResult = useAtomValue(cbstVariantAtom(variantPoint(point)))
  const variant = AsyncResult.isSuccess(variantResult) ? variantResult.value : null
  const species = chosen ?? (variant ? cbstSpeciesFor(ccissSpecies, variant) : null) ?? 'PLI'
  const selectionResult = useAtomValue(variant ? cbstSelectionAtom({ species, sites: [variant] }) : noSelectionAtom)
  const variantText = AsyncResult.isSuccess(variantResult)
    ? (variantResult.value ?? 'None here')
    : AsyncResult.isFailure(variantResult)
      ? 'Unreadable'
      : 'Reading…'
  return (
    <>
      <StatGroup
        variant="tiles"
        size="sm"
        align="start"
        items={[
          {
            key: 'variant',
            label: 'BEC 10 variant (CBST map)',
            value: variantText,
            compact: true,
            tone: variant ? undefined : 'muted',
          },
          {
            key: 'minimum',
            label: `${species} minimum`,
            value: percent(minimumShare(species)),
            note: 'Predicted height of a seed source at this site, as a share of the best local source',
            compact: true,
          },
        ]}
      />
      <SelectField
        label="Species"
        fieldClassName="mt-2"
        value={species}
        onChange={(event) => {
          const next = event.target.value
          if (isCbstSpecies(next)) setChosen(next)
        }}
      >
        {CBST_SPECIES.map((entry) => (
          <option key={entry.code} value={entry.code}>
            {entry.code} · {entry.name}
          </option>
        ))}
      </SelectField>
      {AsyncResult.isFailure(variantResult) && (
        <InlineAlert tone="error">{causeMessage(variantResult.cause)}</InlineAlert>
      )}
      {AsyncResult.isSuccess(variantResult) && variantResult.value === null && (
        <InlineAlert className="mt-2">
          The CBST map has no BEC variant at this point (water, or outside BC).
        </InlineAlert>
      )}
      {variant &&
        (AsyncResult.isSuccess(selectionResult) ? (
          <Results selection={selectionResult.value} />
        ) : AsyncResult.isFailure(selectionResult) ? (
          <InlineAlert tone="error" className="mt-2">
            {causeMessage(selectionResult.cause)}
          </InlineAlert>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">Reading the CBST tables for {variant}…</p>
        ))}
    </>
  )
}

/**
 * Candidate seedlots for the inspected point under the Chief Forester's climate-based seed transfer
 * standard, read from the CBST Seedlot Selection Tool's published data. Reads nothing until asked.
 */
export function SeedlotSection({ point, ccissSpecies }: { point: [number, number]; ccissSpecies: string }) {
  const [on, setOn] = useState(false)
  return (
    <SidebarSection title="Candidate seedlots (CBST)">
      <p className="text-xs text-muted-foreground">
        Seed sources and registered seedlots that the{' '}
        <a href={CBST_TOOL_URL} target="_blank" rel="noreferrer" className="underline">
          CBST Seedlot Selection Tool
        </a>{' '}
        lists for the BEC variant at this point (BEC 10, April 2022 areas of use; seedlot data of {CBST_SEEDLOT_DATE}).
        A lookup of the provincial tables for planning, not a seed use decision: confirm in SPAR.
      </p>
      {on ? (
        <div className="mt-2">
          <SeedlotLookup point={point} ccissSpecies={ccissSpecies} />
        </div>
      ) : (
        <Button size="sm" variant="outline" className="mt-2" onClick={() => setOn(true)}>
          Find seedlots for this point
        </Button>
      )}
    </SidebarSection>
  )
}
