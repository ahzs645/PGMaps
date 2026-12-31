import { useState } from 'react'
import { Palette, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FileButton } from '@/components/ui/file-button'
import { InfoTip } from '@/components/ui/info-tip'
import { insetBox } from '@/components/ui/inset-box'
import { SheetSymbolSwatch } from '@/components/ui/sheet-symbol-swatch'
import { loadSqlJs } from '@/lib/browserSqlite'
import type { SheetSymbol } from '@/lib/mapSheet/symbols'
import { STYLE_FILE_ACCEPT } from '@/lib/styleExchange/fileTypes'
import type { StyleFileRead } from '@/lib/styleExchange/readStyleFile'
import { cn } from '@/lib/utils'
import { RoadSelect } from './Controls'
import { assignGqRoles, fetchGqRegistry, GQ_REGISTRY_FILE, gqMatchedNames } from './gqStyles'
import { defaultChoice, importCandidates, noteText, type Candidate } from './styleImportCandidates'
import {
  addStyles,
  assignRole,
  defaultRoleSymbol,
  emptyRoadStyleLibrary,
  MAX_SAVED_STYLES,
  parseRoadStyleLibrary,
  removeStyle,
  STYLE_ROLES,
  type RoadStyleLibrary,
  type StyleRole,
} from './styleLibrary'

type Notice = { text: string; error?: boolean; undo?: () => void; action?: { label: string; run: () => void } }

export const STYLE_LIBRARY_STORAGE_KEY = 'pgmaps.forestryRoads.styleLibrary'
/** Sent on `window` after the library is stored, so the plan can redraw with it. */
export const STYLE_LIBRARY_CHANGED = 'pgmaps:road-style-library-changed'

type LibraryStorage = Pick<Storage, 'getItem' | 'setItem'>
const browserStorage = (): LibraryStorage | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** The style library saved in this browser; an empty one when there is none or it cannot be read. */
export function readStoredStyleLibrary(storage: LibraryStorage | null = browserStorage()): RoadStyleLibrary {
  try {
    const text = storage?.getItem(STYLE_LIBRARY_STORAGE_KEY)
    return text ? parseRoadStyleLibrary(JSON.parse(text)) : emptyRoadStyleLibrary()
  } catch {
    return emptyRoadStyleLibrary()
  }
}

const heading = 'text-3xs font-semibold uppercase tracking-wide text-muted-foreground'
const KIND_LABEL: Record<SheetSymbol['kind'], string> = { line: 'line', area: 'area', point: 'point', class: 'class' }

/**
 * Map styles in this browser for the styled GIS exports: which symbol each exported feature draws
 * with, styles read from other programs' files, and the saved list. A style only changes the files
 * written from Save & export; the plan keeps PGMaps' own symbols.
 */
