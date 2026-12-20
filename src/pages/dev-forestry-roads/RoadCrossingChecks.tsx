import { useEffect, useState, type ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { CrossingChecks } from '../../components/watershed/CrossingChecks'
import type { CorridorScreen } from '../../lib/watershed/corridorScreen'
import type { Coordinate, TerrainMetadata } from './types'
import { roadProjection } from './terrain'
import type { CheckGrid, GridResult } from './sourceCheck.worker'

type Raster = NonNullable<TerrainMetadata['raster']>
type Check = { report: CorridorScreen; raster: Raster; result?: CorridorScreen['ground']; error?: string }
type Props = ComponentProps<typeof CrossingChecks> & { raster?: Raster; line: Coordinate[] }

export function RoadCrossingChecks({ report, raster, line, ...rest }: Props) {
  // Analyses are immutable. Never show or export a result after editing the route or the terrain.
  const [request, setRequest] = useState<Check>()
  const current = request && request.report === report && request.raster === raster ? request : undefined
  const result = current?.result
  const pending = current && !result && !current.error
  const eligible = raster && ![4326, 3857].includes(raster.epsg) && raster.pixelSize[0] === -raster.pixelSize[1]
  const thresholdHa = report?.ground?.thresholdHa
  useEffect(() => {
    if (!pending || !current || !thresholdHa) return
    let worker: Worker | undefined
    const fail = (error: string) => setRequest({ ...current, error })
    try {
      const { width, height, origin, values, pixelSize, epsg } = current.raster
      const projection = roadProjection(epsg)
      const grid = { width, height, origin, cellM: pixelSize[0], values: Float64Array.from(values, (v) => v ?? NaN) }
      worker = new Worker(new URL('./sourceCheck.worker.ts', import.meta.url), { type: 'module' })
      worker.onerror = () => fail('Could not run the terrain worker. The corridor results are still available.')
      worker.onmessage = ({ data }: MessageEvent<GridResult>) => {
        if ('error' in data) return fail(data.error)
        const { contacts, ...info } = data.result
        setRequest({
          ...current,
          result: {
            ...info,
            contacts: contacts.map(({ xy, ...c }) => ({ ...c, coordinate: projection.inverse(xy) as Coordinate })),
          },
        })
      }
      worker.postMessage(
        { grid, thresholdHa, line: line.map((x) => projection.forward(x) as Coordinate) } satisfies CheckGrid,
        [grid.values.buffer],
      )
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Could not screen this terrain.')
    }
    return () => worker?.terminate()
  }, [current, pending, thresholdHa, line])
  if (!report) return null
  return (
    <CrossingChecks
      {...rest}
      fullGrid={!!result}
      report={result ? { ...report, ground: result } : report}
      controls={
        eligible && thresholdHa ? (
          <div className="my-2 space-y-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setRequest(current && !current.error ? undefined : { report, raster })}
            >
              {result ? 'Use corridor screen' : pending ? 'Cancel grid check' : 'Check full terrain grid'}
            </Button>
            {current?.error && <p role="alert">{current.error}</p>}
            {result && (
              <p>
                Full grid · {raster.width} × {raster.height} cells. The fast corridor found{' '}
                {report.ground?.contacts.length} contacts. Pricing still uses the original inputs.
              </p>
            )}
          </div>
        ) : null
      }
    />
  )
}
