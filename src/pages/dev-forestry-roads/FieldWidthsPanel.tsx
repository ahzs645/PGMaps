import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { insetBox } from '@/components/ui/inset-box'
import { cn } from '@/lib/utils'
import { FIELD_WIDTH_NEAR_M, fieldWidthsNear, fieldWidthText } from './fieldWidths'
import { BC_STREAM_SOURCES, type ProvincialFieldWidth } from './provincialStreamData'
import type { ContextFeature, Coordinate } from './types'

/** Records listed per stream, nearest first. */
const MAX_LISTED = 6

/**
 * Channel widths crews measured near one stream, with the FPPR class each gives. Display only:
 * **Use** is the one way such a width reaches the stream's channel width, on the reviewer's click,
 * recorded as from a source dataset. It never sets a class or a fish status.
 */
export function FieldWidthsPanel({
  stream,
  widths,
  recordedWidthM,
  onUse,
}: {
  stream: ContextFeature
  /** The latest provincial query's measured widths; undefined when it did not load them. */
  widths: readonly ProvincialFieldWidth[] | undefined
  recordedWidthM: number | null
  onUse: (width: ProvincialFieldWidth) => void
}) {
  const line = stream.geometry.type === 'LineString' ? (stream.geometry.coordinates as Coordinate[]) : null
  const near = useMemo(() => (line && widths ? fieldWidthsNear(line, widths) : []), [line, widths])
  if (!line) return null
  const measured = near.filter((n) => n.classes)
  const protectedClasses = new Set(measured.map((n) => n.classes!.ifFishOrWatershed))
  return (
    <div className={cn(insetBox(), 'space-y-1 text-2xs')} data-testid="road-stream-field-widths">
      <div className="flex items-center gap-1">
        <p className="flex-1 text-xs font-medium">Measured widths nearby</p>
        <InfoTip label="About measured widths">
          Channel widths crews recorded within {FIELD_WIDTH_NEAR_M} m of this stream line: the channel downstream of a
          PSCIS culvert assessment and the channel at an FDIS stream sample site. Each gives the FPPR s. 47 class it
          would make, fish-bearing (or in a community watershed) or not. A record is kept at its published point, so the
          nearest line may not be the stream it was measured on, and a channel changes over the years. Round Prince
          George a PSCIS and an FDIS width measured within 150 m of each other gave the same class 69 % of the time.
        </InfoTip>
      </div>
      {!widths ? (
        <p className="text-muted-foreground">
          Load BC streams &amp; evidence to list widths crews measured near this stream.
        </p>
      ) : !near.length ? (
        <p className="text-muted-foreground">
          No PSCIS or FDIS record within {FIELD_WIDTH_NEAR_M} m of this line in the latest query. That is not a
          measurement: measure the channel in the field.
        </p>
      ) : (
        <>
          {protectedClasses.size > 1 && (
            <p className="text-warning">
              The widths nearby give different classes ({[...protectedClasses].join(', ')} if fish-bearing): check which
              were measured on this stream.
            </p>
          )}
          <ul className="space-y-1">
            {near.slice(0, MAX_LISTED).map((n) => {
              const inUse = n.width.widthM !== null && recordedWidthM === n.width.widthM
              return (
                <li key={`${n.width.dataset}-${n.width.id}`} data-field-width={n.width.dataset}>
                  <p>{fieldWidthText(n)}</p>
                  {n.classes && (
                    <p className="text-muted-foreground">
                      {n.classes.ifFishOrWatershed} if fish-bearing or in a community watershed, otherwise{' '}
                      {n.classes.ifNeither}
                    </p>
                  )}
                  <div className="flex items-center gap-1">
                    {n.width.widthM !== null && (
                      <Button size="2xs" variant="outline" disabled={inUse} onClick={() => onUse(n.width)}>
                        {inUse ? 'In use as channel width' : `Use ${n.width.widthM} m as channel width`}
                      </Button>
                    )}
                    <a
                      className="underline"
                      href={`${BC_STREAM_SOURCES[n.width.dataset].serviceUrl}/query?${new URLSearchParams({
                        f: 'pjson',
                        objectIds: n.width.id,
                        outFields: BC_STREAM_SOURCES[n.width.dataset].fields,
                        returnGeometry: 'false',
                      })}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Source record
                    </a>
                  </div>
                </li>
              )
            })}
          </ul>
          {near.length > MAX_LISTED && (
            <p className="text-muted-foreground">{near.length - MAX_LISTED} more further from the line.</p>
          )}
        </>
      )}
    </div>
  )
}
