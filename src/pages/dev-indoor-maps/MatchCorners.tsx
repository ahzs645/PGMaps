import { useMemo, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { TextButton } from '@/components/ui/text-button'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { SourceImagePane } from '../dev-georeference/SourceImagePane'
import { ReferencePane } from '../dev-georeference/ReferencePane'
import { saveLocalDraft, type LocalDraft } from '../dev-georeference/drafts'
import type { LoadedSource } from '../dev-georeference/sources'
import type { ControlPair, Coordinate, GeoreferenceProject, Pixel } from '../dev-georeference/model'
import type { MapQuadCoordinates } from '@/components/ui/map-layers'
import type { Outline } from './campus'
import { cityLines, extent, fitCampus, original, pixel } from './alignment'

function frameCorners(forward: (p: Pixel) => Coordinate): MapQuadCoordinates {
  const { width, height } = original.source
  return [
    forward([-0.5, -0.5]),
    forward([width - 0.5, -0.5]),
    forward([width - 0.5, height - 0.5]),
    forward([-0.5, height - 0.5]),
  ]
}

function sourceImage({ positions, indices, labels }: Outline): LoadedSource {
  const descriptor = original.source
  const canvas = document.createElement('canvas')
  canvas.width = descriptor.width
  canvas.height = descriptor.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.translate(0.5, 0.5)
  ctx.fillStyle = ctx.strokeStyle = '#087e80'
  ctx.lineWidth = 1
  // Rasterize the same public shell used by the map, preserving all gaps.
  for (let i = 0; i < indices.length; i += 3) {
    ctx.beginPath()
    for (let j = i; j < i + 3; j++) {
      const k = indices[j] * 3
      ctx.lineTo(...pixel(positions[k], positions[k + 2]))
    }
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  ctx.fillStyle = 'white'
  ctx.font = 'bold 42px system-ui'
  ctx.textAlign = 'center'
  for (const [label, x, , z] of labels) ctx.fillText(label, ...pixel(x / 1000, z / 1000))
  const { forward } = fitCampus(original)
  const corners = frameCorners(forward)
  const [[west, south], [east, north]] = extent(corners)
  return {
    descriptor,
    canvas,
    imageUrl: canvas.toDataURL(),
    title: 'UNBC public campus outline',
    placement: { corners, bounds: [west, south, east, north], pixelToCoordinate: forward },
  }
}

export function MatchCorners({
  drawing,
  project,
  revision,
  onClose,
  onApply,
}: {
  drawing: Outline
  project: GeoreferenceProject
  revision: string | null
  onClose: () => void
  onApply: (draft: LocalDraft) => void
}) {
  const source = useMemo(() => sourceImage(drawing), [drawing])
  const [points, setPoints] = useState(project.points)
  const [pending, setPending] = useState<Pixel | null>(null)
  const [selectedId, select] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const selected = points.find((p) => p.id === selectedId)
  const { fit, error, preview } = useMemo(() => {
    try {
      const fit = fitCampus({ ...original, points })
      // A similarity transform maps the four image edges exactly without resampling.
      const coordinates = frameCorners(fit.forward)
      return { fit, error: '', preview: { canvas: source.canvas, coordinates } }
    } catch (e) {
      return { fit: null, preview: null, error: e instanceof Error ? e.message : 'Check the matching points.' }
    }
  }, [points, source])
  function change(id: string, patch: Partial<ControlPair>) {
    setPoints((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch, provenance: undefined } : p)))
  }
  function pair(coordinate: Coordinate) {
    if (!pending) return
    const id = crypto.randomUUID()
    setPoints([...points, { id, pixel: pending, coordinate, role: 'control', enabled: true }])
    select(id)
    setPending(null)
  }
  function apply() {
    try {
      const draft = saveLocalDraft(localStorage, { ...original, points }, revision)
      void keepStoragePersistent()
      onApply(draft)
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'Unable to save the alignment in this browser.')
    }
  }
  const shared = { source, points, selectedId, onSelect: select }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent elevated className="max-h-[96dvh] w-[97vw] max-w-6xl overflow-y-auto p-4">
        <DialogHeader className="pr-8">
          <DialogTitle>Match UNBC corners</DialogTitle>
          <DialogDescription>
            Pick a corner on the teal model, then the same corner on the gold City outline. Drag numbered points to
            refine them. Blue points set the fit. Amber points check it.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {fit && (
            <span role="status" className="font-medium tabular-nums">
              {fit.stats.control.count} controls · {fit.stats.control.groundMetres.rmse?.toFixed(2)} m RMS
              {fit.stats.check.count > 0 &&
                ' · ' + fit.stats.check.count + ' checks · ' + fit.stats.check.groundMetres.rmse?.toFixed(2) + ' m RMS'}
            </span>
          )}
          {pending ? (
            <TextButton onClick={() => setPending(null)}>Cancel new pair</TextButton>
          ) : (
            selected && (
              <>
                <span>Pair {points.indexOf(selected) + 1}</span>
                <TextButton
                  onClick={() => change(selected.id, { role: selected.role === 'check' ? 'control' : 'check' })}
                >
                  {selected.role === 'check' ? 'Use as control' : 'Use as check'}
                </TextButton>
                <TextButton
                  onClick={() => {
                    setPoints(points.filter((p) => p.id !== selected.id))
                    select(null)
                  }}
                >
                  Remove pair
                </TextButton>
              </>
            )
          )}
        </div>
        <div className="grid min-w-0 gap-3 md:grid-cols-2">
          <SourceImagePane
            {...shared}
            pending={pending}
            onPick={setPending}
            onMove={(id, pixel) => change(id, { pixel })}
          />
          <ReferencePane
            {...shared}
            referenceLines={cityLines}
            armed={!!pending}
            onPick={pair}
            fit={fit}
            preview={preview}
            onMove={(id, coordinate) => change(id, { coordinate })}
          />
        </div>
        {(error || problem) && (
          <p className="text-sm text-destructive" role="alert">
            {error || problem}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <TextButton
            onClick={() => {
              setPoints(original.points)
              select(null)
              setPending(null)
              setProblem('')
            }}
          >
            Reset to original
          </TextButton>
          <span className="ml-auto text-xs text-muted-foreground">Saved in this browser only</span>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!fit || !!pending} onClick={apply}>
            Save alignment
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
