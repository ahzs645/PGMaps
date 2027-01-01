import { ArrowUpRight } from 'lucide-react'
import type { SeriesIndex, SurveySample } from './dateData'
import { COLORS } from './Distribution'

export function SurveyHeading({ record, side }: { record: SurveySample['record']; side: SeriesIndex }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h3 className="flex min-w-0 flex-wrap items-center gap-x-2 font-semibold">
        <span className="size-2.5 rounded-sm" style={{ background: COLORS[side] }} />
        {record.stage}
        <span className="font-normal text-slate-300">{record.date}</span>
      </h3>
      <a
        href={record.url}
        target="_blank"
        rel="noreferrer"
        aria-label={'3Dtrees dataset ' + record.id}
        className="inline-flex items-center gap-1 text-[11px] text-teal-200 hover:underline"
      >
        {record.id}
        <ArrowUpRight className="size-3.5" aria-hidden />
      </a>
    </div>
  )
}