export function StyleLibraryPanel({
  storage = browserStorage(),
  onChange,
}: {
  storage?: LibraryStorage | null
  /** After the library changes, so the export preview can rebuild. */
  onChange?: () => void
}) {
  const [library, setLibrary] = useState(() => readStoredStyleLibrary(storage))
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [problems, setProblems] = useState<string[]>([])
  const [reading, setReading] = useState(false)
  const [message, setMessage] = useState<Notice | null>(null)
  /** Which feature each New Graph symbol on offer draws, while the offer came from gq. */
  const [gqMatches, setGqMatches] = useState<Map<StyleRole, string> | null>(null)

  const keep = (next: RoadStyleLibrary) => {
    try {
      storage?.setItem(STYLE_LIBRARY_STORAGE_KEY, JSON.stringify(next))
    } catch {
      setMessage({
        text: 'This browser would not store the library. Free some site storage and try again.',
        error: true,
      })
      return false
    }
    setLibrary(next)
    onChange?.()
    window.dispatchEvent(new Event(STYLE_LIBRARY_CHANGED))
    return true
  }
  const attempt = (action: () => void) => {
    try {
      action()
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'Check the style.', error: true })
    }
  }

  /**
   * Offers every symbol the reads found and lists what they could not read. Ticks `preferred` (by
   * name) when given, else everything, within the library's room.
   */
  const offer = (reads: StyleFileRead[], name: string, preferred?: ReadonlySet<string>) => {
    const found = importCandidates(reads)
    const room = MAX_SAVED_STYLES - library.styles.length
    const { keys, capped } = defaultChoice(found, room, preferred)
    const fileProblems = reads.flatMap((read) => {
      if (read.error) return [`${read.fileName}: ${read.error}`]
      const unreadable = (read.result?.diagnostics ?? []).filter((d) => d.severity === 'error')
      return unreadable.map((d) => `${read.fileName.split('/').pop()}: ${noteText(d)}`)
    })
    setCandidates(found)
    setChosen(keys)
    setProblems(fileProblems)
    if (!found.length)
      setMessage({ text: `No symbol in “${name}” could be read. The list below says why.`, error: true })
    else if (capped)
      setMessage({
        text: `${found.length} symbols found; the library has room for ${Math.max(0, room)} more, so only the first ${keys.size} are ticked.`,
      })
  }

  const importFile = async (file: File) => {
    setReading(true)
    setMessage(null)
    setGqMatches(null)
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const lower = file.name.toLowerCase()
      const SQL =
        lower.endsWith('.stylx') || lower.endsWith('.zip') ? await loadSqlJs().catch(() => undefined) : undefined
      const { readStyleFile } = await import('@/lib/styleExchange/readStyleFile')
      offer(readStyleFile(file.name, bytes, { SQL }), file.name)
    } catch (error) {
      setMessage({
        text: `“${file.name}” was not read: ${error instanceof Error ? error.message : 'unknown error'}`,
        error: true,
      })
    } finally {
      setReading(false)
    }
  }

  /** New Graph Environment's field-project styles (gq), fetched from GitHub at a pinned commit. */
  const loadGq = async () => {
    setReading(true)
    setMessage(null)
    try {
      const bytes = await fetchGqRegistry()
      const { readStyleFile } = await import('@/lib/styleExchange/readStyleFile')
      const reads = readStyleFile('reg_main.json', bytes).map((read) => ({ ...read, fileName: GQ_REGISTRY_FILE }))
      const matches = reads[0]?.result ? gqMatchedNames(reads[0].result) : null
      // The registry holds over 200 symbols: tick the ones that draw streams and roads.
      offer(reads, GQ_REGISTRY_FILE, new Set(matches?.values()))
      setGqMatches(matches)
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'The New Graph styles were not read.', error: true })
    } finally {
      setReading(false)
    }
  }

  const save = () =>
    attempt(() => {
      const picked = candidates.filter((candidate) => chosen.has(candidate.key))
      const savedOn = new Date().toISOString()
      const next = addStyles(
        library,
        picked.map((candidate) => ({
          name: candidate.name,
          fileName: candidate.fileName,
          format: candidate.format,
          savedOn,
          symbol: candidate.symbol,
          notes: candidate.notes,
        })),
      )
      if (!keep(next)) return
      setCandidates([])
      setProblems([])
      const text = `Saved ${picked.length} style${picked.length === 1 ? '' : 's'} in this browser.`
      const added = new Set(next.styles.slice(library.styles.length).map((style) => style.id))
      const matches = gqMatches
      setGqMatches(null)
      // Offered only when a New Graph symbol for a stream or road was among those saved.
      const draw = () => {
        const current = readStoredStyleLibrary(storage)
        const matched = assignGqRoles(
          current,
          current.styles.filter((s) => added.has(s.id)),
          matches!,
        )
        if (matched.roles.length && keep(matched.library))
          setMessage({ text: 'Streams and roads now draw with the New Graph field-project styles.' })
      }
      const offerDraw =
        matches &&
        assignGqRoles(
          next,
          next.styles.filter((s) => added.has(s.id)),
          matches,
        ).roles.length
      setMessage({ text, ...(offerDraw ? { action: { label: 'Draw streams and roads with them', run: draw } } : {}) })
    })

  const remove = (id: string) => {
    const before = library
    const style = library.styles.find((s) => s.id === id)
    if (!style || !keep(removeStyle(library, id))) return
    setMessage({
      text: `Deleted “${style.name}” from this browser.`,
      undo: () => keep(before) && setMessage({ text: `Restored “${style.name}”.` }),
    })
  }

  const assign = (role: StyleRole, value: string) =>
    attempt(() => {
      keep(assignRole(library, role, value === 'pgmaps' ? null : value))
    })

  return (
    <section className={cn(insetBox({ tone: 'muted' }), 'min-w-0 space-y-3 text-xs')} data-testid="road-style-library">
      <div className="flex items-center gap-2">
        <h4 className={heading}>Map styles</h4>
        <InfoTip label="About map styles">
          Styles read from QGIS (.qml, .qgz, style library .xml), ArcGIS Pro (.lyrx, .mapx, .stylx), SLD, MapLibre or
          GeoLibre files, kept in this browser. Choose one for a feature and the styled GIS exports draw that feature
          with it instead of PGMaps&apos; own symbol. The block map sheet draws it too when its Map style is My saved
          styles, and the plan, its legend and the Map PDF when Map settings → Legend and map symbols is Block sheet, my
          saved styles; otherwise they keep PGMaps&apos; symbols. Symbols drawn from a font or a picture are not read:
          choose a PGMaps icon instead.
        </InfoTip>
      </div>

      <div className="space-y-1">
        <h5 className={heading}>Exported features draw with</h5>
        <ul className="divide-y divide-border" aria-label="Exported features and their styles">
          {STYLE_ROLES.map(({ role, label, kind }) => {
            const id = library.roles[role]
            const style = library.styles.find((s) => s.id === id)
            const options = [
              { value: 'pgmaps', label: 'PGMaps symbol' },
              ...library.styles.filter((s) => s.symbol.kind === kind).map((s) => ({ value: s.id, label: s.name })),
            ]
            return (
              <li key={role} className="grid grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1.2fr)] items-center gap-2 py-1">
                <SheetSymbolSwatch symbol={style?.symbol ?? defaultRoleSymbol(role)} widthPt={22} heightPt={11} />
                <span>{label}</span>
                <RoadSelect
                  value={style ? style.id : 'pgmaps'}
                  onValueChange={(value) => assign(role, value)}
                  options={options}
                  ariaLabel={`Style for ${label}`}
                  disabled={options.length === 1}
                  title={options.length === 1 ? `Import a ${KIND_LABEL[kind]} style first.` : undefined}
                />
              </li>
            )
          })}
        </ul>
      </div>

      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h5 className={`${heading} mr-auto`}>Import a style file</h5>
          <Button
            size="field"
            variant="ghost"
            disabled={reading}
            onClick={() => void loadGq()}
            title="New Graph Environment's QGIS field-project styles (gq), read from GitHub"
          >
            <Palette className="size-3.5" />
            New Graph styles
          </Button>
          <FileButton
            label="Import a style file"
            accept={STYLE_FILE_ACCEPT}
            size="field"
            disabled={reading}
            onFiles={(files) => files[0] && void importFile(files[0])}
          >
            <Upload className="size-3.5" />
            {reading ? 'Reading…' : 'Import'}
          </FileButton>
        </div>
        {candidates.length > 0 && (
          <>
            <ul className="max-h-64 divide-y divide-border overflow-y-auto" aria-label="Symbols found in the file">
              {candidates.map((candidate) => (
                <li key={candidate.key} className="flex items-start gap-2 py-1">
                  <input
                    type="checkbox"
                    className="mt-1"
                    aria-label={`Save ${candidate.name}`}
                    checked={chosen.has(candidate.key)}
                    onChange={(event) =>
                      setChosen((current) => {
                        const next = new Set(current)
                        if (event.target.checked) next.add(candidate.key)
                        else next.delete(candidate.key)
                        return next
                      })
                    }
                  />
                  <SheetSymbolSwatch symbol={candidate.symbol} widthPt={22} heightPt={11} className="mt-0.5" />
                  <div className="min-w-0">
                    <div className="truncate">{candidate.name}</div>
                    <div className="text-muted-foreground">
                      {candidate.fileName} · {KIND_LABEL[candidate.symbol.kind]}
                    </div>
                    {candidate.notes.length > 0 && (
                      <ul className="text-warning">
                        {candidate.notes.slice(0, 4).map((note) => (
                          <li key={note}>Approximated: {note}</li>
                        ))}
                        {candidate.notes.length > 4 && <li>…and {candidate.notes.length - 4} more.</li>}
                      </ul>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex justify-end gap-1">
              <Button size="field" variant="ghost" onClick={() => setCandidates([])}>
                Discard
              </Button>
              <Button size="field" variant="outline" disabled={!chosen.size} onClick={save}>
                Save {chosen.size} to library
              </Button>
            </div>
          </>
        )}
        {problems.length > 0 && (
          <DisclosureRow
            title="Parts not read"
            summary={`${problems.length} part${problems.length === 1 ? '' : 's'}`}
            contentClassName="text-muted-foreground"
          >
            <ul className="list-disc pl-4">
              {problems.slice(0, 40).map((problem, i) => (
                <li key={i}>{problem}</li>
              ))}
              {problems.length > 40 && <li>…and {problems.length - 40} more.</li>}
            </ul>
          </DisclosureRow>
        )}
      </div>

      <div className="space-y-1">
        <h5 className={heading}>Saved in this browser</h5>
        {library.styles.length ? (
          <ul className="max-h-56 divide-y divide-border overflow-y-auto" aria-label="Saved styles">
            {library.styles.map((style) => (
              <li key={style.id} className="flex items-center gap-2 py-1">
                <SheetSymbolSwatch symbol={style.symbol} widthPt={22} heightPt={11} />
                <div className="min-w-0 flex-1">
                  <div className="truncate">{style.name}</div>
                  <div className="truncate text-muted-foreground" title={style.notes.join('\n') || undefined}>
                    {style.fileName}
                    {style.notes.length ? ` · ${style.notes.length} approximated` : ''}
                  </div>
                </div>
                <Button
                  size="icon-field"
                  variant="ghost"
                  aria-label={`Delete ${style.name}`}
                  title="Delete from this browser"
                  onClick={() => remove(style.id)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">No styles saved yet.</p>
        )}
      </div>

      {message && (
        <p
          role={message.error ? 'alert' : 'status'}
          className={message.error ? 'text-warning' : 'text-muted-foreground'}
        >
          {message.text}
          {message.undo && (
            <>
              {' '}
              <button type="button" className="underline underline-offset-2" onClick={message.undo}>
                Undo
              </button>
            </>
          )}
          {message.action && (
            <>
              {' '}
              <button type="button" className="underline underline-offset-2" onClick={message.action.run}>
                {message.action.label}
              </button>
            </>
          )}
        </p>
      )}
    </section>
  )
}
