import { useEffect, useMemo, useState } from 'react'
import { pointOnBearing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { corridorLink } from '../shell/views'
import { diagramForPoint } from '../shell/handoff'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Box, ChevronLeft, ChevronRight, CircleHelp, Download, Link2, Mountain, QrCode } from 'lucide-react'
import { CorridorHeader, CorridorViewMenu, CorridorWorkspace } from '../shell/CorridorShell'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { CopyButton } from '@/components/ui/copy-button'
import { StyledSelect } from '@/components/ui/styled-select'
import { useRead } from '@/lib/state/web/hooks'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { city, ids, isMine, mines, modelId, models, scaleText, type Model } from './catalogue'
import { cityCentre, district, makePlate, releasePlate } from './model'
import { mapAtom, subjectAtom } from './state/web'
import { Code, ExportDialog, modelLinkNote, Placement } from './Transfer'
import { Details, Sources } from './Details'
import { miningOrigin, recordLink } from './MineRecord'
import { Stage } from './Stage'
import { frame, readDisplay, selectedPart, type Display } from './landmarks'
import './tabletop.css'

function Picker({ id, set }: { id: Model; set: (id: Model) => void }) {
  const mobile = useMediaQuery('(max-width: 760px)')
  const groups = [
    ['BC mines', mines],
    ['Prince George', city],
  ] as const
  if (mobile) {
    function change(direction: number) {
      set(ids[(ids.indexOf(id) + direction + ids.length) % ids.length])
    }
    return (
      <div className="tt-picker">
        <Button
          size="icon-sm"
          touchSize="default"
          variant="ghost"
          aria-label="Previous model"
          onClick={() => change(-1)}
        >
          <ChevronLeft />
        </Button>
        <StyledSelect
          className="w-full"
          aria-label="Tabletop model"
          value={id}
          onChange={(e) => set(modelId(e.target.value))}
        >
          {groups.map(([name, choices]) => (
            <optgroup label={name} key={name}>
              {Object.entries(choices).map(([key, m]) => (
                <option key={key} value={key}>
                  {m.name}
                </option>
              ))}
            </optgroup>
          ))}
        </StyledSelect>
        <Button size="icon-sm" touchSize="default" variant="ghost" aria-label="Next model" onClick={() => change(1)}>
          <ChevronRight />
        </Button>
      </div>
    )
  }
  return (
    <div className="tt-index">
      {groups.map(([name, choices]) => (
        <div role="group" key={name} aria-label={name}>
          <h3>{name}</h3>
          {(Object.keys(choices) as Model[]).map((key) => (
            <Button
              variant="ghost"
              size="field"
              key={key}
              aria-pressed={id === key}
              aria-label={models[key].name}
              onClick={() => set(key)}
            >
              {key === 'tower' ? 'Tower' : key === 'span' ? 'Full span' : models[key].name}
            </Button>
          ))}
        </div>
      ))}
    </div>
  )
}

