import { useCallback, useMemo, useState } from 'react'
import { Download, Trees } from 'lucide-react'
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
import { SegmentedControl } from '@/components/ui/segmented-control'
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
import { DRAWN, type Fate } from '@/lib/treeChange/match'
import { TREE_MEASURES } from '@/lib/treeChange/areaMeasureSet'
import type { TreeCity, TreePoint } from '@/lib/treeChange/types'
import { FATE_LOOK, heightText, shareText, treeName, type Shading } from './dev-tree-change/look'
import { TreeMap, type Focus } from './dev-tree-change/TreeMap'

/** The cities built are in scripts/trees/cities. The page shows one until there are two. */
const CITY = 'prince-george'
const hectares = (area: number) => (area < 10 ? area.toFixed(1) : formatNumber(Math.round(area)))
const TITLE = 'Tree change'
const TREE_FORM = templates.find(({ id }) => id === 'tree_visit')!
const START: Fate[] = ['standing', 'new', 'gone']
const SHADINGS: { value: Shading; label: string }[] = [
  { value: 'change', label: 'What changed' },
  { value: 'cover', label: 'Trees now' },
]

const shownCodec: UrlCodec<Fate[]> = {
  encode: (shown) => (shown.join() === START.join() ? null : shown.join() || 'none'),
  decode: (raw) => (raw ? DRAWN.filter((fate) => raw.split(',').includes(fate)) : START),
}
const shadingCodec: UrlCodec<Shading> = {
  encode: (shading) => (shading === 'change' ? null : shading),
  decode: (raw) => (raw === 'cover' ? raw : 'change'),
}
const areaCodec: UrlCodec<string> = { encode: (value) => value || null, decode: (raw) => raw ?? '' }

/** One neighbourhood in the table. */
type Row = TreeCity['communities'][number] & { center: [number, number] }
const share = (part: number, whole: number) => (whole ? Math.round((1000 * part) / whole) / 10 : null)

export default function DevTreeChange() {
  useDocumentTitle(`${TITLE} · PGMaps`)
  const { data, loading, error, retry } = useFetchData<TreeCity>(withBase(`/data/trees/${CITY}.json`))
  if (data) return <TreePage city={data} />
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

function TreePage({ city }: { city: TreeCity }) {
  const { surveys, communities, counts } = city
  const [first, second] = surveys
  const [shown, setShown] = useUrlState('show', shownCodec)
  const [shading, setShading] = useUrlState('shade', shadingCodec)
  const [area, setArea] = useUrlState('area', areaCodec)
  const [tree, setTree] = useState<TreePoint | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)

  const place = communities.findIndex(({ name }) => name === area)
  const community = place < 0 ? null : place
  const canopy = community === null ? city.canopy : communities[community].canopy
  const biggest = useMemo(
    () => city.biggest.filter((one) => community === null || one.community === community),
    [city, community],
  )

  const source = useMemo(
    () =>
      defineTableSource<Row>({
        id: 'neighbourhoods',
        label: 'Neighbourhoods',
        rows: communities.map((one) => ({
          ...one,
          center: [(one.bbox[0] + one.bbox[2]) / 2, (one.bbox[1] + one.bbox[3]) / 2],
        })),
        columns: [
          textColumn<Row>('name', 'Neighbourhood', (row) => row.name),
          numberColumn<Row>('hectares', 'Land (ha)', (row) => row.canopy.looked),
          numberColumn<Row>('was', `Under trees ${first} (%)`, (row) => share(row.canopy.was, row.canopy.looked)),
          numberColumn<Row>('is', `Under trees ${second} (%)`, (row) => share(row.canopy.is, row.canopy.looked)),
          numberColumn<Row>('lost', 'Lost (ha)', (row) => row.canopy.lost),
          numberColumn<Row>('gained', 'Gained (ha)', (row) => row.canopy.gained),
          numberColumn<Row>('gone', 'Trees gone', (row) => row.trees.gone),
          numberColumn<Row>('new', 'New trees', (row) => row.trees.new),
        ],
        getRowId: (row) => row.name,
        getRowCenter: (row) => row.center,
      }),
    [communities, first, second],
  )
  const sources = useMemo(() => [source], [source])
  const selectRow = useCallback((row: Row) => setArea(row.name), [setArea])
  const table = useMapTable({ sources, selectedRowId: area || null, onSelectRow: selectRow })
  const subtitle = `${city.name} · ${first} and ${second}`

  const countText = (fate: Fate) => {
    if (community !== null) return formatNumber(communities[community].trees[fate])
    const { usual, least, most } = counts[fate]
    return `${formatNumber(usual)} (${formatNumber(least)} to ${formatNumber(most)})`
  }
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
          <SidebarSection className="space-y-3">
            <SelectField label="Where" value={area} onChange={(event) => setArea(event.target.value)}>
              <option value="">The whole city</option>
              {communities.map(({ name }) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </SelectField>
            <SegmentedControl label="Shade by" value={shading} options={SHADINGS} onChange={setShading} />
            <CompareInLab set={TREE_MEASURES} measure={shading === 'cover' ? 'canopy' : 'change'} />
          </SidebarSection>
          {tree && <TreeDetails tree={tree} city={city} onClose={() => setTree(null)} />}
          <SidebarSection title="Under trees" subtitle={`Share of ${formatNumber(Math.round(canopy.looked))} ha`}>
            <StatGroup
              variant="tiles"
              size="sm"
              columns={2}
              items={[
                { label: String(first), value: shareText(canopy.was, canopy) },
                { label: String(second), value: shareText(canopy.is, canopy) },
              ]}
            />
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Canopy over 3 m, buildings left out. {hectares(canopy.lost)} ha was lost and {hectares(canopy.gained)} ha
              gained. This is the steadier figure: it does not depend on telling one tree from the next.
            </p>
          </SidebarSection>
          <SidebarSection
            title="Single trees"
            subtitle={
              community === null
                ? 'The usual settings, and the least and most with others'
                : `Within ${city.town} m of a street or building`
            }
          >
            {[...DRAWN].reverse().map((fate) => (
              <CheckboxField
                key={fate}
                label={`${FATE_LOOK[fate].label}: ${countText(fate)}`}
                checked={shown.includes(fate)}
                onCheckedChange={(on) => setShown(DRAWN.filter((one) => (one === fate ? on : shown.includes(one))))}
              />
            ))}
            <p className="mt-2 text-xs leading-5 text-muted-foreground">
              Zoom in to see them. Only trees within {city.town} m of a street or building are counted one by one: in
              deep woods the crowns run together. “Cannot tell” is where the canopy still stands and one tree cannot be
              paired with one.
            </p>
          </SidebarSection>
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
          <Method city={city} />
          <VirtualResultList
            items={biggest}
            label="Widest crowns gone"
            getKey={(one) => String(one.number)}
            estimateSize={56}
          >
            {(one) => (
              <ResultRow
                className="border-b"
                title={treeName(one.number)}
                subtitle={`${heightText(one.height)} tall in ${first}, ${communities[one.community].name}`}
                trailing={`${one.width.toFixed(1)} m wide`}
                dotColor={FATE_LOOK.gone.color}
                selected={tree?.id === one.number}
                onClick={() => {
                  setTree({ id: one.number, fate: 'gone', was: one.height * 10, width: one.width * 10 })
                  setFocus((old) => ({ center: one.point, nonce: (old?.nonce ?? 0) + 1 }))
                }}
              />
            )}
          </VirtualResultList>
        </MapSidebarShell>
      }
    >
      <TreeMap
        city={city}
        shading={shading}
        community={community}
        shown={shown}
        selected={tree?.id ?? null}
        focus={focus}
        onSelect={setTree}
        deferResize={table.deferResize}
      >
        <MapTableBridge table={table} />
      </TreeMap>
    </MapSectionLayout>
  )
}

