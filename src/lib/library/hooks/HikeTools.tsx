import { weatherCredit } from '../../mapApps/localWeather'
import type { ComponentType, ReactNode } from 'react'
import type { LngLat } from '../../routeTools/geometry'
import type { readRelief } from '../../routeTools/relief'
import { panels, useHikeTrip, type TripProps, type TripDevice } from './useHikeTrip'
import { advisories, km } from '../hikeTrip'

export type MapProps = {
  points: LngLat[]
  relief?: ReturnType<typeof readRelief>
  zoom: number
  position?: LngLat
  track?: LngLat[]
  move?: (i: number, p: LngLat) => void
  selected?: number
}
export type UI = {
  Group: ComponentType<{ title: string; children: ReactNode }>
  Text: ComponentType<{ children: string; warning?: boolean }>
  Action: ComponentType<{ children: string; go?(): void; active?: boolean }>
  Field: ComponentType<{ value: string; label: string; set(v: string): void }>
  Map: ComponentType<MapProps>
  link(url: string): void
}
export function HikeTools({ ui, device, ...props }: TripProps & { ui: UI; device: TripDevice }) {
  const { Group, Text, Action, Field, Map } = ui
  const { item, stats } = props
  const t = useHikeTrip(props, device)
  const { panel, session, walk, nav } = t
  const recording = session?.record
  const map = (
    <>
      <Map
        points={t.line.points}
        relief={t.relief}
        zoom={t.zoom}
        position={walk.fix?.point}
        track={walk.track.map((f) => f.point)}
      />
      <Text>
        {(t.relief
          ? 'Contours every ' +
            t.relief.step +
            ' m · ' +
            t.relief.min +
            '–' +
            t.relief.max +
            ' m · low green to high grey. '
          : 'Route only. ') + 'North up · green start · red finish · blue GPS. Overview only.'}
      </Text>
      <Action go={() => t.setZoom(t.zoom === 1 ? 2 : t.zoom === 2 ? 4 : 1)}>{'Zoom · ' + t.zoom + '×'}</Action>
    </>
  )
  return (
    <>
      <Group title="Trail tools">
        {t.stop ? <Text warning>{'Direction restricted · ' + t.stop + '. Do not reverse.'}</Text> : null}
        {item.source?.name === 'Hiker Atlas' && !item.trail?.terrain ? (
          <Text warning>Save again from Discover BC hikes to restore the elevation estimate.</Text>
        ) : null}
        {panels.map((p) => (
          <Action key={p} active={panel === p} go={session && p !== 'Follow & record' ? undefined : () => t.select(p)}>
            {p}
          </Action>
        ))}
      </Group>
      {panel === 'Before you go' ? (
        <Group title="Before you go">
          <Text>{t.light}</Text>
          <Text>{t.offline}</Text>
          <Text>
            Test offline access and charge your phone. Check access, seasonal restrictions, wildfire, weather and your
            return route.
          </Text>
          <Field label="Park name for advisories" value={t.park} set={t.setPark} />
          <Text>
            Checking online sends the trailhead to Open-Meteo and the search term to BC Parks. Fire proximity is
            calculated locally.
          </Text>
          <Action go={t.check}>Check weather, fires and closures</Action>
          {t.news.map((v, i) => (
            <Text key={i}>{v}</Text>
          ))}
          {t.news.length > 1 ? (
            <>
              <Text>{weatherCredit.note}</Text>
              <Action go={() => ui.link(weatherCredit.url)}>{weatherCredit.label}</Action>
              <Action go={() => ui.link(weatherCredit.licence)}>CC BY 4.0</Action>
            </>
          ) : null}
          {advisories.slice(0, /grouse/i.test(t.stop + ' ' + item.title + ' ' + t.park) ? 4 : 3).map(([name, url]) => (
            <Action key={url} go={() => ui.link(url)}>
              {name + ' ↗'}
            </Action>
          ))}
        </Group>
      ) : null}
      {panel === 'Terrain map' ? (
        <Group title="Offline topography">
          {map}
          {t.relief ? (
            <Text>{'Saved on this device. ' + (item.trail?.terrain?.credit ?? '')}</Text>
          ) : item.trail?.ref ? (
            <Action go={t.busy ? undefined : t.saveTerrain}>
              {t.busy ? 'Saving terrain…' : 'Save terrain offline · BC guide'}
            </Action>
          ) : (
            <Text>
              Terrain grids are available for unedited BC guide routes. Use the separate street map download for other
              lines.
            </Text>
          )}
        </Group>
      ) : null}
      {panel === 'Plan days' ? (
        <Group title={'Daily plan · ' + km(stats.lengthMetres)}>
          {t.days.map((v, i) => (
            <Text key={i}>{v}</Text>
          ))}
          <Text>
            Camp stops end a day. Verify permits, availability and water treatment. Distances run from the route start.
          </Text>
          {t.stages.map((s, i) => (
            <Action key={i} go={t.busy ? undefined : () => t.remove(i)}>
              {'Remove ' + s.kind + ' · ' + s.name + ' · ' + s.km + ' km'}
            </Action>
          ))}
          {t.options.map((s, i) => (
            <Action key={i} go={t.busy ? undefined : () => t.add(s)}>
              {'Add ' + s.kind + ' · ' + s.name + ' · ' + s.km + ' km'}
            </Action>
          ))}
          <Field key={'name' + t.stages.length} label="Stop name" value={t.name} set={t.setName} />
          <Field
            key={'distance' + t.stages.length}
            label="Kilometres from start"
            value={t.distance}
            set={t.setDistance}
          />
          <Action go={t.busy ? undefined : t.manual('camp')}>Add overnight camp</Action>
          <Action go={t.busy ? undefined : t.manual('water')}>Add water stop</Action>
        </Group>
      ) : null}
      {panel === 'Follow & record' || session ? (
        <Group title={session ? 'Live navigation' : 'Follow this trail'}>
          <Text>
            Keep this screen open. GPS and warnings require foreground access. Save your recording before leaving.
            Follow posted signs.
          </Text>
          {session ? (
            <>
              {t.error || nav.alert ? <Text warning>{t.error || nav.alert}</Text> : null}
              <Text>{nav.detail}</Text>
              {recording ? (
                <Text>
                  {'Recording · ' + km(walk.walked) + ' · ' + t.elapsed + ' min · ' + walk.track.length + ' fixes'}
                </Text>
              ) : null}
              {map}
              {t.stopped ? <Action go={t.resume}>Retry GPS</Action> : null}
              {recording ? (
                <Action go={walk.track.length >= 2 && !t.busy ? () => t.finish(false) : undefined}>
                  Save track and stop
                </Action>
              ) : null}
              <Action go={t.busy ? undefined : () => t.finish(true)}>
                {recording && walk.track.length >= 2 ? 'Save track and mark completed' : 'Mark completed and stop'}
              </Action>
              <Action go={t.busy ? undefined : t.confirm ? t.discard : () => t.ask(true)}>
                {t.confirm ? 'Confirm discard' : 'Stop without saving'}
              </Action>
            </>
          ) : (
            <>
              <Action go={() => t.begin(false)}>Start navigation</Action>
              <Action go={() => t.begin(true)}>Navigate and record GPS</Action>
              <Text>Recordings stay in this library. Check exact locations before sharing.</Text>
            </>
          )}
        </Group>
      ) : null}
      {panel === 'History' ? (
        <Group title="My hiking history">
          <Text>{t.past.total}</Text>
          <Text>
            Totals use completed route lengths and known climbs. Manual entries have no time. Manage completions in the
            route journal.
          </Text>
          <Action go={t.busy ? undefined : () => t.finish(true)}>Mark completed today</Action>
          {t.past.all.slice(0, 30).map((c, i) => (
            <Text key={i}>
              {new Date(c.at).toLocaleDateString() +
                ' · ' +
                c.name +
                ' · ' +
                km(c.metres) +
                (c.seconds ? ' · ' + Math.round(c.seconds / 60) + ' min' : '')}
            </Text>
          ))}
        </Group>
      ) : null}
    </>
  )
}
