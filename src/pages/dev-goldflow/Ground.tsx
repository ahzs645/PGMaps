import { useMemo, useState } from 'react'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import {
  DashboardActions,
  DashboardLayoutPicker,
  DashboardWorkspace,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { InlineAlert } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import { nearestOnStem } from '@/lib/goldflow/network'
import type { FieldStation, FiledReport, Study, StudyHole } from '@/lib/goldflow/study'
import { BcerTable } from '../dev-bcer/WellTable'
import { DepthLog } from '../dev-drillholes/DepthLog'
import { HoleBar } from '../dev-drillholes/HoleBar'
import { Underground } from '../dev-drillholes/Underground'
import { useHoleSet } from '../dev-drillholes/useHoles'
import { CreekSection } from './CreekSection'
import { GroundMap } from './GroundMap'
import { digits, FIELD } from './look'
import { GROUND, GROUND_COLUMNS } from './workspaces'

const tenth = (value: number) => digits(value, 1)
const REPORT_COLUMNS = [
  textColumn<FiledReport>('id', 'Report', (row) => row.id, { width: 100 }),
  numberColumn<FiledReport>('year', 'Year', (row) => row.year, { format: String, width: 90 }),
  textColumn<FiledReport>('property', 'Property', (row) => row.property, { width: 180 }),
  textColumn<FiledReport>('work', 'Work', (row) => row.work, { width: 200 }),
  textColumn<FiledReport>('title', 'Title', (row) => row.title, { width: 360 }),
]
const STATION_COLUMNS = [
  textColumn<FieldStation>('id', 'Station', (row) => row.id, { width: 130 }),
  textColumn<FieldStation>('exposure', 'Rock seen', (row) => row.exposure, { width: 160 }),
  textColumn<FieldStation>('metasediment', 'Metasediment', (row) => (row.metasediment ? 'Reported' : 'No'), {
    width: 140,
  }),
  textColumn<FieldStation>('veining', 'Quartz veins', (row) => (row.veining ? 'Reported' : 'No'), { width: 130 }),
]
const KINDS = { holes: 'Drillholes', reports: 'Assessment reports', stations: 'Field stations' } as const
type Kind = keyof typeof KINDS
const NOTHING = () => {}

/** What lies under the creek: the drillhole explorer's own 3D view and log, on the study's holes. */
export function Ground({
  study,
  selected,
  onSelect,
}: {
  study: Study
  selected: string | null
  onSelect: (id: string | null) => void
}) {
  const layout = useDashboardLayout(GROUND)
  const [kind, setKind] = useState<Kind>('holes')
  const sites = useMemo(() => study.holes.map(({ site }) => site), [study])
  // The 3D view and the log always have a hole to show; the bar with its facts opens only for a chosen one.
  const site = sites.find(({ id }) => id === selected) ?? sites[0] ?? null
  const set = useHoleSet(study.holes, sites, site, onSelect, study.id, study.located)
  const { hole, pointing, paint, rocks, mark, pick } = set
  const table = useMemo(() => {
    const columns = [
      textColumn<StudyHole>('name', 'Hole', (row) => row.site.name, { width: 140 }),
      numberColumn<StudyHole>('length', 'Length (m)', (row) => row.site.length, { format: tenth, width: 120 }),
      numberColumn<StudyHole>('rock', 'Rock at (m)', (row) => row.rock, { format: tenth, width: 120 }),
      numberColumn<StudyHole>('dip', 'Dip (°)', (row) => row.site.dip, { format: tenth, width: 100 }),
      numberColumn<StudyHole>('along', 'Along creek (m)', (row) => nearestOnStem(study.network, row.x, row.y).along, {
        format: (value) => digits(value),
        width: 150,
      }),
      numberColumn<StudyHole>('off', 'Off creek (m)', (row) => nearestOnStem(study.network, row.x, row.y).off, {
        format: (value) => digits(value),
        width: 140,
      }),
      textColumn<StudyHole>('report', 'Report', (row) => row.site.report, { width: 100 }),
    ]
    return {
      id: 'holes',
      label: KINDS.holes,
      color: '#db2777',
      shape: 'point' as const,
      rows: study.holes,
      columns,
      getRowId: (row: StudyHole) => row.site.id,
      status: 'ready' as const,
      exportFileName: 'creek-holes',
    }
  }, [study])
  const shared = { shape: 'point' as const, status: 'ready' as const }
  const kinds = (Object.keys(KINDS) as Kind[]).filter((each) => study[each].length > 0)
  const choice = kinds.length > 1 && (
    <StyledSelect
      aria-label="What the table lists"
      value={kind}
      onChange={(event) => setKind(event.target.value as Kind)}
      className={`${FIELD} w-44`}
    >
      {kinds.map((each) => (
        <option key={each} value={each}>
          {KINDS[each]}
        </option>
      ))}
    </StyledSelect>
  )
  const frame = { toolbarFilters: choice, className: 'min-h-0 flex-1 basis-0 rounded-xl bg-card' }
  return (
    <>
      <DashboardActions width={360}>
        <p className="text-sm font-semibold tabular-nums">{digits(study.holes.length)} holes</p>
        <DashboardLayoutPicker config={GROUND} layout={layout} label="Underground layout" />
      </DashboardActions>
      {!study.holes.length && (
        <InlineAlert>This study has no drill logs. Add a logs.csv to it to see its holes in 3D.</InlineAlert>
      )}
      {selected && site && (
        <div className="flex shrink-0 rounded-xl border bg-card p-2">
          <HoleBar
            site={site}
            holes={0}
            findings={set.findings}
            onMark={(depth) => pick(site.id, depth)}
            onClose={() => onSelect(null)}
          />
        </div>
      )}
      <DashboardWorkspace
        columns={GROUND_COLUMNS}
        layout={layout}
        alsoHidden={hole ? [] : ['underground', 'log']}
        contents={{
          map: <GroundMap study={study} selected={selected} onSelect={onSelect} />,
          table:
            kind === 'reports' ? (
              <BcerTable
                {...frame}
                key="reports"
                source={{
                  ...shared,
                  id: 'reports',
                  label: KINDS.reports,
                  color: '#0f766e',
                  rows: study.reports,
                  columns: REPORT_COLUMNS,
                  getRowId: (row: FiledReport) => row.id,
                  exportFileName: 'creek-reports',
                }}
                onSelect={NOTHING}
              />
            ) : kind === 'stations' ? (
              <BcerTable
                {...frame}
                key="stations"
                source={{
                  ...shared,
                  id: 'stations',
                  label: KINDS.stations,
                  color: '#65a30d',
                  rows: study.stations,
                  columns: STATION_COLUMNS,
                  getRowId: (row: FieldStation) => row.id,
                  exportFileName: 'creek-stations',
                }}
                onSelect={NOTHING}
              />
            ) : (
              <BcerTable
                {...frame}
                key="holes"
                source={table}
                selectedRowId={selected}
                onSelect={(row: StudyHole) => onSelect(row.site.id)}
              />
            ),
          underground: hole && (
            <Underground
              key={study.id}
              initial={null}
              holes={study.holes}
              selected={hole.site.id}
              paint={paint}
              onPaint={set.choosePaint}
              rocks={rocks}
              ground={set.ground}
              onGround={set.onGround}
              onOnGround={set.chooseOnGround}
              mark={mark}
              pointing={pointing}
              onPick={pick}
              strata={set.strata}
              faults={study.faults}
              located={study.located}
            />
          ),
          section: <CreekSection study={study} selected={selected} onSelect={onSelect} />,
          log: hole && (
            <DepthLog
              hole={hole}
              rocks={rocks}
              pointing={pointing}
              chosen={set.metal}
              onMetal={set.chooseMetal}
              mark={mark?.depth ?? null}
              onMark={(depth) => pick(hole.site.id, depth)}
              matches={set.strata.matches?.get(hole.site.id) ?? null}
              rock={study.holes.find(({ site: { id } }) => id === hole.site.id)?.rock ?? null}
            />
          ),
        }}
      />
    </>
  )
}
