import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { ToggleRow } from '@/components/ui/toggle-row'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useRead } from '@/lib/state/web/hooks'
import { FloorReview } from './InteriorExplorer'
import { indoorViews } from './presentation'
import { buildingDetailsAtom, buildingPlansAtom } from './state/web'

const buildings = [
  { code: '02', name: 'Physical Plant' },
  { code: '12', name: 'Maintenance' },
  { code: '19', name: 'Bioenergy' },
]

/** Local drawing axes only. Building plans never create stops in the visitor graph. */
export default function BuildingPlans() {
  const [params, write] = useSearchParams()
  const code = buildings.find((b) => b.code === params.get('building'))?.code ?? '02'
  const [mode, setMode] = useState<'3d' | 'plan'>('plan')
  const [room, setRoom] = useState<string>()
  const [wallDoorsOnly, setWallDoorsOnly] = useState(false)
  const detailed = import.meta.env.DEV && params.get('detail') === '1'
  const { data, error, retry } = useRead(detailed ? buildingDetailsAtom : buildingPlansAtom)
  const floors = data?.buildings.find((b) => b.code === code)?.floors
  const floor = floors?.find((f) => f.id === params.get('level')) ?? floors?.[0]
  function change(key: 'level' | 'building' | 'detail', value: string) {
    if (key !== 'detail') setRoom(undefined)
    const next = new URLSearchParams(params)
    if (key === 'building') next.delete('level')
    if (value) next.set(key, value)
    else next.delete(key)
    write(next, { replace: true })
  }
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex flex-wrap items-end gap-2 border-b p-3">
        <Button variant="outline" size="sm" asChild>
          <Link to="?view=plan">
            <ArrowLeft /> Campus
          </Link>
        </Button>
        <div className="min-w-0 max-w-xs flex-1 basis-44">
          <SelectField label="Building" value={code} onChange={(e) => change('building', e.target.value)}>
            {buildings.map((b) => (
              <option key={b.code} value={b.code}>
                {b.code} · {b.name}
              </option>
            ))}
          </SelectField>
        </div>
        {floor && floors && (
          <SegmentedControl
            label="Drawing level"
            variant="solid"
            size="sm"
            fullWidth={false}
            value={floor.id}
            onChange={(id) => change('level', id)}
            options={floors.map((f) => ({ value: f.id, label: f.name }))}
          />
        )}
        <SegmentedControl
          label="Interior view"
          variant="solid"
          size="sm"
          fullWidth={false}
          value={mode}
          onChange={setMode}
          options={indoorViews.filter((v) => v.value !== 'campus')}
        />
        {import.meta.env.DEV && (
          <SegmentedControl
            label="Plan detail"
            variant="solid"
            size="sm"
            fullWidth={false}
            value={detailed ? '1' : '0'}
            onChange={(value) => change('detail', value === '1' ? '1' : '')}
            options={[
              { value: '0', label: 'Simplified' },
              { value: '1', label: 'Detailed' },
            ]}
          />
        )}
        {!detailed && (
          <ToggleRow
            className="w-auto"
            label="Wall doors only"
            active={wallDoorsOnly}
            onClick={() => setWallDoorsOnly(!wallDoorsOnly)}
          />
        )}
        {import.meta.env.DEV && (
          <Button variant="outline" size="sm" asChild>
            <Link to="?view=review">Review map decisions</Link>
          </Button>
        )}
      </div>
      {error || (data && !floor) ? (
        <InlineAlert tone="warning" title="Building plan unavailable">
          {detailed
            ? 'The original drawing requires the local review files. Choose Simplified to see the display plan.'
            : 'The display plan could not be loaded.'}
          <Button size="xs" onClick={retry}>
            Retry
          </Button>
        </InlineAlert>
      ) : floor && floors ? (
        <FloorReview
          key={floor.id}
          floor={floor}
          room={room}
          onRoom={setRoom}
          wallDoorsOnly={wallDoorsOnly}
          plan={mode === 'plan'}
          floors={floors}
          arrival=""
          go={(id) => change('level', id)}
        />
      ) : (
        <p role="status" className="p-4">
          Opening floor…
        </p>
      )}
    </div>
  )
}
