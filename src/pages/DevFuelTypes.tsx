import { useCallback, useMemo, useState } from 'react'
import { PlanBlockOffer, type PlanBlock } from '@/components/forestry/PlanBlockOffer'
import { readFuelTypingVri } from '@/lib/forestry/fuelTyping/vri'
import type { RawFeature } from '@/lib/forestry/wfsReads'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { StepToolGate } from '@/components/interfaces/StepToolGate'
import { StepWorkspace, useStepWorkspace } from '@/components/interfaces/StepWorkspace'
import type { Opened } from '@/components/interfaces/stepTool'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { FormField, NumberField, StyledSelect } from '@/components/ui/form-field'
import { InlineAlert, LegendItem, SidebarSection } from '@/components/ui/map-panels'
import { TilePane } from '@/components/ui/tiled-workspace'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { featureCenter, featuresBounds } from '@/lib/featureBounds'
import { formatNumber } from '@/lib/format'
import { fbpFuelType, FUEL_TYPE_ERROR_COLOR } from '@/lib/forestry/fuelTyping/fbpFuelTypes'
import type { FuelTypingOptions, Season } from '@/lib/forestry/fuelTyping/fuelType'
import {
  boundsPolygon,
  fuelTypeText,
  summarizeFuelTypes,
  typeStands,
  type TypedStand,
} from '@/lib/forestry/fuelTyping/summary'
import { FUEL_TOOL, type FuelCommand } from './dev-fuel-types/interface/tool'
import { FUEL_TYPE_MIN_ZOOM, FuelTypeMap, type FuelTypeRead } from './dev-fuel-types/FuelTypeMap'

const INVENTORY_URL = 'https://catalogue.data.gov.bc.ca/dataset/vri-2025-forest-vegetation-composite-rank-1-layer-r1-'
const SEASONS = [
  { value: 'growing', label: 'Growing: leaves out, green grass (M-2, D-2, O-1b)' },
  { value: 'dormant', label: 'Dormant: leafless, cured grass (M-1, D-1, O-1a)' },
]
const ha = (v: number) => formatNumber(v, { maximumFractionDigits: v < 10 ? 1 : 0 })

const STAND_COLUMNS = [
  textColumn<TypedStand>('id', 'VRI feature', (s) => s.featureId, { width: 120 }),
  textColumn<TypedStand>('fuelType', 'Fuel type', (s) => s.result.fuelType ?? 'not typed', { width: 100 }),
  numberColumn<TypedStand>('modifier', 'Modifier (%)', (s) => s.result.modifier, { width: 110 }),
  numberColumn<TypedStand>('rowRef', 'Rule line', (s) => s.result.rowRef, { format: String, width: 90 }),
  textColumn<TypedStand>('error', 'Error', (s) => s.result.error, { width: 220 }),
  textColumn<TypedStand>('missing', 'Decided without', (s) => s.result.missing.join(', '), { width: 200 }),
]

const EMPTY: FuelTypeRead = {
  stands: [],
  bounds: null,
  loading: false,
  belowMinZoom: false,
  error: null,
  truncated: false,
}

export default function DevFuelTypes() {
  useDocumentTitle('Fuel types · PGMaps')
  return <StepToolGate tool={FUEL_TOOL}>{(opened) => <FuelPage {...opened} />}</StepToolGate>
}

