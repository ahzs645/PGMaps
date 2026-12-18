import { useMemo, useState } from 'react'
import { Info, X } from 'lucide-react'
import { createScaleLegend, type ResolvedScaleLegend } from '@pgmaps/geo-toolkit/scales'
import { ScaleLegend } from '@pgmaps/geo-toolkit/ui'
import { DialogShell } from '@/components/ui/dialog-shell'
import { Button } from '@/components/ui/button'
import { AQHI_CATEGORIES, AQHI_COLORS, AQHI_MISSING, aqhiCategory, aqhiLabel, type AirView } from './views'

/**
 * The view's classes as a toolkit legend with equal-width classes: the source legends are lists of
 * classes, and PM2.5's 0–5 class beside its 250–500 class would vanish on a numeric bar. A value is placed
 * inside its class by `legendValue`, so the pointer sits where the bar draws that class.
 */
export function viewLegend(view: AirView): ResolvedScaleLegend | null {
  const classes = view.kind === 'aqhi' ? AQHI_COLORS.map((color) => ({ color })) : [...view.classes].reverse()
  if (!classes.length) return null
  const n = classes.length
  return createScaleLegend(
    {
      domain: [0, n],
      breaks: Array.from({ length: n + 1 }, (_, i) => i),
      colors: classes.map((c) => c.color),
      missingColor: view.kind === 'aqhi' ? AQHI_MISSING : 'transparent',
      bins: classes.map((c, i) => ({ min: i, max: i + 1, color: c.color, includesMax: i === n - 1 })),
    },
    { title: view.kind === 'aqhi' ? 'AQHI' : view.tab, unit: view.unit, missingLabel: view.noData },
  )
}

/** A value's position on `viewLegend`'s index scale. */
export function legendValue(view: AirView, value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null
  if (view.kind === 'aqhi') {
    const index = Math.min(11, Math.max(1, Math.floor(value + 0.5)))
    return index - 0.5
  }
  const ascending = [...view.classes].reverse()
  if (!ascending.length) return null
  let i = ascending.length - 1
  while (i > 0 && value < ascending[i].min) i--
  const lower = ascending[i].min
  const upper = ascending[i + 1]?.min
  // The open top class has no width to measure against: put the pointer in its middle.
  if (upper == null) return i + 0.5
  return i + Math.min(0.999, Math.max(0, (value - lower) / (upper - lower)))
}

const binName = (view: AirView) => (_bin: unknown, index: number) => {
  if (view.kind === 'aqhi') {
    const value = index + 1
    return `${aqhiLabel(value)} · ${aqhiCategory(value)?.label} risk`
  }
  return [...view.classes].reverse()[index]?.label ?? ''
}

export function ViewScale({
  view,
  value,
  markerLabel,
  showList = true,
}: {
  view: AirView
  value?: number | null
  markerLabel?: string
  showList?: boolean
}) {
  const legend = useMemo(() => viewLegend(view), [view])
  if (!legend) return null
  return (
    <ScaleLegend
      legend={legend}
      binLabel={binName(view)}
      marker={value === undefined ? undefined : { value: legendValue(view, value), label: markerLabel }}
      className={showList ? undefined : '[&_ul]:hidden'}
    />
  )
}

/** The map's legend card: the source wrapper's legend column, with its objective note. */
export function MapClassLegend({ view, onHide }: { view: AirView; onHide: () => void }) {
  const [open, setOpen] = useState(false)
  if (view.kind !== 'aqhi' && !view.field) return null
  return (
    <div
      className="absolute bottom-[calc(var(--map-bottom-left-controls-height,0px)+3rem)] left-3 z-10 w-56 max-w-[calc(100%-1.5rem)] rounded-md border bg-background/95 p-2 text-xs shadow-sm"
      aria-label={`${view.tab} legend`}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <button
          type="button"
          className="font-medium underline-offset-2 hover:underline"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Hide classes' : 'Show classes'}
        </button>
        <button title="Hide legend" aria-label="Hide legend" onClick={onHide}>
          <X className="size-3.5" />
        </button>
      </div>
      <ViewScale view={view} showList={open} />
      {view.objective && (
        <p className="mt-1.5 text-muted-foreground">
          Objective {view.objective.value} {view.objective.unit}
          {view.objective.field !== view.field ? ` (${view.objective.field.includes('24') ? '24 h' : '8 h'})` : ''}
        </p>
      )}
    </div>
  )
}

