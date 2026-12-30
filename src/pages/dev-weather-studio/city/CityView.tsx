import { usePictureLight } from '@/lib/theme/picture'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, CircleHelp, PanelLeftClose, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapSidebarShell } from '@/components/ui/map-panels'
import { ToolRail } from '../ToolRail'
import { TabBar } from '@/components/ui/tab-bar'
import { PresentTools, ViewActions, ViewSwitch } from '../Chrome'
import type { WeatherPoint } from '../inspector/locations'
import type { View } from '../studio'
import { CityCanvas } from './CityCanvas'
import { CityCapture } from './CityCapture'
import { CityForecast } from './CityForecast'
import { CityInfo, CityLegend } from './CityInfo'
import { cityAnnouncement, CityReading } from './CityReading'
import { CitySettings, SiteChoice, SiteNotes, siteCredit, tabs, type CityTab } from './CitySettings'
import { CityTimeline } from './CityTimeline'
import { DEFAULT_SCENARIO, describe, sceneTime, type CityFrame } from './scenario'
import { CITY_SITES } from './sites'
import type { CityLocation, CityProbe, CityScenario } from './types'
import { useCityClock, useSimulation, useSite } from './useCity'
import './city.css'

const mobile = () => window.matchMedia('(max-width: 839px)').matches
type Props = { onView: (view: View | 'city') => void; point: WeatherPoint | null }