function FuelPage(opened: Opened<typeof FUEL_TOOL>) {
  const workspace = useStepWorkspace(FUEL_TOOL, opened)
  const [season, setSeason] = useState<Season>('growing')
  const [asOfYear, setAsOfYear] = useState(() => new Date().getFullYear())
  const options = useMemo<FuelTypingOptions>(() => ({ season, asOfYear }), [season, asOfYear])
  const [read, setRead] = useState<FuelTypeRead>(EMPTY)
  const onRead = useCallback((next: FuelTypeRead) => setRead(next), [])
  const summary = useMemo(
    () => (read.bounds && read.stands.length ? summarizeFuelTypes(boundsPolygon(read.bounds), read.stands) : null),
    [read.bounds, read.stands],
  )
  // The plan's block is read whole on its own, whatever part of it the map shows.
  const [held, setHeld] = useState<{ block: PlanBlock; features: RawFeature[]; truncated: boolean } | null>(null)
  const blockText = useMemo(
    () =>
      held &&
      fuelTypeText(
        summarizeFuelTypes(held.block.geometry, typeStands(held.features, options)),
        options,
        held.truncated,
      ),
    [held, options],
  )
  const readBlock = async (block: PlanBlock) => {
    const bounds = featuresBounds([{ geometry: block.geometry }])
    if (!bounds) throw Error('This block has no boundary to read.')
    const answer = await readFuelTypingVri(bounds, (url, init) => fetch(url, init))
    setHeld({ block, features: answer.features, truncated: answer.truncated })
  }
  const shown = useMemo(
    () => new Set(read.stands.map((s) => (s.result.fuelType === null ? 'error' : s.result.fuelType))),
    [read.stands],
  )
  const tableSources = useMemo(
    () => [
      defineTableSource<TypedStand>({
        id: 'stands',
        label: 'VRI stands',
        color: '#2f7d3a',
        shape: 'fill',
        rows: read.stands,
        columns: STAND_COLUMNS,
        getRowId: (s) => s.featureId,
        getRowCenter: (s) => featureCenter(s),
        getRowBounds: (s) => featuresBounds([s]),
        status: read.loading && !read.stands.length ? 'loading' : 'ready',
        emptyMessage: `Zoom to ${FUEL_TYPE_MIN_ZOOM} or closer to read the inventory`,
        exportFileName: 'fuel-types-vri',
      }),
    ],
    [read.stands, read.loading],
  )
  const table = useMapTable({ sources: tableSources, inlineButton: true })

  const seasonProps = {
    value: season,
    options: SEASONS,
    onValueChange: (value: string) => setSeason(value as Season),
  }
  const yearProps = {
    value: asOfYear,
    onValueChange: (value: number) => setAsOfYear(Math.round(value)),
    min: 1950,
    max: 2100,
    step: 1,
    updateOn: 'commit' as const,
  }
  return (
    <StepWorkspace
      state={workspace}
      back={<ForestryBackLink />}
      place={held?.block.name}
      status={summary ? `${ha(summary.coveredHa)} ha typed in view` : 'Canadian FBP fuel types for the stands in view'}
      widgets={{
        seasonPicker: <StyledSelect aria-label="Season" className="h-7 w-56 text-xs" {...seasonProps} />,
        yearField: <NumberField label="Count years to" hideLabel className="w-24" {...yearProps} />,
      }}
      onCommand={(id: FuelCommand) => {
        if (id === 'openSource') window.open(INVENTORY_URL, '_blank', 'noopener')
      }}
      steps={{
        season: (
          <SidebarSection title="Season and year">
            <div className="space-y-3">
              <FormField label="Season">
                <StyledSelect {...seasonProps} />
              </FormField>
              <NumberField
                label="Years since harvest and fire counted to"
                {...yearProps}
                description="Slash, burns and beetle attack change type with their age; the tool counts to the current year."
              />
            </div>
          </SidebarSection>
        ),
        method: (
          <SidebarSection title="How the types are assigned">
            <p className="text-xs leading-5 text-muted-foreground">
              Each VRI rank-1 polygon goes through the BC Wildfire Service fuel typing (Perrakis, Eade and Hicks 2018,
              BC-X-444) as coded in Gregory Greene&apos;s BC_CFFBPS_FuelTyping_Tool (bcwft2018, Apache-2.0), ported line
              for line: BCLCS cover, BEC zone and subzone, species and percent conifer, height, crown closure, stems,
              harvest and disturbance dates. Hover a stand for its rule. Mixedwood modifiers are percent conifer; M-3 is
              percent dead fir.
            </p>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              A screening map from the inventory, not BCWS&apos;s published fuel type layer, which adds manual edits and
              other data. Inventory: DataBC VEG_COMP_LYR_R1_POLY, Open Government Licence – BC.
            </p>
          </SidebarSection>
        ),
      }}
      views={{
        map: (
          <TilePane title="Fuel map" actions={table.button}>
            {() => (
              <div className="relative min-h-0 flex-1 overflow-hidden rounded-md">
                <FuelTypeMap options={options} onRead={onRead} shown={shown} block={held?.block} />
              </div>
            )}
          </TilePane>
        ),
        types: (
          <TilePane title="Fuel types in the read area">
            {() => (
              <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
                {read.belowMinZoom && (
                  <InlineAlert tone="info">Zoom to {FUEL_TYPE_MIN_ZOOM} or closer to read stands.</InlineAlert>
                )}
                {read.error && <InlineAlert tone="error">{read.error}</InlineAlert>}
                {read.truncated && (
                  <InlineAlert tone="warning">
                    The read stopped at its cap: part of the area is not typed. Zoom in.
                  </InlineAlert>
                )}
                {summary ? (
                  <div className="space-y-1 text-xs" data-fuel-summary>
                    <p className="mb-2 text-xs text-muted-foreground">
                      {ha(summary.areaHa)} ha read around the view; {read.stands.length.toLocaleString()} stands cover{' '}
                      {ha(summary.coveredHa)} ha.{read.loading ? ' Reading…' : ''}
                    </p>
                    {summary.byType.map((t) => {
                      const type = fbpFuelType(t.key)
                      return (
                        <LegendItem
                          key={t.key}
                          color={type?.color ?? FUEL_TYPE_ERROR_COLOR}
                          swatchShape="square"
                          label={type ? `${type.code} ${type.name}` : `Not typed (${t.key})`}
                          value={`${ha(t.areaHa)} ha · ${formatNumber((100 * t.areaHa) / summary.coveredHa, { maximumFractionDigits: 0 })}%`}
                        />
                      )
                    })}
                  </div>
                ) : (
                  !read.belowMinZoom && (
                    <p className="text-xs text-muted-foreground">
                      {read.loading ? 'Reading the inventory…' : 'No stands read yet.'}
                    </p>
                  )
                )}
              </div>
            )}
          </TilePane>
        ),
      }}
      table={table}
      sheet={{ snapTo: 'collapsed', snapKey: 'map' }}
      offer={
        <PlanBlockOffer
          action="Type this block’s fuels"
          automatic
          detail="Read the inventory stands on the block and measure each fuel type."
          onUse={readBlock}
          applied={(block) => held?.block.blockId === block.blockId && held.block.geometry === block.geometry}
          result={() => blockText}
        />
      }
    />
  )
}
