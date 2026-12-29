import { useCallback, useMemo, useState } from 'react'
import { Accessibility, ClipboardList, Download, Footprints } from 'lucide-react'
import { CompareInLab } from '@/components/area-measures/CompareInLab'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { DataRelease } from '@/components/map/DataRelease'
import { NumberKinds } from '@/components/map/NumberKinds'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, KeyValueRows, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useFetchData } from '@/hooks/useFetchData'
import { useUrlState, type UrlCodec } from '@/hooks/useUrlState'
import { withBase } from '@/lib/dataUrl'
import { downloadText } from '@/lib/download'
import { saveForm, templates } from '@/lib/fieldNotes/forms'
import { formatNumber } from '@/lib/format'
import { SIDEWALK_MEASURES } from '@/lib/sidewalks/areaMeasureSet'
import { metresByVerdict, TRAVELLERS, VERDICTS, verdictOf } from '@/lib/sidewalks/travellers'
import { FINDINGS, type Finding, type SidewalkCity } from '@/lib/sidewalks/types'
import { FINDING_LOOK, gradeText, reasonText, surveyText, VERDICT_LOOK, widthText } from './dev-sidewalks/look'
import { SidewalkMap, type Focus, type Shown } from './dev-sidewalks/SidewalkMap'

const CITY = 'prince-george'
const TITLE = 'Sidewalks'
const CURB_FORM = templates.find(({ id }) => id === 'curb_visit')!

const travellerCodec: UrlCodec<string> = {
  encode: (id) => (id === TRAVELLERS[0].id ? null : id),
  decode: (raw) => TRAVELLERS.find(({ id }) => id === raw)?.id ?? TRAVELLERS[0].id,
}
const LAYERS = ['gaps', 'stops', 'curbs', 'steps', ...FINDINGS] as const
const shownCodec: UrlCodec<Shown> = {
  encode: (shown) => LAYERS.filter((layer) => shown[layer]).join() || null,
  decode: (raw) => {
    const on = raw?.replace('kerbs', 'curbs').split(',') ?? []
    return Object.fromEntries(LAYERS.map((layer) => [layer, on.includes(layer)])) as Shown
  },
}

type Row = {
  piece: number
  name: string
  kind: string
  verdict: string
  found: string
  survey: string
  metres: number
  grade: number | null
  width: number | null
  people: number
  center: [number, number]
}
const columns = [
  textColumn<Row>('name', 'Place', (row) => row.name),
  textColumn<Row>('kind', 'Kind', (row) => row.kind),
  textColumn<Row>('verdict', 'Verdict', (row) => row.verdict),
  textColumn<Row>('found', 'What was found', (row) => row.found),
  textColumn<Row>('survey', '2017 survey', (row) => row.survey),
  numberColumn<Row>('metres', 'Length (m)', (row) => row.metres),
  numberColumn<Row>('grade', 'Slope (%)', (row) => row.grade),
  numberColumn<Row>('width', 'Width (m)', (row) => row.width),
  numberColumn<Row>('people', 'People within 400 m', (row) => row.people),
]
const kmText = (metres: number) => `${(metres / 1000).toFixed(1)} km`

export default function DevSidewalks() {
  useDocumentTitle(`${TITLE} · PGMaps`)
  const { data, loading, error, retry } = useFetchData<SidewalkCity>(withBase(`/data/sidewalks/${CITY}.json`))
  if (data) return <SidewalkPage city={data} />
  return (
    <div className="p-6">
      <ListState
        loading={loading}
        loadingLabel="Loading Prince George…"
        empty={!!error}
        emptyLabel="The sidewalks could not be loaded."
      />
      {error && <TextButton onClick={retry}>Try again</TextButton>}
    </div>
  )
}

