import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PhotoRow, type RowPhoto } from '@/components/photo-matching/PhotoRow'
import { SpotCrop } from '@/components/photo-matching/SpotCrop'
import { Button } from '@/components/ui/button'
import { FORM_ROW_INPUT_CLASS, StyledSelect } from '@/components/ui/form-field'
import { clockText } from '../core/route'
import type { XY } from '../core/observations'
import { exactTime } from './camera'
import { useStrip } from './FrameStrip'
import { Picture } from './Picture'
import { byDistance, type Spot } from './spots'
import './spotStrip.css'

const distance = (d: number) =>
  d < 1 ? 'At search point' : d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(d > 10000 ? 0 : 1) + ' km'
const markTime = (t: number) => (Number.isInteger(t) ? clockText(t) : exactTime(t))
const pageSize = 8

/** Repeated visits share a subject pin, even when the film cuts to a
 * different stop. Keep the mark's key as several can share one still. */
export function SpotStrip({
  spots,
  active,
  selected,
  origin,
  search,
  clues,
  src,
  scale,
  go,
  journal = false,
}: {
  spots: readonly Spot[]
  active: string
  selected: string
  origin: XY
  search: XY | null
  journal?: boolean
  clues: boolean
  src: string
  scale: number
  go: (time: number, key: string) => void
}) {
  const [lng, lat] = search ?? origin
  const nearby = useMemo(() => byDistance(spots, [lng, lat]), [spots, lng, lat])
  const chosen = nearby.find(({ spot }) => spot.id === active)
  const current = chosen ?? nearby[0]
  const spot = current?.spot
  const hits = spot?.hits
  const row = hits?.findIndex((hit) => hit.key === selected) ?? -1
  const [cursor, move] = useState<{ page: number; key: string } | null>(null)
  const page = cursor?.key === selected ? cursor.page : Math.max(0, Math.floor(row / pageSize))
  const turn = (page: number) => move({ page, key: selected })
  const lastPage = Math.max(0, Math.ceil((hits?.length ?? 0) / pageSize) - 1)
  const start = Math.min(page, lastPage) * pageSize
  const times = useMemo(() => [...new Set(hits?.slice(start, start + pageSize).map((hit) => hit.time))], [hits, start])
  const frames = useStrip(times, src, scale)
  const options = useMemo(
    () =>
      nearby.map(({ spot: { id, hits, graphicOnly }, metres }) => {
        const place = hits[0].place
        const count = new Set(hits.map((h) => h.time)).size
        return {
          value: id,
          label:
            place +
            ' · ' +
            count +
            (count === 1 ? ' frame' : ' frames') +
            (search ? ' · ' + distance(metres) : '') +
            (graphicOnly ? ' · Map or caption' : ''),
          searchText: [place, ...hits.flatMap((h) => [h.title, markTime(h.time), h.label, h.place])].join(' '),
        }
      }),
    [nearby, search],
  )
  if (!hits?.length) return <p>No matching pins for the available stills.</p>
  const items = hits.slice(start, start + pageSize)
  const photos: RowPhoto[] = items.map((hit) => {
    const pixels = frames?.find((f) => f?.request.src === src && f.request.time === hit.time * scale)?.pixels
    const title = markTime(hit.time) + ' · ' + hit.title + ' · ' + hit.label
    return {
      id: hit.key,
      label: 'View ' + title,
      title,
      tone: hit.kind === 'personal' ? 'done' : hit.kind === 'area' || hit.kind === 'graphic' ? 'help' : 'ready',
      picture: (
        <span className="mf-spot-cell">
          {pixels && (
            <SpotCrop x={hit.x / 100} y={hit.y / 100} width={pixels.width} height={pixels.height} share={0.53}>
              <Picture pixels={pixels} />
            </SpotCrop>
          )}
          <span className="mf-spot-text">
            <b>{markTime(hit.time)}</b>
            <span>{hit.title}</span>
            <small>{hit.label}</small>
          </span>
        </span>
      ),
    }
  })
  return (
    <section className={journal ? 'mf-spot-strip for-journal' : 'mf-spot-strip'} aria-label="Frames at this pin">
      <div className="mf-spot-toolbar">
        <StyledSelect
          aria-label="Choose a subject pin"
          options={options}
          value={spot.id}
          className={FORM_ROW_INPUT_CLASS + ' min-w-0 flex-1'}
          searchable
          searchPlaceholder="Find a place or detail"
          onValueChange={(id) => {
            const hit = spots.find((s) => s.id === id)?.hits[0]
            if (hit) go(hit.time, hit.key)
          }}
        />
        {!journal && (
          <p>
            {clues
              ? 'These pins have only a map or caption in the reference set.'
              : 'Select a pin or click the map to find the nearest marked frames.'}
          </p>
        )}
        {lastPage > 0 && (
          <div className="flex items-center gap-1">
            <Button
              size="icon-xs"
              aria-label="Previous marks"
              variant="outline"
              disabled={!start}
              onClick={() => turn(start / pageSize - 1)}
            >
              <ChevronLeft />
            </Button>
            <span>
              {start + 1}–{start + items.length} / {hits.length}
            </span>
            <Button
              size="icon-xs"
              aria-label="Next marks"
              variant="outline"
              disabled={start === lastPage * pageSize}
              onClick={() => turn(start / pageSize + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
      <PhotoRow
        wrap={journal}
        className="mf-spot-row"
        photos={photos}
        activeId={selected}
        onOpen={(id) => {
          const hit = hits.find((h) => h.key === id)
          if (hit) go(hit.time, hit.key)
        }}
      />
    </section>
  )
}
