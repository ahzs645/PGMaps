import { SearchableSelectField, type SearchableOption } from '@pgmaps/geo-toolkit/ui'
import { useDialogOptions } from '@/components/ui/dialog-shell'
import { FormField, SelectField } from '@/components/ui/form-field'
import { FilterChipGroup } from '@/components/ui/map-panels'
import { missing, officeName, quarterColor, type Filters, type Area, type Office, type Block } from './data'

const distinct = (values: string[]) => [...new Set(values)].sort()
const toggle = (values: string[], id: string) =>
  values.includes(id) ? values.filter((v) => v !== id) : [...values, id]
const byLabel = (a: SearchableOption, b: SearchableOption) => a.label.localeCompare(b.label)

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
  const dialogOptions = { ...useDialogOptions(), portalContainer: container }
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
  const licences = new Map<string, SearchableOption>()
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
      <SearchableSelectField
        dialogOptions={dialogOptions}
        label="Business area (TSO)"
        allLabel="All offices"
        options={officeChoices}
        value={value.office || null}
        onValueChange={(id) => onChange({ office: id ?? '', area: '', licence: '' })}
      />
      <SearchableSelectField
        dialogOptions={dialogOptions}
        label="Operating area"
        allLabel="All areas"
        disabled={!areas.length}
        options={operatingAreas}
        value={value.area || null}
        onValueChange={(id) => onChange({ area: id ?? '' })}
      />
      <SearchableSelectField
        dialogOptions={dialogOptions}
        label="Licence"
        allLabel="All licences"
        options={[...licences.values()].sort(byLabel)}
        value={value.licence || null}
        onValueChange={(id) => onChange({ licence: id ?? '' })}
      />
      <SelectField label="Auction fiscal" value={value.fiscal} onChange={(e) => onChange({ fiscal: e.target.value })}>
        <option value="">All years</option>
        {years.map((y) => (
          <option key={y}>{y}</option>
        ))}
      </SelectField>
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