export default function CityView({ onView, point }: Props) {
  const [location, select] = useState(CITY_SITES[0])
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const [open, setOpen] = useState(() => !mobile())
  const [tab, setTab] = useState<CityTab>('wind')
  const [s, setScenario] = useState(DEFAULT_SCENARIO)
  const [inputTimes, setInputTimes] = useState<{ wind?: string; rain?: string }>({})
  const inputTime = s.mode === 'quake' ? undefined : inputTimes[s.mode]
  function updateScenario(values: Partial<CityScenario>, valid?: string) {
    setScenario((current) => ({ ...current, ...values }))
    if (values.direction != null || values.speed != null) setInputTimes((current) => ({ ...current, wind: valid }))
    if (values.rain != null) setInputTimes((current) => ({ ...current, rain: valid }))
  }
  const [reading, setReading] = useState<{ point: CityProbe | null; text: string; id: number } | null>(null)
  const probe = reading?.point ?? null
  const [night, setNight] = useState(false)
  const light = usePictureLight()
  const [showField, setShowField] = useState(true)
  const [plan, setPlan] = useState(false)
  const [info, setInfo] = useState(false)
  const [present, setPresent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [drawError, setDrawError] = useState('')
  const { site, grid, error } = useSite(location)
  const { data: simulation, error: simError } = useSimulation(grid, s)
  const problem = error || simError || drawError
  const ready = !!canvas && !!simulation && !problem
  const clock = useCityClock(s.mode, ready)
  const frame = useMemo<CityFrame | null>(
    () => (simulation ? { scenario: s, simulation, time: clock.time, probe, night, light, showField } : null),
    [s, simulation, clock.time, probe, night, light, showField],
  )
  const credit = site ? siteCredit(site) : ''
  const bundled = CITY_SITES.some((p) => p.lat === location.lat && p.lng === location.lng)
  const exportCredit = bundled
    ? credit + ' · Natural Resources Canada · Contains information licensed under the Open Government Licence – Canada.'
    : credit
  const forcing = inputTime ? 'Open-Meteo · ' + inputTime : ''
  const title = location.name + ' · ' + describe(s)
  const active = tabs.find((t) => t.value === tab)!
  const stamp = sceneTime(s.mode, clock.time)
  function changeTab(next: CityTab) {
    if (busy && next !== 'export') return
    if (next !== 'export' && next !== 'site' && next !== s.mode) {
      setScenario({ ...s, mode: next })
      setShowField(true)
      clock.setTime(next === 'rain' ? 10 : next === 'quake' ? 1.8 : 0)
    }
    setTab(next)
    setOpen(true)
  }
  function changeSite(next: CityLocation) {
    if (busy) return
    setDrawError('')
    setReading(null)
    if (location.lng !== next.lng || location.lat !== next.lat) {
      // A forecast for the old neighbourhood must not drive the next site.
      if (inputTimes.wind) updateScenario({ speed: DEFAULT_SCENARIO.speed, direction: DEFAULT_SCENARIO.direction })
      if (inputTimes.rain) updateScenario({ rain: DEFAULT_SCENARIO.rain })
    }
    select({ ...next })
    setTab(s.mode)
    setOpen(!mobile())
  }
  const close = useCallback(() => {
    if (root?.querySelector('.ws-side')?.contains(document.activeElement))
      root.querySelector<HTMLElement>('#city-tab-' + tab)?.focus()
    setOpen(false)
  }, [root, tab])
  function pick(point: CityProbe | null) {
    if (!site || !grid || !frame || present) return
    const text = cityAnnouncement(grid, site, frame, point)
    setReading((last) => ({ point, text, id: (last?.id ?? 0) + 1 }))
    if (mobile()) setOpen(false)
  }
  const clear = useCallback(() => {
    if (root?.querySelector('.ws-city-pick')?.contains(document.activeElement)) canvas?.focus({ preventScroll: true })
    setReading(null)
  }, [canvas, root])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || info || e.defaultPrevented) return
      if (present) setPresent(false)
      else if (probe) clear()
      else if (mobile()) close()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [info, probe, present, clear, close])
  const presented = useRef(false)
  useEffect(() => {
    if (!root || presented.current === present) return
    presented.current = present
    const target = present ? '.ws-present-tools button' : '.ws-header-actions [aria-label="Present"]'
    root.querySelector<HTMLElement>(target)?.focus({ preventScroll: true })
  }, [present, root])

  return (
    <div ref={setRoot} className="weather-studio ws-city" data-panel={open} data-present={present} data-view="city">
      {!present && (
        <header className="ws-header">
          <ViewSwitch view="city" onView={onView} busy={busy} />
          <div className="ws-header-actions">
            <ViewActions container={root} onInfo={() => setInfo(true)} onPresent={() => setPresent(true)} />
          </div>
        </header>
      )}
      <ToolRail label="City tools" hidden={present} expanded={open} selected={tab}>
        <TabBar<CityTab>
          label="City panels"
          value={tab}
          options={tabs.map((item) => ({ ...item, disabled: busy && item.value !== 'export' }))}
          onChange={changeTab}
          stacked
          orientation="responsive"
          idPrefix="city"
          getTabProps={(item) => ({ 'data-enabled': item.value === s.mode ? 'yes' : undefined })}
        />
      </ToolRail>
      <aside className="ws-side" hidden={present || !open} aria-label="City options">
        <MapSidebarShell
          key={tab}
          className="ws-shell"
          headerClassName="ws-shell-head"
          scrollClassName="ws-scroll"
          title={active.title}
          actions={
            <Button title="Collapse panel" aria-label="Collapse panel" variant="ghost" size="icon" onClick={close}>
              <PanelLeftClose className="ws-wide-icon" />
              <X className="ws-phone-icon" />
            </Button>
          }
        >
          <div className="ws-city-options" role="tabpanel" id={'city-panel-' + tab} aria-labelledby={'city-tab-' + tab}>
            {tab !== 'site' && (
              <button
                type="button"
                className="ws-site"
                disabled={busy}
                onClick={() => changeTab('site')}
                title="Change city"
              >
                <span>{location.name}</span>
                <ChevronDown size={16} />
              </button>
            )}
            {tab === 'site' ? (
              <SiteChoice location={location} point={point} onChange={changeSite} />
            ) : tab === 'export' ? (
              <>
                <strong>{describe(s)}</strong>
                <CityCapture
                  canvas={canvas}
                  title={title}
                  stamp={stamp}
                  credit={forcing ? forcing + ' · CC BY 4.0 · ' + exportCredit : exportCredit}
                  ready={ready}
                  onBusyChange={setBusy}
                />
                <p>
                  Adjust the camera and choose a time before saving. Start playing the scenario to record the effects in
                  motion.
                </p>
              </>
            ) : (
              <CitySettings
                s={s}
                update={updateScenario}
                night={night}
                onNight={setNight}
                showField={showField}
                onField={setShowField}
                frame={frame}
              />
            )}
            {site && (tab === 'wind' || tab === 'rain') && (
              <CityForecast location={site.location} mode={tab} onApply={updateScenario} />
            )}
            {site && (
              <div className="ws-site-notes">
                <SiteNotes site={site} />
              </div>
            )}
            <button className="ws-city-more" type="button" onClick={() => setInfo(true)}>
              <CircleHelp size={15} /> Methods & controls
            </button>
          </div>
        </MapSidebarShell>
      </aside>
      <div
        className="ws-city-work"
        onFocusCapture={(e) => {
          if (mobile() && open && !present && e.target.matches(':focus-visible')) setOpen(false)
        }}
      >
        <div className={'ws-city-stage' + (night ? ' dark' : '')} data-mode={s.mode} data-plan={plan}>
          <span className="sr-only ws-city-reading-status" role="status" aria-atomic="true">
            {reading && <span key={reading.id}>{reading.text}</span>}
          </span>
          {site && grid && (
            <CityCanvas
              site={site}
              grid={grid}
              frame={frame}
              onCanvas={setCanvas}
              onPick={pick}
              plan={plan}
              onPlan={setPlan}
              onError={setDrawError}
              presenting={present}
            />
          )}
          {!ready && (
            <div className="ws-city-loading" role={problem ? 'alert' : 'status'}>
              {problem ? (
                <>
                  <strong>Unable to show {location.name}</strong>
                  <span>{problem}</span>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => changeSite(location)}>
                      Retry
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setPresent(false)
                        changeTab('site')
                      }}
                    >
                      Choose a site
                    </Button>
                  </div>
                </>
              ) : !site ? (
                'Loading footprints and terrain…'
              ) : !simulation ? (
                'Calculating ' + s.mode + '…'
              ) : (
                'Drawing ' + location.name + '…'
              )}
            </div>
          )}
          {ready && site && grid && frame && (
            <>
              <button
                type="button"
                onClick={() => setInfo(true)}
                className="ws-caption ws-city-title"
                title="City sources and controls"
              >
                <span className="ws-caption-top">
                  <b data-replay="true">Simulation</b>
                  {plan ? '2D plan' : '3D city'} · 1 km²
                  <ChevronDown size={14} />
                </span>
                <strong>{location.name}</strong>
                <small>
                  {describe(s)}
                  {present && ' · ' + stamp}
                </small>
                {forcing && <small>{forcing}</small>}
              </button>
              {probe && !present ? (
                <div className="ws-city-pick">
                  <CityReading grid={grid} site={site} frame={frame} onClear={clear} />
                </div>
              ) : (
                <CityLegend frame={frame} />
              )}
              <button
                type="button"
                className="ws-city-credit"
                onClick={() => setInfo(true)}
                title="Data sources and licences"
              >
                {credit}
              </button>
            </>
          )}
          {present && (
            <PresentTools
              canPlay={ready}
              playing={clock.playing}
              toggle={() => clock.setPlaying(!clock.playing)}
              onExit={() => setPresent(false)}
            />
          )}
        </div>
        {!present && <CityTimeline clock={clock} ready={ready} mode={s.mode} />}
      </div>
      {info && <CityInfo container={root} site={site} onClose={() => setInfo(false)} />}
    </div>
  )
}
