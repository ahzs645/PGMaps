import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ExternalLink as ExternalLinkIcon } from 'lucide-react'

import { ProjectBackButton } from '@/components/projects/ProjectBackButton'
import {
  MapSidebarShell,
  KeyValueRows,
  MapSwatch,
  SearchInput,
  SelectedItemCard,
  SidebarSection,
} from '@/components/ui/map-panels'
import { Button } from '@/components/ui/button'
import { ShareBars } from '@/components/ui/share-bars'
import { StatGroup } from '@/components/ui/stat-group'
import { StyledSelect } from '@/components/ui/styled-select'
import { TabBar } from '@/components/ui/tab-bar'
import { ExternalLink } from '@/components/ui/text-button'
import type {
  AreaExplorerColourDef,
  AreaExplorerLevelDef,
  AreaExplorerLinkDef,
  AreaExplorerSummaryDef,
  ProjectAreaExplorerWorkspaceDef,
} from '@/lib/projectAreaExplorer'
import type { ProjectPackage } from '@/lib/projectPackages'
import { withBase } from '@/lib/dataUrl'
import { cn } from '@/lib/utils'

import {
  cardValue,
  classOf,
  distinctValues,
  fillTemplate,
  formatValue,
  summaryFigure,
  summaryShare,
  type AreaRow,
} from './areaModel'
import type { Drill } from './ProjectAreaExplorer'
import type { FocusTilesState } from './LidarBcFocusLayer'

export interface LevelView {
  query: string
  filters: Readonly<Record<string, string | null>>
  hidden: ReadonlySet<string>
  colourId: string
}

/** Rows drawn at a time; "Show more" adds this many again. */
const PAGE = 60
const ALL = '\u0000all'

/** A link the package names: a page of this site opens in a new tab through the router, else a plain link. */
function TemplateLink({ link, scopes }: { link: AreaExplorerLinkDef; scopes: Record<string, unknown>[] }) {
  const href = fillTemplate(link.href, scopes, { encode: true })
  // A data file is served from wherever its folder lives (`withBase`), never through the router.
  if (href.startsWith('/data/'))
    return (
      <a
        href={withBase(href)}
        target="_blank"
        rel="noopener"
        className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline"
      >
        {link.label}
        <ExternalLinkIcon className="h-3 w-3" aria-hidden="true" />
      </a>
    )
  if (href.startsWith('/'))
    return (
      <Link
        to={href}
        target="_blank"
        rel="noopener"
        className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline"
      >
        {link.label}
        <ExternalLinkIcon className="h-3 w-3" aria-hidden="true" />
      </Link>
    )
  return (
    <ExternalLink href={href} className="text-xs">
      {link.label}
    </ExternalLink>
  )
}

interface Share {
  key: string
  label: string
  /** Percent, or `null` when it is not known. */
  share: number | null
  text: string
  /** The hectares it stands for. */
  amount?: string
}

/**
 * Shares, each on a line of its own over a bar. They are named in words ("Flown, no point cloud
 * listed") that a quarter-width tile broke over four lines, and on one 0–100% scale they can be
 * read against each other.
 */
function ShareRows({ shares }: { shares: readonly Share[] }) {
  return (
    <ShareBars
      layout="stacked"
      className="space-y-2.5 text-xs"
      items={shares.map((s) => ({
        key: s.key,
        label: <span className="leading-5 text-muted-foreground">{s.label}</span>,
        values: [s.share],
        display: (
          <>
            {s.amount && <span className="mr-1 text-muted-foreground">{s.amount}</span>}{' '}
            <span className="text-sm font-semibold text-foreground">{s.text}</span>
          </>
        ),
      }))}
    />
  )
}

type ShareDef = Extract<AreaExplorerSummaryDef, { metric: 'ratio' }>

