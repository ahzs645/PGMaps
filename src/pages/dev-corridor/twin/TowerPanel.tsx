import { lazy, Suspense, useState } from 'react'
import { Box, Orbit, Pause, Plane, RectangleHorizontal, Route, UtilityPole } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { MapRef } from '@/components/ui/map'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { exposureOf } from './exposure'
import { LineScope } from './LineScope'
import { Dot, Section, Sources, Stepper } from './parts'
import { SpanChart } from './SpanChart'
import { SpanTallTrees } from './TallTrees.tsx'
import { useTwin } from './store'

const PartsDialog = lazy(() => import('./PartsDialog'))

/** One support of a power line: how it is known, the span that leaves it, and ways to look at it. */
export function TowerPanel({ map }: { map: MapRef | null }) {
  const { site, tower, towerView, setTowerView, go, live, time, items } = useTwin()
  const [parts, setParts] = useState<(number | null)[] | null>(null)
  if (!tower) return null
  const { line, supports, index } = tower
  const support = supports.route[index]
  const next = supports.route[index + 1]
  const known = supports.known(index)
  const profile = supports.profile?.(index)
  const beside = supports.tallTrees?.(index)
  const { flight, side, gaps, trees } = towerView
  const to = (at: number) => {
    setTowerView((old) => ({ ...old, flight: null }))
    go({ tower: `${line.id}:${at}`, quiet: true })
  }
  const fly = (kind: 'spans' | 'orbit') =>
    setTowerView((old) => ({ ...old, flight: old.flight === kind ? null : kind }))
  const threats = site.conditions
    .map((item) => live(item))
    .filter(({ condition, level }) =>
      exposureOf(site, condition, level, time, items).some(
        (part) => part.line === line.id && part.from < (next ?? support).metres + 1 && part.to > support.metres,
      ),
    )
  const facts: [string, string, string?][] = [
    ['Height', `${support.height.toFixed(1)} m`, known.size],
    ['Place on the line', `km ${(support.metres / 1000).toFixed(2)}`, known.place],
    ...(next
      ? ([
          ['Next span', `${support.span!.toFixed(0)} m`, known.place],
          ['Wire sag', `${Math.max(...support.sag!).toFixed(1)} m`, profile ? 'Measured' : 'Assumed'],
        ] as [string, string, string][])
      : []),
    ...(supports.facts?.(index) ?? []).map(([name, value]): [string, string, string] => [name, value, 'Measured']),
  ]
  return (
    <>
      <Stepper
        noun="tower"
        icon={UtilityPole}
        index={index}
        count={supports.route.length}
        onStep={to}
        onClose={() => {
          setTowerView((old) => ({ ...old, flight: null }))
          go({ tower: null, line: line.id })
        }}
      />
      <h2>{supports.name(index)}</h2>
      <p className="tw-place">
        {line.name}, {site.name}
      </p>
      <p className="tw-chips">
        <span>{supports.design}</span>
        <span>
          {known.place === known.size ? known.place : `${known.place} place, ${known.size.toLowerCase()} size`}
        </span>
      </p>
      <LineScope line={line} level="place" along={support.metres} />
      <div className="tw-look">
        <SegmentedControl<'along' | 'side'>
          label="Look"
          value={side ? 'side' : 'along'}
          options={[
            { value: 'along', label: 'Along the line', icon: Route },
            { value: 'side', label: 'From the side', icon: RectangleHorizontal },
          ]}
          onChange={(value) => setTowerView((old) => ({ ...old, side: value === 'side' }))}
        />
        <div className="tw-foot">
          <Button
            size="sm"
            variant="outline"
            aria-pressed={flight === 'spans'}
            disabled={!next}
            onClick={() => fly('spans')}
          >
            {flight === 'spans' ? <Pause size={13} /> : <Plane size={13} />}
            {flight === 'spans' ? 'Stop flying' : 'Fly the line'}
          </Button>
          <Button size="sm" variant="outline" aria-pressed={flight === 'orbit'} onClick={() => fly('orbit')}>
            {flight === 'orbit' ? <Pause size={13} /> : <Orbit size={13} />}
            {flight === 'orbit' ? 'Stop' : 'Circle it'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setParts([support, next].map((item) => (item && map?.queryTerrainElevation(item.point)) ?? null))
            }
          >
            <Box size={13} /> 3D parts
          </Button>
        </div>
      </div>
      {threats.length > 0 && (
        <Section title="Threatens this span">
          <ul className="tw-list">
            {threats.map((item) => (
              <li key={item.condition.id}>
                <button type="button" onClick={() => go({ condition: item.condition.id })}>
                  <Dot level={item.level} />
                  <span>
                    <b>{item.condition.name}</b>
                    <small>{item.condition.place}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="What is known">
        <ul className="tw-readings is-plain">
          {facts.map(([name, value, from]) => (
            <li key={name}>
              <span>{name}</span>
              <b>{value}</b>
              <small>{from}</small>
            </li>
          ))}
        </ul>
      </Section>
      {profile && next && (
        <Section
          title={`${supports.name(index)} to ${supports.name(index + 1)}`}
          detail={`laser scan, ${profile.taken}`}
        >
          <SpanChart key={index} profile={profile} name={`${supports.name(index)} to ${supports.name(index + 1)}`} />
          {profile.trees.length > 0 && (
            <label className="tw-check">
              <input
                type="checkbox"
                checked={gaps}
                onChange={() => setTowerView((old) => ({ ...old, gaps: !old.gaps }))}
              />
              Show the measured gaps on the map
            </label>
          )}
        </Section>
      )}
      {beside ? (
        <Section title="Trees tall enough to reach this span" detail={`laser scan, ${profile?.taken}`}>
          <SpanTallTrees
            key={index}
            trees={beside}
            name={`${supports.name(index)} to ${supports.name(index + 1)}`}
            taken={profile?.taken ?? ''}
          />
        </Section>
      ) : (
        next && <p className="tw-muted">No laser scan is held for the trees beside this span.</p>
      )}
      {supports.canopy && (
        <label className="tw-check">
          <input
            type="checkbox"
            checked={trees}
            onChange={() => setTowerView((old) => ({ ...old, trees: !old.trees }))}
          />
          Show scanned treetops
        </label>
      )}
      <p className="tw-legend">{supports.notes}</p>
      <Sources list={[supports.source]} />
      {parts && (
        <Suspense fallback={null}>
          <PartsDialog
            supports={supports}
            line={line}
            place={site.name}
            index={index}
            terrain={parts}
            onClose={() => setParts(null)}
          />
        </Suspense>
      )}
    </>
  )
}
