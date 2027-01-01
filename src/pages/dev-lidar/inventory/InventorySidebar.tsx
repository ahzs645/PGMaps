import { InventoryMatches } from './InventoryMatches'
import type { CorePoints } from './pointIndex'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SelectField } from '@/components/ui/form-field'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { CollapsibleSection, KeyValueRows, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { TabBar } from '@/components/ui/tab-bar'
import { ExternalLink } from '@/components/ui/text-button'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { InventoryDetail, number } from './InventoryDetail'
import { missingSplitReturns } from './refinement'
import { MODEL_SOURCES } from './allometry'
import { INVENTORY_REVIEW_COLOURS, type EstimatedTree, type summarizeInventory } from './summary'
import type { InventoryData, InventoryRules, TreeReview, TreeAttributes } from './types'
import { DEFAULT_LOCALE } from '@/lib/format'
interface Props {
  data: InventoryData
  sideTab: string
  rows: EstimatedTree[]
  choose: (id: string) => void
  core: CorePoints | null
  visible: (peer: TreeAttributes) => boolean
  related: TreeAttributes[]
  compare: (p: TreeAttributes) => void
  active: EstimatedTree | null
  review: (patch: Partial<TreeReview>) => void
  rules: InventoryRules
  patch: (p: Partial<InventoryRules>) => void
  totals: ReturnType<typeof summarizeInventory>
  lookup: { p: TreeAttributes; reason: string } | null
  openLookup: () => void
  search: string
  setSearch: (s: string) => void
}
const TABS = [
  { value: 'tree', label: 'Tree' },
  { value: 'stems', label: 'Stems' },
  { value: 'models', label: 'Models' },
  { value: 'list', label: 'Browse' },
  { value: 'help', label: 'Methods' },
]
const RULE_CONTROLS = [
  { key: 'minHeight', label: 'Filter: minimum height', min: 5, max: 60, step: 1, unit: ' m' },
  { key: 'minPoints', label: 'Minimum 3D candidate core returns', min: 0, max: 5000, step: 10, unit: '' },
  { key: 'minDbh', label: 'Minimum merchantable DBH', min: 0, max: 100, step: 0.5, unit: ' cm' },
  { key: 'dbhFactor', label: 'DBH sensitivity multiplier', min: 0.5, max: 1.5, step: 0.05, unit: '×' },
  { key: 'retention', label: 'Retained volume', min: 0, max: 100, step: 5, unit: '%' },
  { key: 'recovery', label: 'Recovery of remaining volume', min: 0, max: 100, step: 5, unit: '%' },
] as const
const LINK_CLASS = 'inline-flex text-xs font-medium text-sky-700 hover:underline dark:text-sky-400'

/** The panel's tabs, which stay put above its scrolling body. */
export function InventorySidebarTabs({ sideTab, setSideTab }: { sideTab: string; setSideTab: (v: string) => void }) {
  return (
    <TabBar
      label="Inventory panel tab"
      idPrefix="inventory-side"
      variant="underline"
      stretch
      className="shrink-0 border-b border-border"
      value={sideTab}
      onChange={setSideTab}
      options={TABS}
    />
  )
}

const MERGE = 'possible merge'
const SPLIT = 'possible split'
const hasMerge = (r: EstimatedTree) => (r.tree.properties.structure?.grouping?.peaks ?? 0) > 1
const hasSplit = (r: EstimatedTree) => Boolean(r.tree.properties.structure?.grouping?.peers.length)

function CrownReview({ active, rows, choose }: Pick<Props, 'active' | 'rows' | 'choose'>) {
  const p = active?.tree.properties
  const g = p?.structure?.grouping
  if (!p || !g || (g.peaks < 2 && !g.peers.length)) return null
  return (
    <SidebarSection title="Automatic crown review" subtitle="Check the point cloud before changing a review.">
      <div className="space-y-2 text-xs">
        {g.span_m != null && (
          <p>
            <strong>Possible merge.</strong> #{p.label} dominates {g.peaks} canopy peaks up to {g.span_m} m apart.
          </p>
        )}
        {g.peers.map(({ label, own, other, total }) => {
          const match = rows.find(({ tree }) => tree.properties.local_id === `${p.method}:${p.chunk}:${label}`)
          return (
            <div key={label} className="space-y-1">
              <p>
                <strong>Possible split.</strong> Of {total} upper returns around one peak, #{p.label} has {own} and #
                {label} has {other}.
              </p>
              {match ? (
                <Button size="sm" variant="outline" onClick={() => choose(match.tree.properties.id)}>
                  Inspect partner #{label}
                </Button>
              ) : (
                <p className="text-muted-foreground">Partner #{label} is outside the current filters.</p>
              )}
            </div>
          )
        })}
      </div>
    </SidebarSection>
  )
}

/** The inventory panel's body: one tab's content, inside the LiDAR layout's sidebar. */
export function InventorySidebar({
  data,
  sideTab,
  rows,
  choose,
  core,
  visible,
  related,
  compare,
  active,
  review,
  rules,
  patch,
  totals,
  lookup,
  openLookup,
  search,
  setSearch,
}: Props) {
  const query = search.trim().toLowerCase()
  const filtered = rows.filter((r) => {
    const p = r.tree.properties,
      s = p.structure
    if (!search) return true
    if (query === MERGE) return hasMerge(r)
    if (query === SPLIT) return hasSplit(r)
    if (search.trim().includes(':')) return [p.id, p.local_id].includes(search.trim())
    if (/^#\d+$/.test(search.trim())) return p.label === Number(search.trim().slice(1))
    if (query === 'proposed') return p.sheet_id !== p.parent_sheet_id
    if (query === 'review') return s?.status === 'Review'
    return [
      p.local_id,
      r.species,
      r.review.status,
      s?.status,
      s?.flags,
      s?.action,
      s?.disagreement ? 'disagreement' : '',
    ]
      .join(' ')
      .toLowerCase()
      .includes(query)
  })
  const inQueue = (query === MERGE || query === SPLIT) && active && filtered.includes(active)
  const navigation = inQueue ? filtered : rows
  const currentIndex = active ? navigation.indexOf(active) : -1
  return (
    <>
      <div role="tabpanel" id={`inventory-side-panel-${sideTab}`} aria-labelledby={`inventory-side-tab-${sideTab}`}>
        {sideTab === 'tree' ? (
          <>
            <div className="flex items-center gap-2 border-b px-3 py-2">
              <Button
                size="sm"
                variant="outline"
                disabled={currentIndex <= 0}
                onClick={() => choose(navigation[currentIndex - 1].tree.properties.id)}
              >
                <ChevronLeft aria-hidden="true" />
                Previous
              </Button>
              <span className="flex-1 text-center text-xs tabular-nums text-muted-foreground">
                {currentIndex < 0 ? '–' : `${currentIndex + 1} of ${navigation.length}`}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={currentIndex >= navigation.length - 1}
                onClick={() => choose(navigation[currentIndex + 1].tree.properties.id)}
              >
                {currentIndex < 0 ? 'Select first' : 'Next'}
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
            {inQueue && (
              <div className="flex items-center justify-between border-b px-3 py-1 text-xs">
                Reviewing {query}s
                <Button variant="ghost" size="sm" onClick={() => setSearch('')}>
                  Exit queue
                </Button>
              </div>
            )}
            <CrownReview active={active} rows={rows} choose={choose} />
            {related.length > 1 && (
              <SidebarSection title="Compare crown splits">
                <p className="mb-2 text-xs">
                  Inspect each part of the same footprint. Extra peaks are proposals. Only tops within this selection
                  appear here.
                </p>
                {missingSplitReturns(related).map(({ id, missing }) => (
                  <p key={id} className="mb-2 text-xs font-medium">
                    {id === 'pg-conservative' ? 'Conservative' : 'Balanced'} omits {missing.toLocaleString('en-CA')}{' '}
                    original returns. Check for tops outside the selection or differences between local and regional
                    boundaries.
                  </p>
                ))}
                <div className="flex flex-wrap gap-1">
                  {related.map((p) => (
                    <Button
                      key={p.id}
                      size="sm"
                      variant={p.id === active?.tree.properties.id ? 'default' : 'outline'}
                      aria-pressed={p.id === active?.tree.properties.id}
                      onClick={() => compare(p)}
                    >
                      {p.method === 'faib-watershed'
                        ? 'Original'
                        : p.method === 'pg-conservative'
                          ? 'Conservative'
                          : 'Balanced'}{' '}
                      #{p.label}
                    </Button>
                  ))}
                </div>
              </SidebarSection>
            )}
            {active && core && (
              <InventoryMatches
                key={active.tree.properties.id}
                data={data}
                tree={active.tree}
                core={core}
                compare={compare}
                visible={visible}
              />
            )}
            <InventoryDetail row={active} onReview={review} />
          </>
        ) : sideTab === 'models' ? (
          <>
            <SidebarSection
              title="Exploratory models"
              subtitle="These settings recalculate locally."
              actions={
                <InfoTip label="About the exploratory models" tone="warning">
                  Default species are stand-level VRI assumptions, not crown classifications. DBH uses published global
                  allometry. These controls filter saved runs and recalculate estimates; they do not rerun segmentation.
                  Point-count filters apply only where assigned point counts exist. Retention and recovery are planning
                  assumptions. Published volume ranges are enforced; unsupported estimates remain unavailable.
                </InfoTip>
              }
            >
              <div className="space-y-3">
                <SelectField
                  label="Species source"
                  aria-label="Inventory species scenario"
                  value={rules.speciesMode}
                  onChange={(e) => patch({ speciesMode: e.target.value as InventoryRules['speciesMode'] })}
                >
                  <option value="vri">Assume VRI leading species per stand</option>
                  <option value="reviewed">Unknown unless reviewed</option>
                </SelectField>
                {RULE_CONTROLS.map((c) => (
                  <NumericRangeField
                    key={c.key}
                    label={c.label}
                    display={c.unit === '×' ? `×${rules[c.key]}` : `${rules[c.key]}${c.unit}`}
                    className="space-y-1 text-xs"
                    labelClassName="text-muted-foreground"
                    min={c.min}
                    max={c.max}
                    step={c.step}
                    value={rules[c.key]}
                    onChange={(value) => patch({ [c.key]: value })}
                  />
                ))}
              </div>
            </SidebarSection>
            <SidebarSection title="Coverage and estimates">
              <KeyValueRows
                variant="divided"
                rows={[
                  { label: 'Requested polygon', value: `${number(totals.requested_ha, 3)} ha` },
                  {
                    label: 'Supported area',
                    value: `${number(totals.covered_ha, 3)} ha (${number(totals.coverage * 100)}%)`,
                  },
                  { label: 'Boundary candidates', value: String(totals.boundary) },
                  { label: 'Excluded by reviewer', value: String(totals.excluded) },
                  { label: 'Mean observed height', value: `${number(totals.mean_height)} m` },
                  { label: 'Modelled QMD', value: `${number(totals.qmd)} cm` },
                  { label: 'Known basal area', value: `${number(totals.basal_m2_ha, 2)} m²/ha` },
                  { label: 'Known merchantable stem', value: `${number(totals.merchant_m3_ha, 2)} m³/ha` },
                ]}
              />
            </SidebarSection>
          </>
        ) : sideTab === 'list' ? (
          <>
            <div className="border-b p-3">
              <SearchInput
                icon
                aria-label="Inventory tree search"
                placeholder="ID, species, status or cloud flag"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onClear={() => setSearch('')}
              />
              <p className="mb-2 text-xs text-muted-foreground">
                #52 searches this method and area. Paste a full ID to find a record across methods.
              </p>
              {rows.some((r) => r.tree.properties.structure?.grouping !== undefined) && (
                <div className="mb-2 space-y-1">
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      aria-pressed={query === MERGE}
                      onClick={() => setSearch(query === MERGE ? '' : MERGE)}
                    >
                      Possible merges ({rows.filter(hasMerge).length})
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-pressed={query === SPLIT}
                      onClick={() => setSearch(query === SPLIT ? '' : SPLIT)}
                    >
                      Possible splits ({rows.filter(hasSplit).length})
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Counts include both partners of a split. These suggestions leave decisions and totals unchanged.
                  </p>
                </div>
              )}
              {lookup &&
                (lookup.reason ? (
                  <p role="status" className="text-xs">
                    {lookup.p.local_id} · {lookup.reason}
                  </p>
                ) : (
                  <Button size="sm" variant="outline" onClick={openLookup}>
                    Open {lookup.p.method} · {lookup.p.chunk} · #{lookup.p.label}
                  </Button>
                ))}
            </div>
            <ListHeader
              count={filtered.length}
              noun={['candidate', 'candidates']}
              aside={search ? `of ${rows.length.toLocaleString(DEFAULT_LOCALE)}` : undefined}
            />
            <ListState
              empty={!filtered.length}
              emptyLabel="No candidates match this search."
              onReset={search ? () => setSearch('') : undefined}
              resetLabel="Clear search"
            >
              <VirtualResultList
                items={filtered}
                getKey={(r) => r.tree.properties.id}
                estimateSize={58}
                label="Inventory tree candidates"
                revealKey={active?.tree.properties.id ?? null}
              >
                {(r) => (
                  <ResultRow
                    accent="green"
                    className="theme-tint-green py-2"
                    selected={r === active}
                    dotColor={INVENTORY_REVIEW_COLOURS[r.review.status]}
                    title={`#${r.tree.properties.label} · ${r.tree.properties.chunk} · ${r.species}`}
                    subtitle={`${number(r.tree.properties.height_m)} m · DBH ${number(r.dbh)} cm · ${r.review.status}`}
                    onClick={() => choose(r.tree.properties.id)}
                  />
                )}
              </VirtualResultList>
            </ListState>
          </>
        ) : (
          <>
            <SidebarSection title="Methods and provenance">
              <div className="space-y-2 text-xs leading-5">
                <p>
                  Snapshot {new Date(data.snapshot_utc).toLocaleString(DEFAULT_LOCALE)}. This method covers ≥5 m
                  candidates from {data.support.features.length}
                  non-overlapping 50 m cores are included. This subset is spatially selected and not representative of
                  the whole tile. Neural IDs await final seam merging. Roofs and merged crowns can be candidates.
                </p>
                <p>
                  ForestTools {data.foresttools.version}: vwf treetops, mcws crowns and glcm texture on the native 1 m
                  CHM with 16 m buffers. Three saved window functions expose parameter sensitivity. Outlines and texture
                  are available; stem DBH is not measured.
                </p>
                <p>
                  Jucker equation 6 estimates DBH from height and equivalent-area crown diameter. That crown-width proxy
                  and segmentation method can affect transfer. Its global validation scatter is not local accuracy. Nigh
                  interior Tables 4/6 estimate inside-bark stem volume with no defect/product-grade model. VRI net stand
                  values use different definitions.
                </p>
                <p>
                  FORA’s pinned runSeg also runs here with a fixed or variable mixed-forest window on all original core
                  returns (1 m cell, 5 m minimum, no buffer). FORA informs linked profiles, manual attributes, return
                  metrics and exports. Its Turkish-species DBH and Pinus brutia biomass equations are not applied to BC
                  trees. Counts and model agreement do not establish detection accuracy or stocking compliance.
                </p>
              </div>
            </SidebarSection>
            <CollapsibleSection label="Saved processing parameters" contentClassName="space-y-3 px-3 pb-3 text-xs">
              <p className="text-muted-foreground">
                ForestTools window radius = slope × height + intercept. Distances in metres.
              </p>
              {data.methods.map((m) => (
                <div key={m.id}>
                  <h3 className="mb-1 font-semibold">{m.name}</h3>
                  <KeyValueRows
                    variant="divided"
                    valueClassName="font-mono"
                    rows={Object.entries(m.parameters).map(([key, value]) => ({ key, label: key, value }))}
                  />
                </div>
              ))}
              <p className="break-all text-muted-foreground">
                Run {data.run_id} · FORA {data.fora.commit}
              </p>
            </CollapsibleSection>
            <SidebarSection title="Sources and related tools">
              <ul className="space-y-2">
                {Object.entries(MODEL_SOURCES).map(([source, url]) => (
                  <li key={source}>
                    <ExternalLink href={url}>{source} · source documentation</ExternalLink>
                  </li>
                ))}
                <li>
                  <Link className={LINK_CLASS} to="/dev/lidar/volume/">
                    BC VRI stand-volume workspace
                  </Link>
                </li>
                <li>
                  <Link className={LINK_CLASS} to="/dev/lidar/transects/">
                    Draw original-cloud transects
                  </Link>
                </li>
              </ul>
            </SidebarSection>
          </>
        )}
      </div>
    </>
  )
}
