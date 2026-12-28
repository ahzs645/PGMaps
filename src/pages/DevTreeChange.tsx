import { useCallback, useMemo, useState } from 'react'
import { Download, Trees } from 'lucide-react'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { NumberKinds } from '@/components/map/NumberKinds'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { CheckboxField } from '@/components/ui/form-field'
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
import type { Fate } from '@/lib/treeChange/match'
import type { TreeArea } from '@/lib/treeChange/types'
import { FATE_LOOK, heightText, treeName } from './dev-tree-change/look'
import { TreeMap, type Focus } from './dev-tree-change/TreeMap'

const AREA = 'south-fort-george'
const TITLE = 'Tree change'
const TREE_FORM = templates.find(({ id }) => id === 'tree_visit')!
/** The order they are drawn in, what changed on top. */
const DRAWN: Fate[] = ['standing', 'unclear', 'new', 'gone']
const START: Fate[] = ['standing', 'new', 'gone']

const shownCodec: UrlCodec<Fate[]> = {
  encode: (shown) => (shown.join() === START.join() ? null : shown.join() || 'none'),
  decode: (raw) => (raw ? DRAWN.filter((fate) => raw.split(',').includes(fate)) : START),
}

type Row = {
  tree: number
  name: string
  fate: string
  before: number | null
  after: number | null
  width: number
  center: [number, number]
}
const percent = (share: number) => `${(share * 100).toFixed(1)}%`

export default function DevTreeChange() {
  useDocumentTitle(`${TITLE} · PGMaps`)
  const { data, loading, error, retry } = useFetchData<TreeArea>(withBase(`/data/trees/${AREA}.json`))
  if (data) return <TreePage area={data} />
  return (
    <div className="p-6">
      <ListState
        loading={loading}
        loadingLabel="Loading trees…"
        empty={!!error}
        emptyLabel="The trees could not be loaded."
      />
      {error && <TextButton onClick={retry}>Try again</TextButton>}
    </div>
  )
}

function TreePage({ area }: { area: TreeArea }) {
  const { trees, counts, canopy, surveys } = area
  const [first, second] = surveys
  const [shown, setShown] = useUrlState('show', shownCodec)
  const [selected, setSelected] = useState<number | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)

  const rows = useMemo(
    () =>
      trees.number.map(
        (number, tree): Row => ({
          tree,
          name: treeName(number),
          fate: FATE_LOOK[trees.fate[tree]].label,
          before: trees.before[tree],
          after: trees.after[tree],
          width: trees.width[tree],
          center: trees.point[tree],
        }),
      ),
    [trees],
  )
  const gone = useMemo(
    () => rows.filter(({ tree }) => trees.fate[tree] === 'gone').sort((a, b) => b.width - a.width),
    [rows, trees],
  )
  const source = useMemo(
    () =>
      defineTableSource<Row>({
        id: 'trees',
        label: 'Trees',
        rows,
        columns: [
          textColumn<Row>('name', 'Tree', (row) => row.name),
          textColumn<Row>('fate', 'What happened', (row) => row.fate),
          numberColumn<Row>('before', `Height ${first} (m)`, (row) => row.before),
          numberColumn<Row>('after', `Height ${second} (m)`, (row) => row.after),
          numberColumn<Row>('width', 'Crown width (m)', (row) => row.width),
          numberColumn<Row>('lon', 'Longitude', (row) => row.center[0]),
          numberColumn<Row>('lat', 'Latitude', (row) => row.center[1]),
        ],
        getRowId: (row) => String(row.tree),
        getRowCenter: (row) => row.center,
      }),
    [rows, first, second],
  )
  const sources = useMemo(() => [source], [source])
  const selectRow = useCallback((row: Row) => setSelected(row.tree), [])
  const table = useMapTable({
    sources,
    selectedRowId: selected === null ? null : String(selected),
    onSelectRow: selectRow,
  })
  const row = selected === null ? null : rows[selected]
  const visits = selected === null ? [] : area.visits.filter(({ number }) => number === trees.number[selected])
  const subtitle = `${area.name} · ${first} and ${second}`

  return (
    <MapSectionLayout
      table={table}
      desktopSidebarWidth={400}
      mobileInitialSheetState="half"
      showMobilePeek
      mobilePeekTitle={TITLE}
      mobilePeekSubtitle={subtitle}
      sidebar={
        <MapSidebarShell title={TITLE} subtitle={subtitle} icon={Trees} density="compact" className={MAP_SIDEBAR_CLASS}>
          <SidebarSection title="Under trees" subtitle={`Share of ${formatNumber(Math.round(canopy.hectares))} ha`}>
            <StatGroup
              variant="tiles"
              size="sm"
              columns={2}
              items={surveys.map((year, i) => ({ label: String(year), value: percent(canopy.share[i]) }))}
            />
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Canopy over 3 m, buildings left out. {canopy.lost} ha was lost and {canopy.gained} ha gained. This is the
              steadier figure: it does not depend on telling one tree from the next.
            </p>
          </SidebarSection>
          <SidebarSection title="Trees" subtitle="The usual settings, and the least and most with others">
            {[...DRAWN].reverse().map((fate) => (
              <CheckboxField
                key={fate}
                label={`${FATE_LOOK[fate].label}: ${formatNumber(counts[fate].usual)} (${formatNumber(counts[fate].least)} to ${formatNumber(counts[fate].most)})`}
                checked={shown.includes(fate)}
                onCheckedChange={(on) => setShown(DRAWN.filter((one) => (one === fate ? on : shown.includes(one))))}
              />
            ))}
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              “Cannot tell” is where the canopy still stands and one tree cannot be paired with one, mostly in dense
              woods.
            </p>
          </SidebarSection>
          {row && (
            <SidebarSection title={row.name} subtitle={row.fate}>
              <KeyValueRows
                variant="grid"
                rows={[
                  { label: `Height in ${first}`, value: heightText(row.before) },
                  { label: `Height in ${second}`, value: heightText(row.after) },
                  { label: 'Crown width', value: `${row.width.toFixed(1)} m` },
                  ...visits.map(({ on, found, species }) => ({
                    label: `Visited ${on}`,
                    value: [found, species].filter(Boolean).join(', '),
                  })),
                ]}
              />
              <TextButton className="mt-2" onClick={() => setSelected(null)}>
                Close
              </TextButton>
            </SidebarSection>
          )}
          <SidebarSection title="Check a tree" className="space-y-2">
            <p className="text-xs leading-5 text-muted-foreground">
              Each tree has a number that stays with it when the map is built again. This form opens in PGMaps Field and
              Explorer. What it brings back is read by someone before it goes on this map.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => downloadText(saveForm(TREE_FORM), 'tree-visit.json', 'application/json')}
            >
              <Download className="size-4" />
              Tree visit form
            </Button>
          </SidebarSection>
          <Method area={area} />
          <VirtualResultList
            items={gone}
            label="Trees gone, widest crown first"
            getKey={(one) => String(one.tree)}
            estimateSize={56}
          >
            {(one) => (
              <ResultRow
                className="border-b"
                title={one.name}
                subtitle={`${heightText(one.before)} tall in ${first}`}
                trailing={`${one.width.toFixed(1)} m wide`}
                dotColor={FATE_LOOK.gone.color}
                selected={selected === one.tree}
                onClick={() => {
                  setSelected(one.tree)
                  setFocus((old) => ({ center: one.center, nonce: (old?.nonce ?? 0) + 1 }))
                }}
              />
            )}
          </VirtualResultList>
        </MapSidebarShell>
      }
    >
      <TreeMap
        area={area}
        shown={shown}
        selected={selected}
        focus={focus}
        onSelect={setSelected}
        deferResize={table.deferResize}
      >
        <MapTableBridge table={table} />
      </TreeMap>
    </MapSectionLayout>
  )
}

