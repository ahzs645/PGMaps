import { useCallback, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SearchInput } from '@/components/ui/map-panels'
import { downloadText } from '@/lib/download'
import { useRead } from '@/lib/state/web/hooks'
import type { WindowComparison, WindowRequest } from '@/lib/photoMatching/windowComparison'
import { windowComparisonAtom } from './state/web'

type Item = WindowComparison[number]
type View = Item['views'][number]
const labels = {
  display: 'Display fits better',
  camera: 'Check camera',
  span: 'Check width',
  shift: 'Check position',
  aligned: 'Width agrees',
  uncertain: 'Inconclusive',
  unresolved: 'Too narrow or clipped',
}
const notes = {
  display:
    'The exposed glass follows the adjusted outline more closely than the original panel. The full panel may extend behind the wall.',
  camera:
    'Several openings shift together without a comparable width change. Recheck the camera against independent corners.',
  span: 'The visible widths consistently differ from the panel. Check adjacent panels, reflections and framing before editing.',
  shift: 'The width is plausible but the centre is displaced. Check the camera and surrounding wall.',
  aligned: 'The visible width and centre broadly agree with the original panel.',
  uncertain: 'No consistent measurement from two separate viewpoints. Check for reflections or obstructions.',
  unresolved: 'A reliable width needs two distinct sides and a cross edge, each at least eight preview pixels long.',
}
const metres = (n: number) => n.toFixed(2) + ' m'

