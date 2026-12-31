import { useEffect, useMemo, useState } from 'react'
import { FieldGroup, Picker, ListItem, Text } from '@expo/ui'
import type { SharedSkiRoute } from '@/lib/share/skiRoute'
import { createTrailCursor } from '@/components/map/useTrailCursor'
import {
  ENDS,
  PICKED,
  routeFeatures,
  minutes,
  slopeText,
  touringEstimate,
  useRoutePlan,
} from '@/pages/dev-ski-hills/routePlan'
import { evenProfile, metres, rise, ROUTE_COLOR, type SkiItem } from '@/pages/dev-ski-hills/skiHill'
import { skiRouteItem } from '@/pages/dev-ski-hills/routeLibrary'
import { skiDestinations } from '@/pages/dev-ski-hills/skiDestinations'
import type { WinterHill } from '@/pages/dev-ski-hills/joinWinterHill'
import type { OpenHillFiles } from './storage'
import { plannerHill } from './planner'
import { Supporting } from '../components/native/Supporting'
import { ProfileSummary } from '../components/ProfileSummary'
import { useSkiChart } from './SkiDetails'
import { confirmRoute, shareRoute } from './saveRoute'
import type { PlannedRide } from './loadRide'

export function useSkiPlanner(files: OpenHillFiles, items: SkiItem[], needsTerrain = false, shared?: SharedSkiRoute) {
  const [open, show] = useState(!!shared)
  const [hill, set] = useState<{ files: OpenHillFiles; winter: WinterHill }>()
  const [failed, fail] = useState(false)
  const winter = hill?.files === files ? hill.winter : null
  const plan = useRoutePlan(winter, open, show, shared)
  const { reset, drawnRoute } = plan
  useEffect(() => {
    show(!!shared)
    reset()
    set(undefined)
    fail(false)
  }, [files, reset, shared])
  const requested = open || needsTerrain
  useEffect(() => {
    if (!requested || winter || failed) return
    const controller = new AbortController()
    void plannerHill(items, (name) => files.bytes(name, controller.signal))
      .then((value) => {
        if (!controller.signal.aborted) set({ files, winter: value })
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [requested, winter, files, items, failed])
  const [shape, ends] = useMemo(() => routeFeatures(drawnRoute), [drawnRoute])
  const path = useMemo(() => {
    if (!drawnRoute || drawnRoute.line.length < 2) return
    const { line } = drawnRoute
    const profile = { ...evenProfile(line), line, color: ROUTE_COLOR, cursor: createTrailCursor(false) }
    return { shape, profile }
  }, [drawnRoute, shape])
  return { plan, show, winter, path, ends, failed, retry: () => fail(false), hill: skiDestinations[files.id] }
}

export function SkiPlanner({
  state,
  previewOriginal,
  ride,
  select,
}: {
  state: ReturnType<typeof useSkiPlanner>
  previewOriginal(): void
  ride(value: PlannedRide): void
  select(id: string): void
}) {
  const { plan, winter, failed, retry, path, hill } = state
  const { start, finish, route } = plan
  const chart = useSkiChart(path?.profile, hill.id + JSON.stringify([start?.point, finish?.point]))
  const touring = useMemo(() => route && touringEstimate(route.profile), [route])
  if (!winter)
    return (
      <FieldGroup.Section>
        {failed ? (
          <ListItem onPress={retry}>Could not open the hill. Try again</ListItem>
        ) : (
          <Text>Preparing routes…</Text>
        )}
      </FieldGroup.Section>
    )
  return (
    <>
      <FieldGroup.Section>
        {ENDS.map(({ id, label }) => (
          <Picker
            key={id}
            testID={'ski-route-' + id}
            accessibilityLabel={label}
            selectedValue={plan[id]?.place ?? 'point'}
            onValueChange={(value: string) => {
              if (value === PICKED) plan.setPicking(id)
              else plan.choose(id, value)
            }}
          >
            {plan[id]?.place === null && <Picker.Item value="point" label={label + ' · ' + plan[id].label} />}
            <Picker.Item value={PICKED} label={label + ' · Pick on the map'} />
            {winter.places.map((p) => (
              <Picker.Item key={p.id} value={p.id} label={label + ' · ' + p.label} />
            ))}
          </Picker>
        ))}
        <ListItem testID="ski-swap" onPress={plan.swap}>
          Swap start and finish
        </ListItem>
        {plan.problem && <Text>{plan.problem}</Text>}
        {plan.changed && <ListItem onPress={previewOriginal}>Preview original route</ListItem>}
        {plan.alternative && (
          <ListItem onPress={plan.acceptAlternative}>{'Finish at ' + plan.alternative.label}</ListItem>
        )}
      </FieldGroup.Section>
      {route && path && start && finish && (
        <>
          <FieldGroup.Section>
            <ProfileSummary
              subtitle={start.label + ' to ' + finish.label}
              stats={[
                ['Length', metres(route.lengthM)],
                ['Time', minutes(route.timeS)],
                ['Down', rise(route.descentM)],
                ['Up', rise(route.ascentM)],
              ]}
              chart={chart}
            />
            <ListItem
              testID="ski-ride-route"
              onPress={() => ride({ from: start.point, to: finish.point, label: start.label + ' to ' + finish.label })}
            >
              Ride this route
            </ListItem>
            <ListItem
              testID="ski-save-route"
              onPress={() =>
                confirmRoute(
                  skiRouteItem({
                    hill: hill.name,
                    hillId: hill.id,
                    start: start.label,
                    finish: finish.label,
                    line: path.profile.line,
                    colour: ROUTE_COLOR,
                  }),
                )
              }
            >
              Save to Field
            </ListItem>
            <ListItem testID="ski-share-route" onPress={() => void shareRoute(plan, hill)}>
              Share route
            </ListItem>
            {touring && (
              <Text>
                {'Ski tour estimate · ' +
                  Math.round(touring.hours * 60) +
                  ' min if climbing under your own power. Check resort uphill rules.'}
              </Text>
            )}
          </FieldGroup.Section>
          <FieldGroup.Section title="Directions">
            {route.steps.map((step, i) => {
              const item = step.featureId ? winter.itemOf(step.featureId) : null
              return (
                <ListItem
                  key={i}
                  onPress={item ? () => select(item) : undefined}
                  supportingText={
                    <Supporting>
                      {metres(step.lengthM) + ' · ' + slopeText(step.elevationDeltaM) + ' · ' + minutes(step.timeS)}
                    </Supporting>
                  }
                >
                  {step.name}
                </ListItem>
              )
            })}
            <FieldGroup.SectionFooter>
              <Text>For planning only. Check conditions and posted closures.</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        </>
      )}
    </>
  )
}
