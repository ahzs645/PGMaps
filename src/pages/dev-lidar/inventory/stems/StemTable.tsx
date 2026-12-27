import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { EmptyHint } from '@/components/ui/result-list'
import { SelectField } from '@/components/ui/form-field'
import { changes, priorities } from './assessment'
import { byPriority, needsVisit, changed, signed, type StemItem } from './StemPanel'
import { number } from '../InventoryDetail'

export function StemTable({
  items,
  selected,
  pick,
}: {
  items: StemItem[]
  selected: string
  pick: (id: string) => void
}) {
  const [show, setShow] = useState('all')
  const queue = items
    .filter((t) => (show === 'changed' ? changed(t) : show === 'inspect' ? needsVisit(t) : true))
    .sort(byPriority)
  const showValue = (x: number | null, digits = 1) => (x === null ? '—' : number(x, digits))
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <SelectField label="Stem list" aria-label="Stem list" value={show} onChange={(e) => setShow(e.target.value)}>
          <option value="all">All candidates</option>
          <option value="changed">Changed at H/D 100</option>
          <option value="inspect">Inspection queue</option>
        </SelectField>
        <p className="text-xs text-muted-foreground">
          {queue.length} candidates · Select a tree to zoom in. Dashes mean unavailable.
        </p>
      </div>
      {!queue.length ? (
        <EmptyHint>No candidates in this list.</EmptyHint>
      ) : (
        <TableFrame bordered={false}>
          <EngineeringTable>
            <thead>
              <tr>
                <ColumnHeader label="Core / tree" className="text-left" />
                <ColumnHeader label="Inspection prompt" className="text-left" />
                <ColumnHeader label="Jucker" unit="cm" />
                <ColumnHeader label="Alternative" unit="cm" />
                <ColumnHeader label="Change" unit="cm" />
                <ColumnHeader label="H/D at 100" />
                <ColumnHeader label="Lean" unit="°" />
                <ColumnHeader label="Sweep" unit="cm" />
                <ColumnHeader label="Curvature" unit="1/m" />
                <ColumnHeader label="Source" />
              </tr>
            </thead>
            <tbody>
              {queue.map(({ id, label, stem: s }) => (
                <tr key={id} data-state={selected === id ? 'selected' : undefined}>
                  <td className="text-left">
                    <Button size="sm" variant={selected === id ? 'default' : 'link'} onClick={() => pick(id)}>
                      {label}
                    </Button>
                  </td>
                  <td className="text-left">{priorities[s.priority]}</td>
                  <td>{showValue(s.global)}</td>
                  <td>{showValue(s.alternative)}</td>
                  <td>{s.delta === null ? '—' : signed(s.delta)}</td>
                  <td>{changes[s.change]}</td>
                  <td>{showValue(s.lean, 2)}</td>
                  <td>{showValue(s.sweep, 2)}</td>
                  <td>{showValue(s.curvature, 4)}</td>
                  <td>{s.source}</td>
                </tr>
              ))}
            </tbody>
          </EngineeringTable>
        </TableFrame>
      )}
    </div>
  )
}
