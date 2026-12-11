import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useEffect, useState, useMemo } from 'react'
import type { Place } from '@/lib/mapApps/places'
import { Supporting } from '../components/native/Supporting'
import { savedBoard } from '../offline/toolSnapshots'
import { Keep, Choose, Menu, NoData, PlaceActions, usePlaces, useRead } from './controls'
import { serviceTime, timeText, loadSchedule } from './schedule'
import type { ToolProps } from './registry'

const accepts = (p: Place) => !!(p.facts?.route || p.facts?.stop)
export function Transit(props: ToolProps) {
  const { first: p, setPrimary, options } = usePlaces(props, accepts)
  const [time, setTime] = useState(() => serviceTime(new Date()))
  const [period, choose] = useState(0)
  const [limit, more] = useState(10)
  const date = period === 2 ? new Date(Date.parse(time.day) + 86400000).toISOString().slice(0, 10) : time.day
  const schedule = useRead(props.downloaded || !p ? undefined : date, loadSchedule)
  const saved = useMemo(() => (props.downloaded ? savedBoard(options) : undefined), [options, props.downloaded])
  const board = saved?.board ?? schedule.value
  useEffect(() => {
    if (props.downloaded) return
    const id = setInterval(() => setTime(serviceTime(new Date())), 30000)
    return () => clearInterval(id)
  }, [props.downloaded])
  if (!p) return <NoData {...props} />
  const route = p.facts?.route,
    stop = p.facts?.stop
  const departures = (board?.get(stop ?? '') ?? []).filter((d) => saved || period !== 0 || d.minutes >= time.minutes)
  const stops = route
    ? options.filter(
        (q) =>
          q.facts?.stop &&
          board?.get(q.facts.stop)?.some((d) => d.route === route && (!p.detail.length || p.detail.includes(d.to))),
      )
    : []
  const shapes = options.filter((q) => q.facts?.route)
  function pick(place: Place) {
    setPrimary(place)
    more(10)
  }
  return (
    <>
      <Choose label="Stop or route" value={p} options={options} onPick={pick} isSaved={props.isSaved} />
      <FieldGroup.Section title={route ? 'Route details' : 'Stop details'}>
        {p.detail.map((d, i) => (
          <Text key={i}>{d}</Text>
        ))}
        <PlaceActions p={p} host={props} />
      </FieldGroup.Section>
      {props.downloaded && !saved ? (
        <FieldGroup.Section>
          <Text>Open the online map for BC Transit schedules.</Text>
        </FieldGroup.Section>
      ) : (
        <>
          <FieldGroup.Section title={'BC Transit · ' + (saved?.date ?? date)}>
            {saved ? (
              <Text>{'Saved timetable for ' + saved.date + ' · All day'}</Text>
            ) : (
              <Menu
                title="Schedule"
                options={['Upcoming today', 'All day today', 'Tomorrow']}
                value={period}
                onChange={(n) => {
                  choose(n)
                  more(10)
                }}
              />
            )}
            <FieldGroup.SectionFooter>
              <Text>
                Scheduled Pacific times, without live delays. Times marked ≈ are approximate. Choose a departure for its
                route.
              </Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          {schedule.status}
          {schedule.value ? (
            <Keep
              host={props}
              label="Save this day’s schedule offline"
              snapshot={{ kind: 'transit', date, stops: options, board: schedule.value }}
            />
          ) : null}
          {board && stop ? (
            <FieldGroup.Section title="Departures">
              {!departures.length ? <Text>No matching scheduled departures. Try another day or stop.</Text> : null}
              {departures.slice(0, limit).map((d, i) => {
                const line =
                  shapes.find((q) => q.facts?.route === d.route && q.detail.includes(d.to)) ??
                  shapes.find((q) => q.facts?.route === d.route)
                return (
                  <ListItem
                    key={i}
                    onPress={line ? () => pick(line) : undefined}
                    supportingText={
                      <Supporting>
                        {[
                          d.to,
                          d.pickup === '2'
                            ? 'Call to arrange pickup'
                            : d.pickup === '3'
                              ? 'Arrange pickup with driver'
                              : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Supporting>
                    }
                  >
                    {(d.exact ? '' : '≈ ') + timeText(d.minutes) + ' · Route ' + d.name}
                  </ListItem>
                )
              })}
              {limit < departures.length ? (
                <ListItem onPress={() => more((n) => n + 15)}>Later departures</ListItem>
              ) : null}
            </FieldGroup.Section>
          ) : null}
          {board && route ? (
            <FieldGroup.Section title="Boarding stops">
              {!stops.length ? <Text>No matching boarding stops for this route and date.</Text> : null}
              {stops.slice(0, limit).map((q, i) => (
                <ListItem key={i} onPress={() => pick(q)} supportingText={<Supporting>{q.detail[0]}</Supporting>}>
                  {q.title}
                </ListItem>
              ))}
              {limit < stops.length ? <ListItem onPress={() => more((n) => n + 15)}>Show more stops</ListItem> : null}
            </FieldGroup.Section>
          ) : null}
        </>
      )}
    </>
  )
}