function SidewalkPage({ city }: { city: SidewalkCity }) {
  const [travellerId, setTraveller] = useUrlState('for', travellerCodec)
  const [shown, setShown] = useUrlState('show', shownCodec)
  const [selected, setSelected] = useState<number | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)
  const traveller = TRAVELLERS.find(({ id }) => id === travellerId)!

  const noted = useMemo(() => {
    const byPiece = new Map<number, Finding[]>()
    for (const { kind, piece } of city.survey?.found ?? [])
      if (piece !== null) byPiece.set(piece, [...(byPiece.get(piece) ?? []), kind])
    return byPiece
  }, [city])
  const rows = useMemo(
    () =>
      city.pieces.map((piece, i): Row & { order: number } => {
        const walk = city.walks[piece.walk]
        const { verdict, reason } = verdictOf(piece, walk, traveller)
        return {
          piece: i,
          name: walk.name,
          kind: walk.kind,
          verdict: VERDICT_LOOK[verdict].label,
          found: reasonText(reason, piece, walk),
          survey: surveyText(noted.get(i) ?? [], walk),
          metres: piece.metres,
          grade: piece.grade,
          width: walk.width,
          people: piece.people,
          center: piece.center,
          order: VERDICTS.indexOf(verdict),
        }
      }),
    [city, traveller, noted],
  )
  const first = useMemo(
    () => rows.filter(({ order }) => VERDICTS[order] === 'barrier').sort((a, b) => b.people - a.people),
    [rows],
  )
  const metres = useMemo(() => metresByVerdict(city.pieces, city.walks, traveller), [city, traveller])
  const total = VERDICTS.reduce((sum, verdict) => sum + metres[verdict], 0)
  const gapMetres = city.streets.gaps.reduce((sum, gap) => sum + gap.metres, 0)
  const surveyed = city.walks.filter((one) => one.surveyed).length
  const curbs = city.crossings.filter(({ curb }) => curb !== 'unknown').length

  const source = useMemo(
    () =>
      defineTableSource<Row>({
        id: 'sidewalks',
        label: `Sidewalks: ${traveller.label.toLowerCase()}`,
        rows,
        columns,
        getRowId: (row) => String(row.piece),
        getRowCenter: (row) => row.center,
      }),
    [rows, traveller],
  )
  const sources = useMemo(() => [source], [source])
  const selectRow = useCallback((row: Row) => setSelected(row.piece), [])
  const table = useMapTable({
    sources,
    selectedRowId: selected === null ? null : String(selected),
    onSelectRow: selectRow,
  })
  const toggle = (layer: keyof Shown) => (on: boolean) => setShown({ ...shown, [layer]: on })
  const piece = selected === null ? null : city.pieces[selected]
  const walk = piece && city.walks[piece.walk]
  const subtitle = `${city.name} · slope and width`

  return (
    <MapSectionLayout
      table={table}
      desktopSidebarWidth={400}
      mobileInitialSheetState="half"
      showMobilePeek
      mobilePeekTitle={TITLE}
      mobilePeekSubtitle={subtitle}
      sidebar={
        <MapSidebarShell
          title={TITLE}
          subtitle={subtitle}
          icon={Footprints}
          density="compact"
          className={MAP_SIDEBAR_CLASS}
        >
          <SidebarSection className="space-y-3">
            <SelectField label="Travelling with" value={travellerId} onChange={(e) => setTraveller(e.target.value)}>
              {TRAVELLERS.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </SelectField>
            <StatGroup
              variant="tiles"
              size="sm"
              columns={2}
              items={VERDICTS.map((verdict) => ({
                label: VERDICT_LOOK[verdict].label,
                value: `${((metres[verdict] / total) * 100).toFixed(metres[verdict] / total < 0.1 ? 1 : 0)}%`,
              }))}
            />
            <p className="text-xs leading-5 text-muted-foreground">
              Of {kmText(total)} of sidewalk and walkway. A barrier is over {traveller.grade.barrier}% for 12 m, or
              under {traveller.width.barrier} m wide. Harder is over {traveller.grade.harder}%, or under{' '}
              {traveller.width.harder} m. {traveller.source}.
            </p>
            <CompareInLab set={SIDEWALK_MEASURES} measure={`${traveller.id}.hard`} />
          </SidebarSection>
          {piece && walk && (
            <SidebarSection title={walk.name} subtitle={walk.kind === 'sidewalk' ? 'Sidewalk' : 'Walkway'}>
              <KeyValueRows
                variant="grid"
                rows={[
                  { label: 'Verdict', value: rows[selected!].verdict },
                  { label: 'What was found', value: rows[selected!].found },
                  { label: 'Steepest 12 m', value: gradeText(piece.grade) },
                  { label: 'Width', value: widthText(walk.width) },
                  { label: '2017 survey', value: rows[selected!].survey },
                  { label: 'Surface', value: walk.surface },
                  { label: 'Laid', value: walk.built === null ? 'Not recorded' : String(walk.built) },
                  { label: 'Length', value: `${formatNumber(piece.metres)} m` },
                  { label: 'People within 400 m', value: formatNumber(piece.people) },
                  { label: 'Bus stops within 50 m', value: formatNumber(piece.stops) },
                  { label: 'City number', value: walk.id },
                ]}
              />
              <TextButton className="mt-2" onClick={() => setSelected(null)}>
                Close
              </TextButton>
            </SidebarSection>
          )}
          <SidebarSection title="What is missing" icon={Accessibility} className="space-y-2">
            <CheckboxField
              label={`Main streets with no sidewalk (${kmText(gapMetres)} of ${Math.round(city.streets.km)} km)`}
              checked={shown.gaps}
              onCheckedChange={toggle('gaps')}
            />
            <CheckboxField
              label={`Bus stops with no sidewalk (${city.stops.length})`}
              checked={shown.stops}
              onCheckedChange={toggle('stops')}
            />
            <CheckboxField
              label={`Crossings (curb recorded at ${curbs} of ${city.crossings.length})`}
              checked={shown.curbs}
              onCheckedChange={toggle('curbs')}
            />
            <CheckboxField
              label={`Steps on OpenStreetMap (${city.steps.length}; most are not on it)`}
              checked={shown.steps}
              onCheckedChange={toggle('steps')}
            />
            <p className="text-xs leading-5 text-muted-foreground">
              A raised curb stops a wheelchair. The form below opens in PGMaps Field and Explorer; what it brings back
              is read by someone before it goes on this map.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => downloadText(saveForm(CURB_FORM), 'curb-visit.json', 'application/json')}
            >
              <Download className="size-4" />
              Curb visit form
            </Button>
          </SidebarSection>
          {city.survey && (
            <SidebarSection title="Found by the city’s 2017 survey" icon={ClipboardList} className="space-y-2">
              {FINDINGS.map((kind) => (
                <CheckboxField
                  key={kind}
                  label={`${FINDING_LOOK[kind].label} (${city.survey!.found.filter((one) => one.kind === kind).length})`}
                  checked={shown[kind]}
                  onCheckedChange={toggle(kind)}
                />
              ))}
              <p className="text-xs leading-5 text-muted-foreground">
                Noted on foot in {city.survey.when}, on {formatNumber(surveyed)} of today’s{' '}
                {formatNumber(city.walks.length)} paths. Some will have been fixed since, so these do not change the
                verdicts.
              </p>
            </SidebarSection>
          )}
          <Method city={city} />
          <VirtualResultList
            items={first}
            label="Barriers, most people nearby first"
            getKey={(row) => String(row.piece)}
            estimateSize={56}
          >
            {(row) => (
              <ResultRow
                className="border-b"
                title={row.name}
                subtitle={`${row.found} · ${formatNumber(row.people)} people within 400 m`}
                trailing={`${formatNumber(row.metres)} m`}
                dotColor={VERDICT_LOOK.barrier.color}
                selected={selected === row.piece}
                onClick={() => {
                  setSelected(row.piece)
                  setFocus((old) => ({ center: row.center, nonce: (old?.nonce ?? 0) + 1 }))
                }}
              />
            )}
          </VirtualResultList>
        </MapSidebarShell>
      }
    >
      <SidewalkMap
        city={city}
        traveller={traveller}
        shown={shown}
        selected={selected}
        focus={focus}
        onSelect={setSelected}
        deferResize={table.deferResize}
      >
        <MapTableBridge table={table} />
      </SidewalkMap>
    </MapSectionLayout>
  )
}

