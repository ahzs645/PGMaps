import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { DisclosureCard } from '@/components/ui/disclosure'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import {
  buildLocatedAcknowledgement,
  buildRegionalAcknowledgement,
  selectionIsDocumented,
  type AcknowledgementLocation,
} from '@/lib/acknowledgement/engine'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { cn } from '@/lib/utils'
import {
  chosenCandidates,
  createLocation,
  defaultSources,
  locationCandidates,
  locationReady,
} from './dev-acknowledgement/builder'
import { DataProvenancePanel } from './dev-acknowledgement/components/DataProvenancePanel'
import { DraftAside, nationProfiles } from './dev-acknowledgement/components/DraftAside'
import { DraftCard, type WordingSettings } from './dev-acknowledgement/components/DraftCard'
import { LanguageContext } from './dev-acknowledgement/components/LanguageContext'
import { LanguageReferences } from './dev-acknowledgement/components/LanguageReferences'
import type { Coordinate } from './dev-acknowledgement/components/LocationMap'
import { MapCard } from './dev-acknowledgement/components/MapCard'
import { MatchTypesPanel } from './dev-acknowledgement/components/MatchTypesPanel'
import { NationWebsite } from './dev-acknowledgement/components/NationGuidance'
import { NationsCard, type LocationReview } from './dev-acknowledgement/components/NationsCard'
import { OrganizationPreview } from './dev-acknowledgement/components/OrganizationPreview'
import { OrganizationsSidebar } from './dev-acknowledgement/components/OrganizationsSidebar'
import { PlaceCard } from './dev-acknowledgement/components/PlaceCard'
import { SourceLayersPanel } from './dev-acknowledgement/components/SourceLayersPanel'
import { defaultWordingOptions } from './dev-acknowledgement/data'
import {
  DRAFT_STORAGE_KEY,
  readSavedBuilder,
  saveBuilder,
  type AuthoredDraft,
  type DraftSource,
  type GeneratedDraft,
} from './dev-acknowledgement/draftStorage'
import { locationFromCoordinates } from './dev-acknowledgement/geocode'
import { useAddressSearch } from './dev-acknowledgement/hooks/useAddressSearch'
import { useBuilderLocations } from './dev-acknowledgement/hooks/useBuilderLocations'
import { useConsultationAreas } from './dev-acknowledgement/hooks/useConsultationAreas'
import { hasStatement, quoteStatement } from './dev-acknowledgement/localGovernments'
import { organizations, type OrgRecord } from './dev-acknowledgement/organizations'
import type { GeocodeResult, MatchType } from './dev-acknowledgement/types'

/** `?org=` opens the examples: `all` for the list, or one organization's id. An address is never put in the link. */
const ORG_PARAM = 'org'
/** Marks what a draft was written for. Saves from before it was added described that in other words. */
const CONTEXT = 'for:'
const defaultMatchTypes: Record<MatchType, boolean> = { place: true, municipality: true, boundary: true }
const defaultSettings: WordingSettings = {
  purpose: 'venue',
  venueId: null,
  wordingMode: 'event',
  perspective: 'collective',
  organizationName: '',
  scope: 'specific',
  regionName: 'British Columbia',
  wordingOptions: defaultWordingOptions,
}

const uniqueSources = (sources: DraftSource[]) => [...new Map(sources.map((item) => [item.url, item])).values()]
const engineLocation = ({ location, selected }: LocationReview): AcknowledgementLocation => ({
  label: location.result.fullAddress,
  match: location.match,
  selectedIds: selected.map((candidate) => candidate.id),
  names: Object.fromEntries(selected.map((candidate) => [candidate.id, candidate.preferredName])),
})

/** The closest quotable words of the municipality or regional district, for a place no source settles. */
const localQuotes = ({ location }: LocationReview) =>
  location.statements
    .filter((item) => item.scope !== 'nearby')
    .flatMap((item) => organizations.find((org) => org.id === item.orgId) ?? [])
    .filter(hasStatement)

