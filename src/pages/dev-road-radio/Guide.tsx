import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { CollapsibleSection, InlineAlert, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadText } from '@/lib/download'
import { channelMatches, normalize, type Atlas, type Sheet } from './model'

export function SheetLinks({ sheet }: { sheet: Sheet }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      <ExternalLink href={sheet.url}>Map PDF · {sheet.date}</ExternalLink>
      {sheet.alternate && <ExternalLink href={sheet.alternate}>District copy</ExternalLink>}
      {sheet.notices.map((url, i) => (
        <ExternalLink key={url} href={url}>
          {sheet.notices.length > 1 ? sheet.districts[i] + ' ' : ''}Road notices
        </ExternalLink>
      ))}
    </div>
  )
}

export function Channels({ atlas, choose }: { atlas: Atlas; choose: (code: string) => void }) {
  const {
    data: { federal, channels, sources },
  } = atlas
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('all')
  const shown = channels.filter(
    (c) => channelMatches(c, q) && (kind === 'all' || (kind === 'limits' ? c.exclusion : c.code.startsWith(kind))),
  )
  return (
    <>
      <SidebarSection title="Federal list" subtitle={'Revised ' + federal.revised} className="space-y-2">
        <p>Use RR for posted road calls. The person in charge selects LD for temporary work or loading.</p>
        <p className="font-medium">
          {federal.system} · {federal.bandwidthKHz} kHz · {federal.maxWatts} W maximum
        </p>
        <p>
          A valid licence with Appendix RR and RSS-119 compliant equipment are required. Amateur, marine and
          user-programmable radios are prohibited.
        </p>
        <div className="flex flex-wrap gap-3">
          <ExternalLink href={sources.ised.url}>ISED Appendix RR</ExternalLink>
          <ExternalLink href={sources.licence.url}>Licensing</ExternalLink>
          <ExternalLink href={sources.safety.url}>Safety bulletin</ExternalLink>
        </div>
        <SearchInput
          icon
          aria-label="Search federal channels"
          value={q}
          onClear={() => setQ('')}
          placeholder="RR-01, 150.080, Alaska…"
          onChange={(e) => setQ(e.target.value)}
        />
        <SegmentedControl
          label="Channel type"
          size="sm"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'all', label: 'All' },
            { value: 'RR', label: 'Road' },
            { value: 'LD', label: 'Load' },
            { value: 'limits', label: 'Limits' },
          ]}
        />
        <p className="text-muted-foreground">
          {shown.length} of {channels.length} channels · Distances are exclusion zones.
        </p>
      </SidebarSection>
      {shown.map((c) => (
        <div className="space-y-1 border-b px-4 py-3" key={c.code}>
          <div className="flex items-center justify-between">
            <strong className="text-sm tabular-nums">
              {c.code} · {c.mhz} MHz
            </strong>
            {c.code.startsWith('RR') ? (
              <TextButton onClick={() => choose(c.code)}>Find on maps</TextButton>
            ) : (
              <span>Site only</span>
            )}
          </div>
          {c.exclusion ? (
            <p className="text-warning-foreground">Exclusion zone · {c.exclusion}</p>
          ) : (
            <p className="text-muted-foreground">No additional distance limit listed</p>
          )}
        </div>
      ))}
    </>
  )
}

