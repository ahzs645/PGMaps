import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import type { Map as MapLibreMap, MapSourceDataEvent } from 'maplibre-gl'

import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { DocumentTitleField } from '@/components/ui/document-title-field'
import { CheckboxField, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { documentTitle, titleFileStem } from '@/lib/documentTitle'
import { downloadBlob } from '@/lib/download'
import { collectMap, isMapLoading, surveyMap, type MapSurvey } from '@/lib/mapHtml/collect'
import { MAP_HTML_FILE, mapHtmlBlob } from '@/lib/mapHtml/document'
import type { MapHtmlOptions, SavedBasemap } from '@/lib/mapHtml/model'
import { cn } from '@/lib/utils'

/** The page's own name, without the site's; a page that sets none goes by its heading. */
function pageName() {
  const name = document.title.split(/\s+[|·–—-]\s+(?=PG ?Maps\b)/i)[0].trim()
  if (name && !/^PG ?Maps\b/i.test(name)) return name
  return document.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim() || 'Map'
}

const megabytes = (bytes: number) => `${(bytes / 1e6).toLocaleString('en-CA', { maximumFractionDigits: 1 })} MB`

/** What a layer holds, in short: a grid's cells and a cloud's returns run to millions. */
function amountOf({ features, cells, returns }: MapSurvey['groups'][number]) {
  const short = (count: number) =>
    count.toLocaleString('en-CA', { notation: 'compact', maximumFractionDigits: 1 }).replace(/\s/g, ' ')
  if (cells) return `${short(cells)} cells`
  if (returns) return `${short(returns)} returns`
  return features === undefined ? null : `${features.toLocaleString('en-CA')} features`
}

/**
 * Saves the map as one HTML file that opens in any browser, with its layers, base map, legend and cards
 * (`docs/map-html.md`). Opened from the map menu and the status bar; loaded only then.
 */
export default function MapSaveHtmlDialog({ map, onClose }: { map: MapLibreMap; onClose: () => void }) {
  const [survey, setSurvey] = useState<MapSurvey | null>(null)
  const [loading, setLoading] = useState(false)
  const [follows] = useState(pageName)
  const [ownTitle, setOwnTitle] = useState<string>()
  const [basemap, setBasemap] = useState<SavedBasemap>('map')
  const [basemapChoice, setBasemapChoice] = useState(true)
  const [viewOnly, setViewOnly] = useState(false)
  const [legend, setLegend] = useState(true)
  const [details, setDetails] = useState(true)
  const [downloads, setDownloads] = useState(true)
  /** What the person has said of a layer; one they have not touched goes in unless it is only offered. */
  const [chosen, setChosen] = useState<Readonly<Record<string, boolean>>>({})
  const [names, setNames] = useState<Record<string, string>>({})
  const [progress, setProgress] = useState('')
  const [outcome, setOutcome] = useState<{ text: string; notes: string[]; failed?: boolean } | null>(null)
  const job = useRef<AbortController | null>(null)
  useEffect(() => () => job.current?.abort(), [])
  useEffect(() => {
    let live = true
    let timer = 0
    let pause = 1000
    // Opened while the page still loads, the list fills in as its data arrives. Reading a large map takes a while:
    // it rests ten times as long.
    const look = async (first: boolean) => {
      const started = performance.now()
      const found = await surveyMap(map)
      if (!live) return
      pause = Math.max(1000, (performance.now() - started) * 10)
      setSurvey(found)
      setLoading(isMapLoading(map))
      if (first) setBasemap(found.basemap ?? 'map')
    }
    const again = () => {
      timer ||= window.setTimeout(() => {
        timer = 0
        void look(false)
      }, pause)
    }
    const changed = (event: MapSourceDataEvent) => {
      if (event.sourceDataType === 'content' || event.sourceDataType === 'metadata') again()
    }
    void look(true)
    map.on('styledata', again)
    map.on('sourcedata', changed)
    return () => {
      live = false
      clearTimeout(timer)
      map.off('styledata', again)
      map.off('sourcedata', changed)
    }
  }, [map])

  const kept = ({ id, optional }: MapSurvey['groups'][number]) => chosen[id] ?? !optional
  const without = (survey?.groups ?? []).filter((group) => !kept(group)).map(({ id }) => id)
  const holdsData = survey?.groups.some(({ cells, returns }) => cells || returns)

  const title = documentTitle(ownTitle, follows)
  const filename = `${titleFileStem(title, 'Map')}.html`

  async function build() {
    const controller = new AbortController()
    job.current = controller
    setOutcome(null)
    setProgress('Reading the map')
    const options: MapHtmlOptions = {
      title,
      basemap,
      basemapChoice,
      viewOnly,
      legend,
      details,
      downloads,
      without,
      names,
    }
    try {
      const payload = await collectMap(map, options, { signal: controller.signal, progress: setProgress })
      setProgress('Writing the file')
      const blob = await mapHtmlBlob(payload)
      setOutcome({ text: `Ready: ${megabytes(blob.size)}. Open it in any browser.`, notes: payload.notes })
      return blob
    } catch (reason) {
      const cancelled = reason instanceof Error && reason.name === 'AbortError'
      setOutcome(
        cancelled
          ? { text: 'Cancelled.', notes: [] }
          : {
              text: reason instanceof Error && reason.message ? reason.message : 'The map could not be saved.',
              notes: [],
              failed: true,
            },
      )
      throw reason
    } finally {
      job.current = null
      setProgress('')
    }
  }

  const download = async () => {
    try {
      downloadBlob(await build(), filename)
    } catch {
      // `build` has said why.
    }
  }

  return (
    <PanelDialog
      title="Save map as a web page"
      subtitle="One HTML file with this map’s layers, legend and cards. Anyone can open it in a browser, and pan, zoom and switch layers."
      size="md"
      onClose={onClose}
      contentProps={{ 'data-testid': 'map-save-html' }}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <p
            role="status"
            aria-live="polite"
            className={cn(
              'min-w-0 basis-full text-xs empty:hidden sm:flex-1',
              outcome?.failed ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {progress ? `${progress}…` : outcome?.text}
          </p>
          {progress && (
            <Button size="sm" variant="outline" onClick={() => job.current?.abort()}>
              Cancel
            </Button>
          )}
          <SaveAsButton
            size="sm"
            suggestedName={filename}
            fileType={MAP_HTML_FILE}
            content={build}
            rememberFolderAs="map-html"
            disabled={!!progress || !survey}
          />
          <Button size="sm" disabled={!!progress || !survey} onClick={() => void download()}>
            <Download className="size-4" />
            Download
          </Button>
        </div>
      }
    >
      <div className="space-y-5 p-4">
        <DocumentTitleField value={ownTitle} follows={follows} followsLabel="the page’s name" onChange={setOwnTitle} />

        <section className="space-y-2">
          <h3 className="text-xs font-medium text-muted-foreground">Base map it opens on</h3>
          <SegmentedControl<SavedBasemap>
            label="Base map it opens on"
            value={basemap}
            onChange={setBasemap}
            options={[
              { value: 'map', label: 'Map' },
              { value: 'satellite', label: 'Satellite' },
              { value: 'none', label: 'None' },
            ]}
          />
          <CheckboxField
            label="Readers can change the base map"
            checked={basemapChoice}
            onCheckedChange={setBasemapChoice}
            description="Base maps are read online; the layers below are in the file."
          />
        </section>

        {!!survey?.groups.length && (
          <section className="space-y-2">
            <h3 className="text-xs font-medium text-muted-foreground">Layers, and the names readers see</h3>
            <ul className="space-y-1.5">
              {survey.groups.map((group) => {
                const included = kept(group)
                return (
                  <li key={group.id} className="flex items-center gap-2">
                    <CheckboxField
                      label={<span className="sr-only">{`Include ${group.label}`}</span>}
                      checked={included}
                      onCheckedChange={(on) => setChosen({ ...chosen, [group.id]: on })}
                    />
                    <input
                      aria-label={`Name of ${group.label}`}
                      className={cn(FORM_INPUT_CLASS, 'h-8 min-w-0 flex-1 py-1 md:text-xs')}
                      disabled={!included}
                      maxLength={80}
                      placeholder={group.label}
                      value={names[group.id] ?? ''}
                      onChange={(event) => setNames({ ...names, [group.id]: event.target.value })}
                    />
                    <span className="flex w-28 shrink-0 items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
                      {group.color && (
                        <span
                          aria-hidden="true"
                          className="size-3 shrink-0 rounded-sm border border-border"
                          style={{ backgroundColor: group.color }}
                        />
                      )}
                      {amountOf(group)}
                    </span>
                  </li>
                )
              })}
            </ul>
            {holdsData && (
              <p className="text-xs text-muted-foreground">
                Cells and returns keep their values: readers can read them under the pointer, add up areas, compare two
                grids and draw a profile. A layer that is off here goes in switched off.
              </p>
            )}
          </section>
        )}

        <section className="space-y-2">
          <h3 className="text-xs font-medium text-muted-foreground">What readers can use</h3>
          {survey?.hasLegend && <CheckboxField label="Legend" checked={legend} onCheckedChange={setLegend} />}
          <CheckboxField
            label="Details when a feature is pointed at or clicked"
            checked={details}
            onCheckedChange={setDetails}
          />
          <CheckboxField
            label={holdsData ? 'Download a layer as GeoJSON or GeoTIFF' : 'Download a layer’s features as GeoJSON'}
            checked={downloads}
            onCheckedChange={setDownloads}
            description={
              !details && !downloads
                ? 'With both off, attributes the map does not draw with stay out of the file.'
                : undefined
            }
          />
          <CheckboxField
            label={holdsData ? 'Only what is in the current view' : 'Only features in the current view'}
            checked={viewOnly}
            onCheckedChange={setViewOnly}
            description="A smaller file. Readers can still pan away, to an empty map."
          />
        </section>

        {!!outcome?.notes.length && (
          <section className="space-y-1 text-xs text-muted-foreground" data-testid="map-save-html-notes">
            <h3 className="font-medium text-foreground">Not quite as on this page</h3>
            <ul className="list-disc space-y-1 pl-4">
              {outcome.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </section>
        )}
        {loading && (
          <p role="status" className="text-xs text-muted-foreground">
            The map is still loading. The file holds what is on it when you save.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          The file holds the data itself. Before you send it on, check that each source’s terms allow it.
        </p>
      </div>
    </PanelDialog>
  )
}