function Browser() {
  const [params, change] = useSearchParams()
  const id = modelId(params.get('model'))
  const site = isMine(id) && params.get('site') === '1'
  const origin = miningOrigin(useLocation().state, id)
  const replace = { replace: true, state: origin ? { mining: origin } : null }
  const vertical = isMine(id) && params.get('height') !== '1' ? 1.5 : 1
  const [dialog, open] = useState<'sources' | 'download' | 'share' | null>(null)
  const { data, error, retry } = useRead(subjectAtom(id))
  const mapRead = useRead(mapAtom(data?.kind === 'mine' ? frame(data.grid) : null))
  const display = useMemo(() => readDisplay(id, params, mapRead.data), [id, params, mapRead.data])
  const plate = useMemo(() => data && makePlate(data, vertical), [data, vertical])
  useEffect(
    () => () => {
      if (plate) releasePlate(plate)
    },
    [plate],
  )
  function diagram() {
    if (!data || data.id !== id) return corridorLink('diagram')
    const name = models[id].name
    if (data.kind === 'mine') return diagramForPoint(data.grid.centre, name, 1200, true)
    if (data.kind === 'city')
      return (
        corridorLink('diagram') +
        '&centre=' +
        cityCentre.join(',') +
        '&radius=' +
        Math.ceil(Math.hypot(...district) / 2) +
        '&name=Downtown'
      )
    const { origin, bearing, span } = data.plan
    const point = pointOnBearing([origin[0], origin[1]], bearing, (span ?? 0) / 2)
    return diagramForPoint(point, name, span ? span * 0.72 : 100)
  }
  function query(model: Model, exaggeration: number, view?: Display, inspect = site) {
    const next = new URLSearchParams({ view: 'tabletop', model })
    if (inspect && isMine(model)) next.set('site', '1')
    if (isMine(model) && exaggeration === 1) next.set('height', '1')
    if (isMine(model) && view) {
      if (view.surface !== 'elevation') next.set('surface', view.surface)
      if (view.layers.length) next.set('layers', view.layers.join(','))
      if (view.focus && (view.focus !== 'whole' || inspect)) next.set('focus', view.focus)
      if (model === 'milligan' && view.surface === 'surveys' && view.difference) next.set('difference', '1')
      if (view.trucks !== undefined && view.trucks !== inspect) next.set('trucks', view.trucks ? '1' : '0')
      const part = selectedPart(mapRead.data, view.focus, view.part)
      if (part) next.set('part', String(part))
    }
    return next
  }
  // The code opens this exact environment. A local address must not promise an external hand-off.
  const url = new URL('?' + query(id, vertical, display).toString(), window.location.href).href
  const setHeight = (value: number) => change(query(id, value, display), replace)
  const switchView = () => change(query(id, vertical, display, !site), { state: replace.state })
  return (
    <div className="tt" data-site={site || undefined}>
      <CorridorHeader
        className="tt-bar"
        back={origin ? { to: origin, label: 'Open in BC mining', text: 'BC map' } : undefined}
      >
        {site ? (
          <>
            <h1 className="sr-only">Inspect {models[id].name}</h1>
            <StyledSelect
              aria-label="Mine site"
              className="flex-1 tt-mine-select"
              value={id}
              onValueChange={(value) => {
                const next = modelId(value)
                if (next !== id)
                  change(
                    query(
                      next,
                      vertical,
                      display.surface === 'bedrock' ? { surface: 'bedrock', focus: '', layers: [] } : undefined,
                    ),
                  )
              }}
            >
              {Object.entries(mines).map(([key, m]) => (
                <option value={key} key={key}>
                  {m.name}
                </option>
              ))}
            </StyledSelect>
          </>
        ) : (
          <>
            <h1 className="sr-only">Tabletop models</h1>
            <CorridorViewMenu view="tabletop" linkFor={(view) => (view === 'diagram' ? diagram() : undefined)} />
          </>
        )}
        {!origin && isMine(id) && (
          <Link
            to={recordLink(id, display.surface === 'bedrock')}
            className="tt-map-link"
            aria-label="Open in BC mining"
            title="Open in BC mining"
          >
            BC map
          </Link>
        )}
        <div className="tt-actions">
          {isMine(id) && (
            <Button
              variant="outline"
              size="sm"
              className="tt-switch"
              touchSize="default"
              aria-label={site ? 'Open tabletop and AR' : 'Inspect mine site'}
              title={site ? 'Open tabletop and AR' : 'Inspect mine site'}
              onClick={switchView}
            >
              {site ? <Box /> : <Mountain />}
              <span>{site ? 'Tabletop & AR' : 'Inspect site'}</span>
            </Button>
          )}
          <CopyButton
            text={url}
            className="tt-copy"
            aria-label="Copy model link"
            title="Copy model link"
            onResult={({ copied }) => {
              if (!copied) open('share')
            }}
          >
            <Link2 size={15} />
            <span>Copy link</span>
          </CopyButton>
          <Button
            variant="ghost"
            size="sm"
            title="Share QR code"
            aria-label="Share QR code"
            onClick={() => open('share')}
          >
            <QrCode />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!plate}
            aria-label="Sources and controls"
            title="Sources and controls"
            onClick={() => open('sources')}
          >
            <CircleHelp />
            <span>Sources</span>
          </Button>
        </div>
      </CorridorHeader>
      <div className="tt-body">
        {!site && (
          <aside className="tt-aside">
            <div className="tt-intro">
              <span>{models[id].product}</span>
              <h2>{models[id].name}</h2>
            </div>
            <Picker
              id={id}
              set={(model) => {
                if (id !== model) change(query(model, isMine(id) ? vertical : 1.5))
              }}
            />
            {plate && (
              <>
                <Details plate={plate} setHeight={setHeight} />
                <Button
                  className="tt-download"
                  size="sm"
                  variant="outline"
                  touchSize="default"
                  onClick={() => open('download')}
                >
                  <Download />
                  Download model
                </Button>
                <Placement key={id + vertical} plate={plate} url={url} />
              </>
            )}
          </aside>
        )}
        {plate ? (
          <Stage
            key={id + (site ? '-site' : '')}
            site={site}
            setHeight={setHeight}
            plate={plate}
            mapRead={mapRead}
            switchView={switchView}
            display={display}
            setDisplay={(view) => change(query(id, vertical, view), replace)}
          />
        ) : error ? (
          <div className="tt-wait" role="alert">
            Could not open {models[id].name}.
            <Button variant="outline" size="sm" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : (
          <div className="tt-wait" role="status">
            Preparing {models[id].name}…
          </div>
        )}
      </div>
      {dialog === 'download' && plate && <ExportDialog plate={plate} close={() => open(null)} />}
      {dialog === 'sources' && plate && <Sources plate={plate} close={() => open(null)} />}
      {dialog === 'share' && (
        <DialogShell
          size="md"
          title={models[id].name}
          subtitle={site ? 'Mine site · 3D terrain' : scaleText(id) + ' · Tabletop model'}
          onClose={() => open(null)}
        >
          <div className="tt-dialog tt-share">
            <Code url={url} />
            <p>{modelLinkNote(url)}</p>
            <input type="text" aria-label="Model link" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
            <CopyButton text={url} className="tt-copy">
              <Link2 size={15} /> Copy link
            </CopyButton>
          </div>
        </DialogShell>
      )}
    </div>
  )
}

export default function Tabletop() {
  return (
    <CorridorWorkspace className="h-full">
      <Browser />
    </CorridorWorkspace>
  )
}
