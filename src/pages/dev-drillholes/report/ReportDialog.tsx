import { useMemo, useState } from 'react'
import { BrandRow } from '@/branding/BrandRow'
import { ReportFigureFiles } from '@/components/ReportFigureFiles'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { DocumentContents } from '@/components/ui/document-contents'
import { DocumentTitleField } from '@/components/ui/document-title-field'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, ToggleChip } from '@/components/ui/map-panels'
import { PicturePreview } from '@/components/ui/picture-preview'
import { documentTitle } from '@/lib/documentTitle'
import { collarPlan, drillProfile, reviewSection } from '@/lib/drillholes/drawings'
import { labPage } from '@/lib/drillholes/evidence'
import { metalToShow } from '@/lib/drillholes/grades'
import type { ReportHole } from '@/lib/drillholes/intersections'
import type { DrillholePackage } from '@/lib/drillholes/package'
import { availableMetals, reportData } from '@/lib/drillholes/reportData'
import { focusDrawing } from '@/lib/drillholes/sheetLinks'
import { readSheets, linkedSheets } from '@/lib/drillholes/sheets'
import { METALS } from '@/lib/drillholes/sites'
import { figureArtwork, svgDataUrl } from '@/lib/reportFigure'
import { DrawingFiles, ReportFiles } from './FileActions'
import { reportCharts, type ReportChart } from './charts'
import { selectedDrawing } from './files'
import { reportParts, type ReportSelection } from './selection'

interface Props {
  data: DrillholePackage
  hole: ReportHole
  holes: readonly ReportHole[]
  metal: number | null
  /** Zero-based drawing index, since one source page can have several drawings. */
  initialSheet?: number
  onClose: () => void
}

function ArchiveLink({ href, label }: { href?: string; label: string }) {
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-2">
      {label} · p. {href.split('=').at(-1)}
    </a>
  ) : null
}

function Chart({ item }: { item: ReportChart }) {
  const result = useMemo(() => {
    try {
      return { art: figureArtwork(item.chart) }
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Cannot draw this figure.' }
    }
  }, [item])
  if (!result.art) return <InlineAlert tone="error">{result.error}</InlineAlert>
  const { svg, width, height } = result.art
  return (
    <div className="min-w-0 space-y-2">
      <div className="h-[min(41dvh,27rem)]">
        <PicturePreview title={item.label} alt={item.caption} src={svgDataUrl(svg)} width={width} height={height} />
      </div>
      <p className="text-xs text-muted-foreground">{item.caption}</p>
      <ReportFigureFiles chart={item.chart} />
    </div>
  )
}

function Drawing({ selection: s }: { selection: ReportSelection }) {
  const [mark, choose] = useState('')
  const art = useMemo(() => selectedDrawing(s), [s])
  const target = mark ? art?.targets.find((t) => t.index === Number(mark)) : undefined
  if (!s.sheet || !art) return null
  return (
    <div className="min-w-0 space-y-2">
      <div className="h-[min(45dvh,32rem)]">
        <PicturePreview
          title={s.sheet.title}
          alt={s.sheet.note}
          src={svgDataUrl(focusDrawing(art, target))}
          width={art.width}
          height={art.height}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {art.caption} <ArchiveLink href={s.sheet.source} label="Source" />{' '}
        <ArchiveLink href={s.sheet.plan?.source} label="Plan" />
      </p>
      {art.targets.length > 0 && (
        <div className="min-w-0 space-y-2">
          <SelectField
            searchable
            searchPlaceholder="Search tags, holes and rock names"
            label="Locate evidence"
            value={mark}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All {art.targets.length} linked features</option>
            {art.targets.map((t) => (
              <option key={t.index} value={String(t.index)}>
                {t.description}
              </option>
            ))}
          </SelectField>
          {target && (
            <p className="text-xs break-words">
              {target.description} <ArchiveLink href={target.source} label="Evidence" />{' '}
              <ArchiveLink href={target.certificate} label="Lab" />
            </p>
          )}
        </div>
      )}
      <DrawingFiles art={art} sheet={s.sheet} />
    </div>
  )
}

