import { useState } from 'react'
import { Check, Plus } from 'lucide-react'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/map-panels'
import { TabBar } from '@/components/ui/tab-bar'
import { ToggleRow } from '@/components/ui/toggle-row'
import { format, type AtlasModel, type Tract } from '../../../standalone/atlas/src/model'

interface Props {
  model: AtlasModel
  selection: number[]
  area?: Tract
  onApply: (next: number[]) => void
  onClose: () => void
}

export function DatasetDialog({ model, selection, area, onApply, onClose }: Props) {
  const [draft, setDraft] = useState(selection)
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('All')
  const groups = ['All', 'Selected', ...new Set(model.metrics.map((m) => m.group))]
  const needle = query.trim().toLowerCase()
  const rows = model.metrics
    .map((metric, index) => ({ metric, index, checked: draft.includes(index) }))
    .filter(
      ({ metric, checked }) =>
        (group === 'All' || (group === 'Selected' ? checked : group === metric.group)) &&
        [metric.title, metric.group, metric.table, metric.detail].join(' ').toLowerCase().includes(needle),
    )
  function reset(next: number[]) {
    setDraft(next)
    setGroup('All')
    setQuery('')
  }
  function toggle(index: number) {
    setDraft((list) =>
      list.includes(index) ? list.filter((i) => i !== index) : list.length < 16 ? [...list, index] : list,
    )
  }
  return (
    <PanelDialog
      title="Choose datasets"
      size="md"
      onClose={onClose}
      closeLabel="Cancel selection"
      subtitle={
        <span role="status">
          {draft.length} of 16 selected ·{' '}
          {draft.length === 16
            ? 'Remove one to add another.'
            : draft.length
              ? 'Maps appear in selection order.'
              : 'Choose at least one dataset.'}
        </span>
      }
      toolbar={
        <div className="space-y-2">
          <SearchInput
            icon
            value={query}
            aria-label="Search datasets"
            placeholder={'Search ' + model.metrics.length + ' datasets'}
            onClear={() => setQuery('')}
            onChange={(e) => {
              setQuery(e.target.value)
              setGroup('All')
            }}
          />
          <TabBar
            label="Dataset topics"
            value={group}
            options={groups.map((value) => ({ value, label: value, ariaLabel: 'Filter ' + value }))}
            onChange={setGroup}
          />
        </div>
      }
      footer={
        <div className="flex w-full items-center gap-1">
          <Button size="sm" variant="ghost" aria-label="Clear selection" onClick={() => reset([])}>
            Clear
          </Button>
          <Button size="sm" variant="ghost" aria-label="Restore default maps" onClick={() => reset(model.defaults)}>
            Defaults
          </Button>
          <Button
            size="sm"
            data-testid="apply"
            className="ml-auto"
            aria-label="Apply datasets"
            disabled={!draft.length}
            onClick={() => onApply(draft)}
          >
            Show {draft.length} {draft.length === 1 ? 'map' : 'maps'}
          </Button>
        </div>
      }
    >
      <div className="space-y-1.5" key={group}>
        {rows.length === 0 && (
          <p className="p-4 text-sm text-muted-foreground" role="status">
            No matches. Try a different search.
          </p>
        )}
        {rows.map(({ metric: m, index, checked }) => (
          <ToggleRow
            key={m.id}
            aria-label={m.title}
            data-testid={'dataset-' + m.id}
            className="[&_.truncate]:whitespace-normal"
            disabled={!checked && draft.length >= 16}
            label={m.title}
            description={m.detail}
            active={checked}
            tone="primary"
            onClick={() => toggle(index)}
            leading={checked ? <Check className="size-4" /> : <Plus className="size-4" />}
            trailing={
              <span className="flex min-w-14 flex-col items-end gap-1 tabular-nums">
                <span className="text-xs">{format(m, area?.values[index] ?? null)}</span>
                <span
                  aria-hidden
                  className="h-1.5 w-14 rounded-full"
                  style={{ background: 'linear-gradient(to right,' + m.ramp.join(',') + ')' }}
                />
              </span>
            }
          />
        ))}
      </div>
    </PanelDialog>
  )
}