export function Guide({ atlas, conflicts }: { atlas: Atlas; conflicts: () => void }) {
  const [q, setQ] = useState('')
  const { data, archive } = atlas
  const link = (k: string) => (
    <ExternalLink key={k} href={data.sources[k].url}>
      {data.sources[k].title}
    </ExternalLink>
  )
  const search = normalize(q)
  const codes = data.codes.filter((c) => !q || [c.code, c.name, c.printed].some((t) => normalize(t).includes(search)))
  const matched = new Set(codes.map((c) => c.code))
  const roads = data.roads.filter(
    (r) =>
      !q ||
      matched.has(r.main) ||
      matched.has(r.branch) ||
      [r.name, r.number, r.main, r.branch].some((t) => normalize(t).includes(search)),
  )
  return (
    <div className="space-y-2 p-3">
      <p className="text-muted-foreground">Research checked {data.checked} · No field verification</p>
      <CollapsibleSection label="Calling procedures" defaultOpen contentClassName="space-y-3">
        <p>
          UP follows increasing kilometre numbers. DOWN follows decreasing numbers. Check entry boards, junctions,
          must-call signs and channel changes. Expect traffic without radios, even on a quiet channel.
        </p>
        <p>
          These dated procedures illustrate local differences. Check the latest road notice and confirm unclear signs
          with the district or operator.
        </p>
        {data.calls.map((c) => (
          <div key={c.source}>
            <ExternalLink href={data.sources[c.source].url}>{c.title}</ExternalLink>
            <p>{c.detail}</p>
          </div>
        ))}
        {link('radio')} {link('local')}
      </CollapsibleSection>
      <CollapsibleSection label="Map conflicts" contentClassName="space-y-2">
        <p>
          The coast and Vanderhoof tables differ across editions. Barlow also has a conflicting line annotation. Indian
          River has overlapping ranges. Four Merritt frequencies disagree with ISED.
        </p>
        <Button size="sm" variant="outline" onClick={conflicts}>
          Review flagged records
        </Button>
      </CollapsibleSection>
      <CollapsibleSection
        label="Signs and order forms"
        summary={String(data.signs.length)}
        contentClassName="grid gap-3"
      >
        {link('signs')}
        {data.signs.map((s) => (
          <ExternalLink key={s.form} href={s.url}>
            {s.name} · {s.form} (Word)
          </ExternalLink>
        ))}
      </CollapsibleSection>
      <CollapsibleSection label="Road and radio history" contentClassName="space-y-4">
        <p>
          About 60,000 km of B.C. resource roads are Forest Service Roads. Road permit roads have separate maintenance
          arrangements. {link('faq')}
        </p>
        {data.history.map((h) => (
          <div key={h.period} className="space-y-1 border-l-2 pl-3">
            <h3 className="font-semibold">
              {h.period} · {h.event}
            </h3>
            <p>{h.summary}</p>
            <div className="flex flex-wrap gap-x-2">{h.sources.map(link)}</div>
          </div>
        ))}
      </CollapsibleSection>
      <CollapsibleSection
        label="Quesnel archive"
        summary={data.codes.length + ' codes · ' + data.roads.length + ' rows'}
        contentClassName="space-y-3"
      >
        <InlineAlert tone="warning">
          Historical company codes only. Never infer today’s channel from this table.
        </InlineAlert>
        <SheetLinks sheet={archive} />
        {link('q')}
        <SearchInput
          icon
          aria-label="Search historical records"
          placeholder="Road, operator or code"
          value={q}
          onClear={() => setQ('')}
          onChange={(e) => setQ(e.target.value)}
        />
        <h3 className="font-semibold">Historical frequencies</h3>
        {codes.map((c) => (
          <div key={c.code} className="flex justify-between">
            <span>
              {c.code} · {c.name}
            </span>
            <span className="tabular-nums">{c.printed} MHz</span>
          </div>
        ))}
        <h3 className="font-semibold">Historical roads · {roads.length}</h3>
        {roads.map((r, i) => (
          <div className="border-b pb-2" key={i}>
            {r.number} · {r.name || 'Unnamed'}
            <p className="text-muted-foreground">
              Main {r.main || '—'} · Branch {r.branch || '—'}
            </p>
          </div>
        ))}
      </CollapsibleSection>
      <CollapsibleSection label="Sources and map credits" contentClassName="grid gap-3">
        <p>
          Dots mark the position of lettering on a planning map. A dot cannot tell you where a road, channel change,
          sign or coverage boundary lies. Some labels have no associated road name. See the original PDFs for Selkirk
          and Haida Gwaii.
        </p>
        <Button
          size="sm"
          variant="outline"
          onClick={() => downloadText(JSON.stringify(data), 'road-radio-' + data.checked + '.json', 'application/json')}
        >
          Download full catalogue (JSON)
        </Button>
        <p>Includes the reference records, district outlines and links. Your notebook has a separate export.</p>
        <p>
          Contains information licensed under the Open Government Licence – British Columbia. District outlines are
          simplified. Provincial maps © Province of British Columbia.
        </p>
        {Object.keys(data.sources).map(link)}
      </CollapsibleSection>
    </div>
  )
}
