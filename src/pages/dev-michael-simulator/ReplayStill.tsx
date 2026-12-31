import { memo, useEffect, useMemo } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { Images, Maximize2, Minimize2, PanelBottomClose } from 'lucide-react'
import { Picture } from './matching/Picture'
import { Button } from '@/components/ui/button'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { settledSuccess } from '@/lib/state/results'
import { addedAtom, bundledAtom, type Stills } from './state/atlas'
import { replayFrameAtom } from './state/frames'
import { closestTime, references } from './core/observations'
import { clockText } from './core/route'
import type { TripController } from './controller'
import { useClipSize } from './useClipSize'
import { IconButton } from './Dashboard'

type PlayerProps = { driver: TripController; time: number; map: boolean }

const Preview = memo(function Preview({ src, time, large }: { src: string; time: number; large: boolean }) {
  const [frame, read] = useOwnedRun(replayFrameAtom)
  const request = useMemo(() => ({ src, time, width: large ? 1280 : 640 }), [src, time, large])
  useEffect(() => read(request), [request, read])
  const result = settledSuccess(frame)
  const pixels = result?.request === request ? result.pixels : null
  if (!pixels) return <b>{frame._tag === 'Failure' ? 'Still unavailable' : 'Opening still…'}</b>
  return <Picture pixels={pixels} />
})

// A still has its own printed time. Do not extend a distant still across
// an unrecorded interval, even if the ZIP only contains a single frame.
function Still({ driver, time, map, pack }: PlayerProps & { pack: Stills }) {
  const { small, large, show, hide, resize } = useClipSize(map, pack.src)
  const at = closestTime(time, pack.times)
  const key = driver.frameKey
  const ref = references.find((s) => s.time === at && s.key === key) ?? references.find((s) => s.time === at)
  const far = Math.abs(time - at) > 18
  const collapsed = small || far
  const stamp = clockText(at)
  const go = () => driver.frames(at, false, ref?.key)
  return (
    <section
      aria-label="Nearest matched still"
      className={
        'ms-clip ms-still' +
        (large && !collapsed ? ' is-large' : '') +
        (map ? ' on-map' : '') +
        (collapsed ? ' is-tucked' : '')
      }
    >
      {!collapsed && (
        <button
          type="button"
          className="ms-still-image"
          aria-label={'Open matched frame at ' + stamp}
          title={ref?.title}
          onClick={go}
        >
          <Preview src={pack.src} time={at} large={large} />
        </button>
      )}
      <div>
        {collapsed ? (
          <Button
            size="sm"
            touchSize="default"
            aria-label={far ? 'Open nearest frame' : 'Show matched still'}
            variant="ghost"
            onClick={far ? go : show}
          >
            <Images />
            {far ? 'Nearest' : 'Still'} · {stamp}
          </Button>
        ) : (
          <>
            <Button size="sm" variant="ghost" className="ms-stamp" onClick={go} title="Open in Frames">
              Still · {stamp}
            </Button>
            <IconButton action={hide} title="Hide matched still">
              <PanelBottomClose />
            </IconButton>
            <IconButton action={resize} title={large ? 'Shrink matched still' : 'Enlarge matched still'}>
              {large ? <Minimize2 /> : <Maximize2 />}
            </IconButton>
          </>
        )}
      </div>
    </section>
  )
}

export function ReplayStill(props: PlayerProps) {
  const added = useAtomValue(addedAtom)
  const bundled = useAtomValue(bundledAtom)
  const pack = added ?? bundled
  return pack ? <Still {...props} pack={pack} /> : null
}
