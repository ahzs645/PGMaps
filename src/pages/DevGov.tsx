import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen, ChartLine, Clock3, Database, Landmark, MapPin, MapPinned, Wind } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { ExternalLink } from '@/components/ui/text-button'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { cn } from '@/lib/utils'
import {
  AIR_REPORTS,
  AIR_RESEARCH_GUIDE,
  AIR_SOURCE_REPOSITORY,
  AIR_STREAMS,
  AREA_CARDS,
  HOURLY_MAPS,
  NETWORK_MAPS,
  ROLLING_MAPS,
  airSourcePage,
  proposedAirStreamConfig,
  type AirCatalogEntry,
} from './dev-gov/airMonitoringCatalog'

const groups = [
  { title: 'Monitoring maps', icon: MapPinned, entries: NETWORK_MAPS },
  { title: 'Hourly pollutants', icon: Wind, entries: HOURLY_MAPS },
  { title: 'Rolling averages', icon: Clock3, entries: ROLLING_MAPS },
  { title: 'History and table', icon: ChartLine, entries: AIR_REPORTS },
  { title: 'Local AQHI forecasts', icon: MapPin, entries: AREA_CARDS },
]

function SourceDetails({ entry }: { entry: AirCatalogEntry }) {
  const [open, setOpen] = useState(false)
  const label = `Sources for ${entry.title}`
  return (
    <DialogShell
      size="md"
      title={label}
      subtitle={entry.description}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={label} title={label} className="text-muted-foreground">
          <Database aria-hidden="true" />
        </Button>
      }
      bodyClassName="space-y-4 text-sm"
      footer={
        <Button asChild size="sm" variant="outline">
          <CopyButton text={() => proposedAirStreamConfig(entry)}>Copy proposed stream config</CopyButton>
        </Button>
      }
    >
      <p className="leading-6">{entry.recreation}</p>
      <div className="flex flex-wrap items-center gap-3">
        {entry.originalViewAvailable !== false ? (
          <ExternalLink href={airSourcePage(entry.sourcePath) + (entry.sourceQuery ?? '')}>Original view</ExternalLink>
        ) : (
          <span className="text-xs text-muted-foreground">The original widget is unavailable.</span>
        )}
        {entry.wrapperUrl && <ExternalLink href={entry.wrapperUrl}>Full source page</ExternalLink>}
        <ExternalLink href={`${AIR_SOURCE_REPOSITORY}/blob/master/${entry.sourcePath}`}>Source code</ExternalLink>
      </div>
      <div>
        <h3 className="font-medium">Source fields</h3>
        <p className="mt-1 break-words font-mono text-xs text-muted-foreground">{entry.fields.join(', ')}</p>
      </div>
      {entry.streams.map((id) => {
        const stream = AIR_STREAMS[id]
        return (
          <section key={id} className="space-y-2 rounded-lg border p-3">
            <h3 className="font-medium">{stream.title}</h3>
            <p className="break-all font-mono text-xs text-muted-foreground">{stream.source}</p>
            {!stream.source.includes('{') && <ExternalLink href={stream.source}>Source CSV</ExternalLink>}
            <p className="text-xs text-muted-foreground">Record ID · {stream.identity}</p>
            <p className="text-xs font-medium">Proposed archive path</p>
            <p className="break-all font-mono text-xs text-muted-foreground">{stream.proposedProduct}</p>
          </section>
        )
      })}
    </DialogShell>
  )
}

export default function DevGov() {
  useDocumentTitle('Government map catalog · PGMaps Dev')

  return (
    <div className="min-h-full bg-muted/30">
      <div className="container mx-auto max-w-6xl pgmaps-toolbar-inset pb-12 pt-[var(--pgmaps-toolbar-top)] md:py-10">
        <ToolPageHeader
          size="lg"
          className="mb-6"
          back={<DevLibraryBackLink />}
          eyebrow="B.C. air monitoring"
          eyebrowIcon={Landmark}
          eyebrowClassName="text-muted-foreground"
          title="Government map catalog"
          description="Check local air quality, compare monitoring stations or explore 30 days of hourly readings."
          aside={
            <Button asChild>
              <Link to="/dev/gov/air">
                Air-quality dashboard <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          }
        />

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {groups.map(({ title, icon: Icon, entries }) => (
            <section
              key={title}
              aria-label={title}
              className={cn('flex min-w-0 flex-col rounded-xl border bg-card', entries.length > 3 && 'md:row-span-2')}
            >
              <h2 className="flex items-center gap-2 border-b px-4 py-3 font-semibold">
                <Icon className="size-4 text-link" aria-hidden="true" />
                {title}
              </h2>
              <ul className="flex flex-1 flex-col divide-y px-2">
                {entries.map((entry) => (
                  <li key={entry.id} id={entry.id} className="flex flex-1 items-center gap-1 py-1">
                    <Link
                      to={entry.native}
                      className="group flex min-w-0 flex-1 items-center justify-between gap-2 self-stretch rounded-md px-2 py-2 text-sm font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {entry.title}
                      <ArrowRight
                        className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
                        aria-hidden="true"
                      />
                    </Link>
                    <SourceDetails entry={entry} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <footer className="mt-6 flex flex-wrap items-start justify-between gap-4 text-sm">
          <div className="max-w-xl space-y-1 text-muted-foreground">
            <p>
              Readings come from the Province of British Columbia. The dashboard flags saved station data when the live
              feed is unavailable.
            </p>
            <p>
              Use <Database className="inline size-3.5" aria-label="Sources" /> beside a view for the original page,
              data files and source code.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" size="sm" asChild>
              <Link to="/airquality">Air-quality workspace</Link>
            </Button>
            <ExternalLink href={AIR_RESEARCH_GUIDE}>
              <BookOpen className="size-3.5" aria-hidden="true" />
              Integration guide
            </ExternalLink>
          </div>
        </footer>
      </div>
    </div>
  )
}
