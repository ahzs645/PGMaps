import { ArrowUpRight, CalendarDays, ChevronRight, Columns2, Layers3 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ResultRow } from '@/components/ui/result-list'
import { NAZKO, type Cloud } from '../../cloud'
import { ACTION, Section } from '../../DisplayControls'
import type { ExplorerView } from '../../ExplorerViews'
import { COLLECTION, hasDates, isRevelstoke, nearestCores, REVELSTOKE } from './surveys'

interface Props {
  cloud: Cloud
  plots: readonly string[]
  select: (id: string) => void
  open: (view: ExplorerView) => void
}

function Collection({ cloud, plots, select, open }: Props) {
  const member = isRevelstoke(cloud.id)
  return (
    <Section
      title={member ? 'Collection' : 'More from Liam Irwin'}
      action={
        member && hasDates(plots) ? (
          <Button
            size="field"
            touchSize="default"
            className={ACTION + ' bg-teal-700 text-white hover:bg-teal-800'}
            onClick={() => open('dates')}
          >
            <Columns2 aria-hidden />
            Compare dates
          </Button>
        ) : (
          <Badge tone="neutral">2 surveys</Badge>
        )
      }
    >
      <a
        href={COLLECTION}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-2 font-medium leading-5 hover:underline"
      >
        <Layers3 aria-hidden className="size-4 shrink-0 text-teal-700 dark:text-teal-300" />
        Revelstoke Community Forest
        <ArrowUpRight aria-hidden className="size-3.5 shrink-0" />
      </a>
      <p className="leading-relaxed text-muted-foreground">
        A drone surveyed this stand before and after commercial thinning. It covers about{' '}
        <span className="whitespace-nowrap">79 × 79 m</span>.
      </p>
      <div className="divide-y overflow-hidden rounded-md border">
        {Object.values(REVELSTOKE).map((record) => {
          const active = record.id === cloud.id
          const title = record.stage + ' · ' + record.date
          if (!active && !plots.includes(record.id))
            return (
              <a
                key={record.id}
                className="flex items-center gap-2 px-3 py-2.5 hover:bg-muted"
                href={record.url}
                target="_blank"
                rel="noreferrer"
              >
                <CalendarDays className="size-4 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block text-sm font-medium">{record.stage}</span>
                  <span className="block text-muted-foreground">{record.date} · View on 3Dtrees</span>
                </span>
                <ArrowUpRight className="size-4 shrink-0" aria-hidden />
              </a>
            )
          return (
            <ResultRow
              key={record.id}
              title={record.stage}
              subtitle={record.date + ' · ' + record.id}
              leading={<CalendarDays aria-hidden className="mt-0.5 size-4" />}
              trailing={
                active ? <Badge tone="success">Current</Badge> : <ChevronRight className="size-4" aria-hidden />
              }
              aria-label={(active ? 'Current survey · ' : 'Open ') + title}
              accent="teal"
              className="items-center py-2"
              selected={active}
              disabled={active}
              onClick={() => select(record.id)}
            />
          )
        })}
      </div>
    </Section>
  )
}

export function RelatedSurveys(props: Props) {
  const { cloud, plots, select, open } = props
  if (isRevelstoke(cloud.id) || cloud.id === NAZKO) return <Collection {...props} />
  if (cloud.local || cloud.crs !== 3157) return null
  const nearby = nearestCores(cloud.id, plots)
  if (!nearby.length) return null
  return (
    <Section
      title="Nearby inventory cores"
      action={
        <Button
          variant="link"
          size="sm"
          touchSize="default"
          className="h-auto px-0 py-1 text-xs"
          onClick={() => open('catalog')}
        >
          Plot catalogue
        </Button>
      }
    >
      <p className="leading-relaxed text-muted-foreground">
        Prince George · LiDAR BC 093G086 · 13 Jul 2024.{' '}
        {nearby.length > 3 ? 'Showing the nearest 3 of ' + nearby.length + ' other cores. ' : ''}
        Distances are between the centres of the 50 m cores.
      </p>
      <div className="divide-y overflow-hidden rounded-md border">
        {nearby.slice(0, 3).map((p) => (
          <ResultRow
            key={p.id}
            title={'BC core ' + p.id}
            accent="teal"
            className="items-center py-2.5"
            trailing={
              <span className="inline-flex items-center gap-1 text-xs font-medium">
                {Math.round(p.metres)} m <ChevronRight aria-hidden className="size-3.5" />
              </span>
            }
            onClick={() => select(p.id)}
          />
        ))}
      </div>
    </Section>
  )
}
