import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FormField, NativeSelect } from '@/components/ui/form-field'
import { FilterChipGroup, SearchInput } from '@/components/ui/map-panels'
import { ResultRow, ListState } from '@/components/ui/result-list'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { missing, officeName, quarterColor, type Filters, type Area, type Office, type Block } from './data'

interface Choice {
  id: string
  label: string
  detail?: string
}

function Picker({
  label,
  all,
  value,
  options,
  onPick,
  disabled,
  container,
}: {
  label: string
  all: string
  value: string
  options: Choice[]
  onPick: (id: string) => void
  disabled?: boolean
  container: HTMLElement | null
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const current = options.find((item) => item.id === value)
  const matches = options.filter((item) =>
    [item.label, item.detail].join(' ').toLowerCase().includes(search.toLowerCase().trim()),
  )
  function pick(id: string) {
    onPick(id)
    setOpen(false)
  }
  return (
    <FormField label={label} group className="min-w-0">
      <DialogShell
        size="md"
        portalContainer={container}
        title={label}
        open={open}
        onOpenChange={(v) => {
          setSearch('')
          setOpen(v)
        }}
        trigger={
          <Button
            disabled={disabled}
            variant="outline"
            size="sm"
            className="h-8 w-full justify-between gap-1 px-2 font-normal text-foreground"
            aria-label={`${label}, ${current?.label ?? (value || all)}`}
          >
            <span className="truncate">{current?.label ?? (value || all)}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </Button>
        }
        bodyClassName="p-0 workspace-sm:p-0"
        toolbar={
          <SearchInput
            aria-label={`Search ${label}`}
            placeholder={`Search ${options.length} options…`}
            icon
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClear={() => setSearch('')}
          />
        }
      >
        <ResultRow title={all} selected={!value} onClick={() => pick('')} />
        <div className="h-[min(48dvh,420px)] overflow-y-auto border-t" data-map-sidebar-scroll="true">
          <ListState empty={!matches.length} emptyLabel="No matches.">
            <VirtualResultList items={matches} getKey={(item) => item.id} estimateSize={56} label={label}>
              {(item) => (
                <ResultRow
                  title={item.label}
                  subtitle={item.detail}
                  selected={value === item.id}
                  onClick={() => pick(item.id)}
                />
              )}
            </VirtualResultList>
          </ListState>
        </div>
      </DialogShell>
    </FormField>
  )
}

const distinct = (values: string[]) => [...new Set(values)].sort()
const toggle = (values: string[], id: string) =>
  values.includes(id) ? values.filter((v) => v !== id) : [...values, id]
const byLabel = (a: Choice, b: Choice) => a.label.localeCompare(b.label)

export function SalesFilters({
  container,
  blocks,
  offices,
  areas,
  value,
  onChange,
}: {
  container: HTMLElement | null
  blocks: Block[]
  offices: Office[]
  areas: Area[]
  value: Filters
  onChange: (change: Partial<Filters>) => void
}) {
  const officeNames = new Map(offices.map(({ properties: p }) => [p.BUSINESS_AREA_DIVISION_CODE, officeName(p)]))
  const officeChoices = distinct([...officeNames.keys(), ...blocks.map((b) => b.properties.DIVI_SHORT_CODE)])
    .map((id) => ({
      id,
      label: officeNames.has(id) ? `${officeNames.get(id)} · ${id}` : id,
    }))
    .sort(byLabel)
  const operatingAreas = areas
    .filter((a) => !value.office || a.properties.BUSINESS_AREA_DIVISION_CODE === value.office)
    .map(({ properties: p }) => ({
      id: String(p.OBJECTID),
      label: p.OPERATING_AREA_NAME,
      detail: `${p.BUSINESS_AREA_DIVISION_CODE} · ${p.FIELD_TEAM ?? missing} · #${p.OBJECTID}`,
    }))
    .sort(byLabel)
  const scoped = blocks
    .map((b) => b.properties)
    .filter(
      (p) =>
        (!value.office || p.DIVI_SHORT_CODE === value.office) &&
        (!value.fiscal || String(p.AUCTION_FISCAL) === value.fiscal) &&
        (!value.quarters.length || value.quarters.includes(p.AUCTION_QUARTER ?? missing)),
    )
  const categories = distinct([...value.categories, ...scoped.map((p) => p.LICN_CATEGORY_ID ?? missing)])
  const licences = new Map<string, Choice>()
  for (const p of scoped) {
    if (p.LICENCE_ID && (!value.categories.length || value.categories.includes(p.LICN_CATEGORY_ID ?? missing)))
      licences.set(p.LICENCE_ID, {
        id: p.LICENCE_ID,
        label: p.LICENCE_ID,
        detail: [p.DIVI_SHORT_CODE, p.FIELD_TEAM, p.GEOGRAPHIC_LOCATION].filter(Boolean).join(' · '),
      })
  }
  const quarters = distinct(blocks.map((b) => b.properties.AUCTION_QUARTER ?? missing))
  const years = distinct(
    blocks.flatMap((b) => (b.properties.AUCTION_FISCAL == null ? [] : [String(b.properties.AUCTION_FISCAL)])),
  )
  return (
    <div className="grid min-w-0 grid-cols-2 items-end gap-3 px-3 pb-3 sm:grid-cols-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.85fr)_96px_auto_auto]">
      <Picker
        container={container}
        label="Business area (TSO)"
        all="All offices"
        options={officeChoices}
        value={value.office}
        onPick={(office) => onChange({ office, area: '', licence: '' })}
      />
      <Picker
        container={container}
        label="Operating area"
        all="All areas"
        disabled={!areas.length}
        options={operatingAreas}
        value={value.area}
        onPick={(area) => onChange({ area })}
      />
      <Picker
        container={container}
        label="Licence"
        all="All licences"
        options={[...licences.values()].sort(byLabel)}
        value={value.licence}
        onPick={(licence) => onChange({ licence })}
      />
      <FormField label="Auction fiscal">
        <NativeSelect
          className="h-8 w-full rounded-md border bg-background px-2 text-sm"
          value={value.fiscal}
          onChange={(e) => onChange({ fiscal: e.target.value })}
        >
          <option value="">All years</option>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField label="Category" group className="col-span-2 lg:col-span-1">
        <FilterChipGroup
          variant="filled"
          className="min-h-8 items-center"
          chipClassName="min-h-8 rounded-md border-solid text-foreground [&>span:first-child]:opacity-100"
          selectedValues={value.categories}
          items={categories.map((id) => ({ value: id, label: id }))}
          onToggle={(id) => onChange({ categories: toggle(value.categories, id) })}
        />
      </FormField>
      <FormField label="Sale quarter" group className="col-span-2 lg:col-span-1">
        <FilterChipGroup
          variant="filled"
          className="min-h-8 items-center"
          chipClassName="min-h-8 rounded-md border-solid text-foreground [&>span:first-child]:opacity-100"
          selectedValues={value.quarters}
          items={quarters.map((id) => ({ value: id, label: id, color: quarterColor(id) }))}
          onToggle={(id) => onChange({ quarters: toggle(value.quarters, id) })}
        />
      </FormField>
    </div>
  )
}
