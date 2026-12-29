import { legendHeading } from '@/lib/legendHeading'
import { legendOrder } from '@/lib/legendOrder'
import { createContext, useContext } from 'react'
import { cn } from '@/lib/utils'

import { LegendItem, MapGradientLegendItem, MapLegendPanel, MapLegendSection } from '@/components/ui/map-panels'

import { SheetSymbolSwatch } from '@/components/ui/sheet-symbol-swatch'

import { EXPOSURE_STOPS, INVENTORY_COLORS, VIEW_OF_INTEREST_COLORS } from './planMapStyle'
import { PHOTO_PLAN_SYMBOLS } from './photoPlanStyle'
import { PhotoLegendSection } from './PhotoLegendSection'
import type { PlanLegendKey } from './planLayers'
import { planLegendSections, type PlanLegendInput, type PlanLegendRow } from './planLegendSections'

/** An outlined area swatch: a light fill inside the layer's line colour. */
function AreaSwatch({ color, line = color, dashed = false }: { color: string; line?: string; dashed?: boolean }) {
  return (
    <span
      className={dashed ? 'h-3 w-4 rounded-sm border border-dashed' : 'h-3 w-4 rounded-sm border'}
      style={{ borderColor: line, backgroundColor: `${color}2e` }}
    />
  )
}

/** A filled arrowhead, as the inventory draws its viewing directions. */
function ArrowSwatch() {
  return (
    <svg viewBox="0 0 20 12" className="h-3 w-5" aria-hidden="true">
      <path
        d="M1 6h12M13 2l6 4-6 4z"
        stroke={INVENTORY_COLORS.arrowOutline}
        strokeWidth="1.5"
        fill={INVENTORY_COLORS.viewpoint}
        fillOpacity="0.45"
      />
    </svg>
  )
}

/** A numbered point with its lens cone, as the plan draws a planned view of interest. */
function ViewSwatch() {
  return (
    <svg viewBox="0 0 20 12" className="h-3 w-5" aria-hidden="true">
      <path
        d="M4 6L19 1v10z"
        stroke={VIEW_OF_INTEREST_COLORS.view}
        strokeWidth="1"
        fill={VIEW_OF_INTEREST_COLORS.view}
        fillOpacity="0.15"
      />
      <circle cx="4" cy="6" r="3.5" fill={VIEW_OF_INTEREST_COLORS.view} stroke="#ffffff" strokeWidth="1" />
    </svg>
  )
}

/** An inventory arrow a view faces along, outlined heavier than the inventory's own. */
function ChosenArrowSwatch() {
  return (
    <svg viewBox="0 0 20 12" className="h-3 w-5" aria-hidden="true">
      <path
        d="M1 6h12M13 2l6 4-6 4z"
        stroke={VIEW_OF_INTEREST_COLORS.arrow}
        strokeWidth="2"
        fill={VIEW_OF_INTEREST_COLORS.arrow}
        fillOpacity="0.35"
      />
    </svg>
  )
}

/** A gradient bar, for the share of the block each stretch of road sees. */
function RampSwatch() {
  return (
    <span
      className="h-2 w-5 rounded-sm"
      style={{
        background: `linear-gradient(to right, ${EXPOSURE_STOPS.map(([value, color]) => `${color} ${(value / 70) * 100}%`).join(', ')})`,
      }}
    />
  )
}

/** A row's swatch, as the legend and the plan's Layers pane draw it. */
export function PlanLegendSwatch({ row }: { row: PlanLegendRow }) {
  const { swatch } = row
  switch (swatch.kind) {
    case 'area':
      return <AreaSwatch color={row.color} line={swatch.line} dashed={swatch.dashed} />
    case 'arrow':
      return <ArrowSwatch />
    case 'view':
      return <ViewSwatch />
    case 'chosen-arrow':
      return <ChosenArrowSwatch />
    case 'ramp':
      return <RampSwatch />
    case 'photo':
      return <SheetSymbolSwatch symbol={PHOTO_PLAN_SYMBOLS[swatch.symbol]} widthPt={14} heightPt={9} />
    case 'line':
      return <span className="h-0.5 w-4 rounded-full" style={{ backgroundColor: row.color }} />
    case 'dot':
      return <span className="size-2.5 rounded-full" style={{ backgroundColor: row.color }} />
  }
}

const LegendToggles = createContext<{
  hidden: ReadonlySet<PlanLegendKey>
  onToggle: (key: PlanLegendKey) => void
} | null>(null)

