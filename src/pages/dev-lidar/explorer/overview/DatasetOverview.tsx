import { useId, useState } from 'react'
import {
  ArrowLeft,
  Workflow,
  Boxes,
  Layers3,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Database,
  Download,
  Grid2X2,
  LockKeyhole,
  SlidersHorizontal,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { KeyValueRows } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { Section } from '../DisplayControls'
import type { ExplorerView } from '../ExplorerViews'
import { TILE_METRICS, TILE_SIZE_M } from '../tileMetrics'
import type { SceneController } from '../useScene'
import { num } from '../viewState'
import { LocationInset } from './location/LocationInset'
import { AttributeInventory } from './fields/AttributeInventory'
import { RelatedSurveys } from './related/RelatedSurveys'
import { SavedSurveys } from './SavedSurveys'
import { surveyDetails, type SurveyDetails } from './surveyDetails'

interface Props {
  c: SceneController
  plots: readonly string[]
  select: (id: string) => void
  open: (view: ExplorerView) => void
  onStyles: () => void
  onDownload: () => void
}

const accent = 'text-teal-800 hover:text-teal-950 dark:text-teal-300 dark:hover:text-teal-200'

function SourceLinks({ source }: { source: NonNullable<SurveyDetails['source']> }) {
  const [manual, setManual] = useState(false)
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        {source.doi ? (
          <ExternalLink href={source.doi} className={accent + ' text-[11px] touch:min-h-9'}>
            DOI {source.doi.replace('https://doi.org/', '')}
          </ExternalLink>
        ) : (
          <ExternalLink href={source.record} className={accent}>
            Source portal
          </ExternalLink>
        )}
        <CopyButton
          className="inline-flex min-h-7 items-center gap-1 rounded px-1 text-[11px] font-medium hover:bg-muted touch:min-h-9"
          text={source.citation}
          onResult={({ copied }) => setManual(!copied)}
          copiedLabel="Citation copied"
          failedLabel="Select text below"
        >
          <Copy className="size-3.5" aria-hidden />
          Copy citation
        </CopyButton>
      </div>
      {manual && (
        <p
          role="status"
          className="select-all rounded-md bg-muted p-2 text-[11px] leading-relaxed [overflow-wrap:anywhere]"
        >
          {source.citation}
        </p>
      )}
    </>
  )
}

