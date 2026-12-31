import type { ReactNode } from 'react'
import { Printer, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StatGroup } from '@/components/ui/stat-group'
import { cleanText, formatMonth, formatValue, fracsReported, orientationLabel, wellTitle } from '@/lib/bcer/data'
import type { BcerGasUnit, BcerWell, BcerWellDetail } from '@/lib/bcer/types'
import { GasUnitField } from '../DashboardView'
import type { BcerNav } from '../nav'

function LinkButton({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={onClick}>
      {children}
    </button>
  )
}

const chip = 'rounded-full border px-2 py-px'

/** Who runs the well and where it is, each opening its own profile, then what kind of well it is. */
function RecordFacts({ detail, nav }: { detail: BcerWellDetail; nav: BcerNav }) {
  const overview = detail.overview
  const fracReported = (fracsReported(detail.fracSummary) ?? 0) > 0 || detail.fracDescriptions.length > 0
  const operator = cleanText(overview.operator) || 'Unknown operator'
  const area = cleanText(overview.areaDesc)
  const formation = cleanText(overview.formDesc)
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
      {overview.operatorId ? (
        <LinkButton onClick={() => nav.operator(overview.operatorId)}>{operator}</LinkButton>
      ) : (
        <span>{operator}</span>
      )}
      <span aria-hidden="true">·</span>
      {overview.areaCode != null ? (
        <LinkButton onClick={() => nav.area(overview.areaCode)}>{area || 'Area'}</LinkButton>
      ) : (
        <span>{area || 'Unknown area'}</span>
      )}
      <span aria-hidden="true">·</span>
      {overview.formCode != null ? (
        <LinkButton onClick={() => nav.formation(overview.formCode)}>{formation || 'Formation'}</LinkButton>
      ) : (
        <span>{formation || 'Unknown formation'}</span>
      )}
      <span className={chip}>{orientationLabel(overview.orientation)}</span>
      {overview.wellClassification && <span className={chip}>{overview.wellClassification}</span>}
      <span className={`${chip} ${fracReported ? 'border-primary/40 bg-primary/10 text-primary' : ''}`}>
        {fracReported ? 'Fracture treatment reported' : 'No fracture treatment reported'}
      </span>
    </div>
  )
}

/** The well's eight headline figures: one line, or two rows of four in a narrow record. */
function HeadlineFigures({ detail, narrow }: { detail: BcerWellDetail; narrow: boolean }) {
  const overview = detail.overview
  const figure = (label: string, value: string) => ({ label, value, valueClassName: '!text-sm' })
  // A top producer's seven digits have no room for a decimal beside the dates.
  const gas = (value: number | null | undefined) => formatValue(value, (value ?? 0) >= 1000 ? 0 : 1)
  return (
    <StatGroup
      aria-label="Headline figures"
      className={`mt-2 grid gap-x-2 gap-y-1.5 border-t pt-1.5 ${narrow ? 'grid-cols-4' : 'grid-cols-[repeat(8,auto)]'}`}
      items={[
        figure('3-yr gas (000 m³)', gas(overview.gasProd3Yr)),
        figure('5-yr gas (000 m³)', gas(overview.gasProd5Yr)),
        figure('Spud', formatMonth(overview.spudMon)),
        figure('Rig release', formatMonth(overview.rigRelMon)),
        figure('First production', formatMonth(overview.firstProdMon)),
        figure('Measured depth (m)', formatValue(overview.totalMDepth, 1)),
        figure('True vertical depth (m)', formatValue(overview.maxTvDepth, 1)),
        figure('Fracs reported', formatValue(fracsReported(detail.fracSummary), 0)),
      ]}
    />
  )
}

/**
 * The record's card: the well, its headline figures and, below them, its section tabs. Before the
 * detail arrives it names the well from the search row, so the record can be closed at any time.
 */
export function RecordHeader({
  waNum,
  summary,
  detail,
  narrow,
  nav,
  unit,
  onUnitChange,
  dataCurrentTo,
  onClose,
  printed = false,
  children,
}: {
  waNum: number
  summary?: BcerWell
  detail: BcerWellDetail | null
  narrow: boolean
  nav: BcerNav
  unit: BcerGasUnit
  onUnitChange: (unit: BcerGasUnit) => void
  dataCurrentTo?: string
  onClose?: () => void
  /** On paper: no controls. */
  printed?: boolean
  children?: ReactNode
}) {
  const well = detail?.overview ?? summary
  return (
    <header className="shrink-0 rounded-xl border bg-card px-3 pb-1.5 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-1 basis-56 flex-wrap items-baseline gap-x-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-primary">WA {waNum}</span>
          <h2 className="min-w-0 text-base font-semibold leading-tight">{well ? wellTitle(well) : `Well ${waNum}`}</h2>
          {detail && dataCurrentTo && <span className="text-xs text-muted-foreground">Data to {dataCurrentTo}</span>}
        </div>
        {!printed && (
          <div className="flex items-center gap-1.5">
            {detail && (
              <>
                <GasUnitField unit={unit} onChange={onUnitChange} />
                <Button variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer className="size-3.5" aria-hidden="true" />
                  Print
                </Button>
              </>
            )}
            {onClose && (
              <Button
                variant="ghost"
                size="icon-field"
                aria-label="Close details"
                title="Close details"
                onClick={onClose}
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        )}
      </div>
      {detail && <RecordFacts detail={detail} nav={nav} />}
      {detail && <HeadlineFigures detail={detail} narrow={narrow} />}
      {children}
    </header>
  )
}
