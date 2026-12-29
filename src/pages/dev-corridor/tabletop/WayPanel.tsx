import { ChartNoAxesCombined, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import type { Profile, WayMeasures } from './measures'
import type { Way } from './landmarks'

const metres = (value: number) => value.toLocaleString('en-CA', { maximumFractionDigits: value < 10 ? 1 : 0 }) + ' m'
const area = (value: number) => value.toLocaleString('en-CA', { maximumFractionDigits: 0 }) + ' m²'

export function WayPanel({
  way,
  name,
  measure,
  part,
  section,
  choose,
  open,
}: {
  way: Way
  name: string
  measure: WayMeasures
  part: number
  section: Profile | null
  choose: (part: number) => void
  open: () => void
}) {
  const outline = way.layer === 'building'
  const { pieces, length } = measure
  const mapped = pieces[part]
  const supported = section && section.covered > 0
  return (
    <section className="tt-way" aria-label="Mapped feature">
      <div>
        <a href={'https://www.openstreetmap.org/way/' + way.id} target="_blank" rel="noreferrer">
          {name} <ExternalLink size={12} aria-hidden="true" />
        </a>
        <span>
          {measure.area !== null ? 'Perimeter ' : 'Inside model '}
          {metres(length)}
        </span>
        {measure.area !== null && <span>Footprint {area(measure.area)}</span>}
        {pieces.length > 1 && (
          <StyledSelect
            className="w-40 text-xs"
            aria-label="Mapped section"
            value={String(part)}
            onValueChange={(value) => choose(Number(value))}
          >
            {pieces.map((piece, i) => (
              <option key={i} value={i}>
                Part {i + 1} · {metres(piece.length)}
              </option>
            ))}
          </StyledSelect>
        )}
      </div>
      {outline ? (
        <p>
          {measure.area !== null
            ? 'Horizontal area inside the complete mapped outline.'
            : 'A partial or unverified outline has no area reading.'}
        </p>
      ) : (
        <>
          <div>
            {supported ? (
              <span>
                Ground {section.low.toFixed(1)}–{section.high.toFixed(1)} m ·{' '}
                {section.grade !== null
                  ? (section.grade > 0 ? '+' : '') + section.grade.toFixed(1) + '% mean ground grade'
                  : section.rise === null
                    ? metres(section.covered) + ' of ' + metres(mapped.length) + ' supported'
                    : section.closed
                      ? 'Closed path'
                      : 'Shorter than one terrain cell'}
              </span>
            ) : (
              <span>Ground profile unavailable on this section.</span>
            )}
            {supported && (
              <Button size="xs" variant="outline" touchSize="sm" onClick={open}>
                <ChartNoAxesCombined /> Ground profile
              </Button>
            )}
          </div>
          <p>Elevations follow the terrain in mapped order. Structure heights and road grades are unknown.</p>
        </>
      )}
    </section>
  )
}
