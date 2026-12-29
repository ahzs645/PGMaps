import { useState } from 'react'
import { useHref } from 'react-router-dom'
import { Atom } from 'effect/reactivity'
import { DoorOpen, MapPin } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { usesOutdoorPaths } from './campusJourney'
import { withClosures } from './closureLink'
import { INDOOR_PATH } from './path'
import { readSign } from './routeLink'
import { avoidLabel, issueTypes, obstacle, reviewNote, type Avoid, type Issue, type VisitChange } from './routeHelp'
import { shippedRules } from './shippedRules'
import { previewRouteAtom, type RouteAsk } from './state/web'
import type { GuideStep } from './guideStep'
import { visitChange } from './visitChange'
import { describeWalk } from './visitorTrip'

type Preview = { ask: RouteAsk; label: string; avoid?: Avoid }
export type HelpMode = 'sign' | 'report' | 'stop'

/** Owns a separate calculation. Dismissing the dialog or an invalid sign leaves the current step alone. */
export function TripHelp({
  slower,
  mode,
  step,
  ask,
  via,
  close,
  apply,
}: {
  slower: boolean
  mode: HelpMode
  step: GuideStep
  ask: RouteAsk
  via: boolean
  close: () => void
  apply: (ask: RouteAsk, avoid?: Avoid) => void
}) {
  const [result, check] = useOwnedRun(previewRouteAtom)
  const page = useHref(INDOOR_PATH)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [issue, setIssue] = useState<Issue>('Hard to find')
  const blocked = obstacle(step)
  const trip = settledSuccess(result)
  const problem = error || failureText(result, 'Could not check this walk.')
  function edit(next: string) {
    check(Atom.Reset)
    setText(next)
    setPreview(undefined)
    setError('')
  }
  function tryWalk(change: VisitChange) {
    try {
      const { from, stop, excluded, closed, label, avoid } = visitChange(
        { ...ask, excluded: ask.excludedEntrances },
        change,
        (raw) => readSign(ask.campus, raw, new URL(page, window.location.origin).href),
      )
      const next = {
        ...ask,
        from,
        stop,
        outside: usesOutdoorPaths(from, ask.to, via),
        excludedEntrances: new Set(excluded),
        rules: withClosures(ask.rules ?? shippedRules, closed),
      }
      setPreview({ ask: next, label, avoid })
      setError('')
      check(next)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not check this walk.')
    }
  }
  const proposed = trip && preview && !result.waiting && !problem ? describeWalk(trip, slower) : undefined
  const canCheck = !result.waiting && !proposed
  return (
    <DialogShell
      size="md"
      title={mode === 'sign' ? 'Find my way from a sign' : mode === 'stop' ? 'Washroom on the way' : 'Report a problem'}
      onClose={close}
    >
      <div className="space-y-4 break-words">
        {mode === 'stop' ? (
          <>
            <p className="text-sm">
              Check nearby washrooms on the floors of this route, then continue to {ask.to.name}. Both walks use your
              route settings.
            </p>
            {canCheck && (
              <Button
                className="h-auto w-full whitespace-normal py-2"
                variant="outline"
                onClick={() => tryWalk({ washroom: true })}
              >
                Check washrooms
              </Button>
            )}
          </>
        ) : mode === 'sign' ? (
          <>
            <p className="text-sm">
              Enter the number on a nearby sign or paste its PGMaps QR link. Your destination stays {ask.to.name}.
            </p>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                tryWalk(text)
              }}
            >
              <SearchInput
                aria-label="Sign number or link"
                placeholder="e.g. 06-201"
                value={text}
                onChange={(e) => edit(e.target.value)}
                onClear={() => edit('')}
              />
              <Button
                type="submit"
                className="h-auto w-full whitespace-normal py-2"
                variant="outline"
                disabled={!text.trim() || result.waiting}
              >
                <MapPin /> Check sign
              </Button>
            </form>
          </>
        ) : (
          <>
            <p className="text-sm font-medium">{step.title}</p>
            <SelectField label="What happened?" value={issue} onChange={(e) => setIssue(e.target.value as Issue)}>
              {issueTypes.map((label) => (
                <option key={label} value={label}>
                  {label}
                </option>
              ))}
            </SelectField>
            <div className="rounded-lg bg-muted p-3 text-sm">
              <p className="whitespace-pre-line">{reviewNote(step, issue)}</p>
              <CopyButton
                className={buttonVariants({
                  size: 'sm',
                  variant: 'outline',
                  className: 'mt-3 h-auto max-w-full whitespace-normal py-2',
                })}
                text={() => reviewNote(step, issue)}
              >
                Copy review note
              </CopyButton>
            </div>
            <p className="text-xs text-muted-foreground">
              Share the note with the map team if you choose. Nothing is sent automatically.
            </p>
            {blocked && canCheck && (
              <Button
                variant="outline"
                className="h-auto w-full whitespace-normal py-2"
                onClick={() => tryWalk(blocked)}
              >
                <DoorOpen />
                {avoidLabel(blocked)}
              </Button>
            )}
          </>
        )}
        {result.waiting && <p role="status">Checking the remaining walk…</p>}
        {problem && (
          <InlineAlert tone="warning" title="Your route is unchanged">
            {problem}
          </InlineAlert>
        )}
        {trip && preview && proposed && (
          <div className="space-y-3">
            <div role="status" className="space-y-1 rounded-lg border p-3 text-sm">
              <p className="font-medium">{trip.stop?.label ?? preview.label}</p>
              <p>{proposed.summary}</p>
              {proposed.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
            <Button
              className="h-auto w-full whitespace-normal py-2"
              onClick={() => apply({ ...preview.ask, stop: trip.stop?.key }, preview.avoid)}
            >
              {mode === 'stop' ? 'Add this stop' : preview.avoid ? 'Use this route' : 'Start from this sign'}
            </Button>
          </div>
        )}
        <Button className="h-auto w-full whitespace-normal py-2" variant="ghost" onClick={close}>
          Keep current route
        </Button>
      </div>
    </DialogShell>
  )
}
