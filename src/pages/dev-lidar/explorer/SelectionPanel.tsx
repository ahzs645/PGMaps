import { useMemo } from 'react'
import { Crosshair, MoveRight, ScanSearch, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { VoxelColumn } from './columns/VoxelColumn'
import { valueText } from './attributes'
import { pointAt, type Cloud } from './cloud'
import { ACTION } from './DisplayControls'
import { returnColumn } from './returnColumn'
import { metricDistance } from './sceneData'
import { StackValues } from './rasters/StackReading'
import type { RasterStack } from './rasters/useRasterStack'
import type { SceneController } from './useScene'
import { num } from './viewState'

function SurveyColumn({ cloud, index }: { cloud: Cloud; index: number }) {
  const column = useMemo(() => returnColumn(cloud, index), [cloud, index])
  if (!column) return null
  const { step, cell } = column
  const counts = cell?.counts
  return (
    <section aria-label="Full survey voxel column" className="my-1 border-y py-1.5 text-[11px] leading-4 tabular-nums">
      <div className="flex flex-wrap justify-between gap-x-1">
        <h4 className="font-semibold">Full survey · {num(step, 3)} m grid</h4>
        {cell && (
          <span className="text-muted-foreground">
            Col {cell.column} · Row {cell.row}
          </span>
        )}
      </div>
      {counts ? (
        <>
          <p>
            {num(counts.returns)} {counts.returns === 1 ? 'return' : 'returns'} · {num(counts.cubes)} occupied{' '}
            {counts.cubes === 1 ? 'cube' : 'cubes'}
          </p>
          <p className="text-muted-foreground">Loaded sample linked by location only.</p>
        </>
      ) : (
        <p className="text-muted-foreground">
          {cell ? 'No published counts for this column.' : 'Sample location outside the survey grid.'}
        </p>
      )}
    </section>
  )
}

export function SelectionPanel({
  c,
  onRefine,
  needsSurvey,
  rasters,
}: {
  c: SceneController
  /** Visible raster sheets, read at the position of the picked return. */
  rasters?: RasterStack
  onRefine?: (index: number) => void
  needsSurvey?: boolean
}) {
  const { cloud, s, model, picked, selectedCell, grid, channel } = c
  const i = s.mode === 'points' ? picked : null
  if (i === null && selectedCell === null && c.ruler === null) return null
  const rows: [string, string][] = []
  const point = i !== null ? pointAt(cloud, i) : null
  const cell = selectedCell !== null && grid ? grid.centers.subarray(selectedCell * 3, selectedCell * 3 + 3) : null
  const xy = i !== null && cloud.xy ? cloud.xy.subarray(i * 2, i * 2 + 2) : (point ?? cell)
  const segment = i !== null ? model.instance[i] : -1
  let title = ''
  if (point && i !== null) {
    title = 'Return ' + num(cloud.ids[i])
    rows.push([cloud.local && !cloud.local.normalized ? 'Z above minimum' : 'Height', num(point[2], 4) + ' m'])
    if (cloud.elevation) rows.push(['Elevation', num(cloud.elevation[i], 2) + ' m'])
    if (!['height', 'elevation', 'instance', 'semantic'].includes(channel.key))
      rows.push([channel.label, valueText(channel, i, cloud)])
    if (cloud.tileIds) rows.push(['Tile', String(cloud.tileIds[i])])
    for (const m of cloud.local && !cloud.local.segments ? [] : cloud.models) {
      const v = m.instance[i]
      const cls = m.semantic && m.classes?.[m.semantic[i]]
      rows.push([m.label, (v < 0 ? 'Unassigned' : '#' + v) + (cls ? ' · ' + cls : '')])
    }
  }
  if (cell && grid && selectedCell !== null) {
    title = s.mode === 'voxels' ? 'Selected voxel' : 'Surface cell'
    rows.push(['Returns', num(grid.counts[selectedCell])])
    if (s.mode === 'voxels')
      rows.push(['Height band', num(cell[2] - s.cell / 2, 2) + ' – ' + num(cell[2] + s.cell / 2, 2) + ' m'])
    if (s.mode === 'surface' && ['elevation', 'terrain'].includes(s.surface))
      rows.push(['Elevation', num(c.values![selectedCell], 2) + ' m'])
    rows.push(
      ['Minimum height', num(grid.minZ[selectedCell], 3) + ' m'],
      ['Mean height', num(grid.meanZ[selectedCell], 3) + ' m'],
      ['Maximum height', num(grid.maxZ[selectedCell], 3) + ' m'],
    )
  }
  const distance = c.endpoints.length === 2 ? metricDistance(c.endpoints[0], c.endpoints[1]) : null
  return (
    <section
      aria-label="Scene inspection"
      className={cn(
        'absolute bottom-2.5 left-2.5 right-2.5 z-10 overflow-auto overscroll-contain rounded-lg border bg-background/95 p-3 text-xs text-foreground shadow-xl sm:bottom-4 sm:left-auto sm:right-4 sm:max-h-[68%] sm:w-[280px]',
        i !== null && !c.ruler && cloud.voxels ? 'max-h-[56%]' : 'max-h-[48%]',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{c.ruler ? 'Measure two returns' : title}</h3>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Dismiss inspection"
          onClick={() => {
            c.pick(null)
            c.setRuler(null)
          }}
        >
          <X />
        </Button>
      </div>
      {c.ruler ? (
        <div className="space-y-2">
          {distance ? (
            <>
              <p className="text-xl font-semibold tabular-nums">{num(distance.distance, 3)} m</p>
              <p>
                Horizontal {num(distance.horizontal, 3)} m · Δ height {num(distance.vertical, 3)} m
              </p>
              <div className="flex items-center gap-2 text-muted-foreground">
                #{cloud.ids[c.ruler[0]]}
                <MoveRight className="size-3.5" />#{cloud.ids[c.ruler[1]]}
              </div>
            </>
          ) : (
            <p>{c.ruler.length ? 'Select an end point.' : 'Select a start point in the cloud.'}</p>
          )}
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {cloud.local && !cloud.local.normalized
              ? 'Distance uses the source Z difference.'
              : 'Distance uses normalized height. Ground slope is removed.'}
          </p>
          <Button
            touchSize="default"
            className={ACTION + ' w-full'}
            variant="outline"
            size="field"
            onClick={() => {
              c.setRuler([])
              c.setPicked(null)
            }}
          >
            Start over
          </Button>
        </div>
      ) : (
        <>
          {c.displayIndex === -1 && (
            <p className="py-1 text-amber-700 dark:text-amber-300">Outside the current display.</p>
          )}
          <dl className="space-y-1 py-1">
            {rows.map(([k, v]) => (
              <div key={k} className="flex items-start justify-between gap-1.5">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="text-right font-medium tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          {rasters && xy && (
            <section aria-label="Raster layers here" className="my-1 border-t py-1.5 text-[11px]">
              <h4 className="mb-0.5 font-semibold">Raster layers here</h4>
              <StackValues rasters={rasters} centre={[cloud.origin[0] + xy[0], cloud.origin[1] + xy[1]]} />
            </section>
          )}
          {i !== null && cloud.voxels && <SurveyColumn cloud={cloud} index={i} />}
          {xy && (
            <details className="my-2 text-[11px]">
              <summary className="cursor-pointer text-muted-foreground">
                {cell ? 'Cell centre' : 'Return attributes'} · {cloud.crs ? 'EPSG:' + cloud.crs : 'Local XY'}
              </summary>
              <div className="mt-1 space-y-1 tabular-nums">
                <p>
                  {cloud.crs ? 'East' : 'X'} {num(cloud.origin[0] + xy[0], 3)} m · {cloud.crs ? 'North' : 'Y'}{' '}
                  {num(cloud.origin[1] + xy[1], 3)} m
                </p>
                {i !== null && (
                  <>
                    {cloud.intensity && <p>Intensity {cloud.intensity[i]}</p>}
                    {cloud.classification && <p>LAS class {cloud.classification[i]}</p>}
                    {cloud.classificationFlags && <p>Classification flags {cloud.classificationFlags[i]}</p>}
                    {cloud.returnNumber && (
                      <p>
                        Return {cloud.returnNumber[i]}
                        {cloud.numberOfReturns ? ' of ' + cloud.numberOfReturns[i] : ''}
                      </p>
                    )}
                    {cloud.rgb && <p>RGB {cloud.rgb.slice(i * 3, i * 3 + 3).join(', ')}</p>}
                    {cloud.pointSource && <p>Point source {cloud.pointSource[i]}</p>}
                    {cloud.scanAngle && (
                      <p>
                        Scan angle {num(cloud.scanAngle[i], 3)}
                        {cloud.local && !cloud.local.rawScanAngle ? '°' : ' (raw)'}
                      </p>
                    )}
                    {cloud.userData && <p>User data {cloud.userData[i]}</p>}
                    {model.colorId && <p>Display group {model.colorId[i] || 'unassigned'}</p>}
                    {cloud.gpsTime && Number.isFinite(cloud.gpsTime[i]) && <p>GPS time {num(cloud.gpsTime[i], 6)} s</p>}
                    {cloud.infrared && <p>Near infrared {cloud.infrared[i]}</p>}
                    {cloud.extra && (
                      <p>
                        {cloud.local?.derivedName} ·{' '}
                        {Number.isFinite(cloud.extra[i]) ? num(cloud.extra[i], 6) : 'Unavailable'}
                      </p>
                    )}
                    {model.species && (
                      <p>
                        Predicted ID{' '}
                        {model.species[i] === 255
                          ? 'unavailable'
                          : model.species[i] +
                            (model.probability && Number.isFinite(model.probability[i])
                              ? ' · ' + num(model.probability[i] * 100, 1) + '%'
                              : '')}
                      </p>
                    )}
                    {model.score && Number.isFinite(model.score[i]) && (
                      <p>
                        {model.label} score {num(model.score[i], 4)}
                      </p>
                    )}
                  </>
                )}
              </div>
            </details>
          )}
          {i !== null && onRefine && (
            <Button
              variant="outline"
              size="field"
              touchSize="default"
              className={ACTION + ' w-full'}
              onClick={() => onRefine(i)}
            >
              <ScanSearch /> {needsSurvey ? 'Attach survey for finer detail…' : 'Inspect finer detail'}
            </Button>
          )}
          {i !== null && (!cloud.local || cloud.local.segments) && (
            <Button
              touchSize="default"
              className={ACTION + ' w-full'}
              size="field"
              disabled={s.filters.segment === null && (segment < 0 || !c.selection.visible[i])}
              onClick={() => (s.filters.segment !== null ? c.leaveIsolation() : c.isolate(i))}
            >
              <Crosshair />
              {s.filters.segment !== null
                ? c.canReturn
                  ? 'Return to previous view'
                  : 'Show all returns'
                : !c.selection.visible[i]
                  ? 'Outside active filters'
                  : segment < 0
                    ? 'No assigned segment'
                    : 'Isolate ' + model.label + ' #' + segment}
            </Button>
          )}
          {grid && selectedCell !== null && <VoxelColumn c={c} />}
        </>
      )}
    </section>
  )
}