export default function DevAcknowledgement() {
  useDocumentTitle('Acknowledgment builder · PGMaps')
  const [saved] = useState(readSavedBuilder)
  const [params, setParams] = useSearchParams()
  const orgParam = params.get(ORG_PARAM)
  const previewOrg = organizations.find((org) => org.id === orgParam)?.id ?? null
  const [enabledSources, setEnabledSources] = useState(saved?.enabledSources ?? defaultSources)
  const [matchTypes, setMatchTypes] = useState(saved?.matchTypes ?? defaultMatchTypes)
  const consultation = useConsultationAreas()
  const { locations, setLocations, graph, retry } = useBuilderLocations(
    saved?.locations ?? [],
    enabledSources,
    matchTypes,
    consultation.areas,
  )
  const [activeId, setActiveId] = useState<string | null>(saved?.locations[0]?.id ?? null)
  const active = locations.find((item) => item.id === activeId) ?? locations[0]
  /** The search box, once there is a place: open to add one, or to change the selected one. */
  const [searchFor, setSearchFor] = useState<'add' | 'replace' | null>(null)
  const [settings, setSettings] = useState<WordingSettings>(() =>
    saved
      ? {
          purpose: saved.purpose ?? 'venue',
          venueId: saved.venueId ?? null,
          wordingMode: saved.wordingMode,
          perspective: saved.perspective,
          organizationName: saved.organizationName,
          scope: saved.scope,
          regionName: saved.regionName,
          wordingOptions: saved.wordingOptions,
        }
      : defaultSettings,
  )
  const changeSettings = (values: Partial<WordingSettings>) => setSettings((current) => ({ ...current, ...values }))
  const { purpose, venueId, wordingMode, perspective, organizationName, scope, regionName, wordingOptions } = settings
  const [authored, setAuthored] = useState<AuthoredDraft | null>(() =>
    saved?.authored
      ? { ...saved.authored, context: saved.authored.context.startsWith(CONTEXT) ? saved.authored.context : '' }
      : null,
  )
  const lastPreview = useRef<GeneratedDraft | null>(saved?.preview ?? null)
  const [storageMessage, setStorageMessage] = useState(saved ? 'Restored your saved work from this device.' : '')
  const wide = useMediaQuery('(min-width: 1024px)')
  const [mapOpen, setMapOpen] = useState(false)
  const startRef = useRef<HTMLDivElement>(null)
  const draftHeadingRef = useRef<HTMLHeadingElement>(null)
  const lastOrganizationRow = useRef<HTMLButtonElement | null>(null)
  const organizationHeadingRef = useRef<HTMLHeadingElement>(null)

  const [ownWords, setOwnWords] = useState(saved?.ownWords ?? { why: '', action: '' })

  const accept = (result: GeocodeResult | Coordinate) => {
    const target = searchFor === 'replace' ? active : undefined
    const next = createLocation('fullAddress' in result ? result : locationFromCoordinates(result), target?.id)
    setLocations((items) => (target ? items.map((item) => (item.id === target.id ? next : item)) : [...items, next]))
    setActiveId(next.id)
    setSearchFor(null)
    changeSettings({ scope: 'specific' })
    // The search box is gone; the draft is what it was for.
    requestAnimationFrame(() => draftHeadingRef.current?.focus({ preventScroll: true }))
  }
  const addressSearch = useAddressSearch(accept)

  const reviews: LocationReview[] = locations.map((location) => {
    const candidates = locationCandidates(location, graph, enabledSources)
    const selected = chosenCandidates(location, candidates)
    return { location, candidates, selected, ready: locationReady(location, selected) }
  })
  const chosenVenueId = venueId ?? locations[0]?.id
  const draftReviews = purpose === 'venue' ? reviews.filter((item) => item.location.id === chosenVenueId) : reviews
  const regional = scope === 'regional'
  const waiting = draftReviews.filter((item) => !item.ready)
  const allReady = draftReviews.length > 0 && !waiting.length
  const draftNations = regional ? [] : draftReviews.flatMap((item) => item.selected)
  const context = regional
    ? `${CONTEXT}Region: ${regionName || 'British Columbia'}`
    : `${CONTEXT}${draftReviews.map((item) => item.location.result.fullAddress).join('; ')} · ${[...new Set(draftNations.map((item) => item.preferredName))].join(', ')}`
  const currentSources = regional
    ? []
    : uniqueSources(
        draftReviews.flatMap(({ location, selected }) => {
          const refs = new Set(
            location.match?.relationships
              .filter((relation) => relation.nationIds.some((id) => selected.some((item) => item.id === id)))
              .flatMap((relation) => relation.sourceRefs) ?? [],
          )
          return (graph?.sources ?? [])
            .filter((source) => refs.has(source.id))
            .map(({ title, url }) => ({ title, url }))
        }),
      )
  const sourcesKey = JSON.stringify(currentSources)
  let suggestion = ''
  if (regional) suggestion = buildRegionalAcknowledgement(wordingMode, { perspective, organizationName, regionName })
  else if (allReady && graph)
    suggestion = buildLocatedAcknowledgement(wordingMode, graph, draftReviews.map(engineLocation), {
      ...wordingOptions,
      perspective,
      organizationName,
      purpose,
    })
  const generationKey = JSON.stringify([
    settings,
    enabledSources,
    matchTypes,
    draftReviews.map(({ location }) => [location.id, location.result, location.selectedIds]),
  ])
  const [initialGenerationKey] = useState(generationKey)
  const savedPreview = saved?.preview
  const recovering =
    !regional && enabledSources.verified && draftReviews.some(({ location }) => location.status !== 'done')
  const recovered =
    !suggestion && recovering && savedPreview && (savedPreview.generationKey ?? initialGenerationKey) === generationKey
      ? savedPreview
      : null
  const displayedDraft = authored ?? recovered
  const text = displayedDraft?.text ?? suggestion

  const loading = draftReviews.some((item) => item.location.status === 'loading')
  // Words typed while the names were still loading belong to what then arrived.
  if (authored && !authored.context && !loading && (regional || draftReviews.length))
    setAuthored({ ...authored, context, sources: authored.sources?.length ? authored.sources : currentSources })
  const undecided = waiting.filter((item) => item.location.status !== 'loading')
  let notice: { tone: 'info' | 'warning'; text: string } | null = null
  if (recovered && !authored && !loading)
    notice = {
      tone: 'warning',
      text: 'Showing your last wording with its original sources, because the sources cannot be read right now.',
    }
  else if (authored?.context && authored.context !== context && !loading)
    notice = {
      tone: 'info',
      text: 'You wrote this for a different choice of places or names. It is kept as you left it.',
    }
  else if (!regional && locations.length > 0 && !draftReviews.length)
    notice = { tone: 'warning', text: 'The place this draft was for is gone. Choose where people will gather.' }
  else if (!regional && waiting.length > 0 && !loading && draftReviews.length > 1)
    notice = {
      tone: 'warning',
      text: `No Nation is chosen yet for ${undecided.map((item) => item.location.result.fullAddress).join(' or ')}. Tick the names below, or remove the place.`,
    }
  else if (
    !authored &&
    allReady &&
    !regional &&
    draftReviews.some((item) => !selectionIsDocumented(engineLocation(item), purpose))
  )
    notice = {
      tone: 'info',
      text: 'Some of these names come from wider areas, maps or nearby places. The draft recognizes them and does not say the land is theirs.',
    }

  const quote = (org: OrgRecord) => {
    const words = quoteStatement(org)
    const source = { title: `${org.name}: published acknowledgment`, url: org.sourceUrl }
    // Joins what the person wrote; takes the place of a suggestion.
    setAuthored((current) =>
      current
        ? {
            text: `${current.text.trimEnd()}\n\n${words}`.trim(),
            context: current.context,
            sources: uniqueSources([...(current.sources ?? []), source]),
          }
        : { text: words, context, sources: [source] },
    )
  }
  const quotable =
    !authored && !regional && draftReviews.length === 1 && undecided.length ? localQuotes(undecided[0]) : []

  useEffect(() => {
    try {
      if (suggestion)
        lastPreview.current = { text: suggestion, context, sources: JSON.parse(sourcesKey), generationKey }
      else if (recovered) lastPreview.current = { ...recovered, generationKey }
      saveBuilder({
        ...settings,
        preview: lastPreview.current?.generationKey === generationKey ? lastPreview.current : null,
        locations,
        authored,
        ownWords,
        enabledSources,
        matchTypes,
      })
      if ((authored || locations.length) && navigator.userActivation?.hasBeenActive) keepStoragePersistent()
    } catch {
      // Report failure of the external storage write, rather than derive UI state.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStorageMessage('Device storage is unavailable. Keep a copy of your draft before leaving.')
    }
  }, [
    settings,
    locations,
    authored,
    ownWords,
    enabledSources,
    matchTypes,
    suggestion,
    context,
    sourcesKey,
    generationKey,
    recovered,
  ])

  const openExamples = (org: string | null) => {
    addressSearch.cancel()
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (org) next.set(ORG_PARAM, org)
      else next.delete(ORG_PARAM)
      return next
    })
  }
  const toTop = () => requestAnimationFrame(() => startRef.current?.scrollIntoView({ block: 'start' }))
  // Focus follows the link, so the browser's own Back behaves like the page's.
  const shownOrg = useRef(orgParam)
  const startingDraft = useRef(false)
  useEffect(() => {
    if (shownOrg.current === orgParam) return
    const wasDetail = shownOrg.current !== null && shownOrg.current !== 'all'
    shownOrg.current = orgParam
    let target: HTMLElement | null = null
    if (previewOrg) target = organizationHeadingRef.current
    else if (orgParam) target = wasDetail ? lastOrganizationRow.current : null
    else if (startingDraft.current) target = draftHeadingRef.current
    startingDraft.current = false
    if (target && target !== lastOrganizationRow.current) {
      startRef.current?.scrollIntoView({ block: 'start' })
      target.focus({ preventScroll: true })
    } else target?.focus()
  }, [orgParam, previewOrg])
  /** `ownSites` puts the organization's sites in place of the ones chosen; otherwise those are kept. */
  const startFor = (org: OrgRecord, ownSites: boolean) => {
    const regionWide = !org.acknowledges.length
    if (ownSites && !regionWide) {
      const next = org.campuses.map((site) =>
        createLocation(locationFromCoordinates({ ...site, label: `${site.name}, ${org.name}` })),
      )
      setLocations(next)
      setActiveId(next[0]?.id ?? null)
      setSearchFor(null)
    }
    changeSettings({
      perspective: 'organization',
      organizationName: org.name,
      purpose: 'operations',
      venueId: null,
      scope: regionWide ? 'regional' : 'specific',
      ...(regionWide ? { regionName: org.regionName ?? 'British Columbia' } : {}),
    })
    startingDraft.current = true
    openExamples(null)
  }
  const clearSaved = () => {
    lastPreview.current = null
    addressSearch.setAddress('')
    setLocations([])
    setActiveId(null)
    setSearchFor(null)
    setAuthored(null)
    setOwnWords({ why: '', action: '' })
    setSettings(defaultSettings)
    setEnabledSources(defaultSources)
    setMatchTypes(defaultMatchTypes)
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY)
    } catch {
      /* The storage message already describes recovery limits. */
    }
    setStorageMessage('Started a new draft.')
    toTop()
  }
  const selectPlace = (id: string) => {
    addressSearch.cancel()
    setActiveId(id)
  }
  const map = (
    <MapCard
      locations={locations}
      activeId={active?.id ?? null}
      consultation={consultation.areas}
      replacing={searchFor === 'replace'}
      onSelect={selectPlace}
      onPlace={(point) => {
        addressSearch.setAddress('')
        accept(point)
      }}
    />
  )
  const started = locations.length > 0 || Boolean(authored) || regional
  const profiles = nationProfiles(draftNations).filter((item) => item.website)

  return (
    // `relative` keeps the visually hidden labels inside the page's own scroll.
    <div className="relative min-h-full bg-background text-foreground">
      <div className="mx-auto max-w-6xl pgmaps-toolbar-inset pb-6 pt-[var(--pgmaps-toolbar-top)] md:pt-5">
        <ToolPageHeader
          back={<DevLibraryBackLink />}
          title="Acknowledgment builder"
          description="See which Nations are named for a place in B.C. and who names them, then make the words your own."
          aside={
            <Button variant="outline" size="sm" touchSize="lg" onClick={() => openExamples(orgParam ? null : 'all')}>
              {orgParam ? 'Back to builder' : 'What others say'}
            </Button>
          }
        />
        <div ref={startRef} className="scroll-mt-14 space-y-4 sm:scroll-mt-0">
          {orgParam ? (
            <div className="grid min-w-0 gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
              <div className={cn(previewOrg && 'hidden lg:block')}>
                <OrganizationsSidebar
                  selectedId={previewOrg}
                  onSelect={(id, button) => {
                    lastOrganizationRow.current = button
                    openExamples(id)
                  }}
                />
              </div>
              <div className={cn('min-w-0', !previewOrg && 'hidden lg:block')}>
                {previewOrg && (
                  <Button
                    variant="outline"
                    size="sm"
                    touchSize="lg"
                    onClick={() => openExamples('all')}
                    className="mb-3 lg:hidden"
                  >
                    Back to organizations
                  </Button>
                )}
                <OrganizationPreview
                  key={previewOrg ?? 'none'}
                  orgId={previewOrg}
                  onStart={startFor}
                  placeCount={locations.length}
                  headingRef={organizationHeadingRef}
                />
              </div>
            </div>
          ) : (
            <>
              <div
                className={cn('grid min-w-0 gap-4', started ? 'lg:grid-cols-[minmax(0,1fr)_23rem]' : 'lg:grid-cols-2')}
              >
                <div className="min-w-0 space-y-4">
                  <PlaceCard
                    search={addressSearch}
                    locations={locations}
                    activeId={active?.id ?? null}
                    searchFor={searchFor}
                    onSearchFor={setSearchFor}
                    onAccept={accept}
                    onSelect={selectPlace}
                    onRemove={(id) => {
                      addressSearch.cancel()
                      setLocations((items) => items.filter((item) => item.id !== id))
                      if (locations.length <= 2) changeSettings({ venueId: null })
                      if (id === activeId) setActiveId(null)
                      setSearchFor(null)
                    }}
                    onRegion={
                      locations.length || regional
                        ? undefined
                        : () => {
                            changeSettings({ scope: 'regional' })
                            requestAnimationFrame(() => draftHeadingRef.current?.focus({ preventScroll: true }))
                          }
                    }
                    map={wide ? null : map}
                    mapOpen={mapOpen}
                    onMapOpenChange={setMapOpen}
                  />
                  {started && (
                    <DraftCard
                      headingRef={draftHeadingRef}
                      text={text}
                      onChange={(value) =>
                        setAuthored({
                          text: value,
                          context: displayedDraft?.context ?? (loading ? '' : context),
                          sources: displayedDraft?.sources ?? currentSources,
                        })
                      }
                      suggestion={suggestion}
                      edited={authored !== null}
                      onReplace={() => setAuthored(null)}
                      placeholder={
                        loading
                          ? 'Checking who names whom here…'
                          : 'Tick a name below, quote a source, or write your own.'
                      }
                      notice={notice}
                      offers={
                        quotable.length > 0 && (
                          <div className="space-y-2">
                            <p className="text-sm leading-6">
                              {undecided[0].location.selectedIds === null
                                ? 'No source names the Nations for this exact place, so nothing is written for you.'
                                : 'No Nation is ticked, so nothing is written for you.'}{' '}
                              You can quote what is published for the area, or tick names below.
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {quotable.map((org) => (
                                <Button
                                  key={org.id}
                                  variant="outline"
                                  size="sm"
                                  touchSize="lg"
                                  className="max-w-full"
                                  onClick={() => quote(org)}
                                >
                                  <span className="truncate">Quote {org.name}</span>
                                </Button>
                              ))}
                            </div>
                          </div>
                        )
                      }
                      afterCopy={
                        profiles.length > 0 && (
                          <div className="space-y-1 text-xs">
                            <p className="text-muted-foreground">
                              Next: see how each Nation writes its name, and what it is doing now.
                            </p>
                            <ul className="flex flex-wrap gap-x-4 gap-y-1">
                              {profiles.map((profile) => (
                                <li key={profile.canonical}>
                                  <NationWebsite profile={profile} />
                                </li>
                              ))}
                            </ul>
                          </div>
                        )
                      }
                      ownWords={ownWords}
                      onOwnWords={setOwnWords}
                      settings={settings}
                      onSettingsChange={changeSettings}
                      locations={locations}
                      hasFacts={draftReviews.some((item) => Boolean(item.location.match))}
                    />
                  )}
                  {!regional &&
                    draftReviews.map((review) => (
                      <NationsCard
                        key={review.location.id}
                        review={review}
                        graph={graph}
                        enabledSources={enabledSources}
                        onSelect={(selectedIds) =>
                          setLocations((items) =>
                            items.map((item) => (item.id === review.location.id ? { ...item, selectedIds } : item)),
                          )
                        }
                        onQuote={quote}
                        onRetry={retry}
                      />
                    ))}
                </div>
                <div className="min-w-0 space-y-4">
                  {wide && map}
                  {started && (
                    <DraftAside
                      nations={draftNations}
                      sources={displayedDraft ? (displayedDraft.sources ?? []) : currentSources}
                      saved={Boolean(displayedDraft)}
                    />
                  )}
                </div>
              </div>
              {active && (
                <DisclosureCard title="How this was checked" summary="Sources, settings and data">
                  <p className="leading-5 text-muted-foreground">For {active.result.fullAddress}.</p>
                  <div className="grid min-w-0 gap-3 lg:grid-cols-2">
                    <SourceLayersPanel
                      sourceLookups={active.lookups}
                      enabledSources={enabledSources}
                      onToggle={(source) => setEnabledSources((value) => ({ ...value, [source]: !value[source] }))}
                      consultation={consultation.areas}
                      onAddConsultation={(file) =>
                        // Adding the file is asking to see it.
                        consultation.add(file, () => setEnabledSources((value) => ({ ...value, cad: true })))
                      }
                      onRemoveConsultation={consultation.remove}
                    />
                    <div className="min-w-0 space-y-3">
                      <MatchTypesPanel
                        enabledMatchTypes={matchTypes}
                        onToggle={(key) => setMatchTypes((value) => ({ ...value, [key]: !value[key] }))}
                      />
                      <LanguageContext
                        key={`${active.id}:${active.result.latitude}:${active.result.longitude}`}
                        result={active.result}
                      />
                      <LanguageReferences />
                      <DataProvenancePanel />
                    </div>
                  </div>
                </DisclosureCard>
              )}
              <footer className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <p role="status">{storageMessage || 'Your draft and places are saved on this device only.'}</p>
                {started && (
                  <ConfirmRemoveButton
                    label="Start a new draft"
                    question="Clear the draft and places saved on this device?"
                    confirmLabel="Clear"
                    onConfirm={clearSaved}
                  >
                    Start a new draft
                  </ConfirmRemoveButton>
                )}
              </footer>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
