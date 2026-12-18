import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { NumberField, SelectField, CheckboxField } from '@/components/ui/form-field'
import { productById, storedFile } from '@/lib/lidar/bcLidarIndex'
import { downloadPlan } from '@/lib/lidar/lidarBcDownloadPlan'
import { TAPER_BEC_ZONES, TAPER_SPECIES } from '@/lib/forestry/timberVolume/taper/treeVolume'
import { useLidarBcArea } from '../../lidarbc/useLidarBcArea'
import { lonLat, type Shape } from './grid'
import type { Settings } from './inventory'

export function FilesHere({ shape }: { shape: Shape }) {
  const area = useMemo(() => ({ type: 'MultiPolygon' as const, coordinates: lonLat(shape) }), [shape])
  const { coverage, error, loading, retry } = useLidarBcArea(area)
  if (error)
    return (
      <>
        <p className="text-xs">{error}</p>
        <Button size="sm" variant="outline" onClick={retry}>
          Retry tile lookup
        </Button>
      </>
    )
  if (!coverage || loading)
    return (
      <p role="status" className="text-xs">
        Checking provincial tile coverage…
      </p>
    )
  return (
    <div className="space-y-1 text-xs">
      {(['dsm', 'dem', 'pointcloud'] as const).map((kind) => {
        const plan = downloadPlan(coverage, kind)
        return (
          <div key={kind}>
            <strong>
              {kind.toUpperCase()} · up to {(plan.coveredShare * 100).toFixed(1)}%
            </strong>
            {plan.files.map(({ row }) => {
              const item = storedFile(productById(row.productId)!, row.tile.properties)
              return (
                item.url && (
                  <div key={row.id}>
                    <a className="underline" href={item.url} rel="noreferrer" target="_blank">
                      {row.tile.properties.maptile} · {row.tile.properties.year} · {item.format}
                    </a>
                  </div>
                )
              )
            })}
          </div>
        )
      })}
      <p>
        Tile footprints can include missing pixels. Choose matching DSM and DEM surveys. Mosaic multiple files before
        loading.
      </p>
    </div>
  )
}
export function Parameters({ value, change }: { value: Settings; change: (s: Settings) => void }) {
  return (
    <div className="space-y-3">
      <CheckboxField
        label="Use 20 × 20 m squares instead of hexagons"
        checked={value.squares}
        onCheckedChange={(squares) => change({ ...value, squares })}
      />
      {(
        [
          ['sigma', 'Peak smoothing · m', 0.2, 2, 0.1],
          ['minStand', 'Stand target minimum · ha', 0.04, 20, 0.1],
          ['maxStand', 'Stand maximum · ha', 0.04, 20, 0.1],
          ['minAge', 'Screen age · yr', 0, 1000, 1],
          ['closure', 'Screen closure · %', 0, 100, 1],
          ['minHeight', 'Screen height · m', 0, 80, 1],
          ['carbon', 'Biomass carbon fraction', 0, 1, 0.01],
        ] as const
      ).map(([k, label, min, max, step]) => (
        <NumberField
          key={k}
          label={label}
          value={value[k]}
          min={min}
          max={max}
          step={step}
          onValueChange={(n) => change({ ...value, [k]: n })}
        />
      ))}
      <p className="text-xs">
        The 130-plot model was fit at 0.4 m smoothing. Other settings are sensitivity tests. Stand targets can leave
        small isolated patches.
      </p>
      {(
        [
          ['species', 'Taper species', TAPER_SPECIES],
          ['zone', 'Taper BEC zone', TAPER_BEC_ZONES],
        ] as const
      ).map(([k, label, options]) => (
        <SelectField key={k} label={label} value={value[k]} onChange={(e) => change({ ...value, [k]: e.target.value })}>
          <option value="">Use VRI where available</option>
          {options.map((o) => (
            <option key={o} value={o}>
              Assume {o} throughout
            </option>
          ))}
        </SelectField>
      ))}
      <p className="text-xs">
        Example log sorts start at a 30 cm stump. Each log requires trim. Prices are illustrative gross CAD/m³.
      </p>
      {value.sorts.map((p, i) => (
        <div key={p.sort}>
          <p className="text-xs font-semibold">{p.sort}</p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['lengthM', 'Length m', 3],
                ['trimM', 'Trim m', 0],
                ['minEndCm', 'Top cm', 10],
                ['cadPerM3', 'CAD/m³', 0],
              ] as const
            ).map(([k, label, min]) => (
              <NumberField
                key={k}
                label={label}
                aria-label={p.sort + ' ' + label}
                min={min}
                step={0.1}
                value={p[k]}
                onValueChange={(n) =>
                  change({ ...value, sorts: value.sorts.map((s, j) => (j === i ? { ...s, [k]: n } : s)) })
                }
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
