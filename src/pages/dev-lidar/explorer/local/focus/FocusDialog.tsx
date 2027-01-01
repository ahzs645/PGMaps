import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Download, LoaderCircle } from 'lucide-react'
import type { PointSceneHandle } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TabBar } from '@/components/ui/tab-bar'
import { downloadBlob } from '@/lib/download'
import type { Cloud } from '../../cloud'
import type { PlotResponse } from '../../load.worker'
import { OrthophotoDialog } from '../../overlays/OrthophotoDialog'
import { LayersPanel } from '../../LayersPanel'
import { SceneCanvas } from '../../SceneCanvas'
import { ScenePanel } from '../../ScenePanel'
import { ClosePanel, SceneStage } from '../../SceneStage'
import { sceneCsv } from '../../sceneExport'
import { SectionView } from '../../section/SectionView'
import { useScene, type SceneController } from '../../useScene'
import { num } from '../../viewState'
import PotreeWorker from '../potree/potree.worker?worker&inline'
import NazkoWorker from './nazko.worker?worker&inline'
import { detailView, focusRequest, type FocusSource, type FocusWidth } from './source'

type DetailTab = 'points' | 'voxels' | 'surface' | 'section'
interface FocusProps {
  parent: SceneController
  source: FocusSource
  index: number
  close: () => void
}

function DetailScene({ cloud, parent, id }: { cloud: Cloud; parent: SceneController; id: number }) {
  const [initial] = useState(() => detailView(parent, cloud, id))
  const c = useScene(cloud, initial)
  const [profile, setProfile] = useState(false)
  const [panel, togglePanel] = useState(false)
  const [layers, setLayers] = useState(false)
  const [error, setError] = useState('')
  const scene = useRef<PointSceneHandle>(null)
  const select = (tab: DetailTab) => {
    c.updateMode(tab === 'section' ? 'points' : tab)
    if (tab === 'section' && !c.s.filters.section) c.changeSection('y')
    setProfile(tab === 'section')
    togglePanel(false)
  }
  const depth = cloud.local?.potreeDepth ?? 3
  const count = cloud.local?.potreeScanned
  const exportData = () => {
    try {
      setError('')
      downloadBlob(sceneCsv(c, true), 'lidar-' + cloud.size + 'm-' + c.s.mode + '.csv')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export the selected detail.')
    }
  }
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b px-2 py-1.5">
        <TabBar<DetailTab>
          label="Detail view"
          variant="pill"
          stretch
          value={profile ? 'section' : c.s.mode === 'tiles' ? 'points' : c.s.mode}
          onChange={select}
          className="min-w-0 flex-1 max-sm:[&_button]:px-1"
          activeClassName="bg-teal-700 text-white dark:bg-teal-700"
          options={[
            { label: 'Points', value: 'points' },
            { label: 'Voxels', value: 'voxels' },
            { label: 'Surface', value: 'surface' },
            { label: 'Profile', value: 'section' },
          ]}
        />
        <Button
          aria-label="Download detail CSV"
          title="Download detail CSV"
          variant="outline"
          size="sm"
          className="shrink-0 max-sm:w-8"
          onClick={exportData}
        >
          <Download />
          <span className="hidden sm:inline">CSV</span>
        </Button>
      </div>
      {error && (
        <p className="p-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      {profile ? (
        <SectionView c={c} onOpen3D={() => select('points')} />
      ) : (
        <div className="relative flex min-h-0 min-w-0 flex-1">
          {panel && (
            <aside
              aria-label="Detail settings"
              className="flex w-[296px] shrink-0 flex-col border-r bg-background max-md:absolute max-md:inset-0 max-md:z-30 max-md:w-auto"
            >
              <Button
                variant="ghost"
                size="sm"
                className="shrink-0 justify-start border-b"
                onClick={() => togglePanel(false)}
              >
                <ArrowLeft />
                Back to detail
              </Button>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <ScenePanel key={c.s.mode} c={c} onSection={() => select('section')} />
              </div>
            </aside>
          )}
          <SceneStage
            layers={
              layers && (
                <LayersPanel
                  c={c}
                  onStyles={() => togglePanel(true)}
                  onClose={() => setLayers(false)}
                  closeButton={<ClosePanel label="Close layers" onClick={() => setLayers(false)} />}
                />
              )
            }
          >
            <SceneCanvas
              c={c}
              scene={scene}
              panel={panel}
              onPanel={() => togglePanel((v) => !v)}
              layersOpen={layers}
              onLayers={() => setLayers(!layers)}
            />
          </SceneStage>
        </div>
      )}
      <div className="flex shrink-0 flex-wrap justify-between gap-x-3 px-3 py-1.5 text-[11px] leading-snug text-muted-foreground">
        <span>
          <strong className="text-foreground">{num(cloud.ids.length)} returns</strong> · Levels 0–{depth}
          {count ? ' · ' + num(count) + ' read before cropping' : ''}
        </span>
        <span className="max-[480px]:hidden">
          Full-height sample · Independent filters · {cloud.crs ? 'EPSG:' + cloud.crs : 'Local metres'}
        </span>
      </div>
      {c.photoOpen && <OrthophotoDialog c={c} />}
    </>
  )
}

