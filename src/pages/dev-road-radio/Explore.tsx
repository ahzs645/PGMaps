import { useMemo } from 'react'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { InlineAlert, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { SelectField } from '@/components/ui/form-field'
import { ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import {
  all,
  category,
  palette,
  printedLabel,
  printedMismatch,
  type Atlas,
  type Filters,
  type RecordRow,
} from './model'
import { SheetLinks } from './Guide'

type Props = {
  atlas: Atlas
  labels: RecordRow[]
  names: RecordRow[]
  f: Filters
  change: (next: Filters) => void
  selected?: RecordRow
  choose: (r?: RecordRow) => void
  mode: string
  setMode: (mode: string) => void
}
function RecordDetails({
  atlas,
  row,
  labels,
  choose,
}: Pick<Props, 'atlas' | 'labels' | 'choose'> & { row: RecordRow }) {
  const sheet = row.sheet!
  const label = printedLabel(labels, row)
  const ch = atlas.channels.get(row.channel)!
  const other = row.alternate && atlas.channels.get(row.alternate)
  return (
    <SidebarSection className="space-y-2 bg-muted/40">
      <div className="flex items-start justify-between gap-2">
        <strong className="text-base">{row.name}</strong>
        <TextButton onClick={() => choose()}>Close</TextButton>
      </div>
      <p>
        {sheet.name} · {row.kind} · {row.status}
      </p>
      <p className="text-base font-semibold tabular-nums">
        {ch.code} · {ch.mhz} MHz
      </p>
      {ch.exclusion && <p>Exclusion zone · {ch.exclusion}</p>}
      {row.status !== 'Planning only' && (
        <InlineAlert tone="warning">
          {row.status === 'Conflict' ? 'Sources disagree. Confirm locally.' : 'Proposed assignment only.'}
          {other && (
            <p>
              District copy · {other.code} · {other.mhz} MHz
              {other.exclusion ? ' · Exclusion zone · ' + other.exclusion : ''}
            </p>
          )}
          {printedMismatch(atlas, row) && (
            <p>
              Map prints {row.printed} MHz. ISED lists {ch.mhz} MHz for {ch.code}.
            </p>
          )}
        </InlineAlert>
      )}
      {row.note && <p>{row.note}</p>}
      <p className="text-muted-foreground">{row.evidence}</p>
      <p>
        {row.point ? 'Dot marks printed map text only.' : 'District view only. This entry has no surveyed location.'}
      </p>
      {label && <TextButton onClick={() => choose(label)}>Show printed label {label.id}</TextButton>}
      <SheetLinks sheet={sheet} />
    </SidebarSection>
  )
}
export function Explore({ atlas, labels, names, f, change, selected, choose, mode, setMode }: Props) {
  const { data } = atlas
  const rows = mode === 'names' ? names : labels
  const counts = useMemo(
    () =>
      data.sheets
        .map((sheet) => ({
          sheet,
          entries: names.filter((r) => r.sheet === sheet).length,
          points: labels.filter((r) => r.sheet === sheet).length,
        }))
        .filter(
          ({ sheet, entries, points }) =>
            (!f.district || sheet.districts.includes(f.district)) &&
            (!f.sheet || String(sheet.id) === f.sheet) &&
            (!(f.q || f.channel || f.review) || entries + points > 0),
        ),
    [data, labels, names, f],
  )
  const options = [
    { value: 'names', label: 'Names · ' + names.length },
    { value: 'points', label: 'Dots · ' + labels.length },
    { value: 'maps', label: 'Maps · ' + counts.length },
  ]
  const area = data.sheets.find((s) => String(s.id) === f.sheet)
  return (
    <>
      {selected && <RecordDetails atlas={atlas} row={selected} labels={labels} choose={choose} />}
      <SidebarSection className="space-y-2">
        <SearchInput
          icon
          value={f.q}
          aria-label="Find a road or label"
          placeholder="Road, area, RR code or MHz"
          onClear={() => change({ ...f, q: '' })}
          onChange={(e) => change({ ...f, q: e.target.value })}
        />
        <div className="grid grid-cols-2 gap-2">
          <SelectField
            label="District"
            value={f.district}
            onChange={(e) => change({ ...f, district: e.target.value, sheet: '' })}
          >
            <option value="">All B.C.</option>
            {data.districts.map((d) => (
              <option key={d.code} value={d.code}>
                {d.name}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Road channel"
            value={f.channel}
            onChange={(e) => change({ ...f, channel: e.target.value })}
          >
            <option value="">All channels</option>
            {data.channels
              .filter((c) => c.code.startsWith('RR'))
              .map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} · {c.mhz}
                </option>
              ))}
          </SelectField>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1">
            {['Conflict', 'Proposed'].map((label) => (
              <button
                type="button"
                key={label}
                aria-pressed={f.review === label}
                className="rounded-full border px-2.5 py-1 font-medium hover:bg-accent aria-pressed:border-selected-border aria-pressed:bg-selected"
                onClick={() => change({ ...f, review: f.review === label ? '' : label })}
              >
                {label === 'Conflict' ? 'Conflicts' : label}
              </button>
            ))}
          </div>
          <TextButton onClick={() => change(all)}>Reset view</TextButton>
        </div>
        {area && (
          <div className="space-y-2 rounded-md border p-2">
            <div className="flex justify-between gap-2">
              <strong>{area.name}</strong>
              <TextButton onClick={() => change({ ...f, sheet: '' })}>Clear map</TextButton>
            </div>
            <SheetLinks sheet={area} />
          </div>
        )}
        <SegmentedControl label="Explore records" size="sm" value={mode} options={options} onChange={setMode} />
        {!labels.length && (
          <p className="text-muted-foreground">
            No matching text positions. Check the source maps for unlocated records.
          </p>
        )}
        {mode === 'maps' && <ExternalLink href={data.sources.maps.url}>Provincial planning map index</ExternalLink>}
      </SidebarSection>
      {mode === 'maps' ? (
        counts.map(({ sheet, points, entries }) => (
          <SidebarSection
            key={sheet.id}
            title={sheet.name}
            subtitle={sheet.region + ' · ' + sheet.date}
            className="space-y-2"
          >
            <p>{sheet.note}</p>
            <SheetLinks sheet={sheet} />
            <TextButton
              onClick={() => {
                change({ ...f, sheet: String(sheet.id) })
                setMode(entries ? 'names' : 'points')
              }}
            >
              Focus map · {entries} names · {points} dots
            </TextButton>
          </SidebarSection>
        ))
      ) : rows.length ? (
        <VirtualResultList
          label={mode === 'names' ? 'Named entries' : 'Printed positions'}
          items={rows}
          getKey={(r) => r.id}
          estimateSize={64}
        >
          {(r) => (
            <ResultRow
              className="border-b"
              selected={r.id === selected?.id}
              onClick={() => choose(r)}
              title={r.name}
              dotColor={palette[category(r)]}
              subtitle={r.sheet?.name + ' · ' + r.kind}
              meta={
                r.status === 'Planning only' ? undefined : (
                  <span className="text-warning-foreground">
                    {r.status}
                    {r.alternate ? ' · also ' + r.alternate : ''}
                  </span>
                )
              }
              trailing={
                <span className="text-right tabular-nums">
                  <strong className="block">{r.channel}</strong>
                  {atlas.channels.get(r.channel)?.mhz} MHz
                </span>
              }
            />
          )}
        </VirtualResultList>
      ) : (
        <SidebarSection>No matches in this list. Try another tab or clear the filters.</SidebarSection>
      )}
    </>
  )
}