function Method({ city: { built, release, survey } }: { city: SidewalkCity }) {
  return (
    <CollapsibleSection
      label="How it is worked out"
      contentClassName="space-y-2 px-3 pb-3 text-xs leading-5 text-muted-foreground"
    >
      <NumberKinds
        recorded="Where paths are, their width and surface, bus stops, curbs, the 2017 survey"
        measured="Slope"
        assumed="The limits for a power chair, and for a stroller, walker or cane"
      />
      <p>
        Slope is from the ground a metre apart along each path. It is the steepest 12 m over a place, so a short bump
        does not count. Bridges have no slope here, and a stretch over 20% is marked not measured: it is likely steps,
        or a bank beside the path.
      </p>
      <p>
        The city’s lines can be a metre or two off. Moving them 2 m keeps seven to nine in ten of the steepest
        stretches, so visit a place before acting on it. Main streets are arterials and collectors with 100 people
        within 400 m.
      </p>
      <p>
        Sidewalks: {built.sidewalks}. Ground: {built.ground}. Crossings: {built.crossings}. People: {built.census}.
        {survey && ` Survey: ${survey.source}, ${survey.when}, by Opus.`}
        <DataRelease release={release} path={`/data/sidewalks/${CITY}.json`} />
      </p>
      <p>
        After <ExternalLink href="https://www.betterplaces.auckland.ac.nz/">MATE</ExternalLink> by the Better Places
        Lab, University of Auckland. US limits:{' '}
        <ExternalLink href="https://www.access-board.gov/prowag/">PROWAG</ExternalLink>.
      </p>
    </CollapsibleSection>
  )
}