/** The links the source wrappers carried under each map. */
const GOV = 'https://www2.gov.bc.ca/gov/content?id='
const SOURCE_LINKS = [
  ['Air quality advisories', `${GOV}92C667E752E847978060C6EC70EDD57A`],
  ['Air quality subscription service', `${GOV}2F89F266A1BE40EC8926C45A05E28BCD`],
  ['B.C. air data archive', `${GOV}AAC0F931795D44E794702332A37D81F5`],
  ['Objectives and standards', `${GOV}600BAE148BE642AE9CEED16BAD6BAA45`],
  ['Data licence and disclaimer', `${GOV}D73D2DC9D7A8445195F5ED5199350D4B`],
  ['Western Canada smoke forecasts (FireSmoke)', 'https://firesmoke.ca/'],
] as const

/** The source's AQHI modal: categories with messages for people at risk and for everyone else. */
export function HealthMessages({ container }: { container?: HTMLElement | null }) {
  const [open, setOpen] = useState(false)
  return (
    <DialogShell
      portalContainer={container ?? undefined}
      open={open}
      onOpenChange={setOpen}
      title="AQHI health messages"
      subtitle="Air Quality Health Index categories · Environment and Climate Change Canada"
      size="md"
      trigger={
        <Button variant="outline" size="field" className="gap-1.5">
          <Info className="size-4" />
          Health messages
        </Button>
      }
    >
      <div className="space-y-3 text-sm">
        <p>The AQHI uses a scale to show the health risk associated with the air pollution we breathe.</p>
        <div className="grid gap-2">
          {AQHI_CATEGORIES.map((category) => (
            <section key={category.id} className="rounded-lg border p-3">
              <h3 className="flex items-center gap-2 font-semibold">
                <span className="inline-block size-3 rounded-sm" style={{ backgroundColor: category.color }} />
                {category.label} risk · AQHI {category.range}
              </h3>
              <p className="mt-1.5">
                <strong>At-risk population: </strong>
                {category.atRisk}
              </p>
              <p className="mt-1">
                <strong>General population: </strong>
                {category.general}
              </p>
            </section>
          ))}
          <section className="rounded-lg border p-3">
            <h3 className="font-semibold">An AQHI marked * (such as 3*) · adjusted for sulphur dioxide</h3>
            <p className="mt-1.5">
              <strong>At-risk population: </strong>
              Elevated levels of sulphur dioxide have been reported and the AQHI has been adjusted to reflect an
              increased health risk for both sensitive populations and the general population. Consider reducing or
              rescheduling strenuous outdoor activities if experiencing symptoms.
            </p>
            <p className="mt-1">
              <strong>General population: </strong>
              Elevated levels of sulphur dioxide have been reported. Persons with chronic respiratory conditions such as
              asthma should consider reducing or rescheduling strenuous outdoor activities if experiencing symptoms.
            </p>
          </section>
        </div>
        <p className="text-xs text-muted-foreground">
          People with heart or breathing problems are at greater risk. Follow your doctor&apos;s usual advice about
          exercising and managing your condition. If the AQHI has risen to 7 (high health risk), it is usually because
          of smoke particles (PM2.5) in this community.{' '}
          <a
            className="underline underline-offset-2"
            href="https://www.canada.ca/en/environment-climate-change/services/air-quality-health-index/health-risks.html"
            target="_blank"
            rel="noopener noreferrer"
          >
            Find out if you are at risk
          </a>
          .
        </p>
        <nav aria-label="More from the Province" className="grid gap-1.5 border-t pt-3 text-xs sm:grid-cols-2">
          {SOURCE_LINKS.map(([label, href]) => (
            <a
              key={href}
              className="underline underline-offset-2"
              href={href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {label}
            </a>
          ))}
        </nav>
      </div>
    </DialogShell>
  )
}