function Details({ selection: s, part }: { selection: ReportSelection; part: string }) {
  const d = s.data
  if (part === 'sheet') return <Drawing key={s.sheet?.title} selection={s} />
  const item = s.charts.find((c) => c.key === part)
  if (item) return <Chart item={item} />
  if (part === 'checks')
    return (
      <ul className="space-y-2 text-xs">
        {d.warnings.slice(0, 60).map((w, i) => (
          <li key={i}>
            <strong>{w.hole}</strong> · {w.message}
          </li>
        ))}
      </ul>
    )
  if (part === 'highlights')
    return (
      <ul className="space-y-2 text-sm">
        {d.printed.slice(0, 60).map((x, i) => (
          <li key={i}>
            <strong>
              {x.id} · {x.hole.name}
            </strong>{' '}
            · {x.issue ?? `${x.grade?.toFixed(3)} g/t Au`} <ArchiveLink href={x.summary} label="Table" />
            <div className="text-xs text-muted-foreground">
              {x.samples.map((c) => (
                <span className="mr-3" key={c.from}>
                  {c.evidence.tag} · {c.evidence.check ?? 'No comparison'}{' '}
                  <ArchiveLink href={c.evidence.source} label="Log" />{' '}
                  <ArchiveLink href={labPage(c.evidence, 0)} label="Lab" />{' '}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
    )
  return (
    <div className="space-y-3 text-sm">
      <h3 className="font-semibold">{s.title}</h3>
      <p>
        {d.logged.toFixed(2)} m logged · {d.sampled.toFixed(2)} m with {d.element?.column ?? 'metal'} results ·{' '}
        {d.censored} below detection
      </p>
      <p className="text-xs text-muted-foreground">
        {d.invalidDepths} excluded depth rows · {d.invalidGrades} unreadable grades · {d.pages} source pages ·{' '}
        {d.different} flagged gold differences
      </p>
      <ul className="space-y-2">
        {d.status.slice(0, 60).map(({ hole, top }) => (
          <li key={hole.site.id}>
            <strong>{hole.site.name}</strong> · <ArchiveLink href={hole.site.source} label="Collar" />{' '}
            {hole.site.position}
            {top && d.metal !== null && (
              <p className="text-xs text-muted-foreground">
                Peak {d.element?.column} · {top.values[d.metal]} ppm at {top.from}–{top.to} m{' '}
                <ArchiveLink href={top.evidence?.source} label="Log" />{' '}
                <ArchiveLink href={labPage(top.evidence, d.metal)} label="Lab" />
              </p>
            )}
          </li>
        ))}
      </ul>
      {d.holes.length > 60 && <p>First 60 holes shown. Download the evidence for every selected hole.</p>}
    </div>
  )
}

export default function ReportDialog({ data, hole, holes, metal, initialSheet, onClose }: Props) {
  const [single, setSingle] = useState(false)
  const [title, setTitle] = useState<string>()
  const [chosen, setChosen] = useState(metal)
  const [drawing, setDrawing] = useState(initialSheet === undefined ? '' : `source${initialSheet}`)
  const [bearing, setBearing] = useState(90)
  const [through, setThrough] = useState(hole.site.id)
  const [distance, setDistance] = useState<number>()
  const [labels, setLabels] = useState(true)
  const [grid, setGrid] = useState(true)
  const [format, setFormat] = useState<ReportSelection['format']>('auto')
  const [selected, setSelected] = useState<string | null>('sheet')
  const [include, setInclude] = useState<Record<string, string>>({})
  const scope = useMemo(() => (single ? [hole] : holes), [single, hole, holes])
  const metals = useMemo(() => availableMetals(scope), [scope])
  const which = metalToShow(chosen, metals)
  const d = useMemo(() => reportData(scope, which), [scope, which])
  const charts = useMemo(() => reportCharts(d), [d])
  const archive = useMemo(() => {
    try {
      return { sheets: readSheets(d.report, data.figures?.(d.report)) }
    } catch (e) {
      return { sheets: [], error: e instanceof Error ? e.message : 'Could not read the optional sheets.' }
    }
  }, [data, d.report])
  const origins = useMemo(() => scope.filter((h) => !h.site.excludePosition), [scope])
  const center = origins.find((h) => h.site.id === through) ?? origins[0]
  const projection = useMemo(
    () => (center ? reviewSection(scope, center, bearing, distance) : undefined),
    [scope, center, bearing, distance],
  )
  const adjustable = projection?.rows.some((r) => r.status === 'In section' || r.status === 'Outside limit')
  const choices = useMemo(() => {
    const profile = drillProfile(hole, which)
    const section = projection?.sheet
    const plan = collarPlan(scope, section, adjustable ? projection : undefined)
    return [
      ...(!single ? archive.sheets.map((sheet, i) => ({ id: `source${i}`, sheet })) : []),
      ...(single && profile ? [{ id: 'profile', sheet: profile }] : []),
      ...(plan ? [{ id: 'plan', sheet: plan }] : []),
      ...(section ? [{ id: 'section', sheet: section }] : []),
    ]
  }, [archive, hole, single, which, scope, projection, adjustable])
  const choice =
    choices.find((c) => c.id === drawing) ??
    (drawing === 'section' ? choices.find((c) => c.id === 'plan') : undefined) ??
    choices[0]
  const calculated = choice?.id === 'section' || choice?.id === 'plan'
  const series = useMemo(() => {
    if (!choice) return []
    if (!calculated) return linkedSheets(archive.sheets, choice.sheet)
    const pair = choices.filter((c) => c.id === 'plan' || c.id === 'section')
    return pair.length === 2 ? pair.map((c) => c.sheet) : []
  }, [calculated, choice, archive, choices])
  const related = choices.filter((c) => c !== choice && series.includes(c.sheet))
  function selectSheet(id: string) {
    setDrawing(id)
    setFormat('auto')
    setSelected('sheet')
  }
  const follows = single ? `${d.property} · ${hole.site.name}` : `${d.property} · AR ${d.report}`
  const selection = useMemo<ReportSelection>(
    () => ({
      title: documentTitle(title, follows),
      made: data.made,
      data: d,
      charts,
      sheet: choice?.sheet,
      atlas: single ? undefined : archive.sheets,
      series,
      projection: calculated && adjustable ? projection : undefined,
      format,
      labels,
      grid,
      include,
    }),
    [
      title,
      follows,
      data.made,
      d,
      charts,
      choice,
      labels,
      grid,
      include,
      single,
      archive,
      format,
      series,
      calculated,
      projection,
      adjustable,
    ],
  )
  const parts = reportParts(selection)
  const shown = parts.find((p) => p.key === selected && !p.unavailable)?.key ?? 'overview'
  const change = (next: Record<string, string>) => setInclude((old) => ({ ...old, ...next }))
  return (
    <PanelDialog
      size="xl"
      expandable
      title="Drillhole report"
      eyebrow={follows}
      onClose={onClose}
      footer={<ReportFiles selection={selection} />}
    >
      <div className="min-w-0 space-y-4">
        <BrandRow accent="theme" />
        <div className="grid min-w-0 gap-3 md:grid-cols-2">
          <SelectField
            label="Include"
            value={single ? 'hole' : 'report'}
            onChange={(e) => {
              setSingle(e.target.value === 'hole')
              setDrawing('')
              setFormat('auto')
              setSelected('sheet')
            }}
          >
            <option value="report">
              AR {d.report} · All {holes.length} holes
            </option>
            <option value="hole">{hole.site.name} only</option>
          </SelectField>
          <SelectField
            label="Metal"
            value={which ?? ''}
            disabled={!metals.length}
            onChange={(e) => setChosen(Number(e.target.value))}
          >
            {!metals.length && <option value="">No assays available</option>}
            {metals.map((m) => (
              <option key={m} value={m}>
                {METALS[m].label} ({METALS[m].column})
              </option>
            ))}
          </SelectField>
        </div>
        <DocumentTitleField
          value={title}
          follows={follows}
          followsLabel="selection"
          onChange={setTitle}
          printedOn="This is the title of the report and its file."
        />
        {archive.error && <InlineAlert tone="error">{archive.error} Generated drawings remain available.</InlineAlert>}
        {choice ? (
          <div className="flex flex-wrap items-end gap-2">
            <SelectField
              label="Map or section"
              fieldClassName="min-w-0 flex-1 basis-64"
              value={choice.id}
              onChange={(e) => selectSheet(e.target.value)}
            >
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id.startsWith('source') ? `PDF p. ${c.sheet.source?.split('=').at(-1)} · ` : 'Calculated · '}
                  {c.sheet.title}
                </option>
              ))}
            </SelectField>
            {calculated && adjustable && origins.length > 1 && (
              <SelectField
                label="Section through"
                fieldClassName="min-w-0 basis-40"
                value={center?.site.id}
                onChange={(e) => setThrough(e.target.value)}
              >
                {origins.map((h) => (
                  <option key={h.site.id} value={h.site.id}>
                    {h.site.name}
                  </option>
                ))}
              </SelectField>
            )}
            {calculated && adjustable && (
              <SelectField
                label="Axis"
                fieldClassName="basis-28"
                value={bearing}
                onChange={(e) => setBearing(Number(e.target.value))}
              >
                {Array.from({ length: 24 }, (_, i) => (
                  <option key={i} value={i * 15}>
                    {i * 15}°
                  </option>
                ))}
              </SelectField>
            )}
            {calculated && adjustable && !single && (
              <SelectField
                label="Collar distance"
                fieldClassName="basis-44"
                description="From either side of the plane"
                value={distance ?? 'all'}
                onChange={(e) => setDistance(e.target.value === 'all' ? undefined : Number(e.target.value))}
              >
                <option value="all">Any distance</option>
                {[10, 25, 50, 100, 250, 500, 1000, 2500, 5000].map((d) => (
                  <option key={d} value={d}>
                    Within {d} m
                  </option>
                ))}
              </SelectField>
            )}
            {(choice.sheet.profile || (choice.sheet.kind === 'section' && choice.sheet.ends)) && (
              <SelectField
                label="Drawing style"
                fieldClassName="min-w-0 basis-48"
                value={format ?? 'auto'}
                onChange={(e) =>
                  setFormat(
                    e.target.value === 'strip'
                      ? 'strip'
                      : e.target.value === 'mine'
                        ? 'mine'
                        : e.target.value === 'standard'
                          ? 'standard'
                          : 'auto',
                  )
                }
              >
                <option value="auto">As supplied</option>
                {choice.sheet.profile && <option value="strip">Angled drill log</option>}
                {choice.sheet.ends && <option value="mine">Mine cross section</option>}
                <option value="standard">Colour section</option>
              </SelectField>
            )}
            <ToggleChip active={labels} onClick={() => setLabels(!labels)}>
              Labels
            </ToggleChip>
            <ToggleChip active={grid} onClick={() => setGrid(!grid)}>
              Grid
            </ToggleChip>
          </div>
        ) : (
          <InlineAlert tone="warning">
            No reliable position or dip for a calculated drawing. Tables and charts remain available.
          </InlineAlert>
        )}
        {calculated &&
          adjustable &&
          projection &&
          !single &&
          (projection.sheet ? (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {projection.rows.filter((r) => r.status === 'In section').length} of {scope.length} collars projected. The
              distance limit applies to the section. Tables and charts keep the full selection.
            </p>
          ) : (
            <InlineAlert tone="warning">
              No eligible collar within this distance. Change the limit, section origin or bearing.
            </InlineAlert>
          ))}
        {related.length > 0 && (
          <nav className="flex flex-wrap items-center gap-2" aria-label="Related drawings">
            <span className="text-xs text-muted-foreground">Follow the section line</span>
            {related.map(({ sheet, id }) => (
              <Button type="button" size="field" variant="outline" key={id} onClick={() => selectSheet(id)}>
                {sheet.kind === 'plan' ? 'Plan' : sheet.letters?.join('–') || sheet.title}
                {calculated ? ` · ${bearing}°` : ` · p. ${sheet.source?.split('=').at(-1)}`}
              </Button>
            ))}
          </nav>
        )}
        <DocumentContents
          subject="the drillhole report"
          parts={parts}
          selected={shown}
          onSelect={setSelected}
          onState={(key, state) => change({ [key]: state })}
          onStates={change}
          preview={<Details selection={selection} part={shown} />}
          help="Select a row to view or save a figure. Use the checkbox to include it in the report. Edited copies stay separate from the evidence."
        />
      </div>
    </PanelDialog>
  )
}
