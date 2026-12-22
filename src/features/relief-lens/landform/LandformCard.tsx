/**
 * What the ground does at a point: the measured raised or sunken feature in words, figures and a
 * small picture. Holds nothing itself: the page reads the ground, measures it and passes the
 * result, and decides what changing the light does.
 */
import type { ReactNode } from 'react'
import { Mountain, SunMedium } from 'lucide-react'
import type { LandformResult } from '@pgmaps/geo-toolkit/terrain/landform'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { MapToolCard } from '@/components/ui/map-tool-card'
import { ReadoutGrid } from '@/components/ui/readout-grid'
import { describeLandform } from './describeLandform'
import { LandformThumbnail } from './LandformThumbnail'

export type LandformCardState =
  /** No point chosen yet. */
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; result: LandformResult }

export interface LandformCardProps {
  state: LandformCardState
  /** Where the heights come from, e.g. "Mapterhorn". */
  source: string
  onClose: () => void
  /** Offered with an error. */
  onRetry?: () => void
  /** Turns the light to the other side; relief that swaps between mound and hollow was a trick of the light. */
  onFlipLight?: () => void
  /** Public records near the point (`LandformRecords`). */
  records?: ReactNode
  /** The panel's looks, and where it floats, on a desktop. A phone shows a sheet. */
  className?: string
  placeClassName?: string
  /** Changes with each point measured: a phone's sheet comes forward for it. */
  pointKey?: string
}

/** Keeps a figure and its unit on one line. */
const unbroken = (text: string) => text.replace(/(\d) (m²|m|ha)(?!\w)/g, '$1\u00a0$2')
const cellText = (meters: number) => `${meters.toFixed(meters < 10 ? 1 : 0)} m`
const stepText = (meters: number) => (meters < 1 ? `${Math.round(meters * 100)} cm` : `${meters} m`)

export function LandformCard({
  state,
  source,
  onClose,
  onRetry,
  onFlipLight,
  records,
  className,
  placeClassName,
  pointKey,
}: LandformCardProps) {
  const found = state.status === 'ready' ? sheetWords(state.result) : null
  const flip = state.status === 'ready' && state.result.status !== 'no-data' ? onFlipLight : undefined
  const retry = state.status === 'error' ? onRetry : undefined
  return (
    <MapToolCard
      title="Shape of the ground"
      icon={Mountain}
      aria-label="Shape of the ground"
      data-testid="landform-card"
      help={
        <>
          Finds the raised or sunken ground nearest the point and measures it from the ground just outside. Its outline
          is drawn where a tenth of its height is left. The figures describe a shape: they cannot say what made it, and
          trees, buildings and gaps in the survey can leave shapes of their own.
        </>
      }
      onClose={onClose}
      closeLabel="Close shape of the ground"
      hint={state.status === 'idle' ? 'Pick a bump, bank or hollow on the map to measure it.' : undefined}
      className={className}
      placeClassName={placeClassName}
      sheet={{
        id: 'relief-landform',
        key: pointKey,
        ...found,
        height: state.status === 'ready' ? 330 : 190,
        fullHeight: state.status === 'ready' ? 600 : undefined,
      }}
      actions={
        retry ? (
          <Button size="xs" variant="outline" onClick={retry}>
            Try again
          </Button>
        ) : flip ? (
          <Button
            size="xs"
            variant="outline"
            onClick={flip}
            title="If a mound turns into a hollow, or a hollow into a mound, the light was misleading you."
          >
            <SunMedium className="size-3.5" aria-hidden />
            Light from the other side
          </Button>
        ) : undefined
      }
    >
      {state.status === 'loading' && <InlineAlert loading>Reading and measuring the ground…</InlineAlert>}
      {state.status === 'error' && (
        <InlineAlert tone="error" title="The ground could not be read">
          {state.message}
        </InlineAlert>
      )}
      {state.status === 'ready' && <Measured result={state.result} source={source} />}
      {state.status === 'ready' && records}
    </MapToolCard>
  )
}

/** A folded sheet shows only its title, so on a phone the title is the answer. */
function sheetWords(result: LandformResult) {
  const { title, figures } = describeLandform(result)
  const value = (key: string) => figures.find((figure) => figure.key === key)?.value
  const height = value('height'),
    size = value('size')
  return {
    title,
    subtitle:
      height && size
        ? unbroken(
            `${height} ${result.status === 'feature' && result.feature.form === 'sunken' ? 'deep' : 'high'}, ${size}`,
          )
        : undefined,
  }
}

function Measured({ result, source }: { result: LandformResult; source: string }) {
  const { title, summary, cautions, figures } = describeLandform(result)
  if (result.status === 'no-data')
    return (
      <InlineAlert title={title}>
        {summary} <span>Source: {source}.</span>
      </InlineAlert>
    )
  const { ground, picture } = result
  return (
    <>
      <div className="flex items-start gap-3">
        <LandformThumbnail
          picture={picture}
          label={`Relief at the point, raised ground red and sunk ground blue. ${title}.`}
          className="w-28 shrink-0"
        />
        <div className="min-w-0 space-y-1" role="status">
          {/* A phone's sheet has it as its title. */}
          <h4 className="text-sm font-semibold leading-5 max-md:hidden">{title}</h4>
          <p className="leading-4">{unbroken(summary)}</p>
        </div>
      </div>
      {cautions.length > 0 && (
        <InlineAlert tone="warning" className="space-y-1 leading-4">
          {cautions.map((caution) => (
            <p key={caution}>{unbroken(caution)}</p>
          ))}
        </InlineAlert>
      )}
      <ReadoutGrid
        className="text-2xs leading-5 max-md:text-xs max-md:leading-6"
        minColumnWidth="8.5rem"
        data-testid="landform-figures"
        items={figures.map(({ label, meaning, value, note }) => ({
          label,
          value,
          title: `${meaning ?? label}: ${value}${note ? `, ${note}` : ''}`,
        }))}
      />
      <p className="text-2xs leading-4 text-muted-foreground">
        {source}, {cellText(ground.cellSizeMeters)} cells
        {ground.verticalStepMeters > 0 && `, heights to ${stepText(ground.verticalStepMeters)}`}.
      </p>
    </>
  )
}
