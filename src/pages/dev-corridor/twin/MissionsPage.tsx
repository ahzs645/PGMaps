import { useEffect, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { missionAt, missionDistance, missionMinutes } from '@pgmaps/geo-toolkit/calculations/mission-plan'
import { MapEffects, type MapEffect } from '@pgmaps/geo-toolkit/map/map-effects'
import { marchingLine, pulseAt, vehicleAt } from '@pgmaps/geo-toolkit/map/map-effect-drawings'
import { MapSpotlight } from '@pgmaps/geo-toolkit/map/map-spotlight'
import { Map, MapMarker, MarkerContent, type MapRef } from '@/components/ui/map'
import { MapLineLayer } from '@/components/ui/map-layers'
import { Button } from '@/components/ui/button'
import { clock, type Point } from './model'
import { ConditionIcon, Section } from './parts'
import { satelliteGrey as styles } from './styles'
import { missionOver, missionRunning, useTwin, type Mission } from './store'

const groups = [
  { name: 'In progress', test: missionRunning },
  { name: 'Planned', test: (item: Mission) => item.elapsed === null && !item.stopped },
  { name: 'Done', test: missionOver },
]
const left = (minutes: number) =>
  minutes >= 60
    ? `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`
    : `${Math.max(1, Math.round(minutes))} min`

export function MissionsPage() {
  const { missions, conditions, twin, changeMission, setDialog, go, decide, effects } = useTwin()
  const [chosen, setChosen] = useState<string | null>(null)
  // The newest plan first: it is what was just made.
  const mission =
    missions.find((item) => item.id === chosen) ?? (missions.length > 3 ? missions[missions.length - 1] : missions[0])
  const site = twin.sites.find((item) => item.id === mission.site)!
  const condition = conditions.find((item) => item.id === mission.condition)!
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

  const drone = mission.kind === 'drone'
  const surveying = at.phase?.id === 'survey'
  const span = { from: -24, to: 48 }
  const across = (time: number) =>
    `${(Math.min(1, Math.max(0, (time - span.from) / (span.to - span.from))) * 100).toFixed(2)}%`
  return (
    <div className="tw-page tw-missions">
      <aside className="tw-missionlist">
        <header className="tw-pagehead">
          <h1>Missions</h1>
          <Button size="xs" variant="outline" onClick={() => setDialog({ kind: 'mission' })}>
            <Plus size={12} /> New mission
          </Button>
        </header>
        <p className="tw-muted">People, aircraft and progress here are simulated.</p>
        {groups.map(({ name, test }) => {
          const list = missions.filter(test)
          return (
            <Section key={name} title={name} detail={String(list.length)}>
              <ul className="tw-list">
                {list.map((item) => (
                  <li key={item.id}>
                    <button type="button" aria-pressed={item === mission} onClick={() => setChosen(item.id)}>
                      <span>
                        <b>{item.title}</b>
                        <small>
                          {item.id}, {twin.sites.find((entry) => entry.id === item.site)!.region}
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
          center={condition.point}
          zoom={12}
          controls={null}
          showLoadingOverlay={false}
          styles={styles}
          theme="dark"
          dragRotate={false}
          pitchWithRotate={false}
        >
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
          <MapMarker longitude={condition.point[0]} latitude={condition.point[1]}>
            <MarkerContent className="tw-target">
              <i />
              <span>
                <ConditionIcon kind={condition.kind} size={12} /> {condition.name}
              </span>
            </MarkerContent>
          </MapMarker>
        </Map>
      </div>
      <aside className="tw-missionpanel">
        <div className="tw-top">
          <span className="tw-muted">{mission.id}</span>
          <span className="tw-pill">
            {mission.stopped
              ? 'Stopped'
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
            <div className="tw-phases" aria-hidden="true">
              {mission.phases.map((phase, i) => (
                <span key={phase.id} style={{ flexGrow: phase.minutes }}>
                  <i>
                    <i
                      style={{ width: `${(i < at.phaseIndex ? 1 : i === at.phaseIndex ? at.phaseShare : 0) * 100}%` }}
                    />
                  </i>
                  {phase.label}
                </span>
              ))}
            </div>
          </>
        )}
        {missionRunning(mission) && drone && (
          <dl className="tw-facts">
            <div>
              <dt>Altitude</dt>
              <dd>120 m</dd>
            </div>
            <div>
              <dt>Speed</dt>
              <dd>{surveying ? 14 : 20} m/s</dd>
            </div>
            <div>
              <dt>Battery</dt>
              <dd>{Math.round(100 - at.share * 72)}%</dd>
            </div>
            <div>
              <dt>Captured</dt>
              <dd>{((at.phaseIndex > 1 ? 1 : surveying ? at.phaseShare : 0) * 6.4).toFixed(1)} GB</dd>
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
            <dt>Crew</dt>
            <dd>{mission.crew}</dd>
          </div>
          <div>
            <dt>Lead</dt>
            <dd>{mission.lead}</dd>
          </div>
        </dl>
        <Section title="What will happen">
          <ol className="tw-plan">
            {mission.phases.map((phase, i) => {
              const before = mission.phases.slice(0, i).reduce((sum, item) => sum + item.minutes, 0)
              return (
                <li key={phase.id} className={i < at.phaseIndex || at.status === 'done' ? 'is-on' : ''}>
                  <span>{clock(site, mission.start + before / 60, 'hour')}</span>
                  <b>{phase.label}</b>
                  <small>{left(phase.minutes)}</small>
                </li>
              )
            })}
          </ol>
        </Section>
        <Section title={drone ? 'Route' : 'Where the crew works'}>
          <p>
            {condition.place}
            {route.length > 0 && `, ${(missionDistance(mission.phases) / 1000).toFixed(1)} km in all`}
          </p>
          <button
            type="button"
            className="tw-link"
            onClick={() => go({ page: 'control', condition: condition.id, asset: null })}
          >
            Answers {condition.name.toLowerCase()}
          </button>
        </Section>
        {mission.notes && (
          <Section title="Notes">
            <p>{mission.notes}</p>
          </Section>
        )}
        <footer className="tw-foot">
          {!missionRunning(mission) && !missionOver(mission) && (
            <Button size="sm" onClick={() => changeMission(mission.id, { elapsed: 0 })}>
              Start now
            </Button>
          )}
          {missionRunning(mission) && (
            <>
              <Button
                size="sm"
                onClick={() => {
                  changeMission(mission.id, { elapsed: total })
                  decide(condition.id, 'acted')
                }}
              >
                Mark complete
              </Button>
              <Button size="sm" variant="ghost" onClick={() => changeMission(mission.id, { stopped: true })}>
                Stop
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => go({ page: 'control', condition: condition.id, asset: null })}
          >
            View in 3D
          </Button>
        </footer>
      </aside>
      <div
        className="tw-gantt"
        role="img"
        aria-label={`Missions from a day before each replay's now to two days after: ${missions.map((item) => item.title).join(', ')}`}
      >
        <div className="tw-gantthead">
          {[-24, -12, 0, 12, 24, 36].map((time) => (
            <span key={time} style={{ left: across(time) }}>
              {time === 0 ? 'Now' : `${time > 0 ? '+' : '−'}${Math.abs(time)} h`}
            </span>
          ))}
        </div>
        {missions.slice(-5).map((item) => (
          <div key={item.id} className="tw-ganttrow">
            <span
              data-state={missionRunning(item) ? 'on' : missionOver(item) ? 'done' : 'plan'}
              style={{
                left: across(item.start),
                width: `max(6px, ${((missionMinutes(item.phases) / 60 / (span.to - span.from)) * 100).toFixed(2)}%)`,
              }}
            />
            <small style={{ left: `calc(${across(item.start + missionMinutes(item.phases) / 60)} + 8px)` }}>
              {item.title}
            </small>
          </div>
        ))}
        <i style={{ left: across(0) }} />
      </div>
    </div>
  )
}
