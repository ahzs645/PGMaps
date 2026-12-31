import { useMediaQuery } from '@/hooks/useMediaQuery'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { formatNumber } from '@/lib/format'
import { extent, mines, type Ground } from './catalogue'
import { MineRecord } from './MineRecord'
import { layers, truckNote, type Display, type SiteMap } from './landmarks'
import { elevationColours } from './model'

/** Metrics describe the actual sample window. Its high and low points need
 * not represent a mine rim or floor. */
export function SiteInfo({
  grid,
  display,
  map,
  vertical,
  setHeight,
  trucks,
}: {
  grid: Ground
  display: Display
  map: SiteMap | null
  vertical: number
  setHeight: (v: number) => void
  trucks: boolean
}) {
  const compact = useMediaQuery('(max-width: 985px), (max-height: 615px)')
  const sites = mines[grid.site]
  const active =
    display.surface === 'surveys' ? [] : display.layers.filter((key) => map?.features.some((w) => w.layer === key))
  const { east, south } = extent(grid)
  const measured = (100 * (grid.dm.length - grid.missing)) / grid.dm.length
  return (
    <details className="tt-site-info" open={!compact && display.focus !== 'whole'}>
      <summary>
        <strong>{sites.name}</strong>
        <span>{grid.step} m grid</span>
      </summary>
      <div className="tt-site-data">
        <p>{sites.product}</p>
        <dl>
          <dt>Ground window</dt>
          <dd>
            {(east / 1000).toFixed(2)} × {(south / 1000).toFixed(2)} km
          </dd>
          <dt>Window relief</dt>
          <dd>{formatNumber(Math.round(grid.high - grid.low))} m</dd>
          <dt>Valid nodes</dt>
          <dd>{measured.toFixed(1)}%</dd>
        </dl>
        {!!grid.missing && (display.surface === 'elevation' || display.surface === 'bedrock') && (
          <p className="tt-gap">
            <i aria-hidden="true" /> Grey · No recorded elevation
          </p>
        )}
        {display.surface === 'elevation' && (
          <div className="tt-site-ramp">
            <i style={{ background: 'linear-gradient(to right,' + elevationColours.join(',') + ')' }} />
            <span>{formatNumber(Math.round(grid.low))} m</span>
            <span>Elevation</span>
            <span>{formatNumber(Math.round(grid.high))} m</span>
          </div>
        )}
        <SegmentedControl
          label="Vertical scale"
          value={String(vertical)}
          options={[
            { value: '1', label: 'True height' },
            { value: '1.5', label: 'Height ×1.5' },
          ]}
          onChange={(value) => setHeight(Number(value))}
        />
        <p>
          {grid.survey
            ? 'LidarBC · ' +
              grid.survey +
              (grid.site === 'fording' ? ' sheet, flight year uncertain. Southern section only.' : ' · 1 m source.')
            : 'Federal 30 m mosaic. Dates vary across the survey.'}{' '}
          Relief describes the full terrain window.
        </p>
        {!!active.length && (
          <div className="tt-site-key">
            {active.map((key) => (
              <span key={key}>
                <i style={{ backgroundColor: layers[key].color }} />
                {layers[key].label}
              </span>
            ))}
          </div>
        )}
        {trucks && (
          <p>
            <strong>Haul trucks are an illustration.</strong> {truckNote}
          </p>
        )}
        <MineRecord grid={grid} />
      </div>
    </details>
  )
}
