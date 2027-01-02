import { ChevronLeft, ChevronRight, CornerLeftUp, Focus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { KeyValueRows } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { NumberField } from '@/components/ui/form-field'
import { num } from '../viewState'
import { ACTION, SELECT } from '../DisplayControls'
import { PickedCard } from './LayerFile'
import { axisLength, faceArea, volume, type Mode, type XYZ } from './model'
import type { Selection } from './geometry'

const xyz = (p: XYZ) => p.map((n) => num(n, 4)).join(', ')
const value = (n: number | null, digits = 2) => (n === null ? '—' : num(n, digits))
const tileButton = 'size-8 shrink-0 touch:size-10'
/** The card of a picked tree, with the cylinder or face that was pressed. */
export function Inspection({
  mode,
  selection,
  pick,
  synthetic,
  isolated,
  isolate,
}: {
  mode: Mode
  selection: Selection
  pick: (next: Selection | null) => void
  synthetic: boolean
  isolated: boolean
  isolate: (on: boolean) => void
}) {
  const { tree, index } = selection
  const mesh = mode === 'mesh' ? tree.mesh : undefined
  const count = mesh ? mesh.faces.length : tree.cylinders.length
  const step = (i: number) => pick({ tree, index: i })
  const c = !mesh && index !== null ? tree.cylinders[index] : null
  const face = mesh && index !== null ? mesh.faces[index] : null
  const label = mesh ? 'Face' : 'Cylinder'
  return (
    <PickedCard
      label="Tree inspection"
      title={<span className="break-all">Tree {tree.id}</span>}
      synthetic={synthetic}
      closeLabel="Clear tree selection"
      onClose={() => pick(null)}
    >
      <StatGroup
        variant="tiles"
        size="sm"
        columns={3}
        items={[
          { label: 'Height (m)', value: value(tree.values.height) },
          mesh
            ? { label: 'Area (m²)', value: value(tree.values.area, 3) }
            : { label: 'QSM (m³)', value: value(tree.values.volume, 4) },
          { label: mesh ? 'Triangles' : 'Cylinders', value: num(count) },
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="font-medium">{label} inspection</span>
        {index === null ? (
          <Button size="field" variant="outline" touchSize="default" className={ACTION} onClick={() => step(0)}>
            Inspect first {label.toLowerCase()}
          </Button>
        ) : (
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              className={tileButton}
              aria-label={'Previous ' + label.toLowerCase()}
              disabled={index === 0}
              onClick={() => step(index - 1)}
            >
              <ChevronLeft />
            </Button>
            <NumberField
              label={label + ' number'}
              hideLabel
              inputClassName={SELECT + ' w-[72px] px-1.5 tabular-nums touch:min-h-10'}
              updateOn="commit"
              step={1}
              min={1}
              max={count}
              value={index + 1}
              onValueChange={(n) => step(Math.round(n) - 1)}
            />
            <span className="text-[11px] text-muted-foreground">/ {num(count)}</span>
            <Button
              variant="outline"
              size="icon"
              className={tileButton}
              aria-label={'Next ' + label.toLowerCase()}
              disabled={index === count - 1}
              onClick={() => step(index + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
      {c && (
        <>
          <KeyValueRows
            size="sm"
            rows={[
              { label: 'Cylinder ID', value: <span className="break-all">{c.id}</span> },
              {
                label: 'Parent',
                value:
                  c.parent === null ? (
                    'Root'
                  ) : (
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto max-w-40 p-0 text-xs"
                      onClick={() => step(tree.cylinders.findIndex((x) => x.id === c.parent))}
                    >
                      <CornerLeftUp />
                      <span className="truncate">{c.parent}</span>
                    </Button>
                  ),
              },
              { label: 'Radius', value: num(c.radius * 100, 3) + ' cm' },
              { label: 'Axis length', value: num(axisLength(c), 4) + ' m' },
              { label: 'Cylinder volume', value: num(volume(c), 6) + ' m³' },
              { label: 'Start in file (m)', value: xyz(c.start) },
              { label: 'End in file (m)', value: xyz(c.end) },
            ]}
          />
        </>
      )}
      {face && mesh && (
        <KeyValueRows
          size="sm"
          rows={[
            { label: 'Area', value: num(faceArea(mesh, face), 6) + ' m²' },
            ...face.map((i) => ({ label: 'Vertex ' + i + ' (m)', value: xyz(mesh.vertices[i]) })),
          ]}
        />
      )}
      {index === null && (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {mesh
            ? 'Pick any triangle to inspect its vertices and area.'
            : 'Pick a branch to see its length, radius, endpoints and parent cylinder.'}
        </p>
      )}
      <Button
        variant={isolated ? 'secondary' : 'outline'}
        size="field"
        touchSize="default"
        className={ACTION + ' w-full'}
        aria-pressed={isolated}
        onClick={() => isolate(!isolated)}
      >
        <Focus aria-hidden />
        {isolated ? 'Show other trees' : 'Show only this tree'}
      </Button>
    </PickedCard>
  )
}