/** The level's figures: counts and totals as tiles, then its shares. */
function AreaFigures({ rows, summary }: { rows: readonly AreaRow[]; summary: readonly AreaExplorerSummaryDef[] }) {
  const totals = summary.filter((s) => s.metric !== 'ratio')
  const shares = summary.filter((s): s is ShareDef => s.metric === 'ratio')
  return (
    <div className="space-y-3">
      {totals.length > 0 && (
        <StatGroup
          variant="tiles"
          size="sm"
          align="start"
          // Wide enough for a province's hectares on one line: two to a row in the sidebar and on a phone.
          className="grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))]"
          items={totals.map((s) => ({
            key: s.label,
            label: s.label,
            value: summaryFigure(rows, s),
            valueClassName: 'text-base',
          }))}
        />
      )}
      {shares.length > 0 && (
        <ShareRows
          shares={shares.map((s) => ({
            key: s.label,
            label: s.label,
            share: summaryShare(rows, s),
            text: summaryFigure(rows, s),
          }))}
        />
      )}
    </div>
  )
}

function AreaCard({
  level,
  colour,
  row,
  onClear,
  drillLabel,
  onDrill,
  focus,
  insideShown,
}: {
  level: AreaExplorerLevelDef
  colour: AreaExplorerColourDef
  row: AreaRow
  onClear: () => void
  drillLabel: string | null
  onDrill?: () => void
  focus: FocusTilesState
  /** The colouring the areas inside it are drawn in on the map, when they are. */
  insideShown: string | null
}) {
  const shownClass = classOf(row, colour)
  const fields = level.fields
    .filter((f) => f.card)
    .map((field) => ({ field, value: cardValue(row, field) }))
    .filter(({ value }) => value)
  const shares = fields.filter(({ field }) => field.format === 'percent')
  return (
    <SelectedItemCard
      title={row.name}
      eyebrow={level.singular.replace(/^./, (c) => c.toUpperCase())}
      subtitle={
        shownClass && (
          <span className="mt-0.5 flex items-center gap-1.5">
            <MapSwatch color={shownClass.color} />
            {colour.label}: {shownClass.label}
          </span>
        )
      }
      onClear={onClear}
      clearLabel={`Close ${level.singular}`}
    >
      {onDrill && drillLabel && (
        <Button type="button" variant="outline" size="sm" className="mt-3 w-full" onClick={onDrill}>
          {drillLabel}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      )}
      {insideShown && (
        <p className="mt-2 text-xs text-muted-foreground" data-testid="area-inside-status">
          The map colours each one by {insideShown.replace(/^./, (c) => c.toLowerCase())}. Click one to open it.
        </p>
      )}
      {shares.length > 0 && (
        <div className="mt-3">
          <ShareRows
            shares={shares.map(({ field, value }) => {
              const share = row.properties[field.property]
              return {
                key: field.property,
                label: field.label,
                share: typeof share === 'number' ? share : null,
                text: value,
                amount: field.amount && formatValue(row.properties[field.amount], 'hectares'),
              }
            })}
          />
        </div>
      )}
      <KeyValueRows
        className="mt-3 border-t pt-2"
        variant="divided"
        rows={fields
          .filter(({ field }) => field.format !== 'percent')
          .map(({ field, value }) => ({ key: field.property, label: field.label, value }))}
      />
      {level.focus && (
        <p className="mt-2 text-xs text-muted-foreground" data-testid="area-focus-status">
          {focus.status === 'loading'
            ? 'Reading the LidarBC tiles under it…'
            : focus.status === 'error'
              ? focus.error
              : focus.status === 'ready'
                ? `${focus.tiles ? `${focus.tiles.toLocaleString()} point-cloud tiles are` : 'No point-cloud tile is'} listed in and round it.${focus.ground ? ' Click a spot on the map for the years it was flown and what is listed there.' : ''}`
                : null}
        </p>
      )}
      {level.lists.map((list) => {
        const items = row.properties[list.property]
        if (!Array.isArray(items) || !items.length) return null
        return (
          <div key={list.property} className="mt-3">
            <div className="mb-1 text-xs font-semibold text-foreground">{list.label}</div>
            <ul className="space-y-1">
              {items.map((item, index) => {
                const scope = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
                const scopes = [scope, row.properties]
                return (
                  <li key={index} className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="min-w-0">{fillTemplate(list.text, scopes, { encode: false })}</span>
                    {list.href && (
                      <span className="shrink-0">
                        <TemplateLink link={{ label: list.hrefLabel ?? 'Open', href: list.href }} scopes={scopes} />
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
      {level.links.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t pt-2">
          {level.links.map((link) => (
            <TemplateLink key={link.label} link={link} scopes={[row.properties]} />
          ))}
        </div>
      )}
    </SelectedItemCard>
  )
}

export function AreaExplorerSidebar({
  project,
  config,
  level,
  opening,
  onBack,
  onLevel,
  view,
  onView,
  rows,
  shown,
  selected,
  onSelect,
  drill,
  onCloseDrill,
  drillCount,
  onDrill,
  focus,
  insideShown,
}: {
  project: ProjectPackage
  config: ProjectAreaExplorerWorkspaceDef
  level: AreaExplorerLevelDef
  /** A level asked for and still being read; `level` is the one on the map until then. */
  opening: AreaExplorerLevelDef | null
  onBack: () => void
  onLevel: (id: string) => void
  view: LevelView
  onView: (change: Partial<LevelView>) => void
  rows: readonly AreaRow[]
  shown: readonly AreaRow[]
  selected: AreaRow | null
  onSelect: (row: AreaRow | null) => void
  drill: Drill | null
  onCloseDrill: () => void
  drillCount: (row: AreaRow) => number | null
  onDrill?: (row: AreaRow) => void
  focus: FocusTilesState
  insideShown: string | null
}) {
  // The rows shown change with every search, filter, level and drill, which starts the list again.
  const [paging, setPaging] = useState<{ rows: readonly AreaRow[]; limit: number }>({ rows: shown, limit: PAGE })
  const limit = paging.rows === shown ? paging.limit : PAGE
  const colour = level.colourBy.find((c) => c.id === view.colourId) ?? level.colourBy[0]
  const sortField = level.fields.find((f) => f.property === level.sort.property)
  const filtered = shown.length !== rows.length
  const drillLabel = (row: AreaRow) => {
    if (!level.drill) return null
    const count = drillCount(row)
    return fillTemplate(level.drill.label, [{ name: row.name, count: count == null ? '' : count.toLocaleString() }], {
      encode: false,
    }).replace(/\s+/g, ' ')
  }

  const shell = {
    title: project.title,
    subtitle: project.region,
    back: <ProjectBackButton onBack={onBack} />,
    titleClassName: 'whitespace-normal text-base leading-5',
  }
  const tabs = config.levels.length > 1 && (
    <div className="border-b px-4 py-3">
      <TabBar
        value={(opening ?? level).id}
        options={config.levels.map((l) => ({ value: l.id, label: l.label }))}
        onChange={onLevel}
        label="Show"
        stretch
      />
    </div>
  )

  if (opening)
    return (
      <MapSidebarShell {...shell}>
        {tabs}
        <p className="p-4 text-sm text-muted-foreground" role="status">
          Loading {opening.plural}…
        </p>
      </MapSidebarShell>
    )

  return (
    <MapSidebarShell {...shell}>
      {tabs}

      {drill && (
        <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2 text-xs">
          <span className="min-w-0">
            {level.plural.replace(/^./, (c) => c.toUpperCase())} in <strong>{drill.fromName}</strong>
          </span>
          <button
            type="button"
            onClick={onCloseDrill}
            className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline"
          >
            <ArrowLeft className="h-3 w-3" aria-hidden="true" />
            Back
          </button>
        </div>
      )}

      {selected && (
        <div className="border-b p-3">
          <AreaCard
            level={level}
            colour={colour}
            row={selected}
            onClear={() => onSelect(null)}
            drillLabel={drillLabel(selected)}
            onDrill={onDrill && (() => onDrill(selected))}
            focus={focus}
            insideShown={insideShown}
          />
        </div>
      )}

      {level.summary.length > 0 && (
        <SidebarSection
          title={
            filtered
              ? `${shown.length.toLocaleString()} of ${rows.length.toLocaleString()} ${level.plural}`
              : `All ${level.plural}`
          }
          subtitle={level.note}
        >
          <AreaFigures rows={shown} summary={level.summary} />
        </SidebarSection>
      )}

      <SidebarSection title="Find">
        <div className="space-y-2">
          <SearchInput
            icon
            value={view.query}
            placeholder={level.search.placeholder}
            aria-label={level.search.placeholder}
            onChange={(event) => onView({ query: event.target.value })}
            onClear={() => onView({ query: '' })}
          />
          {level.filters.map((filter) => (
            <label key={filter.property} className="block text-xs text-muted-foreground">
              {filter.label}
              <StyledSelect
                className="mt-1 w-full"
                value={view.filters[filter.property] ?? ALL}
                onValueChange={(value) =>
                  onView({ filters: { ...view.filters, [filter.property]: value === ALL ? null : value } })
                }
                options={[
                  { value: ALL, label: filter.allLabel },
                  ...distinctValues(rows, filter.property).map((value) => ({ value, label: value })),
                ]}
                aria-label={filter.label}
              />
            </label>
          ))}
          {level.colourBy.length > 1 && (
            <label className="block text-xs text-muted-foreground">
              Colour by
              <StyledSelect
                className="mt-1 w-full"
                value={colour.id}
                onValueChange={(value) => onView({ colourId: value, hidden: new Set() })}
                options={level.colourBy.map((c) => ({ value: c.id, label: c.label }))}
                aria-label="Colour by"
              />
            </label>
          )}
        </div>
      </SidebarSection>

      <SidebarSection
        title={level.plural.replace(/^./, (c) => c.toUpperCase())}
        subtitle={sortField ? `By ${sortField.label.toLowerCase()}` : undefined}
      >
        {shown.length === 0 ? (
          <p className="text-xs text-muted-foreground">No {level.plural} match.</p>
        ) : (
          <ul className="-mx-1 space-y-0.5" aria-label={level.plural}>
            {shown.slice(0, limit).map((row) => {
              const shownClass = classOf(row, colour)
              const value = sortField ? formatValue(row.properties[sortField.property], sortField.format) : ''
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(row)}
                    aria-current={selected?.id === row.id ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded px-1 py-1.5 text-left text-xs transition-colors hover:bg-accent',
                      selected?.id === row.id && 'bg-accent font-semibold',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <MapSwatch color={shownClass?.color ?? colour.otherColor} />
                      <span className="truncate">{row.name}</span>
                    </span>
                    {value && <span className="shrink-0 tabular-nums text-muted-foreground">{value}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {shown.length > limit && (
          <button
            type="button"
            onClick={() => setPaging({ rows: shown, limit: limit + PAGE })}
            className="mt-2 text-xs font-medium text-primary hover:underline"
          >
            Show {Math.min(PAGE, shown.length - limit)} more ({(shown.length - limit).toLocaleString()} not shown)
          </button>
        )}
      </SidebarSection>

      {(project.sourceNote || project.links?.length) && (
        <SidebarSection title="Sources">
          {project.sourceNote && <p className="text-xs leading-5 text-muted-foreground">{project.sourceNote}</p>}
          {project.links?.length ? (
            <ul className="mt-2 space-y-1">
              {project.links.map((link) => (
                <li key={link.href}>
                  <TemplateLink link={link} scopes={[]} />
                </li>
              ))}
            </ul>
          ) : null}
        </SidebarSection>
      )}
    </MapSidebarShell>
  )
}
