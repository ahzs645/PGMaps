import { useId, useMemo, useRef, useState } from 'react'
import { Columns2, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { InlineAlert, MapSwatch } from '@/components/ui/map-panels'
import { MapSwipe } from '@/components/ui/map-swipe'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { MAP_COLORS } from '../style'
import type { Study, UrbanScenario } from '../types'
import { footprintPlans, type FootprintPlans } from './plans'

interface Props {
  study: Study
  scenario: UrbanScenario
}

const paper = '#edf3f6'
const ink = '#193447'
const note = 'Edited includes geometry and attribute changes. A moved record may appear on only one side.'
const footprints = (count: number) => `${count} ${count === 1 ? 'footprint' : 'footprints'}`

/** Both the swipe view and the vector download use these same paths, colours and masks. */
export function PlanDrawing({
  plans,
  existing,
  records = existing ? plans.before : plans.after,
  dated,
}: {
  plans: FootprintPlans
  existing: boolean
  records?: FootprintPlans['after']
  dated?: boolean
}) {
  const clip = 'site-' + useId().replace(/[^a-z0-9_-]/gi, '')
  const { site, width, height, bar } = plans
  return (
    <g fontFamily="sans-serif" fill={ink}>
      <rect width={width} height={height} fill={paper} />
      <defs>
        <clipPath id={clip}>
          <path d={site} clipRule="evenodd" />
        </clipPath>
      </defs>
      <path d={site} fill="white" fillRule="evenodd" />
      <g clipPath={`url(#${clip})`}>
        {records.map(({ id, name, paths, color, change, year }) => (
          <g key={id} fill={color} stroke={ink} strokeWidth="1.2" strokeLinejoin="round" strokeOpacity=".65">
            <title>{`${name} · ${dated ? (year ?? 'Undated') : change}`}</title>
            {paths.map((d, index) => (
              <path key={index} d={d} fillRule="evenodd" />
            ))}
          </g>
        ))}
      </g>
      <path d={site} fill="none" stroke={MAP_COLORS.site} strokeWidth="4" strokeLinejoin="round" />
      <g transform={`translate(${width - 40} 42)`}>
        <text textAnchor="middle" fontSize="30" fontWeight="600">
          N
        </text>
        <path d="M0 9L16 51L0 42L-16 51Z" />
      </g>
      {bar && (
        <g transform={`translate(35 ${height - 24})`}>
          <path d={`M0 -12V0H${bar.pixels}V-12`} stroke={ink} strokeWidth="5" fill="none" />
          <text x={bar.pixels + 18} y="4" fontSize="30">
            {bar.label}
          </text>
        </g>
      )}
    </g>
  )
}

function Sheet({ plans, existing }: { plans: FootprintPlans; existing: boolean }) {
  const name = existing ? 'Existing' : 'Proposed'
  const count = (existing ? plans.before : plans.after).length
  return (
    <svg
      role="img"
      aria-label={`${name} plan, ${footprints(count)}, north up`}
      className="block size-full"
      style={{ backgroundColor: paper }}
      viewBox={`0 0 ${plans.width} ${plans.height}`}
    >
      <PlanDrawing plans={plans} existing={existing} />
    </svg>
  )
}

export function PairedPlans({ plans }: { plans: FootprintPlans }) {
  const { width, height, legend } = plans
  const pageWidth = width * 2 + 96
  const pageHeight = height + 240
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={pageWidth}
      height={pageHeight}
      viewBox={`0 0 ${pageWidth} ${pageHeight}`}
      fontFamily="sans-serif"
      fill={ink}
    >
      <title>Existing and proposed footprint plans</title>
      <desc>
        North up. Both plans use the same site boundary and scale. {note} {plans.source}
      </desc>
      <rect width="100%" height="100%" fill="white" />
      {[true, false].map((existing) => (
        <g key={String(existing)} transform={`translate(${existing ? 32 : width + 64} 88)`}>
          <text y="-28" fontSize="34" fontWeight="600">
            {existing ? 'Existing' : 'Proposed'} · {footprints((existing ? plans.before : plans.after).length)}
          </text>
          <PlanDrawing plans={plans} existing={existing} />
        </g>
      ))}
      {legend.map(({ color, label, count }, index) => (
        <g
          key={label}
          transform={`translate(${32 + (index * (pageWidth - 64)) / (legend.length + 1)} ${height + 144})`}
        >
          <rect y="-24" width="28" height="28" rx="4" fill={color} />
          <text x="40" fontSize="22">
            {label} · {count}
          </text>
        </g>
      ))}
      <g transform={`translate(${pageWidth - 242} ${height + 144})`}>
        <path d="M0 -8H30" stroke={MAP_COLORS.site} strokeWidth="5" />
        <text x="40" fontSize="22">
          Site boundary
        </text>
      </g>
      <text x="32" y={height + 194} fontSize="21">
        {note}
      </text>
    </svg>
  )
}

function Comparison({ study, scenario }: Props) {
  const plans = useMemo(() => footprintPlans(study, scenario), [study, scenario])
  const output = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const save = () => {
    const svg = output.current?.querySelector('svg')
    if (!svg) return
    try {
      downloadText(
        new XMLSerializer().serializeToString(svg),
        'urban-footprint-plans.svg',
        'image/svg+xml;charset=utf-8',
      )
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return (
    <div className="space-y-3 text-sm">
      <div className="flex justify-between gap-2 font-medium tabular-nums">
        <span>Existing · {plans.before.length}</span>
        <span>Proposed · {plans.after.length}</span>
      </div>
      <div className="h-[clamp(220px,52dvh,650px)] overflow-hidden rounded-xl border">
        <MapSwipe
          left={<Sheet plans={plans} existing />}
          right={<Sheet plans={plans} existing={false} />}
          leftLabel="Existing"
          rightLabel="Proposed"
          testId="urban-footprint-swipe"
        />
      </div>
      <ul aria-label="Changes by building ID" className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
        {plans.legend.map(({ color, label, count }) => (
          <li className="flex items-center gap-1.5" key={label}>
            <MapSwatch color={color} aria-hidden />
            {label} · {count}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <MapSwatch color={MAP_COLORS.site} shape="line" aria-hidden />
          Site boundary
        </li>
      </ul>
      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
        Each building ID counts once across both plans. {note} {plans.source}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
        <p>Use the arrow keys to move the divider. Home shows the proposal. End shows the existing plan.</p>
        <TextButton onClick={save} aria-label="Download paired plans SVG">
          <Download className="size-4" aria-hidden /> Paired SVG
        </TextButton>
      </div>
      {failed && <InlineAlert tone="error">Could not save the plans. Try again.</InlineAlert>}
      <div hidden ref={output}>
        <PairedPlans plans={plans} />
      </div>
    </div>
  )
}

export function ComparePlans(props: Props) {
  const [open, setOpen] = useState(false)
  return (
    <DialogShell
      title="Footprint comparison"
      subtitle="Drag the divider between two north-up plans at the same scale."
      size="lg"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="outline" size="sm" className="w-full">
          <Columns2 aria-hidden />
          Compare footprint plans
        </Button>
      }
    >
      {open && <Comparison {...props} />}
    </DialogShell>
  )
}
