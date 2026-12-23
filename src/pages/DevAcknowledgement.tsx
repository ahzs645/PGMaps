import { ArrowRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { StepMarker } from '@/components/ui/step-section'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import {
  buildFallbackAcknowledgement,
  buildLocatedAcknowledgement,
  type AcknowledgementPurpose,
  buildRegionalAcknowledgement,
} from '@/lib/acknowledgement/engine'
import { cn } from '@/lib/utils'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import {
  chosenCandidates,
  createLocation,
  defaultSources,
  locationCandidates,
  locationReady,
} from './dev-acknowledgement/builder'
import {
  DRAFT_STORAGE_KEY,
  readSavedBuilder,
  saveBuilder,
  type AuthoredDraft,
  type GeneratedDraft,
} from './dev-acknowledgement/draftStorage'
import { defaultWordingOptions, initialLookupState } from './dev-acknowledgement/data'
import { locationFromCoordinates } from './dev-acknowledgement/geocode'
import { useAddressSearch } from './dev-acknowledgement/hooks/useAddressSearch'
import { useBuilderLocations } from './dev-acknowledgement/hooks/useBuilderLocations'
import { useConsultationAreas } from './dev-acknowledgement/hooks/useConsultationAreas'
import { organizationSources, organizations } from './dev-acknowledgement/organizations'
import type { GeocodeResult, MatchType, SourceKey } from './dev-acknowledgement/types'
import { DataProvenancePanel } from './dev-acknowledgement/components/DataProvenancePanel'
import { ReviewStep } from './dev-acknowledgement/components/ReviewStep'
import { LanguageContext } from './dev-acknowledgement/components/LanguageContext'
import { MatchTypesPanel } from './dev-acknowledgement/components/MatchTypesPanel'
import { LocationStep } from './dev-acknowledgement/components/LocationStep'
import {
  OrganizationPreview,
  type OrganizationDraftOptions,
} from './dev-acknowledgement/components/OrganizationPreview'
import { OrganizationsSidebar } from './dev-acknowledgement/components/OrganizationsSidebar'
import { SourceLayersPanel } from './dev-acknowledgement/components/SourceLayersPanel'
import { WordingStep } from './dev-acknowledgement/components/WordingStep'
import './dev-acknowledgement/builder.css'

const STEPS = [
  ['location', 'Location'],
  ['review', 'Review Nations'],
  ['wording', 'Your wording'],
] as const
type Step = (typeof STEPS)[number][0]

export default function DevAcknowledgement() {
  const [saved] = useState(readSavedBuilder)
  const [step, setStep] = useState<Step>('location')
  // Selections can be ready before anyone has looked at them, which is not the same as reviewed.
  const [reviewed, setReviewed] = useState(Boolean(saved?.authored))
  const [library, setLibrary] = useState(false)
  const [previewOrg, setPreviewOrg] = useState<string | null>(null)
  const [orgId, setOrgId] = useState<string | null>(saved?.orgId ?? null)
  const org = organizations.find((item) => item.id === orgId) ?? null
  const [enabledSources, setEnabledSources] = useState(saved?.enabledSources ?? defaultSources)
  const [matchTypes, setMatchTypes] = useState<Record<MatchType, boolean>>(
    saved?.matchTypes ?? { place: true, municipality: true, boundary: true },
  )
  const consultation = useConsultationAreas()
  const { locations, setLocations, graph, retry } = useBuilderLocations(
    saved?.locations ?? [],
    enabledSources,
    matchTypes,
    consultation.areas,
  )
  const [activeId, setActiveId] = useState<string | null>(saved?.locations[0]?.id ?? null)
  const active = locations.find((item) => item.id === activeId) ?? locations[0]
  const addressSearch = useAddressSearch()
  const [perspective, setPerspective] = useState(saved?.perspective ?? 'collective')
  const [organizationName, setOrganizationName] = useState(saved?.organizationName ?? '')
  const [wordingMode, setWordingMode] = useState(saved?.wordingMode ?? 'event')
  const [scope, setScope] = useState<'specific' | 'regional'>(saved?.scope ?? 'specific')
  const [purpose, setPurpose] = useState<AcknowledgementPurpose>(saved?.purpose ?? 'venue')
  const [venueId, setVenueId] = useState<string | null>(
    saved && (saved.locations.length > 1 || saved.locations.some((location) => location.id === saved.venueId))
      ? (saved.venueId ?? null)
      : null,
  )
  const [regionName, setRegionName] = useState(saved?.regionName ?? 'British Columbia')
  const [wordingOptions, setWordingOptions] = useState(saved?.wordingOptions ?? defaultWordingOptions)
  const [authored, setAuthored] = useState<AuthoredDraft | null>(saved?.authored ?? null)
  const lastPreview = useRef<GeneratedDraft | null>(saved?.preview ?? null)
  const [storageMessage, setStorageMessage] = useState(saved ? 'Restored your saved work from this device.' : '')
  const startRef = useRef<HTMLDivElement>(null)
  const lastOrganizationRow = useRef<HTMLButtonElement | null>(null)
  const organizationHeadingRef = useRef<HTMLHeadingElement>(null)

  const reviews = locations.map((location) => {
    const candidates = locationCandidates(location, graph, enabledSources)
    const selected = chosenCandidates(location, candidates)
    return { location, candidates, selected, ready: locationReady(location, selected) }
  })
  const activeReview = reviews.find((item) => item.location.id === active?.id)
  const selectedVenueId = venueId ?? locations[0]?.id
  const draftReviews = purpose === 'venue' ? reviews.filter((item) => item.location.id === selectedVenueId) : reviews
  const completeCount = draftReviews.filter((item) => item.ready).length
  const allReady = draftReviews.length > 0 && completeCount === draftReviews.length
  const draftNationNames = [
    ...new Set(draftReviews.flatMap((item) => item.selected.map((candidate) => candidate.preferredName))),
  ]
  const locationContext = org
    ? `Organization: ${org.name}`
    : scope === 'regional'
      ? `Region: ${regionName || 'British Columbia'}`
      : draftReviews.length
        ? `${purpose === 'venue' ? 'Venue' : purpose === 'operations' ? 'Operating locations' : 'Participant locations'}: ${draftReviews.map((item) => item.location.result.fullAddress).join('; ')}`
        : 'No location selected'
  const context =
    locationContext +
    (scope === 'specific' && !org ? ` · Nations: ${draftNationNames.join(', ') || 'not selected'}` : '')
  const currentSources = org
    ? organizationSources(org)
    : scope === 'regional'
      ? []
      : [
          ...new Map(
            draftReviews
              .flatMap((item) => {
                const refs = new Set(
                  item.location.match?.relationships
                    .filter((relation) =>
                      relation.nationIds.some((id) => item.selected.some((candidate) => candidate.id === id)),
                    )
                    .flatMap((relation) => relation.sourceRefs) ?? [],
                )
                return (
                  graph?.sources
                    .filter((source) => refs.has(source.id))
                    .map((source) => ({ title: source.title, url: source.url })) ?? []
                )
              })
              .map((source) => [source.url, source]),
          ).values(),
        ]
  const sourcesKey = JSON.stringify(currentSources)
  let suggestion = ''
  if (org?.statementKind === 'not_found') suggestion = ''
  else if (scope === 'regional')
    suggestion = buildRegionalAcknowledgement(wordingMode, { perspective, organizationName, regionName })
  else if (org && org.acknowledges.length)
    suggestion = buildFallbackAcknowledgement(wordingMode, org.acknowledges, { perspective, organizationName })
  else if (!org && allReady && graph) {
    suggestion = buildLocatedAcknowledgement(
      wordingMode,
      graph,
      draftReviews.map((item) => ({
        label: item.location.result.fullAddress,
        match: item.location.match,
        selectedIds: item.selected.map((candidate) => candidate.id),
      })),
      { ...wordingOptions, perspective, organizationName, purpose },
    )
  }
  const generationKey = JSON.stringify([
    orgId,
    scope,
    purpose,
    wordingMode,
    perspective,
    organizationName,
    regionName,
    wordingOptions,
    enabledSources,
    matchTypes,
    draftReviews.map(({ location }) => [location.id, location.result, location.selectedIds]),
  ])
  const [initialGenerationKey] = useState(generationKey)
  const savedPreview = saved?.preview
  const recovering =
    !org &&
    scope === 'specific' &&
    enabledSources.verified &&
    draftReviews.some(({ location }) => location.status !== 'done')
  const recovered =
    !suggestion && recovering && savedPreview && (savedPreview.generationKey ?? initialGenerationKey) === generationKey
      ? savedPreview
      : null
  const displayedDraft = authored ?? recovered
  const text = displayedDraft?.text ?? suggestion
  // Names are chosen and reviewed, but nothing on record ties all of them to the place.
  const contextOnly = !org && scope === 'specific' && allReady && !suggestion
  let notice: string | undefined
  if (recovered && !authored) {
    notice =
      'Showing your last generated wording with its original sources while the documented evidence is unavailable.'
  } else if (org?.statementKind === 'not_found') {
    notice = 'This organization entry provides reference material. Choose a location or write your own sourced wording.'
  } else if (!org && scope === 'specific' && purpose === 'venue' && locations.length > 1 && !draftReviews.length) {
    notice = 'The previous venue was removed. Choose an event venue from your remaining locations.'
  } else if (org && scope === 'specific' && !org.acknowledges.length) {
    notice = 'This organization uses regional wording. Choose Regional in the scope controls.'
  } else if (!org && scope === 'specific' && !allReady) {
    notice = `${completeCount} of ${draftReviews.length} locations ready. Review a Nation selection for each location used in this draft.${authored ? ' Your saved wording is kept with its original context.' : ''}`
  } else if (contextOnly) {
    notice =
      'These selections include context that does not establish a documented relationship for this location, so no territorial wording is suggested. Keep only the documented Nations, write your own draft from the sources, or recognize the names without saying whose territory it is.'
  } else if (authored && authored.context !== context) {
    notice = `The current context has changed to ${context}. Your edited draft still belongs to ${authored.context}.`
  }
  const showContext = !org && draftReviews.length > 0 && draftReviews.every((item) => Boolean(item.location.match))
  const stepsDone: Record<Step, boolean> = {
    location: locations.length > 0,
    review: reviewed && reviews.length > 0 && reviews.every((item) => item.ready),
    wording: false,
  }
  const options = {
    wordingMode,
    onWordingModeChange: setWordingMode,
    voice: org
      ? undefined
      : {
          perspective,
          onPerspectiveChange: setPerspective,
          organizationName,
          onOrganizationNameChange: setOrganizationName,
        },
    scope,
    onScopeChange: setScope,
    regionName,
    onRegionNameChange: setRegionName,
    wordingOptions: showContext ? wordingOptions : undefined,
    onToggleOption: (option: 'includeTreatyContext' | 'includePeopleGroupContext') =>
      setWordingOptions((value) => ({ ...value, [option]: !value[option] })),
  }

  useEffect(() => {
    try {
      if (suggestion)
        lastPreview.current = { text: suggestion, context, sources: JSON.parse(sourcesKey), generationKey }
      else if (recovered) lastPreview.current = { ...recovered, generationKey }
      saveBuilder({
        preview: lastPreview.current?.generationKey === generationKey ? lastPreview.current : null,
        locations,
        authored,
        perspective,
        organizationName,
        wordingMode,
        scope,
        purpose,
        venueId,
        regionName,
        orgId,
        enabledSources,
        matchTypes,
        wordingOptions,
      })
      if ((authored || orgId || locations.length) && navigator.userActivation?.hasBeenActive) {
        keepStoragePersistent()
      }
    } catch {
      // Report failure of the external storage write, rather than derive UI state.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStorageMessage('Device storage is unavailable. Keep a copy of your draft before leaving.')
    }
  }, [
    locations,
    authored,
    perspective,
    organizationName,
    wordingMode,
    scope,
    purpose,
    venueId,
    regionName,
    orgId,
    enabledSources,
    matchTypes,
    wordingOptions,
    suggestion,
    context,
    sourcesKey,
    generationKey,
    recovered,
  ])
  const navigate = (next: Step) => {
    setLibrary(false)
    setStep(next)
    if (next === 'review') setReviewed(true)
    requestAnimationFrame(() => {
      startRef.current?.scrollIntoView({ block: 'start' })
      startRef.current?.focus({ preventScroll: true })
    })
  }
  const acceptLocation = (result: GeocodeResult, replace: boolean) => {
    addressSearch.setAddress('')
    setOrgId(null)
    if (org) setScope('specific')
    const next = createLocation(result, replace && active ? active.id : undefined)
    setLocations((items) =>
      replace && active ? items.map((item) => (item.id === active.id ? next : item)) : [...items, next],
    )
    setActiveId(next.id)
    setReviewed(false)
  }
  const useOrganization = (id: string, values: OrganizationDraftOptions) => {
    const selected = organizations.find((item) => item.id === id)
    if (!selected) return
    addressSearch.cancel()
    setOrgId(id)
    setPerspective('organization')
    setOrganizationName(selected.name)
    setWordingMode(values.wordingMode)
    setScope(values.scope)
    setRegionName(values.regionName)
    if (!locations.length) {
      const next = selected.campuses.map((campus) =>
        createLocation(locationFromCoordinates({ ...campus, label: campus.name })),
      )
      setLocations(next)
      setActiveId(next[0]?.id ?? null)
      setVenueId(null)
    }
    // Existing authored text remains recoverable; the imported configuration creates a suggestion.
    navigate('wording')
  }
  const toggleSource = (source: SourceKey) => setEnabledSources((value) => ({ ...value, [source]: !value[source] }))
  const clearSaved = () => {
    lastPreview.current = null
    addressSearch.setAddress('')
    setLocations([])
    setActiveId(null)
    setOrgId(null)
    setAuthored(null)
    setScope('specific')
    setPurpose('venue')
    setVenueId(null)
    setPerspective('collective')
    setOrganizationName('')
    setWordingMode('event')
    setRegionName('British Columbia')
    setWordingOptions(defaultWordingOptions)
    setEnabledSources(defaultSources)
    setMatchTypes({ place: true, municipality: true, boundary: true })
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY)
    } catch {
      /* The storage message already describes recovery limits. */
    }
    setReviewed(false)
    setStorageMessage('Started a new draft.')
    navigate('location')
  }

  const onReview = (id: string) => {
    addressSearch.cancel()
    setActiveId(id)
  }

  return (
    <div className="ack-builder min-h-full bg-background text-foreground">
      <div className="mx-auto max-w-6xl pgmaps-toolbar-inset pb-6 pt-[var(--pgmaps-toolbar-top)] md:pt-5">
        <ToolPageHeader
          back={<DevLibraryBackLink />}
          title="Acknowledgment builder"
          description="Find your place, review whose territory it is and who says so, then make the wording your own."
          aside={
            <Button
              variant="outline"
              size="sm"
              touchSize="lg"
              aria-pressed={library}
              onClick={() => {
                setLibrary((value) => !value)
                setPreviewOrg(null)
              }}
            >
              {library ? 'Back to builder' : 'Organization examples'}
            </Button>
          }
        />
        <div ref={startRef} tabIndex={-1} className="scroll-mt-14 outline-none sm:scroll-mt-0">
          {!library && (
            <nav aria-label="Builder steps" className="mb-4 grid grid-cols-3 gap-1 rounded-lg bg-secondary p-1">
              {STEPS.map(([id, label], index) => (
                <Button
                  key={id}
                  variant="ghost"
                  size="sm"
                  touchSize="lg"
                  aria-current={step === id ? 'step' : undefined}
                  onClick={() => navigate(id)}
                  className={cn(
                    'min-w-0 whitespace-normal px-1 max-sm:flex-col max-sm:gap-1 max-sm:py-1.5',
                    step === id
                      ? 'bg-background text-foreground shadow-sm hover:bg-background dark:bg-white/15'
                      : 'text-muted-foreground',
                  )}
                >
                  <StepMarker step={index + 1} status={step === id ? 'current' : stepsDone[id] ? 'done' : 'todo'} />
                  {label}
                </Button>
              ))}
            </nav>
          )}
          {library ? (
            <div className="grid min-w-0 gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
              <div className={cn(previewOrg && 'hidden lg:block')}>
                <OrganizationsSidebar
                  selectedId={previewOrg}
                  onSelect={(id, button) => {
                    lastOrganizationRow.current = button
                    setPreviewOrg(id)
                    requestAnimationFrame(() => {
                      startRef.current?.scrollIntoView({ block: 'start' })
                      organizationHeadingRef.current?.focus({ preventScroll: true })
                    })
                  }}
                />
              </div>
              <div className={cn('min-w-0', !previewOrg && 'hidden lg:block')}>
                {previewOrg && (
                  <Button
                    variant="outline"
                    size="sm"
                    touchSize="lg"
                    onClick={() => {
                      setPreviewOrg(null)
                      requestAnimationFrame(() => lastOrganizationRow.current?.focus())
                    }}
                    className="mb-3 lg:hidden"
                  >
                    Back to organizations
                  </Button>
                )}
                <OrganizationPreview
                  key={previewOrg ?? 'none'}
                  orgId={previewOrg}
                  onUseDraft={useOrganization}
                  headingRef={organizationHeadingRef}
                />
              </div>
            </div>
          ) : (
            <>
              {step === 'location' && (
                <LocationStep
                  search={addressSearch}
                  locations={locations}
                  activeId={active?.id ?? null}
                  consultation={consultation.areas}
                  onAccept={(result, replace) =>
                    acceptLocation('fullAddress' in result ? result : locationFromCoordinates(result), replace)
                  }
                  onSelect={onReview}
                  onRemove={(id) => {
                    addressSearch.cancel()
                    setLocations((items) => items.filter((item) => item.id !== id))
                    setOrgId(null)
                    if (locations.length <= 2) setVenueId(null)
                    if (id === activeId) setActiveId(null)
                  }}
                />
              )}
              {step === 'review' && (
                <ReviewStep
                  reviews={reviews}
                  active={activeReview}
                  graph={graph}
                  org={org}
                  enabledSources={enabledSources}
                  onSelectLocation={onReview}
                  onSelectNations={(selectedIds) =>
                    setLocations((items) =>
                      items.map((item) => (item.id === active?.id ? { ...item, selectedIds } : item)),
                    )
                  }
                  onUseLocations={() => {
                    setOrgId(null)
                    setScope('specific')
                  }}
                  onRetry={retry}
                  sidebar={
                    <>
                      <SourceLayersPanel
                        sourceLookups={active?.lookups ?? initialLookupState}
                        enabledSources={enabledSources}
                        onToggle={toggleSource}
                        consultation={consultation.areas}
                        onAddConsultation={(file) =>
                          // Adding the file is asking to see it.
                          consultation.add(file, () => setEnabledSources((value) => ({ ...value, cad: true })))
                        }
                        onRemoveConsultation={consultation.remove}
                      />
                      <MatchTypesPanel
                        enabledMatchTypes={matchTypes}
                        onToggle={(key) => setMatchTypes((value) => ({ ...value, [key]: !value[key] }))}
                      />
                      {active && (
                        <LanguageContext
                          key={`${active.id}:${active.result.latitude}:${active.result.longitude}`}
                          result={active.result}
                        />
                      )}
                      <DataProvenancePanel />
                    </>
                  }
                />
              )}
              {step === 'wording' && (
                <WordingStep
                  text={text}
                  onTextChange={(value) =>
                    setAuthored({
                      text: value,
                      context: displayedDraft?.context ?? context,
                      sources: displayedDraft?.sources ?? currentSources,
                    })
                  }
                  suggestion={suggestion}
                  context={displayedDraft?.context ?? context}
                  edited={authored !== null}
                  onReplace={() => setAuthored(null)}
                  canCopy={Boolean(displayedDraft || suggestion)}
                  notice={notice}
                  onUseNames={
                    contextOnly && !authored
                      ? () =>
                          setAuthored({
                            text: buildFallbackAcknowledgement(wordingMode, draftNationNames, {
                              perspective,
                              organizationName,
                            }),
                            context,
                            sources: currentSources,
                          })
                      : undefined
                  }
                  org={org}
                  graph={graph}
                  reviews={draftReviews}
                  savedSources={displayedDraft ? (displayedDraft.sources ?? []) : null}
                  currentSources={currentSources}
                  purposeControls={
                    !org && scope === 'specific'
                      ? {
                          purpose,
                          onPurposeChange: setPurpose,
                          locations,
                          venueId,
                          selectedVenueId,
                          onVenueChange: setVenueId,
                        }
                      : null
                  }
                  options={options}
                />
              )}
              <nav
                aria-label="Continue building"
                className="ack-step-actions sticky bottom-0 z-10 mt-4 flex flex-wrap justify-between gap-2 border-t bg-background/95 py-3 [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))]"
              >
                {step !== 'location' ? (
                  <Button
                    variant="outline"
                    size="sm"
                    touchSize="lg"
                    onClick={() => navigate(step === 'wording' ? 'review' : 'location')}
                  >
                    Back
                  </Button>
                ) : (
                  <span />
                )}
                {step !== 'wording' && (
                  <Button
                    size="sm"
                    touchSize="lg"
                    disabled={!locations.length && !org}
                    onClick={() => navigate(step === 'location' ? 'review' : 'wording')}
                  >
                    {step === 'location' ? 'Next: review Nations' : 'Next: your wording'}
                    <ArrowRight aria-hidden="true" />
                  </Button>
                )}
              </nav>
            </>
          )}
          <footer className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <p role="status">{storageMessage || 'Your draft and confirmed locations are saved on this device.'}</p>
            <ConfirmRemoveButton
              label="Start a new draft"
              question="Clear the draft and locations saved on this device?"
              confirmLabel="Clear"
              onConfirm={clearSaved}
            >
              Start a new draft
            </ConfirmRemoveButton>
          </footer>
        </div>
      </div>
    </div>
  )
}
