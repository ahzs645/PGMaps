import { Link } from 'react-router-dom'
import { BookOpen, Database, Gauge, Landmark, MapPinned } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { CopyButton } from '@/components/ui/copy-button'
import { ExternalLink } from '@/components/ui/text-button'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import {
  AIR_DATA_VIEWS,
  AIR_MAPS,
  AIR_RESEARCH_GUIDE,
  AIR_SOURCE_REPOSITORY,
  AIR_STREAMS,
  airSourcePage,
  proposedAirStreamConfig,
  type AirCatalogEntry,
} from './dev-gov/airMonitoringCatalog'

function AirSourceCard({ entry }: { entry: AirCatalogEntry }) {
  return (
    <article
      id={entry.id}
      aria-labelledby={`${entry.id}-title`}
      className="flex flex-col rounded-lg border bg-card p-5"
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge tone="success">Native view</Badge>
        <span className="text-xs text-muted-foreground">{entry.period}</span>
      </div>
      <h3 id={`${entry.id}-title`} className="text-lg font-semibold">
        {entry.title}
      </h3>
      <p className="mt-2 flex-1 text-sm leading-6 text-muted-foreground">{entry.description}</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Link to={entry.native} className="text-sm font-medium text-primary hover:underline">
          Open in PGMaps
        </Link>
        {entry.originalViewAvailable !== false ? (
          <ExternalLink href={airSourcePage(entry.sourcePath) + (entry.sourceQuery ?? '')}>Original view</ExternalLink>
        ) : (
          <span className="text-xs text-muted-foreground">
            Original widget URL unavailable; source and CSV retained.
          </span>
        )}
        <ExternalLink href={`${AIR_SOURCE_REPOSITORY}/blob/master/${entry.sourcePath}`}>Source code</ExternalLink>
        {entry.wrapperPath ? (
          <ExternalLink href={airSourcePage(entry.wrapperPath)}>Full source page</ExternalLink>
        ) : null}
      </div>
      <details className="mt-4 border-t pt-4">
        <summary className="cursor-pointer rounded text-sm font-medium text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
          Data stream and how it is recreated
        </summary>
        <div className="mt-3 space-y-4 text-sm leading-6">
          <p>{entry.recreation}</p>
          <div>
            <p className="font-medium">Source fields</p>
            <p className="break-words font-mono text-xs text-muted-foreground">{entry.fields.join(', ')}</p>
          </div>
          {entry.streams.map((id) => {
            const stream = AIR_STREAMS[id]
            return (
              <div key={id} className="min-w-0 rounded-md bg-muted/50 p-3">
                <p className="font-medium">{stream.title}</p>
                <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{stream.source}</p>
                {!stream.source.includes('{') ? (
                  <ExternalLink className="mt-2" href={stream.source}>
                    Source CSV
                  </ExternalLink>
                ) : null}
                <p className="mt-2 text-xs text-muted-foreground">Identity: {stream.identity}</p>
                <p className="mt-2 text-xs font-medium">Proposed product</p>
                <p className="break-all font-mono text-xs text-muted-foreground">{stream.proposedProduct}</p>
              </div>
            )
          })}
          <CopyButton
            text={() => proposedAirStreamConfig(entry)}
            className="rounded-md border px-3 py-2 text-xs font-medium hover:bg-muted"
          >
            Copy proposed stream config
          </CopyButton>
        </div>
      </details>
    </article>
  )
}

export default function DevGov() {
  useDocumentTitle('Government map catalog · PGMaps Dev')

  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/30">
      <div className="container mx-auto pgmaps-toolbar-inset pb-12 pt-[var(--pgmaps-toolbar-top)] md:py-12">
        <ToolPageHeader
          size="lg"
          className="mb-0"
          back={<DevLibraryBackLink />}
          eyebrow="Government sources"
          eyebrowIcon={Landmark}
          eyebrowClassName="text-muted-foreground"
          title="Government map catalog"
          description="Every map, graph, table and widget in B.C.’s air-monitoring visualization project, with its data streams and its native view on the PGMaps air-quality dashboard."
        />

        <section aria-labelledby="integration-title" className="my-8 rounded-lg border bg-card p-5 sm:p-6">
          <h2 id="integration-title" className="flex items-center gap-2 text-xl font-semibold">
            <Database className="size-5" aria-hidden="true" />
            One dashboard, every view
          </h2>
          <p className="mt-3 max-w-4xl text-sm leading-6 text-muted-foreground">
            The twelve maps are views of one map on the air-quality dashboard, with the station and AQHI graphs, the
            AQHI table and the widgets beside it. It reads the live CSVs through the Province&apos;s public CSV parser,
            the one route browsers may use, and checks every row against the columns it reads; the station list falls
            back to the copy published with PGMaps, marked as such, when the parser is down.
          </p>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-muted-foreground">
            Tests on 2 November and 18 December 2026 found the CSVs themselves blocked across origins and the parser
            answering with PHP notices before its JSON; the recovered rows matched the CSVs exactly. A scheduled
            collector remains the way to keep an archive.
          </p>
          <div className="mt-4 flex flex-wrap gap-4">
            <Link
              to="/dev/gov/air"
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Gauge className="size-3.5" aria-hidden="true" />
              Air-quality dashboard
            </Link>
            <ExternalLink href={AIR_RESEARCH_GUIDE} variant="button">
              <BookOpen className="size-3.5" aria-hidden="true" />
              Findings and integration guide
            </ExternalLink>
            <Link
              to="/airquality"
              className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              Existing air-quality workspace
            </Link>
          </div>
        </section>

        <section aria-labelledby="legacy-maps-title">
          <h2 id="legacy-maps-title" className="flex items-center gap-2 text-2xl font-semibold">
            <MapPinned className="size-5" aria-hidden="true" />
            Legacy maps <Badge>{AIR_MAPS.length}</Badge>
          </h2>
          <p className="mb-5 mt-2 text-sm text-muted-foreground">
            Pollutant and averaging-period views share one station feed. Wrapper pages link to the same underlying maps.
          </p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {AIR_MAPS.map((entry) => (
              <AirSourceCard key={entry.id} entry={entry} />
            ))}
          </div>
        </section>

        <section aria-labelledby="data-views-title" className="mt-10">
          <h2 id="data-views-title" className="text-2xl font-semibold">
            Graphs, table and widgets <Badge>{AIR_DATA_VIEWS.length}</Badge>
          </h2>
          <p className="mb-5 mt-2 text-sm text-muted-foreground">
            On the dashboard these are the history panels, the table and the AQHI cards.
          </p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {AIR_DATA_VIEWS.map((entry) => (
              <AirSourceCard key={entry.id} entry={entry} />
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
