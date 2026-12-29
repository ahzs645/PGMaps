import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { missionAt, missionDistance, missionMinutes } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { MapEffects, type MapEffect } from '@pgmaps/geo-toolkit/map/map-effects'
import { marchingLine, pulseAt, vehicleAt } from '@pgmaps/geo-toolkit/map/map-effect-drawings'
import { MapSpotlight } from '@pgmaps/geo-toolkit/map/map-spotlight'
import { MapMenu } from '@/components/ui/map-essentials'
import { Map, MapMarker, MarkerContent, type MapRef } from '@/components/ui/map'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { Button } from '@/components/ui/button'
import { midSentence, clock, inHours, type Point, phone } from './model'
import { byRisk } from './Overview'
import { ConditionIcon, Dot, Section, Drill } from './parts'
import { satelliteGrey as styles } from './styles'
import { workPoint } from './hazardGate'
import { ending } from './missionForm'
import { MissionSafety, needsClearance, PlannedActions } from './MissionPlanned'
import { jobOf } from './windows'
import { GoingOut } from './WorkWindow'
import { StartOver } from './StartOver'
import { SurveyFacts } from './SurveyPlanner'
import { FULL_BATTERY, kits } from './survey'
import { missionOver, missionRunning, useTwin, type Mission } from './store'

const groups = [
  { name: 'In progress', test: missionRunning },
  { name: 'Planned', test: (item: Mission) => item.elapsed === null && !item.stopped },
  { name: 'Done or cancelled', test: missionOver },
]
const endWord = (mission: Mission) => (mission.cancelled ? 'Cancelled' : 'Stopped')
const left = (minutes: number) =>
  minutes >= 60
    ? `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`
    : `${Math.max(1, Math.round(minutes))} min`

