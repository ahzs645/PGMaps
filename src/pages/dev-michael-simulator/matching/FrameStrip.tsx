import { useMemo, useEffect, useRef } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { PhotoRow, type RowPhoto } from '@/components/photo-matching/PhotoRow'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { lastRead } from '@/lib/state/results'
import { stripAtom } from '../state/atlas'
import { keptCamerasAtom } from '../state/frames'
import { clockText } from '../core/route'
import { references } from '../core/observations'
import type { FrameLink } from './links'
import { Picture } from './Picture'

export function useStrip(times: number[], src: string, scale: number) {
  const [list, read] = useOwnedRun(stripAtom)
  const requests = useMemo(() => times.map((t) => ({ src, time: t * scale, width: 128 })), [times, src, scale])
  useEffect(() => {
    if (src) read(requests)
  }, [requests, read, src])
  return lastRead(list).data
}

export function FrameStrip({
  times,
  time,
  go,
  src,
  scale,
  links,
}: {
  times: number[]
  time: number
  go: (t: number) => void
  src: string
  scale: number
  links: readonly FrameLink[]
}) {
  const kept = useAtomValue(keptCamerasAtom)
  const index = times.indexOf(time)
  const first = Math.max(0, Math.min(index - 6, times.length - 14))
  const windowTimes = useMemo(() => times.slice(first, first + 14), [times, first])
  const data = useStrip(windowTimes, src, scale)
  const photos: RowPhoto[] = windowTimes.map((t) => {
    const actual = t * scale
    const pixels = data?.find((item) => item?.request.src === src && item.request.time === actual)?.pixels
    const ref = references.find((a) => a.time === t)
    const title = clockText(t) + ' · ' + (ref?.title ?? 'Trip frame')
    const done = kept.some((k) => k.src === src && k.time === t) || links.some((a) => a.time === t)
    return {
      id: String(t),
      title,
      label: 'View ' + title,
      badge: clockText(t),
      tone: done ? 'done' : ref?.kind === 'site' ? 'ready' : ref?.kind === 'area' ? 'help' : 'idle',
      picture: pixels ? <Picture pixels={pixels} /> : <span aria-hidden className="mf-thumb" />,
    }
  })
  const holder = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const active = holder.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    const strip = active?.closest('ol')
    if (!active || !strip) return
    const button = active.getBoundingClientRect()
    const bounds = strip.getBoundingClientRect()
    if (button.right > bounds.right - 2 || button.left < bounds.left + 2)
      strip.scrollLeft += button.x + button.width / 2 - bounds.x - bounds.width / 2
  }, [time])
  return (
    <div className="min-w-0" ref={holder}>
      <PhotoRow className="mf-strip" photos={photos} activeId={String(time)} onOpen={(id) => go(Number(id))} />
    </div>
  )
}
