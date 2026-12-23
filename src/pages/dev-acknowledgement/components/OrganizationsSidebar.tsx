import { useMemo, useState } from 'react'

import { StyledSelect } from '@/components/ui/form-field'
import { SearchInput } from '@/components/ui/map-panels'
import { EmptyHint, ResultRow } from '@/components/ui/result-list'
import { organizations, type OrgRecord, type OrgSector } from '../organizations'
import { sectorLabels } from '../organizations/labels'

const SECTORS = (Object.keys(sectorLabels) as OrgSector[]).filter((sector) =>
  organizations.some((org) => org.sector === sector),
)

const namesText = (org: OrgRecord) => {
  if (org.acknowledges.length) return `${org.acknowledges.length} ${org.acknowledges.length === 1 ? 'name' : 'names'}`
  return org.statementKind === 'not_found' ? 'source context' : 'region-wide'
}

/**
 * Every organization on record: choose one to read its source and draft. The rows are plain elements
 * rather than a virtual list, because on a phone the list hides behind the detail and the keyboard has
 * to come back to the row it left.
 */
export function OrganizationsSidebar({
  selectedId,
  onSelect,
}: {
  selectedId: string | null
  onSelect: (id: string, button: HTMLButtonElement) => void
}) {
  const [query, setQuery] = useState('')
  const [sector, setSector] = useState<OrgSector | ''>('')

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return organizations.filter(
      (org) =>
        (!sector || org.sector === sector) &&
        (!needle ||
          org.name.toLowerCase().includes(needle) ||
          // The id slug catches common acronyms ("unbc", "sfu", "bcit", "icbc").
          org.id.replace(/-/g, ' ').includes(needle.replace(/-/g, ' ')) ||
          sectorLabels[org.sector].toLowerCase().includes(needle) ||
          org.acknowledges.some((name) => name.toLowerCase().includes(needle)) ||
          org.campuses.some((site) => site.name.toLowerCase().includes(needle))),
    )
  }, [query, sector])

  return (
    <aside className="flex flex-col overflow-hidden rounded-md border bg-card lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start">
      <div className="space-y-2 border-b p-3">
        <h2 className="text-sm font-semibold">Organizations</h2>
        <SearchInput
          icon
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onClear={() => setQuery('')}
          placeholder="Name, town or Nation"
          aria-label="Search organizations"
        />
        <StyledSelect
          aria-label="Kind of organization"
          value={sector}
          onChange={(event) => setSector(event.target.value as OrgSector | '')}
          className="w-full"
        >
          <option value="">All kinds</option>
          {SECTORS.map((id) => (
            <option key={id} value={id}>
              {sectorLabels[id]}
            </option>
          ))}
        </StyledSelect>
        <p role="status" className="text-xs text-muted-foreground">
          {filtered.length} of {organizations.length}
        </p>
      </div>
      <div className="max-h-[70dvh] min-h-0 flex-1 overflow-y-auto lg:max-h-none">
        <ul aria-label="Organizations" className="divide-y divide-border">
          {filtered.map((org) => (
            <li key={org.id}>
              <ResultRow
                accent="teal"
                selected={selectedId === org.id}
                onClick={(event) => onSelect(org.id, event.currentTarget)}
                className="py-2"
                title={<span className="whitespace-normal break-words">{org.name}</span>}
                subtitle={`${sectorLabels[org.sector]} · ${namesText(org)}`}
              />
            </li>
          ))}
        </ul>
        {filtered.length === 0 && <EmptyHint variant="plain">No organizations match.</EmptyHint>}
      </div>
    </aside>
  )
}
