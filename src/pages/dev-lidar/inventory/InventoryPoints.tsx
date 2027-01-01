import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { useMemo, useState } from 'react'
import { DEFAULT_PROFILE, inProfile, sliceOverlay, profileCoordinates } from '../treeInspection'
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react'
import { useKeyedState } from '../useKeyedState'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ComparisonMap } from '../comparisons/ComparisonMap'
import { ComparisonProfile } from '../comparisons/ComparisonProfile'
import type { Basemap } from '../basemaps'
import type { TreeCrop, IsolatedPoint } from '../treeIsolation'
import { downloadText } from '@/lib/download'
import { DEFAULT_LOCALE } from '@/lib/format'
export function InventoryPoints({
  crop,
  error,
  basemap,
  neural,
  retry,
}: {
  crop: TreeCrop | null
  error: string
  basemap: Basemap
  neural: boolean
  retry: () => void
}) {
  const [angle, setAngle] = useState(0),
    [slice, setSlice] = useState(false),
    [width, setWidth] = useState(2),
    [offset, setOffset] = useState(0),
    [pointColour, setPointColour] = useState<'black' | 'height'>('black'),
    [row, setRow] = useKeyedState<number | null>(crop?.id, () => null)
  const section = useMemo(() => {
    if (!crop || !slice) return null
    const settings = {
      ...DEFAULT_PROFILE,
      mode: 'slice' as const,
      angle,
      width,
      offset,
      minHeight: 0,
      maxHeight: Infinity,
    }
    return {
      crop: { ...crop, points: crop.points.filter((p) => inProfile(p, crop, settings)) },
      overlay: sliceOverlay(crop, settings),
    }
  }, [crop, slice, angle, width, offset])
  if (!crop)
    return (
      <div className="space-y-2 p-3" role="status">
        <InlineAlert tone={error ? 'error' : 'info'} loading={!error}>
          {error || 'Loading original core points…'}
        </InlineAlert>
        {error && (
          <Button size="sm" onClick={retry}>
            Retry points
          </Button>
        )}
      </div>
    )
  const height = Math.max(5, ...crop.points.map((p) => p.height)),
    radius =
      Math.max(
        3,
        ...crop.points.map((p) =>
          Math.hypot(
            (p.lon - crop.centre[0]) * 111320 * Math.cos((crop.centre[1] * Math.PI) / 180),
            (p.lat - crop.centre[1]) * 111320,
          ),
        ),
      ) + 1
  const profile = section?.crop ?? crop
  // Reviews can rebuild the crop. Retain identity by original source row and
  // restrict return navigation to the same section as the profile and CSV.
  const pickedIndex = row === null ? -1 : profile.points.findIndex((point) => point.index === row)
  const picked = profile.points[pickedIndex] ?? null
  const setPicked = (point: IsolatedPoint | null) => setRow(point?.index ?? null)
  const minHeight = slice ? 0 : Math.floor(crop.points.reduce((lo, p) => Math.min(lo, p.height), 0))
  const save = () => {
    const columns = 'longitude,latitude,elevation_m,height_m,original_row'
    const header = slice ? columns + ',along_m,across_m,angle_deg,width_m,offset_m' : columns
    const rows = profile.points.map((p) => {
      const values = [p.lon, p.lat, p.z, p.height, p.index]
      if (slice) {
        const { horizontal, depth } = profileCoordinates(p, crop.centre, angle)
        values.push(horizontal, depth - offset, angle, width, offset)
      }
      return [...values, crop.id, crop.source_sha256].join(',')
    })
    downloadText(
      [header + ',candidate_id,source_sha256', ...rows].join('\n'),
      slice ? 'inventory-section.csv' : 'inventory-tree-points.csv',
      'text/csv',
    )
  }
  return (
    <div className="flex h-full min-h-[340px] flex-col overflow-y-auto border-l" aria-label="Inventory point inspector">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b p-2 text-xs">
        <h2 className="flex items-center gap-1 font-semibold">
          {neural ? 'Assigned tree points' : 'Crown-column points'}
          <InfoTip label="Which returns are shown">
            {neural
              ? 'All assigned original core returns.'
              : 'Original core returns ≥2 m inside a 2D crown; vertically overlapping trees may be included.'}{' '}
            Cross-sections start at ground level. The full profile includes returns below terrain. Halo returns are
            excluded.
          </InfoTip>
        </h2>
        <span className="tabular-nums text-muted-foreground">
          {crop.points.length.toLocaleString(DEFAULT_LOCALE)} returns
        </span>
        <SegmentedControl
          label="Inventory point colour"
          size="sm"
          fullWidth={false}
          value={pointColour}
          onChange={setPointColour}
          options={[
            { value: 'black', label: 'Silhouette' },
            { value: 'height', label: 'Height' },
          ]}
        />
        <Button
          size="sm"
          variant="outline"
          aria-pressed={slice}
          onClick={() => {
            setSlice(!slice)
            setOffset(0)
          }}
        >
          Cross-section
        </Button>
        <NumericRangeField
          label="Rotate"
          aria-label="Inventory profile rotation"
          display={`${angle}°`}
          className="flex items-center gap-1.5 space-y-0"
          headerClassName="flex items-center gap-1.5"
          labelClassName="text-muted-foreground"
          valueClassName="w-8 text-right"
          inputClassName="h-auto w-24"
          min={0}
          max={180}
          step={5}
          value={angle}
          onChange={setAngle}
        />
        <Button size="sm" variant="outline" className="ml-auto" onClick={save} disabled={!profile.points.length}>
          <Download aria-hidden="true" />
          {slice ? 'Section CSV' : 'Point CSV'}
        </Button>
        {slice && (
          <>
            <NumericRangeField
              label="Width"
              aria-label="Cross-section width in metres"
              unit="m"
              className="w-full space-y-0"
              min={0.25}
              max={10}
              step={0.25}
              value={width}
              onChange={setWidth}
            />
            <NumericRangeField
              label="Offset"
              aria-label="Cross-section offset in metres"
              unit="m"
              className="w-full space-y-0"
              min={-20}
              max={20}
              step={0.25}
              value={offset}
              onChange={setOffset}
            />
            <span role="status">
              {profile.points.length.toLocaleString(DEFAULT_LOCALE)} returns in section · 0° east, 90° north · positive
              offset to the left
            </span>
          </>
        )}
      </div>
      <div className="min-h-[140px] flex-1">
        <ComparisonMap
          label={slice ? 'Inventory section plan' : 'Inventory selected tree 3D'}
          features={section?.overlay}
          centre={crop.centre}
          focusKey={crop.id + (slice ? '-section' : '')}
          zoom={slice ? Math.min(21, 21 - Math.log2(radius / 2.5)) : undefined}
          view={slice ? 'top' : '3d'}
          basemap={basemap}
          crop={crop}
          picked={picked}
          onPointPick={slice ? undefined : setPicked}
          pointColour={pointColour}
        />
      </div>
      <div className="flex shrink-0 items-center gap-1 border-t p-1 text-[11px]">
        <Button
          size="icon"
          variant="ghost"
          className="shrink-0"
          aria-label="Previous inventory return"
          disabled={pickedIndex <= 0}
          onClick={() => setPicked(profile.points[pickedIndex - 1])}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <span role="status" className="min-w-0 flex-1 text-center tabular-nums">
          {picked
            ? `Row ${picked.index} · ${picked.height.toFixed(2)} m above terrain`
            : slice
              ? profile.points.length
                ? 'Pick a return in the profile'
                : 'No returns in section'
              : 'Pick a return in either view'}
        </span>
        <Button
          size="icon"
          variant="ghost"
          className="shrink-0"
          aria-label={picked ? 'Next inventory return' : 'Inspect first inventory return'}
          disabled={pickedIndex >= profile.points.length - 1}
          onClick={() => setPicked(profile.points[pickedIndex + 1])}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="shrink-0"
          aria-label="Clear picked inventory return"
          disabled={!picked}
          onClick={() => setPicked(null)}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <div className="min-h-[180px] flex-1 border-t">
        <ComparisonProfile
          crop={profile}
          assignments={{}}
          angle={angle}
          height={Math.ceil(height / 5) * 5}
          radius={radius}
          minHeight={minHeight}
          colour={pointColour}
          picked={picked}
          onPick={setPicked}
        />
      </div>
    </div>
  )
}