function Introduction({
  details,
  c,
  plots,
  select,
  open,
}: Pick<Props, 'c' | 'plots' | 'select' | 'open'> & { details: SurveyDetails }) {
  const [expanded, setExpanded] = useState(false)
  const description = useId()
  const source = details.source
  return (
    <header className="space-y-2.5 border-b bg-gradient-to-b from-teal-50/70 to-background px-4 pb-3 pt-2 text-xs dark:from-teal-950/30">
      <div className="flex flex-wrap items-center justify-between gap-x-1">
        {source && details.processingSteps && (
          <TextButton className={accent + ' min-h-8 touch:min-h-10'} onClick={() => open('catalog')}>
            <ArrowLeft aria-hidden className="size-3.5" /> Browse plots
          </TextButton>
        )}
        {source ? (
          <ExternalLink href={source.record} className={accent + ' min-h-8 touch:min-h-10'}>
            <Database aria-hidden className="size-3.5" />
            {details.identifier}
          </ExternalLink>
        ) : (
          <span className="inline-flex min-h-8 items-center gap-1.5 text-muted-foreground">
            <LockKeyhole aria-hidden className="size-3.5" />
            {details.identifier}
          </span>
        )}
        {source && <SavedSurveys id={c.cloud.id} plots={plots} select={select} />}
      </div>
      <div className="space-y-1">
        <h2
          aria-label={
            details.stage ? [details.title, details.stage, details.scan, details.date].join(' · ') : undefined
          }
          className="text-[19px] font-semibold leading-6 tracking-tight [overflow-wrap:anywhere]"
        >
          {details.title}
        </h2>
        {source && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
            {source.orcid ? (
              <ExternalLink href={source.orcid} title="View author on ORCID" className={accent + ' touch:min-h-9'}>
                {source.author}
              </ExternalLink>
            ) : (
              source.author
            )}
            {source.licence && (
              <ExternalLink href={source.licence.url} hideIcon title="Source data licence" className="touch:min-h-9">
                <Badge variant="outline" className="bg-background/70 text-[11px] text-foreground">
                  Source · {source.licence.label}
                </Badge>
              </ExternalLink>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {details.stage && (
          <Badge tone="success" className="bg-teal-100 text-teal-900 dark:bg-teal-900/60 dark:text-teal-200">
            {details.stage}
          </Badge>
        )}
        <Badge variant="outline" className="bg-background/70 text-foreground">
          {details.scan}
        </Badge>
        {details.date && (
          <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] text-muted-foreground">
            <CalendarDays aria-hidden className="size-3.5" />
            {details.date}
          </span>
        )}
      </div>
      <div className="space-y-1 text-[13px] leading-5">
        <p>{details.intro}</p>
        <p id={description} hidden={!expanded} className="text-muted-foreground">
          {details.more}
        </p>
        <TextButton
          aria-expanded={expanded}
          aria-controls={description}
          className={accent}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show less' : 'Show more'}
          {expanded ? <ChevronUp aria-hidden className="size-3.5" /> : <ChevronDown aria-hidden className="size-3.5" />}
        </TextButton>
      </div>
      {source && <SourceLinks source={source} />}
      {details.processingSteps && (
        <TextButton className={accent + ' min-h-7 touch:min-h-10'} onClick={() => open('methods')}>
          <Workflow aria-hidden className="size-3.5" /> Explore processing steps
        </TextButton>
      )}
    </header>
  )
}

function Summary({ details, c, open }: Pick<Props, 'c' | 'open'> & { details: SurveyDetails }) {
  const loaded = c.cloud.ids.length
  const count = details.sourceCount
  const fraction = count > 0 ? (loaded / count) * 100 : 0
  const percentage = fraction < 0.01 ? '<0.01' : fraction > 99.99 ? '>99.99' : num(fraction, 2)
  const label = loaded === 0 ? 'Metadata only' : loaded === count ? 'Fully loaded' : percentage + '% loaded'
  return (
    <Section title="Summary" action={<Badge tone={loaded ? 'info' : 'neutral'}>{label}</Badge>}>
      <dl className="grid grid-cols-2 divide-x tabular-nums">
        {[
          { label: details.sourceLabel, count },
          { label: 'Loaded returns', count: loaded },
        ].map((row, i) => (
          <div key={row.label} className={i ? 'pl-3' : 'pr-2'}>
            <dt className="text-[11px] text-muted-foreground">{row.label}</dt>
            <dd className="mt-1 text-base font-semibold leading-5 tracking-tight">{num(row.count)}</dd>
          </div>
        ))}
      </dl>
      {loaded > 0 && (
        <KeyValueRows
          className="space-y-1.5"
          valueClassName="tabular-nums"
          rows={[
            { label: 'Matching filters', value: num(c.selection.rows.length) },
            c.points &&
              c.points.indices.length !== c.selection.rows.length && {
                label: c.s.ghost ? 'Drawn with context' : 'Points drawn',
                value: num(c.points.indices.length),
              },
            { label: 'Coordinates', value: c.cloud.crs ? 'EPSG:' + c.cloud.crs : 'Local frame (m)' },
          ]}
        />
      )}
      {!!details.tileCount && (
        <ResultRow
          accent="teal"
          aria-pressed={undefined}
          title="Structural metrics"
          subtitle={`${num(details.tileCount)} tiles · ${TILE_SIZE_M} m · ${TILE_METRICS.length} metrics`}
          leading={<Grid2X2 className="size-4 text-teal-700 dark:text-teal-300" aria-hidden />}
          trailing={<ChevronRight className="size-4" aria-hidden />}
          className="items-center rounded-md border px-2 py-2"
          onClick={() => open('tiles')}
        />
      )}
    </Section>
  )
}

/** The host owns the resizable frame. Only the content scrolls, keeping both primary actions available. */
export function DatasetOverview({ c, select, plots, open, onStyles, onDownload }: Props) {
  const details = surveyDetails(c.cloud)
  return (
    <section aria-label="Dataset overview" className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background">
      <div
        key={c.cloud.id + '-' + (c.cloud.detailTile ?? '')}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        data-map-sidebar-scroll="true"
      >
        <Introduction details={details} c={c} plots={plots} select={select} open={open} />
        <Summary details={details} c={c} open={open} />
        <RelatedSurveys cloud={c.cloud} plots={plots} select={select} open={open} />
        <Section title={details.source ? 'Acquisition' : 'File details'}>
          <KeyValueRows
            className="space-y-2"
            rows={[details.date ? { label: 'Survey date', value: details.date } : null, ...details.acquisition]}
          />
          {details.dateNote && (
            <p className="border-l-2 border-amber-400 pl-2 text-[11px] leading-relaxed text-muted-foreground">
              {details.dateNote}
            </p>
          )}
        </Section>
        <LocationInset cloud={c.cloud} />
        {(c.cloud.voxels || c.cloud.rasters) && (
          <Section title="Survey products">
            {c.cloud.rasters && (
              <ResultRow
                accent="teal"
                aria-pressed={undefined}
                title="Raster layers"
                subtitle="Terrain, surface and canopy height"
                leading={<Layers3 className="size-4 text-teal-700 dark:text-teal-300" aria-hidden />}
                trailing={<ChevronRight className="size-4" aria-hidden />}
                className="items-center rounded-md border px-2 py-2"
                onClick={() => open('rasters')}
              />
            )}
            {c.cloud.voxels && (
              <ResultRow
                accent="teal"
                aria-pressed={undefined}
                title="Source voxels"
                subtitle={num(c.cloud.voxels.ids.length) + ' occupied cubes · 0.5 m'}
                leading={<Boxes className="size-4 text-teal-700 dark:text-teal-300" aria-hidden />}
                trailing={<ChevronRight className="size-4" aria-hidden />}
                className="items-center rounded-md border px-2 py-2"
                onClick={() => open('counts')}
              />
            )}
          </Section>
        )}
        <Section title="Processing">
          <p className="leading-relaxed text-muted-foreground">{details.processing}</p>
          {!!details.tileCount && (
            <p className="leading-relaxed text-muted-foreground">
              3Dtrees calculated structural metrics for the full survey. Filtering the loaded sample leaves those tile
              values unchanged.
            </p>
          )}
          {details.source?.processingTerms && (
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              <ExternalLink className={accent + ' text-[11px]'} href={details.source.processingTerms}>
                3Dtrees terms
              </ExternalLink>{' '}
              require prior approval for commercial use of processing results.
            </p>
          )}
        </Section>
        <AttributeInventory c={c} />
      </div>
      <div className="flex shrink-0 gap-1.5 border-t bg-background px-2 py-2.5 [container-type:inline-size]">
        <Button
          size="sm"
          touchSize="default"
          className="flex-auto gap-1.5 bg-teal-700 px-2 text-white hover:bg-teal-800"
          onClick={onDownload}
        >
          <Download aria-hidden className="[@container(max-width:16.5rem)]:hidden" />
          Data &amp; export
        </Button>
        <Button size="sm" variant="outline" touchSize="default" className="flex-auto gap-1.5 px-2" onClick={onStyles}>
          <SlidersHorizontal aria-hidden className="[@container(max-width:16.5rem)]:hidden" />
          Display settings
        </Button>
      </div>
    </section>
  )
}
