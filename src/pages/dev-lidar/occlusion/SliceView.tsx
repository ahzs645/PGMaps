import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { MapSwatch } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { classes, sliceCell, type Plot } from './plot'

const palette = classes.map(({ color }) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)))
const coordinate = (plot: Plot, axis: number, cell: number) => (plot.origin[axis] + (cell + 0.5) * plot.size).toFixed(3)

function Slice({ plot, plan }: { plot: Plot; plan: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [width, ny, nz] = plot.shape
  const height = plan ? ny : nz
  const depth = plan ? nz : ny
  const [slice, setSlice] = useState(() => Math.floor(depth * (plan ? 0.32 : 0.5)))
  const [probe, setProbe] = useState('')
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const pixels = ctx.createImageData(width, height)
    for (let row = 0; row < height; row++) {
      let index = sliceCell(plot, plan, slice, 0, row)
      for (let col = 0; col < width; col++) {
        const dest = 4 * (row * width + col)
        pixels.data.set(palette[plot.cells[index++]], dest)
        pixels.data[dest + 3] = 255
      }
    }
    ctx.putImageData(pixels, 0, 0)
  }, [plot, plan, slice, width, height])

  const inspect = (event: PointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const col = Math.floor(((event.clientX - bounds.left) * width) / bounds.width)
    const row = Math.floor(((event.clientY - bounds.top) * height) / bounds.height)
    if (col < 0 || col >= width || row < 0 || row >= height) return
    const index = sliceCell(plot, plan, slice, col, row)
    const xyz = [col, Math.floor(index / width) % ny, Math.floor(index / (width * ny))]
    setProbe(classes[plot.cells[index]].label + ' · XYZ ' + xyz.map((c, i) => coordinate(plot, i, c)).join(', ') + ' m')
  }
  return (
    <>
      <div className="flex min-h-0 flex-1 items-center justify-center bg-muted/40 [container-type:size]">
        <canvas
          ref={canvas}
          width={width}
          height={height}
          aria-label="Classified voxel slice"
          className="cursor-crosshair [image-rendering:pixelated]"
          style={{ width: 'min(100cqw, ' + (100 * width) / height + 'cqh)' }}
          onPointerDown={inspect}
          onPointerMove={inspect}
        />
      </div>
      <div className="space-y-3 border-t px-4 py-3 text-xs">
        <div className="flex flex-wrap justify-between gap-1 text-muted-foreground">
          <span>
            X × {plan ? 'Y' : 'Z'} · {width * plot.size} × {height * plot.size} m
          </span>
          <span className="tabular-nums">{probe || 'Point to a voxel for its class and coordinates.'}</span>
        </div>
        <NumericRangeField
          label={plan ? 'Height (Z)' : 'Section (Y)'}
          display={coordinate(plot, plan ? 2 : 1, slice) + ' m'}
          value={slice}
          min={0}
          max={depth - 1}
          step={1}
          disabled={depth === 1}
          onChange={(v) => {
            setSlice(v)
            setProbe('')
          }}
        />
      </div>
    </>
  )
}

export function SliceView({ plot }: { plot: Plot }) {
  const [mode, setMode] = useState<'section' | 'plan'>('section')
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3 max-md:pt-[var(--pgmaps-toolbar-top)]">
        <SegmentedControl
          label="Voxel view"
          value={mode}
          onChange={setMode}
          fullWidth={false}
          options={[
            { value: 'section', label: 'Cross-section' },
            { value: 'plan', label: 'Plan view' },
          ]}
        />
        <div className="flex flex-wrap gap-3 text-xs">
          {classes.map((c) => (
            <span key={c.label} className="flex items-center gap-1" title={c.meaning}>
              <MapSwatch color={c.color} />
              {c.label}
            </span>
          ))}
        </div>
      </div>
      <Slice key={mode} plot={plot} plan={mode === 'plan'} />
    </>
  )
}