function TreeDetails({ tree, city, onClose }: { tree: TreePoint; city: TreeCity; onClose: () => void }) {
  const [first, second] = city.surveys
  const height = (tenths?: number) => heightText(tenths === undefined ? null : tenths / 10)
  return (
    <SidebarSection title={treeName(tree.id)} subtitle={FATE_LOOK[tree.fate].label}>
      <KeyValueRows
        variant="grid"
        rows={[
          { label: `Height in ${first}`, value: height(tree.was) },
          { label: `Height in ${second}`, value: height(tree.is) },
          { label: 'Crown width', value: `${(tree.width / 10).toFixed(1)} m` },
          ...(tree.park ? [{ label: 'Nearest on the city’s list', value: tree.park }] : []),
          ...city.visits
            .filter(({ number }) => number === tree.id)
            .map(({ on, found, species }) => ({
              label: `Visited ${on}`,
              value: [found, species].filter(Boolean).join(', '),
            })),
        ]}
      />
      <TextButton className="mt-2" onClick={onClose}>
        Close
      </TextButton>
    </SidebarSection>
  )
}

function Method({ city }: { city: TreeCity }) {
  const { checked, parkTrees, runs, release, sheets, surveys, ground, town } = city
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
        around it, 3 m or taller, with the canopy that falls away from it. Roofs, street lights, bridges, railways and
        power lines are left out, though a few wires, trucks and new roofs get through. Trees more than {town} m from a
        street, a building or a tree on the city’s list count towards canopy only.
      </p>
      <p>
        A tree is gone, or new, only where most of its crown is missing from the other survey.
        {checked && (
          <>
            {' '}
            In {checked.each} of each picked at random and checked by eye on the height pictures, {checked.gone.right}{' '}
            of those gone and {checked.new.right} of those new were plainly right, and {checked.gone.wrong} and{' '}
            {checked.new.wrong} plainly wrong. The rest could not be told.
          </>
        )}
      </p>
      <p>
        It finds tops and not trunks: {formatNumber(parkTrees.found)} of the {formatNumber(parkTrees.listed)} park trees
        on the city’s list have one within 2.5 m, and {formatNumber(parkTrees.gone)} of those are gone. Small, young and
        crowded trees are missed most. The ranges come from {runs} runs with one setting changed. The two surveys agree
        on bare ground to {Math.abs(ground.middle * 100).toFixed(1)} cm. Why a tree went is not known, nor its species
        unless the city lists it.
      </p>
      <p>
        {sheets} LidarBC sheets.{' '}
        <DataRelease release={release} path={`/data/trees/${CITY}.json`} label="Download the figures" />{' '}
        <ExternalLink href={withBase(`/data/trees/${CITY}.pmtiles`)}>Download the trees</ExternalLink>, which open in
        QGIS.
      </p>
      <p>
        After <ExternalLink href="https://www.betterplaces.auckland.ac.nz/">ALTO</ExternalLink> by the Better Places
        Lab, University of Auckland.
      </p>
    </CollapsibleSection>
  )
}