const kindOf = ({ swatch }: PlanLegendRow) =>
  swatch.kind === 'line' || swatch.kind === 'ramp' ? 'line' : swatch.kind === 'area' ? 'area' : 'point'

/** One row; clicking it hides or shows what it stands for on the plan map. */
function Row({ row }: { row: PlanLegendRow }) {
  const toggles = useContext(LegendToggles)
  const { id, swatch } = row
  return (
    <LegendItem
      color={row.color}
      label={row.label}
      swatch={swatch.kind === 'dot' || swatch.kind === 'line' ? undefined : <PlanLegendSwatch row={row} />}
      swatchShape={swatch.kind === 'line' ? 'line' : undefined}
      active={!toggles?.hidden.has(id)}
      onClick={toggles ? () => toggles.onToggle(id) : undefined}
      title={toggles ? (toggles.hidden.has(id) ? 'Show on the map' : 'Hide from the map') : undefined}
      data-plan-layer={id}
      className="[&>div>span:last-child]:whitespace-normal"
    />
  )
}

export type PlanMapLegendProps = PlanLegendInput & {
  /**
   * How far the legend keeps left of the plan's tool stack: an open legend in the stack's column would cover tools or
   * fold them into More. `wide` clears two columns, which a short plan's stack can take.
   */
  besideTools?: 'one' | 'wide'
  /**
   * Keeps an open legend below the plan's top tool row: on a plan too short for the legend's usual least height (a
   * phone on its side), it shrinks and scrolls rather than rise over the tools.
   */
  belowTopTools?: boolean
  /** Rows switched off; with `onToggle`, every row is a button that hides its layer. */
  hidden?: ReadonlySet<PlanLegendKey>
  onToggle?: (key: PlanLegendKey) => void
  /** Folded to its heading; the page folds it while the map shares the screen with the road view. */
  collapsed?: boolean
  onCollapsedChange?: (collapsed: boolean) => void
}

/**
 * The plan map's legend: one row for each layer on the map now, grouped by where it came from
 * (`planLegendSections`, which the plan's Layers pane lists too). It reads the same colours as the layers
 * (`planMapStyle.ts`).
 */
export function PlanMapLegend(props: PlanMapLegendProps) {
  const sections = planLegendSections(props)
  if (!sections.length) return null
  const legend = legendHeading(
    'Legend',
    sections.map((section) => section.title),
  )
  const toggles = props.onToggle ? { hidden: props.hidden ?? new Set<PlanLegendKey>(), onToggle: props.onToggle } : null
  const exposureShown = !toggles?.hidden.has('exposure')
  return (
    <LegendToggles.Provider value={toggles}>
      <MapLegendPanel
        title={legend.title}
        collapsible
        defaultCollapsed="mobile"
        collapsed={props.collapsed}
        onCollapsedChange={props.onCollapsedChange}
        width="sm"
        className={cn(
          props.besideTools === 'wide' ? 'right-28' : props.besideTools === 'one' ? 'right-14' : undefined,
          // The top row is 2.75rem of tools at 0.5rem from the edge; the legend stands on the attribution, 0.5rem up.
          props.belowTopTools && 'max-h-[calc(100%_-_var(--map-bottom-right-controls-height,0px)_-_0.5rem_-_3.75rem)]',
        )}
        data-testid="visual-quality-legend"
        contentClassName="max-h-72 overflow-y-auto overscroll-contain"
      >
        <div className="space-y-3">
          {sections.map((section) =>
            section.id === 'photo' && props.photo ? (
              <PhotoLegendSection
                key={section.id}
                shown={props.photo}
                grouped={legend.grouped}
                hidden={toggles?.hidden ?? new Set<PlanLegendKey>()}
                onToggle={toggles?.onToggle}
              />
            ) : (
              <MapLegendSection
                key={section.id}
                title={legend.grouped ? section.title : undefined}
                data-legend-section={section.id}
              >
                {legendOrder(section.rows, kindOf).map((row) => (
                  <Row key={row.id} row={row} />
                ))}
                {section.id === 'road' && section.rows.some((row) => row.id === 'exposure') && exposureShown && (
                  <MapGradientLegendItem
                    aria-label="Share of the block in view from each stretch of road"
                    colors={EXPOSURE_STOPS.map(([value, color]) => `${color} ${(value / 70) * 100}%`)}
                    minLabel="Road sees none"
                    maxLabel="70%+ in view"
                    labelClassName="text-2xs"
                  />
                )}
              </MapLegendSection>
            ),
          )}
        </div>
      </MapLegendPanel>
    </LegendToggles.Provider>
  )
}