function WindowDetail({
  view,
  pixels,
  show,
}: {
  view: View
  pixels: WindowRequest['frames'][number]['pixels']
  show: boolean
}) {
  const draw = useCallback(
    (node: HTMLCanvasElement | null) => {
      if (node)
        node
          .getContext('2d')
          ?.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0)
    },
    [pixels],
  )
  const points = [...view.original, ...(view.display ?? []), ...(view.measured ?? [])].flat()
  const bounds = (axis: 0 | 1) => {
    const a = points.map((p) => p[axis])
    return [Math.min(...a), Math.max(...a)]
  }
  const [left, right] = bounds(0),
    [top, bottom] = bounds(1)
  const w = Math.min(pixels.width, Math.max(48, (right - left) * 1.55, (bottom - top) * 1.8))
  const h = w * 0.66
  const x = Math.max(0, Math.min(pixels.width - w, (left + right - w) / 2)),
    y = Math.max(0, Math.min(pixels.height - h, (top + bottom - h) / 2))
  const path = (pair: View['original']) => pair.map(([a, b]) => 'M' + a.join(' ') + 'L' + b.join(' ')).join('')
  return (
    <figure className="overflow-hidden rounded-lg border">
      <div className="relative overflow-hidden bg-muted" style={{ aspectRatio: w / h }}>
        <canvas
          width={pixels.width}
          height={pixels.height}
          ref={draw}
          aria-label={'Photo ' + view.photo + ' window detail'}
          className="absolute max-w-none"
          style={{
            width: (100 * pixels.width) / w + '%',
            height: (100 * pixels.height) / h + '%',
            top: (-100 * y) / h + '%',
            left: (-100 * x) / w + '%',
          }}
        />
        {show && (
          <svg
            className="absolute inset-0 size-full"
            viewBox={[x, y, w, h].join(' ')}
            preserveAspectRatio="none"
            fill="none"
            strokeWidth={2}
          >
            <path
              d={path(view.original)}
              className="stroke-sky-300"
              strokeDasharray="5 3"
              vectorEffect="non-scaling-stroke"
            />
            {view.display && (
              <path d={path(view.display)} className="stroke-amber-300" vectorEffect="non-scaling-stroke" />
            )}
            {view.measured && (
              <path
                d={path(view.measured)}
                className="stroke-emerald-400"
                strokeDasharray="2 3"
                strokeWidth={3}
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
        )}
      </div>
      <figcaption className="p-2 text-xs tabular-nums">
        <strong>Photo {view.photo}</strong> ·{' '}
        {view.unresolved ? labels.unresolved : view.width == null ? 'No clear pair' : metres(view.width)}
        {view.originalError != null && (
          <p className="mt-1 text-muted-foreground">
            Mean side error · Revit {view.originalError.toFixed(1)} px
            {view.displayError != null && ' · Display ' + view.displayError.toFixed(1) + ' px'}
          </p>
        )}
      </figcaption>
    </figure>
  )
}

export function WindowComparisonDialog({ request, close }: { request: WindowRequest; close: () => void }) {
  const { data, error } = useRead(windowComparisonAtom(request))
  const [query, setQuery] = useState('')
  const [selection, select] = useState<number>()
  const [show, setShow] = useState(true)
  const priority = Object.keys(labels)
  const items = data
    ?.filter((item) => String(item.id).includes(query.trim()))
    .sort(
      (a, b) =>
        priority.indexOf(a.verdict) - priority.indexOf(b.verdict) || b.photos.length - a.photos.length || a.id - b.id,
    )
  const item = items?.find((i) => i.id === selection) ?? items?.[0]
  return (
    <DialogShell
      title="Compare windows"
      size="xl"
      expandable
      onClose={close}
      subtitle={request.frames.length + ' camera estimates · Visible glass across photos'}
    >
      {error || !items ? (
        <p role="status">{error || 'Comparing visible openings…'}</p>
      ) : !data?.length ? (
        <p role="status">No common window IDs in these views.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[13rem_minmax(0,1fr)]">
          <div className="space-y-2">
            <SearchInput
              icon
              aria-label="Find Revit ID"
              placeholder="Find Revit ID"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery('')}
            />
            <div className="max-h-32 space-y-1 overflow-y-auto md:max-h-[48vh]">
              {items.map((i) => (
                <Button
                  key={i.id}
                  aria-pressed={item === i}
                  size="sm"
                  className="h-auto w-full flex-col items-start gap-0.5 py-1.5"
                  variant={item === i ? 'default' : 'ghost'}
                  onClick={() => select(i.id)}
                >
                  <span>{i.id}</span>
                  <span className="text-xs font-normal">{labels[i.verdict]}</span>
                </Button>
              ))}
            </div>
            <Button
              variant="outline"
              size="xs"
              onClick={() =>
                downloadText(
                  JSON.stringify({ format: 'pgmaps-windows-v1', status: 'needs-review', windows: data }, null, 2),
                  'window-comparison.json',
                  'application/json',
                )
              }
            >
              Save comparisons
            </Button>
          </div>
          {item ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">
                    {item.id} · {labels[item.verdict]}
                  </h3>
                  <p className="text-xs tabular-nums text-muted-foreground">
                    Mapped Revit span {metres(item.originalWidth)}
                    {item.displayWidth != null && ' · Display ' + metres(item.displayWidth)}
                    {item.measuredWidth != null &&
                      item.photos.length > 1 &&
                      ' · Photo median ' + metres(item.measuredWidth)}
                  </p>
                </div>
                <Button size="xs" variant="outline" aria-pressed={show} onClick={() => setShow(!show)}>
                  Show edges
                </Button>
              </div>
              <p className="text-sm">{notes[item.verdict]}</p>
              {show && (
                <p className="flex flex-wrap gap-x-3 text-xs">
                  <span>
                    <b className="text-sky-600 dark:text-sky-300">┄</b> Revit
                  </span>
                  {item.displayWidth != null && (
                    <span>
                      <b className="text-amber-600 dark:text-amber-300">━</b> Display
                    </span>
                  )}
                  <span>
                    <b className="text-emerald-600 dark:text-emerald-400">···</b> Detected
                  </span>
                </p>
              )}
              <div className="grid grid-cols-1 gap-2 workspace-sm:grid-cols-2">
                {item.views.map((v) => (
                  <WindowDetail
                    key={v.photo}
                    view={v}
                    pixels={request.frames.find((f) => f.photo === v.photo)!.pixels}
                    show={show}
                  />
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {item.photos.length} independent measurements. Widths use estimated perspective on the wall. Errors use
                preview pixels. No camera or model is changed.
              </p>
            </div>
          ) : (
            <p>No matching window ID.</p>
          )}
        </div>
      )}
    </DialogShell>
  )
}
