import { lazy, Suspense } from 'react'
import { ArrowUpRight, FolderOpen, X } from 'lucide-react'
import { formatDate, formatNumber } from '@pgmaps/geo-toolkit/format'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { NAZKO, type Cloud } from '../cloud'
import { ACTION } from '../DisplayControls'
import { coordinateText, type Surface } from '../overview/location/site'
import { isRevelstoke, REVELSTOKE } from '../overview/related/surveys'
import type { LocalSurvey } from '../surveyFile'
import { isSquare } from '../usePlot'
import { CRS_NAMES, MODEL_NAMES, SURVEYS, type CatalogPlot, type MapCell } from './catalogData'
import { PlotThumbnail } from './PlotThumbnail'

const PlotPreview3D = lazy(() => import('./PlotPreview3D').then((m) => ({ default: m.PlotPreview3D })))

function Frame({
  title,
  onClose,
  children,
  footer,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
  footer: React.ReactNode
}) {
  return (
    <section
      aria-label="Selected plot"
      className="absolute inset-x-2 bottom-9 z-20 flex max-h-[62%] flex-col overflow-hidden rounded-xl border bg-background text-foreground shadow-xl md:inset-x-auto md:bottom-auto md:left-3 md:top-3 md:max-h-[calc(100%-5rem)] md:w-[340px]"
    >
      <header className="flex shrink-0 items-center gap-2 py-1 pl-3 pr-1">
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h3>
        <Button variant="ghost" size="icon-field" touchSize="default" aria-label="Close plot card" onClick={onClose}>
          <X />
        </Button>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 pb-3 text-xs">{children}</div>
      <footer className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-2">{footer}</footer>
    </section>
  )
}

function returns(plot: CatalogPlot) {
  if (plot.sourceCount === null) return 'Not available'
  const sampled = plot.count !== null && plot.count < plot.sourceCount
  return formatNumber(plot.sourceCount) + (sampled ? ' · ' + formatNumber(plot.count) + ' sampled' : '')
}

export function PlotCard({
  plot,
  cloud,
  survey: assets,
  tiles,
  surface,
  canopy,
  available,
  onOpen,
  onClose,
  attach,
}: {
  plot: CatalogPlot
  cloud: Cloud
  survey?: LocalSurvey
  tiles: MapCell[]
  surface: Surface
  /** Percent above 5 m in the forestry square under the core's centre. */
  canopy: number | null
  available: boolean
  onOpen: () => void
  onClose: () => void
  attach?: () => void
}) {
  const survey = SURVEYS[plot.survey]
  const current = plot.id === cloud.id && !cloud.local && !cloud.detailTile
  const record = isRevelstoke(plot.id)
    ? REVELSTOKE[plot.id].url
    : plot.id === NAZKO
      ? 'https://3dtrees.earth/datasets/3794'
      : null
  const thumbnail = <PlotThumbnail plot={plot} tiles={tiles} surface={surface} className="h-full" />
  return (
    <Frame
      title={plot.label}
      onClose={onClose}
      footer={
        <>
          {record ? (
            <a className="text-xs underline" href={record} target="_blank" rel="noreferrer">
              View on 3Dtrees
            </a>
          ) : (
            <span />
          )}
          {current ? (
            <Badge tone="success" size="sm">
              Current plot
            </Badge>
          ) : available ? (
            <Button
              size="field"
              touchSize="default"
              className={ACTION + ' bg-teal-700 text-white hover:bg-teal-800'}
              onClick={onOpen}
            >
              {isSquare(plot.id) ? 'Open square' : 'Open plot'} <ArrowUpRight />
            </Button>
          ) : (
            attach && (
              <Button size="field" touchSize="default" className={ACTION} variant="outline" onClick={attach}>
                <FolderOpen /> Open survey file…
              </Button>
            )
          )}
        </>
      }
    >
      {isSquare(plot.id) && !current ? (
        <InlineAlert title="No tree model here">
          Opening this square reads 2–12 MB of the published survey. The explorer then splits it into trees in your
          browser, which is rougher than a trained model.
        </InlineAlert>
      ) : available ? (
        <ErrorBoundary key={plot.id} fallback={<p role="alert">The 3D preview could not load.</p>}>
          <Suspense
            fallback={
              <div className="flex h-48 justify-center overflow-hidden rounded-lg bg-[#02090e] opacity-70">
                {thumbnail}
              </div>
            }
          >
            <PlotPreview3D key={plot.id} plot={plot} cloud={cloud} survey={assets} placeholder={thumbnail} />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <InlineAlert title="Needs a local file">
          The points for this plot are not on this site. Open the PGMaps survey file (.pgmaps) to preview and open it
          here.
        </InlineAlert>
      )}
      <KeyValueRows
        valueMaxWidth={null}
        rows={[
          { label: 'Survey', value: survey.source },
          { label: 'Date', value: formatDate(survey.date, { timeZone: 'UTC' }) },
          (plot.sourceCount !== null || !isSquare(plot.id)) && { label: 'Returns', value: returns(plot) },
          { label: 'Size', value: (plot.site ? 'Approx. ' : '') + survey.size + ' × ' + survey.size + ' m' },
          { label: 'CRS', value: CRS_NAMES[survey.crs] + ' · EPSG:' + survey.crs },
          canopy !== null && {
            label: 'Canopy above 5 m',
            value: formatNumber(canopy) + '% · 50 m square at the centre',
          },
          plot.models.length > 0 && {
            label: 'Models',
            value: plot.models.map((key) => MODEL_NAMES[key] ?? key).join(', '),
          },
          plot.centre && { label: 'Centre', value: coordinateText(plot.centre) },
        ]}
      />
      {plot.site && (
        <p className="text-muted-foreground">
          Both Revelstoke flights cover the same stand. Alignment between flights is unverified.
          {plot.id === '3793' && ' GPS times indicate 10 May 2025. DataCite lists 8 May.'}
        </p>
      )}
    </Frame>
  )
}

/** An opened file is described from memory. Its position stays off the online map. */
export function LocalCard({ cloud, onClose }: { cloud: Cloud; onClose: () => void }) {
  return (
    <Frame
      title={cloud.label}
      onClose={onClose}
      footer={
        <>
          <span />
          <Badge tone="success" size="sm">
            Current plot
          </Badge>
        </>
      }
    >
      <p>Local file · not on the map. Its position stays on this device.</p>
      <KeyValueRows
        valueMaxWidth={null}
        rows={[
          { label: 'Returns', value: formatNumber(cloud.sourceCount) },
          { label: 'CRS', value: cloud.crs ? 'EPSG:' + cloud.crs : 'Local metres' },
        ]}
      />
    </Frame>
  )
}
