import { useCallback, useEffect, useRef, useState } from 'react'
import { FileInput, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileDropTarget } from '@/components/ui/file-drop-target'
import { StyledSelect } from '@/components/ui/form-field'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { CRS_OPTION_GROUPS, epsgCode, isMetricCrs } from '@/lib/geo/projectedCrs'
import { describePotree, potreeFiles, type PotreeFiles, type PotreeOptions } from './potree/header'
import { registerPotree } from './focus/source'
import PotreeWorker from './potree/potree.worker?worker&inline'
import { useImportSession } from '../../imports/session'
import { num } from '../viewState'
import { SELECT } from '../DisplayControls'
import type { Cloud } from '../cloud'
import { workerDetail } from './detail/client'
import type { OpenReply } from './detail/serve'
import { registerDetail } from './detail/source'
import { describeFile, LOCAL_DRAW_LIMIT, type FileOptions } from './localCloud'
import LocalWorker from './local.worker?worker&inline'
import wasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url'

type Details = Awaited<ReturnType<typeof describeFile>>

type PotreeInfo = { files: PotreeFiles; details: Awaited<ReturnType<typeof describePotree>> }
export type PointFormat = 'las' | 'potree'
export function OpenLocalPlot({
  onOpen,
  onClose,
  initialFormat = 'las',
}: {
  onOpen: (cloud: Cloud) => void
  onClose: () => void
  initialFormat?: PointFormat
}) {
  const [format, setFormat] = useState<PointFormat>(initialFormat)
  const [potree, setPotree] = useState<PotreeInfo | null>(null)
  const [depth, setDepth] = useState(0)
  const [groundId, setGroundId] = useState<0 | -1>(0)
  const [projection, setProjection] = useState('')
  const [vertical, setVertical] = useState('')
  const folder = format === 'potree'
  const readyToDecode = !!potree && !!vertical && !!projection
  const point = useImportSession().point
  const [selected, setSelected] = useState<{ file: File; details: Details } | null>(null)
  const [options, setOptions] = useState<FileOptions>({ normalized: false })
  const [message, setMessage] = useState('')
  const [phase, setPhase] = useState<'idle' | 'metadata' | 'decoding'>('idle')
  const busy = phase === 'decoding'
  const input = useRef<HTMLInputElement>(null)
  const job = useRef<Worker | null>(null)
  const reading = useRef(0)
  // Invalidate queued replies before releasing the worker or changing files.
  const invalidate = useCallback(() => {
    const epoch = ++reading.current
    const worker = job.current
    job.current = null
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null
      worker.terminate()
    }
    return epoch
  }, [])
  useEffect(
    () => () => {
      invalidate()
    },
    [invalidate],
  )
  // PanelDialog defers onClose until its exit animation finishes.
  const onOpenEffect = useCallback(
    (open: boolean) => {
      if (!open) invalidate()
    },
    [invalidate],
  )
  const close = () => {
    invalidate()
    onClose()
  }
  async function inspectPotree(inputFiles: FileList | File[]) {
    if (!inputFiles.length) return
    const epoch = invalidate()
    setPhase('metadata')
    setPotree(null)
    setMessage('')
    setVertical('')
    setDepth(0)
    setGroundId(0)
    try {
      const files = potreeFiles(inputFiles)
      const details = await describePotree(files)
      if (epoch !== reading.current) return
      setProjection(details.epsg ? 'EPSG:' + details.epsg : '')
      // The finest whole levels that stay as light as an ordinary plot. The rest loads on zoom.
      setDepth(
        Math.max(
          0,
          details.levels.findLastIndex(({ points }) => points <= LOCAL_DRAW_LIMIT),
        ),
      )
      setPotree({ files, details })
    } catch (error) {
      if (epoch === reading.current)
        setMessage(error instanceof Error ? error.message : 'Unable to inspect this Potree source.')
    } finally {
      if (epoch === reading.current) setPhase('idle')
    }
  }
  async function inspect(file?: File) {
    if (!file) return
    const epoch = invalidate()
    setPhase('metadata')
    setSelected(null)
    setMessage('')
    try {
      const details = await describeFile(file)
      if (epoch !== reading.current) return
      setOptions({ normalized: false })
      setSelected({ file, details })
    } catch (error) {
      if (epoch === reading.current) setMessage(error instanceof Error ? error.message : 'Unable to read the file.')
    } finally {
      if (epoch === reading.current) setPhase('idle')
    }
  }
  const start = () => {
    if (phase !== 'idle' || job.current || (folder ? !readyToDecode : !selected)) return
    const epoch = invalidate()
    setPhase('decoding')
    setMessage('')
    const stop = (error: string) => {
      if (epoch !== reading.current) return false
      invalidate()
      setMessage(error)
      setPhase('idle')
      return true
    }
    try {
      let settings: PotreeOptions | undefined
      const worker = folder ? new PotreeWorker() : new LocalWorker()
      job.current = worker
      worker.onerror = () => stop('The decoder could not start. Try a smaller valid file.')
      worker.onmessageerror = () => stop('The decoded points could not be received. Try a smaller file.')
      worker.onmessage = ({ data }: MessageEvent<OpenReply>) => {
        if ('error' in data) return stop(data.error)
        if (epoch !== reading.current) return
        if (data.detail) {
          // This worker holds the rest of the returns, so it now belongs to the plot and ends with it.
          job.current = null
          registerDetail(data.cloud, workerDetail(worker, data.detail))
        }
        stop('')
        if (settings && potree?.details.levels[depth].hasChildren) registerPotree(data.cloud, potree.files, settings)
        onOpen(data.cloud)
      }
      if (folder && potree) {
        settings = {
          normalized: vertical === 'height',
          depth,
          groundId,
          ...(projection === 'local' ? { localMetres: true } : { epsg: epsgCode(projection) ?? undefined }),
        }
        worker.postMessage({ files: potree.files, options: settings })
      } else if (selected)
        worker.postMessage({ file: selected.file, options, wasmUrl: new URL(wasmUrl, document.baseURI).href })
    } catch (error) {
      stop(error instanceof Error ? error.message : 'The decoder could not start.')
    }
  }
  const field = (name: 'segment' | 'extra', label: string) => (
    <label className="flex min-w-0 flex-col gap-1">
      {label}
      <StyledSelect
        className={SELECT}
        value={options[name] ?? ''}
        onChange={(e) => setOptions({ ...options, [name]: e.target.value === '' ? undefined : Number(e.target.value) })}
      >
        <option value="">None</option>
        {selected?.details.fields.map((f) => (
          <option value={f.offset} key={f.offset}>
            {f.name}
          </option>
        ))}
      </StyledSelect>
    </label>
  )
  return (
    <PanelDialog
      title="Open a point cloud"
      subtitle="Local to this tab · No upload"
      onOpenEffect={onOpenEffect}
      onClose={close}
      bodyClassName="space-y-4 text-sm leading-relaxed"
      size="md"
    >
      <SegmentedControl<PointFormat>
        label="File type"
        value={format}
        onChange={(kind) => {
          if (kind === format) return
          invalidate()
          setSelected(null)
          setPotree(null)
          setPhase('idle')
          setFormat(kind)
          setMessage('')
        }}
        options={[
          { value: 'las', label: 'LAS / LAZ' },
          { value: 'potree', label: 'Potree 2' },
        ]}
      />
      {folder ? (
        <>
          <p>
            Choose three files from one Potree 2 folder, of any size. The plot opens with its top levels, and the other
            returns load from your disk as you zoom in.
          </p>
          <FileDropTarget
            onFiles={(files) => void inspectPotree(files)}
            disabled={busy}
            label="Drop the three Potree files together"
          >
            <input
              type="file"
              hidden
              multiple
              ref={input}
              accept=".bin,.json"
              aria-label="Potree 2 files"
              onChange={(e) => {
                if (e.currentTarget.files) void inspectPotree(e.currentTarget.files)
                e.currentTarget.value = ''
              }}
            />
            <Button
              variant="outline"
              size="lg"
              className="min-h-16 w-full border-dashed"
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              <FileInput />
              Choose or drop three files
            </Button>
            <p className="mt-1.5 text-center text-xs text-muted-foreground">
              metadata.json · hierarchy.bin · octree.bin
            </p>
          </FileDropTarget>
          {potree && (
            <fieldset disabled={busy} className="space-y-3">
              <div className="rounded-md bg-muted p-3">
                <strong className="block break-words">{potree.details.name}</strong>
                {num(potree.details.levels[depth].points)} of {num(potree.details.points)} returns ·{' '}
                {potree.details.encoding} · {potree.details.attributes.length} source fields
              </div>
              {potree.details.encoding !== 'BROTLI' && (
                <p className="text-xs text-muted-foreground">
                  Use a complete export. Gaps in a partially copied uncompressed file can look like valid points at the
                  coordinate origin.
                </p>
              )}
              {potree.details.levels.length > 1 && (
                <div className="space-y-1">
                  <label className="block space-y-1">
                    Overview depth
                    <StyledSelect
                      className={SELECT + ' w-full'}
                      value={depth}
                      onChange={(e) => setDepth(Number(e.target.value))}
                    >
                      {potree.details.levels.map((level) => (
                        <option value={level.depth} key={level.depth}>
                          {level.depth === 0 ? 'Root only' : 'Levels 0–' + level.depth} · {num(level.points)} returns
                        </option>
                      ))}
                    </StyledSelect>
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Counts, grids and profiles use the overview. It can hold 750,000 returns and 64 MiB. Deeper levels
                    load as you zoom in.
                  </p>
                </div>
              )}
              <label className="block space-y-1">
                Horizontal coordinates
                <StyledSelect
                  className={SELECT + ' w-full'}
                  value={projection}
                  disabled={!!potree.details.epsg}
                  onChange={(e) => setProjection(e.target.value)}
                >
                  <option value="">Select the source CRS…</option>
                  <option value="local">Local X and Y in metres · no map</option>
                  {CRS_OPTION_GROUPS.map((group) => (
                    <optgroup label={group.label} key={group.label}>
                      {group.options
                        .filter((o) => isMetricCrs(epsgCode(o.value) ?? 0))
                        .map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </StyledSelect>
              </label>
              <label className="block space-y-1">
                Vertical reference
                <StyledSelect
                  className={SELECT + ' w-full'}
                  value={vertical}
                  onChange={(e) => setVertical(e.target.value)}
                >
                  <option value="">Identify the source Z values…</option>
                  <option value="source">Source elevation in metres</option>
                  <option value="height">Normalized height above ground in metres</option>
                </StyledSelect>
              </label>
              {potree.details.hasInstances && (
                <div className="space-y-1">
                  <label className="block space-y-1">
                    Unassigned segment IDs
                    <StyledSelect
                      className={SELECT + ' w-full'}
                      value={groundId}
                      onChange={(e) => setGroundId(e.target.value === '-1' ? -1 : 0)}
                    >
                      <option value="0">Zero and negative IDs</option>
                      <option value="-1">Only negative IDs (zero is valid)</option>
                    </StyledSelect>
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Match the ground ID used during conversion. Choose only negative IDs for a ground ID of −1. This
                    applies to all models.
                  </p>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                {projection === 'local'
                  ? 'Local metres disable geographic overlays. '
                  : !potree.details.epsg
                    ? 'Projection is missing. Use the survey record to confirm the CRS. '
                    : ''}
                {vertical === 'source' ? 'The lowest included Z will be used as zero for display. ' : ' '}
                Withheld points are excluded. Existing prediction fields can be displayed. No tree model runs on this
                file.
              </p>
            </fieldset>
          )}
        </>
      ) : (
        <>
          <p>
            Use a BC Albers or UTM file with XYZ in metres. LAS and LAZ files can hold up to 10 million returns and 512
            MiB once decompressed. COPC files (.copc.laz) open at any size. For EPT, use Import &amp; data.
          </p>
          <FileDropTarget onFiles={(files) => void inspect(files[0])} disabled={busy} label="Drop a LAS or LAZ file">
            <input
              hidden
              type="file"
              ref={input}
              accept=".las,.laz"
              aria-label="LAS or LAZ point file"
              onChange={(e) => {
                void inspect(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <Button
              variant="outline"
              size="lg"
              className="min-h-16 w-full border-dashed"
              onClick={() => input.current?.click()}
              disabled={busy}
            >
              <FileInput /> Choose or drop a LAS or LAZ file
            </Button>
            {point?.kind === 'file' && point.file && (
              <Button
                variant="secondary"
                className="mt-2 w-full"
                disabled={busy}
                onClick={() => void inspect(point.file)}
              >
                <span className="truncate">From Import &amp; data · {point.name}</span>
              </Button>
            )}
          </FileDropTarget>
          {selected && (
            <fieldset disabled={busy} className="space-y-3">
              <div className="rounded-md bg-muted p-3">
                <strong className="block break-words">{selected.file.name}</strong>
                {num(selected.details.points)} returns · EPSG:{selected.details.epsg} · Format {selected.details.format}
                {selected.details.copc && ' · COPC'}
              </div>
              <SegmentedControl
                label="Vertical reference"
                value={options.normalized ? 'height' : 'source'}
                onChange={(v) => setOptions({ ...options, normalized: v === 'height' })}
                options={[
                  { value: 'source', label: 'Source elevation' },
                  { value: 'height', label: 'Normalized height' },
                ]}
              />
              <p className="text-xs text-muted-foreground">
                {options.normalized
                  ? 'Choose this only if source Z already represents metres above ground.'
                  : 'Relative Z starts at the lowest non-withheld return. Source elevations remain available. No ground model is assumed.'}
              </p>
              {selected.details.fields.length > 0 && (
                <>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {field('extra', 'Extra colour attribute')}
                    {field('segment', 'Tree ID field')}
                  </div>
                  {options.segment !== undefined && (
                    <label className="flex items-center justify-between gap-2 text-xs">
                      Unassigned ID
                      <StyledSelect
                        className={SELECT}
                        value={options.noTree ?? ''}
                        onChange={(e) =>
                          setOptions({ ...options, noTree: e.target.value === '' ? undefined : Number(e.target.value) })
                        }
                      >
                        <option value="">Use all valid IDs</option>
                        <option value="0">0</option>
                        <option value="-1">−1</option>
                      </StyledSelect>
                    </label>
                  )}
                </>
              )}
              <p className="text-xs text-muted-foreground">
                Withheld points are excluded. Above {num(LOCAL_DRAW_LIMIT)} returns the plot opens with{' '}
                {selected.details.copc ? 'the top levels of the file' : 'a repeatable sample'}, and the rest loads as
                you zoom in. Counts, grids and profiles use what it opens with. File contents stay on this device.
              </p>
            </fieldset>
          )}
        </>
      )}
      {phase === 'metadata' && (
        <p role="status" className="flex items-center gap-2 text-muted-foreground">
          <LoaderCircle aria-hidden className="size-4 animate-spin" />
          {folder ? 'Checking Potree metadata and available levels…' : 'Reading LAS or LAZ metadata…'}
        </p>
      )}
      {message && (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button disabled={(folder ? !readyToDecode : !selected) || phase !== 'idle'} onClick={start}>
          {busy ? (
            <>
              <LoaderCircle aria-hidden className="animate-spin" />
              <span role="status">Reading points…</span>
            </>
          ) : (
            'Open in 3D'
          )}
        </Button>
      </div>
    </PanelDialog>
  )
}