function Method({ area: { checked, parkTrees, runs, release, sheet, surveys, ground } }: { area: TreeArea }) {
  return (
    <CollapsibleSection
      label="How it is worked out"
      contentClassName="space-y-2 px-3 pb-3 text-xs leading-5 text-muted-foreground"
    >
      <NumberKinds
        recorded="Buildings, street lights, the city’s park trees"
        measured="Heights and canopy"
        estimated="Which tops are trees, and which are gone or new"
      />
      <p>
        Measured from the air, in July and August {surveys[0]} and on 13 July {surveys[1]}. A tree is the highest point
        around it, 3 m or taller, with the canopy that falls away from it. Roofs, street lights, bridges and power lines
        are left out, though a few poles and wires get through.
      </p>
      <p>
        A tree is gone, or new, only where most of its crown is missing from the other survey. In {checked.each} of each
        picked at random and checked by eye on the height pictures, {checked.gone.right} of those gone and{' '}
        {checked.new.right} of those new were plainly right, and {checked.gone.wrong} and {checked.new.wrong} plainly
        wrong. The rest could not be told.
      </p>
      <p>
        It finds tops and not trunks: {formatNumber(parkTrees.found)} of the city’s {formatNumber(parkTrees.listed)}{' '}
        park trees here have one within 2.5 m. Small, young and crowded trees are missed most. The ranges come from{' '}
        {runs} runs with one setting changed. The two surveys agree on bare ground to {Math.abs(ground.middle * 100)}{' '}
        cm. Why a tree went is not known, nor its species.
      </p>
      <p>
        LidarBC sheet {sheet}. Release {release}.{' '}
        <ExternalLink href={withBase(`/data/trees/${AREA}.json`)}>Download</ExternalLink>
      </p>
      <p>
        After <ExternalLink href="https://www.betterplaces.auckland.ac.nz/">ALTO</ExternalLink> by the Better Places
        Lab, University of Auckland.
      </p>
    </CollapsibleSection>
  )
}
