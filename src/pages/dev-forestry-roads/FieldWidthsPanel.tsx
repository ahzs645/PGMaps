import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { insetBox } from '@/components/ui/inset-box'
import { cn } from '@/lib/utils'
import { FIELD_WIDTH_NEAR_M, fieldWidthsNear, fieldWidthText } from './fieldWidths'
import { fieldWidthRecordUrl } from './bcStreamData'
import type { ProvincialFieldWidth } from './provincialStreamData'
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
  incomplete,
  recordedWidthM,
  onUse,
}: {
  stream: ContextFeature
  /** The latest provincial query's measured widths; undefined when it did not load them. */
  widths: readonly ProvincialFieldWidth[] | undefined
  incomplete?: boolean
  recordedWidthM: number | null
  onUse: (width: ProvincialFieldWidth) => void
}) {
  const line = stream.geometry.type === 'LineString' ? (stream.geometry.coordinates as Coordinate[]) : null
  const near = useMemo(() => (line && widths ? fieldWidthsNear(line, widths) : []), [line, widths])
  if (!line) return null
  const measured = near.filter((n) => n.classes)
  const protectedClasses = new Set(measured.map((n) => n.classes!.ifFishOrWatershed))
  const values = measured.map((n) => n.width.widthM!)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const summary = values.length ? (min === max ? `${min} m` : `${min}–${max} m`) : 'No width'
  return (
    <div className={cn(insetBox(), 'py-0 text-2xs')} data-testid="road-stream-field-widths">
      {near.length ? (
        <DisclosureRow
          title="Nearby widths"
          summary={summary}
          help={
            <>
              Crews measured these widths within {FIELD_WIDTH_NEAR_M} m of the mapped line. Check the stream and survey
              date before using one. Each record shows the possible classes under FPPR s. 47.
            </>
          }
        >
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
                  <div className="flex flex-wrap items-center gap-2">
                    {n.width.widthM !== null && (
                      <Button size="2xs" variant="outline" disabled={inUse} onClick={() => onUse(n.width)}>
                        {inUse ? 'In use as channel width' : `Use ${n.width.widthM} m as channel width`}
                      </Button>
                    )}
                    {fieldWidthRecordUrl(n.width) && (
                      <a className="underline" href={fieldWidthRecordUrl(n.width)!} target="_blank" rel="noreferrer">
                        Source record
                      </a>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          {near.length > MAX_LISTED && (
            <p className="text-muted-foreground">{near.length - MAX_LISTED} more further from the line.</p>
          )}
        </DisclosureRow>
      ) : (
        <p className="py-2 text-muted-foreground">
          {incomplete
            ? 'Width records incomplete. Measure in the field.'
            : widths
              ? `No PSCIS or FDIS records within ${FIELD_WIDTH_NEAR_M} m. Measure in the field.`
              : 'Load BC streams & evidence to see nearby widths.'}
        </p>
      )}
      {near.some((n) => n.width.fishObserved) && (
        <p className="pb-2 font-medium">A crew saw fish nearby. Verify the stream.</p>
      )}
      {protectedClasses.size > 1 && (
        <p className="pb-2 text-warning">
          Widths suggest {[...protectedClasses].join(' or ')} for fish streams. Check which sites are on this stream.
        </p>
      )}
    </div>
  )
}