export function MissionsPage() {
  const { missions, conditions, twin, finishMission, stopMission, setDialog, go, effects, live, ...state } = useTwin()
  const panel = useRef<HTMLElement>(null)
  const choose = (id: string) => {
    go({ mission: id })
    // On a phone the panel is under the map: bring what changed into view.
    if (window.matchMedia(phone).matches)
      requestAnimationFrame(() => panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  // The newest plan first: it is what was just made.
  const mission =
    missions.find((item) => item.id === state.mission) ??
    (missions.length > 3 ? missions[missions.length - 1] : missions[0])
  const site = twin.sites.find((item) => item.id === mission.site)!
  const condition = conditions.find((item) => item.id === mission.condition) ?? null
  // A plan's crew works beside the line, not where its hazard is.
  const target = (mission.job && workPoint(mission.phases)) ?? condition?.point ?? mission.place?.point ?? site.center
  const { survey } = mission
  const [map, setMap] = useState<MapRef | null>(null)
  const route = useMemo(() => mission.phases.flatMap((phase) => (phase.path ?? []) as Point[]), [mission.phases])
  const at = missionAt(mission.phases, mission.elapsed ?? -1)
  const total = missionMinutes(mission.phases)
  const elapsed = mission.elapsed ?? 0

  useEffect(() => {
    if (!map) return
    const points = route.length ? route : site.aoi
    const [lngs, lats] = [points.map((point) => point[0]), points.map((point) => point[1])]
    const narrow = map.getContainer().clientWidth < 600
    map.fitBounds([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], {
      padding: narrow ? 40 : { left: 60, top: 60, right: 60, bottom: 60 },
      maxZoom: 14.5,
      duration: 900,
    })
  }, [map, route, site])

  const lines = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: site.lines.map((line) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: line.path },
      })),
    }),
    [site],
  )
  const drawings = useMemo(() => {
    const list: MapEffect[] = []
    if (route.length) {
      list.push(marchingLine(route, { width: 1.4 }))
      list.push(pulseAt(route[0], '#ffffff', 20))
    }
    if (at.position && missionRunning(mission)) list.push(vehicleAt(at.position as Point, at.bearing ?? 0))
    return list
  }, [route, at.position, at.bearing, mission])

  // Everyone with a pipe or a line at the place, not only the one the mission was raised for.
  const owners = [
    ...new Set(
      site.lines
        .filter((line) => line.asset === mission.asset || nearestOnLine(target, line.path).distance < 60)
        .map((line) => twin.assets.find(({ id }) => id === line.asset)?.operator ?? line.name),
    ),
  ]
  const drone = mission.kind === 'drone'
  const satellite = mission.kind === 'satellite'
  const next = mission.phases[at.phaseIndex + 1]
  const endsAt = mission.phases.slice(0, at.phaseIndex + 1).reduce((sum, phase) => sum + phase.minutes, 0)
  const risk = condition && live(condition, 0)
  const late =
    !missionOver(mission) &&
    risk &&
    risk.crossing !== null &&
    risk.crossing > 0 &&
    mission.start + total / 60 > risk.crossing
  const job = jobOf(mission.kind, mission.crew, condition?.kind, mission.job)
  const planned = !missionRunning(mission) && !missionOver(mission)
  // Closed early, it ran only this far, whatever the plan said.
  const ran = mission.stopped ? (mission.elapsed ?? 0) : (mission.closedAt ?? total)
  const cut = missionOver(mission) && !mission.cancelled && ran < total
  const surveying = at.phase?.id.startsWith('survey') ?? false
  // How much of the survey's own flying is behind it, and how much of this battery is gone.
  const surveyed = mission.phases.reduce(
    (sum, phase, i) =>
      phase.id.startsWith('survey')
        ? sum +
          phase.minutes * (i < at.phaseIndex || at.status === 'done' ? 1 : i === at.phaseIndex ? at.phaseShare : 0)
        : sum,
    0,
  )
  const surveyTotal = mission.phases.reduce((sum, { id, minutes }) => sum + (id.startsWith('survey') ? minutes : 0), 0)
  const captured = surveyTotal ? surveyed / surveyTotal : 0
  const flightStart = mission.phases.reduce(
    (sum, phase, i) => (i <= at.phaseIndex && phase.id.startsWith('out') ? i : sum),
    0,
  )
  const aloft =
    mission.phases.slice(flightStart, at.phaseIndex).reduce((sum, { minutes }) => sum + minutes, 0) +
    (at.phase?.minutes ?? 0) * at.phaseShare
  const changing = at.phase?.id.startsWith('change') ?? false
  const area = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: survey
        ? [
            {
              type: 'Feature',
              properties: {},
              geometry: { type: 'Polygon', coordinates: [[...survey.draft.area, survey.draft.area[0]]] },
            },
          ]
        : [],
    }),
    [survey],
  )
  const view = () => {
    if (condition) go({ page: 'control', condition: condition.id, asset: null })
    else if (mission.place?.pipe) {
      const line = site.lines.find(({ id }) => id === mission.place!.pipe)!
      const { along } = nearestOnLine(mission.place.point, line.path)
      go({
        page: 'control',
        site: site.id,
        condition: null,
        asset: null,
        pipe: `${line.id}:${(along / 1000).toFixed(2)}`,
      })
    }
  }
  const span = { from: -24, to: 48 }
  const across = (time: number) =>
    `${(Math.min(1, Math.max(0, (time - span.from) / (span.to - span.from))) * 100).toFixed(2)}%`
  return (
    <div className="tw-page tw-missions">
      <aside className="tw-missionlist">
        <header className="tw-pagehead">
          <h1>Missions</h1>
          <Button
            size="xs"
            variant="outline"
            onClick={() => setDialog({ kind: 'mission', ...(condition && { condition: condition.id }) })}
          >
            <Plus size={12} /> New mission
          </Button>
        </header>
        <p className="tw-muted">
          People, aircraft and progress here are simulated, at 30 times real speed. They and your decisions last until
          this tab is closed. <StartOver />
        </p>
        {groups.map(({ name, test }) => {
          const list = missions
            .filter(test)
            .map((item) => ({ item, target: conditions.find(({ id }) => id === item.condition) }))
            .map(({ item, target }) => ({ item, risk: target ? live(target, 0) : null }))
            // Visits to a place where nothing is wrong come last.
            .sort((a, b) => (a.risk && b.risk ? byRisk(a.risk, b.risk) : Number(!a.risk) - Number(!b.risk)))
          return (
            <Section key={name} title={name} detail={String(list.length)}>
              <ul className="tw-list">
                {list.map(({ item, risk }) => (
                  <li key={item.id}>
                    <button type="button" aria-pressed={item === mission} onClick={() => choose(item.id)}>
                      <Dot level={risk?.level ?? 'low'} />
                      <span>
                        <b>
                          {item.title} {risk && <Drill condition={risk.condition} />}
                        </b>
                        <small>
                          {item.id}, {twin.sites.find((entry) => entry.id === item.site)!.region}
                          {item.stopped && `, ${endWord(item).toLowerCase()}`}
                          {needsClearance(item, twin.sites.find((entry) => entry.id === item.site)!) && ', not cleared'}
                        </small>
                      </span>
                      {missionRunning(item) && (
                        <span className="tw-right">
                          <b>{Math.round(missionAt(item.phases, item.elapsed!).share * 100)}%</b>
                        </span>
                      )}
                    </button>
                  </li>
                ))}
                {!list.length && <li className="tw-empty">None.</li>}
              </ul>
            </Section>
          )
        })}
      </aside>
      <div className="tw-missionmap">
        <Map
          ref={setMap}
          center={target}
          zoom={12}
          controls={null}
          showLoadingOverlay={false}
          styles={styles}
          theme="dark"
          dragRotate={false}
          pitchWithRotate={false}
        >
          <MapMenu />
          <MapSpotlight ring={site.aoi} dashed shadeOpacity={0.45} />
          <MapLineLayer
            data={lines}
            sourceKey="mission-lines"
            color="#cfd4d8"
            width={1.3}
            opacity={0.7}
            dashArray={[1, 2.4]}
            interactive={false}
          />
          <MapEffects effects={drawings} paused={!effects} />
          <MapFillLayer
            data={area}
            sourceKey="mission-area"
            fillColor="#8ce4ff"
            fillOpacity={0.1}
            lineColor="#8ce4ff"
            lineWidth={1.4}
            lineOpacity={0.8}
            interactive={false}
          />
          <MapMarker longitude={target[0]} latitude={target[1]}>
            <MarkerContent className="tw-target">
              <i />
              <span>
                {condition ? (
                  <>
                    <ConditionIcon kind={condition.kind} size={12} /> {condition.name}
                  </>
                ) : (
                  mission.place?.name
                )}
              </span>
            </MarkerContent>
          </MapMarker>
        </Map>
      </div>
      <aside className="tw-missionpanel" ref={panel}>
        <div className="tw-top">
          <span className="tw-muted">{mission.id}</span>
          <span className="tw-pill">
            {mission.stopped
              ? endWord(mission)
              : missionRunning(mission)
                ? 'In progress'
                : missionOver(mission)
                  ? 'Done'
                  : 'Planned'}
          </span>
        </div>
        <h2>{mission.title}</h2>
        <p>{mission.objective}</p>
        {missionRunning(mission) && (
          <>
            <div className="tw-hero">
              <strong>{Math.round(at.share * 100)}%</strong>
              <span>
                {at.phase?.label}, {left(total - elapsed)} left
              </span>
            </div>
            <p className="tw-muted">
              {at.phase?.label} ends {clock(site, mission.start + endsAt / 60, 'hour')}
              {next ? `, then ${next.label.toLowerCase()}` : ', and that is the end of it'}.
            </p>
            <div className="tw-phases" aria-hidden="true">
              {mission.phases.map((phase, i) => (
                <span key={phase.id} style={{ flexGrow: phase.minutes }}>
                  <i>
                    <i
                      style={{ width: `${(i < at.phaseIndex ? 1 : i === at.phaseIndex ? at.phaseShare : 0) * 100}%` }}
                    />
                  </i>
                  {mission.phases.length < 6 && phase.label}
                </span>
              ))}
            </div>
          </>
        )}
        {missionRunning(mission) && drone && (
          <dl className="tw-facts">
            <div>
              <dt>Above the ground</dt>
              <dd>{changing ? 'Landed' : `${survey?.draft.height ?? 0} m`}</dd>
            </div>
            <div>
              <dt>Speed</dt>
              <dd>{changing ? 0 : surveying && survey ? Math.round(survey.speed * 10) / 10 : 14} m/s</dd>
            </div>
            <div>
              <dt>Battery</dt>
              <dd>{changing ? 'Changing' : `${Math.max(0, Math.round(100 - (aloft / FULL_BATTERY) * 100))}%`}</dd>
            </div>
            <div>
              <dt>Captured</dt>
              <dd>
                {survey?.pictures
                  ? `${Math.round(captured * survey.pictures).toLocaleString('en-CA')} pictures`
                  : `${(captured * (survey?.gigabytes ?? 0)).toFixed(1)} GB`}
              </dd>
            </div>
          </dl>
        )}
        <dl className="tw-facts">
          <div>
            <dt>When</dt>
            <dd>{clock(site, mission.start)}</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd>{left(total)}</dd>
          </div>
          <div>
            <dt>{satellite ? 'Satellite' : 'Crew'}</dt>
            <dd>{mission.crew}</dd>
          </div>
          <div>
            <dt>Lead</dt>
            <dd>{mission.lead}</dd>
          </div>
        </dl>
        {late && (
          <p className="tw-warn">
            {condition.name} reaches high risk {inHours(risk.crossing!)}, before this mission is over.
          </p>
        )}
        {!satellite && !missionOver(mission) && (
          <GoingOut site={site} job={job} start={mission.start} minutes={total} />
        )}
        {mission.cancelled && <p className="tw-warn">Cancelled: {ending(mission.cancelled)}</p>}
        <MissionSafety mission={mission} site={site} />
        {survey && (
          <Section
            title={missionOver(mission) && !mission.stopped ? 'What it brought back' : 'What it collects'}
            detail={kits[survey.draft.kit].name.toLowerCase()}
          >
            <SurveyFacts survey={survey} />
            {missionOver(mission) && !mission.stopped && (
              <p className="tw-legend">
                The flight is simulated, so there are no pictures to open. These are the numbers a real one would come
                back with.
              </p>
            )}
          </Section>
        )}
        <Section
          title={mission.cancelled ? 'What was planned' : missionOver(mission) ? 'What happened' : 'What will happen'}
        >
          <ol className="tw-plan">
            {mission.phases.map((phase, i) => {
              const before = mission.phases.slice(0, i).reduce((sum, item) => sum + item.minutes, 0)
              if (cut && before >= ran) return null
              return (
                <li
                  key={phase.id}
                  className={i < at.phaseIndex || at.status === 'done' ? 'is-on' : ''}
                  aria-current={missionRunning(mission) && i === at.phaseIndex ? 'step' : undefined}
                >
                  <span>{clock(site, mission.start + before / 60, 'hour')}</span>
                  <b>{phase.label}</b>
                  <small>{left(cut ? Math.min(phase.minutes, ran - before) : phase.minutes)}</small>
                </li>
              )
            })}
            {cut && (
              <li>
                <span>{clock(site, mission.start + ran / 60, 'hour')}</span>
                <b>{mission.stopped ? 'Stopped here' : 'Closed here by hand'}</b>
              </li>
            )}
          </ol>
        </Section>
        <Section title={drone ? 'Route' : satellite ? 'What it looks at' : 'Where the crew works'}>
          <p>
            {condition?.place ?? mission.place?.name}
            {route.length > 0 && `, ${(missionDistance(mission.phases) / 1000).toFixed(1)} km in all`}
            {mission.kind === 'crew' && '. The way there is drawn straight, not along the roads'}.
          </p>
          {mission.kind === 'crew' && (
            <dl className="tw-facts">
              <div>
                <dt>Position</dt>
                <dd>
                  {target[1].toFixed(5)}, {target[0].toFixed(5)}
                </dd>
              </div>
              <div>
                <dt>Tell before entering</dt>
                <dd>{owners.join(' and ')}</dd>
              </div>
              <div>
                <dt>Before any digging</dt>
                <dd>BC 1 Call, for a locate</dd>
              </div>
            </dl>
          )}
          {condition && (
            <button type="button" className="tw-link" onClick={view}>
              Answers {midSentence(condition.name)}
            </button>
          )}
        </Section>
        {mission.notes && (
          <Section title="Notes">
            <p>{mission.notes}</p>
          </Section>
        )}
        <footer className="tw-foot">
          {planned && <PlannedActions key={mission.id} mission={mission} site={site} job={job} />}
          {missionRunning(mission) && (
            <>
              <Button size="sm" onClick={() => finishMission(mission)}>
                Mark complete
              </Button>
              <Button size="sm" variant="ghost" onClick={() => stopMission(mission)}>
                Stop
              </Button>
            </>
          )}
          {mission.place?.pipe && missionOver(mission) && !mission.stopped && (
            <Button size="sm" onClick={view}>
              Enter what was found
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={view}>
            View in 3D
          </Button>
        </footer>
      </aside>
      <div
        className="tw-gantt"
        role="group"
        aria-label="Schedule, from a day before each replay's now to two days after"
      >
        <div className="tw-gantthead">
          {[-24, -12, 0, 12, 24, 36].map((time) => (
            <span key={time} style={{ left: across(time) }}>
              {time === 0 ? 'Now' : `${time > 0 ? '+' : '−'}${Math.abs(time)} h`}
            </span>
          ))}
        </div>
        {twin.sites
          .filter((entry) => missions.some((item) => item.site === entry.id))
          .map((entry) => (
            <div key={entry.id} className="tw-ganttgroup">
              <h3>
                {entry.name}, {clock(entry, 0, 'date')}
              </h3>
              {missions
                .filter((item) => item.site === entry.id)
                .map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="tw-ganttrow"
                    aria-pressed={item === mission}
                    onClick={() => choose(item.id)}
                  >
                    <span
                      data-state={
                        missionRunning(item) ? 'on' : item.stopped ? 'stopped' : missionOver(item) ? 'done' : 'plan'
                      }
                      style={{
                        left: across(item.start),
                        width: `max(6px, ${((missionMinutes(item.phases) / 60 / (span.to - span.from)) * 100).toFixed(2)}%)`,
                      }}
                    />
                    <small style={{ left: `calc(${across(item.start + missionMinutes(item.phases) / 60)} + 8px)` }}>
                      {item.title}
                      {item.stopped && `, ${endWord(item).toLowerCase()}`}
                    </small>
                  </button>
                ))}
            </div>
          ))}
        <i style={{ left: across(0) }} />
      </div>
    </div>
  )
}