function ReadDetail({
  parent,
  source,
  index,
  width,
}: {
  parent: SceneController
  source: FocusSource
  index: number
  width: FocusWidth
}) {
  const [result, setResult] = useState<PlotResponse | null>(null)
  const { cloud } = parent
  const id = cloud.ids[index]
  useEffect(() => {
    let worker: Worker | undefined
    let cancelled = false
    const finish = (result: PlotResponse) => {
      worker?.terminate()
      if (!cancelled) setResult(result)
    }
    try {
      const request = focusRequest(source, cloud, index, width)
      worker = source.kind === 'potree' ? new PotreeWorker() : new NazkoWorker()
      worker.onmessage = ({ data }: MessageEvent<PlotResponse>) => {
        if ('cloud' in data && (data.cloud.size !== width || !data.cloud.ids.includes(id))) {
          finish({ error: 'The selected return could not be matched in the finer levels.' })
        } else finish(data)
      }
      worker.onerror = () =>
        finish({ error: 'The local reader stopped. Try a smaller square or reopen a complete source.' })
      worker.postMessage(request)
    } catch (e) {
      queueMicrotask(() => finish({ error: e instanceof Error ? e.message : 'Could not start the detail reader.' }))
    }
    return () => {
      cancelled = true
      worker?.terminate()
    }
  }, [cloud, id, index, width, source])

  if (!result)
    return (
      <div className="m-auto flex flex-col items-center gap-3 p-5 text-sm" role="status">
        <LoaderCircle aria-hidden className="size-6 animate-spin text-teal-700" />
        Reading the {width} m square from local files…
      </div>
    )
  if ('error' in result)
    return (
      <div role="alert" className="m-auto max-w-lg space-y-3 p-4 text-sm">
        <h3 className="font-semibold">Finer detail unavailable here</h3>
        <p>{result.error}</p>
        <p className="text-xs text-muted-foreground">
          {width === 10 ? 'Try the smaller 5 m square. ' : ''}Your overview and selected return are unchanged.
        </p>
      </div>
    )
  return <DetailScene parent={parent} cloud={result.cloud} id={id} />
}

export function FocusDialog({ parent, source, index, close }: FocusProps) {
  const [width, setWidth] = useState<FocusWidth>(10)
  const trigger = useRef<HTMLElement | null>(null)
  const { cloud } = parent
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent
        elevated
        variant="sheet"
        showClose={false}
        className="lidar-explorer lidar-focus h-[94dvh] bg-background workspace-sm:max-w-6xl"
        onOpenAutoFocus={() => {
          trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        }}
        onCloseAutoFocus={(e) => {
          if (trigger.current?.isConnected) {
            e.preventDefault()
            trigger.current.focus({ preventScroll: true })
          }
        }}
        onEscapeKeyDown={(e) => {
          // Let the scene clear a pick or ruler on the first Escape, then close normally.
          const active = document.activeElement
          if (active instanceof HTMLCanvasElement && active.closest('[data-inspecting="true"]')) e.preventDefault()
        }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b p-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={close}
            aria-label="Back to overview"
            title="Back to overview"
            className="shrink-0 max-sm:w-8"
          >
            <ArrowLeft />
            <span className="hidden sm:inline">Overview</span>
          </Button>
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate text-sm font-semibold">Finer detail</DialogTitle>
            <DialogDescription className="truncate text-[11px] text-muted-foreground">
              Return {num(cloud.ids[index])} · {source.kind === 'nazko' ? 'Nazko 3794' : 'Local Potree'} · Centre of
              square
            </DialogDescription>
          </div>
          <SegmentedControl<'5' | '10'>
            label="Detail width"
            value={width === 5 ? '5' : '10'}
            size="sm"
            onChange={(value) => setWidth(value === '5' ? 5 : 10)}
            fullWidth={false}
            options={[
              { value: '5', label: '5 m' },
              { value: '10', label: '10 m' },
            ]}
          />
        </div>
        <ReadDetail key={width} parent={parent} source={source} index={index} width={width} />
      </DialogContent>
    </Dialog>
  )
}
