/** Public mode uses the campus map, library list, placement form and model without opening a private library. */
import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, Images, Plus } from 'lucide-react'
import { writeClipboardText } from '@pgmaps/geo-toolkit/ui/clipboard-text'
import { StandaloneActions } from '@/components/layout/StandaloneHeader'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FileButton } from '@/components/ui/file-button'
import { FormField, FORM_INPUT_CLASS, NumberField } from '@/components/ui/form-field'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { useRead } from '@/lib/state/web/hooks'
import { campusSiteAtom, groundAtom } from '../state/web'
import { coloursFor, onSides, unhidden, type Colouring, type Hidden } from './colourings'
import { draftOf, handPatch, movedTo, type HandDraft } from './handPlacing'
import { filtered, levelName, noFilter } from './library'
import { PhotoLibraryMap } from './PhotoLibraryMap'
import { PhotoFilters, PhotoList } from './PhotoList'
import { PlaceForm } from './PlaceForm'
import { sharing } from './sharedGateway'
import { proposalLink, readProposal, type Role, type SharedPhoto } from './sharedPhotos'
import { useCorrection } from './useCorrection'
import type { Answer } from './usePlacing'

const PhotoModel = lazy(() => import('./PhotoModel'))
const none = () => undefined
const empty = [] as const
const message = (problem: unknown) => (problem instanceof Error ? problem.message : 'Please try again.')
const large = (id: string) => '/image/large/' + encodeURIComponent(id)

function Access({
  role,
  busy,
  enter,
  leave,
  error,
}: {
  role: Role
  busy: boolean
  enter: (key: string) => void
  leave: () => void
  error: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <StandaloneActions>
      {role === 'viewer' ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button size="sm" variant="outline" aria-label="Editor sign in">
              Sign in
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72">
            {error && <InlineAlert tone="warning">{error}</InlineAlert>}
            <form
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault()
                const form = event.currentTarget
                enter(String(new FormData(form).get('key')).trim())
                form.reset()
              }}
            >
              <FormField htmlFor="editing-key" label="Editing key">
                <input
                  id="editing-key"
                  type="password"
                  name="key"
                  required
                  autoComplete="off"
                  className={FORM_INPUT_CLASS}
                />
              </FormField>
              <div className="flex gap-2">
                <Button size="sm" type="submit" disabled={busy}>
                  Sign in
                </Button>
                <Button size="sm" type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>
      ) : (
        <>
          <span className="hidden text-xs text-muted-foreground sm:inline">
            {role === 'manager' ? 'Editor with removal' : 'Editor'}
          </span>
          <Button size="sm" variant="outline" disabled={busy} onClick={leave}>
            Sign out
          </Button>
        </>
      )}
    </StandaloneActions>
  )
}

function Upload({ busy, upload }: { busy: boolean; upload: (file: File) => void }) {
  const [pending, setPending] = useState<File>()
  return (
    <SidebarSection className="space-y-2">
      <p className="text-xs text-muted-foreground">Uploads are public immediately. JPEG, PNG or WebP up to 12 MB.</p>
      {pending ? (
        <div className="space-y-2">
          <p className="break-words text-sm">Publish {pending.name} for everyone to see?</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                upload(pending)
                setPending(undefined)
              }}
            >
              Publish photo
            </Button>
            <Button size="sm" disabled={busy} variant="outline" onClick={() => setPending(undefined)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <FileButton
          size="sm"
          label="Upload photo"
          disabled={busy}
          accept="image/jpeg,image/png,image/webp"
          onFiles={(files) => {
            if (files[0]) setPending(files[0])
          }}
        >
          <Plus /> Upload photo
        </FileButton>
      )}
    </SidebarSection>
  )
}

interface Edit extends Answer {
  photo: SharedPhoto
  page: string
}

export default function SharedPhotoMap() {
  const { data: ground } = useRead(groundAtom)
  const { data: site } = useRead(campusSiteAtom)
  const [params, setParams] = useSearchParams()
  const { hash, key: page } = useLocation()
  const [photos, setPhotos] = useState<SharedPhoto[]>()
  const [role, setRole] = useState<Role>('viewer')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState(noFilter)
  const [hidden, setHidden] = useState<Hidden>({})
  const [colouring, setColouring] = useState<Colouring>('side')
  const [here, setHere] = useState<string[]>()
  const [last, setLast] = useState<string>()
  const [half, setHalf] = useState(false)
  const [model, setModel] = useState(false)
  const [edit, setEdit] = useState<Edit>()
  const [link, setLink] = useState('')
  const revision = useRef(0)
  const chosen = photos?.find((photo) => photo.id === params.get('photo'))
  const proposed = useMemo(() => chosen && readProposal(chosen, hash), [chosen, hash])
  const active = edit?.page === page && edit.photo.id === chosen?.id ? edit : undefined
  const draft = active?.draft ?? proposed
  const correction = useCorrection(undefined, none)
  const canEdit = role !== 'viewer'
  const colours = useMemo(() => coloursFor(colouring, ground), [colouring, ground])
  const passed = useMemo(() => filtered(photos ?? [], filter), [photos, filter])
  const shown = useMemo(() => unhidden(passed, hidden, colouring, colours), [passed, hidden, colouring, colours])
  const listed = here ? shown.filter((photo) => here.includes(photo.id)) : shown
  const at = listed.findIndex((photo) => photo.id === chosen?.id)
  const urls = useMemo(
    () => new Map(photos?.map((photo) => [photo.id, '/image/small/' + encodeURIComponent(photo.id)])),
    [photos],
  )
  const preview = useMemo(
    () => (chosen && draft ? { ...chosen, ...handPatch(chosen, draft, ground) } : chosen),
    [chosen, draft, ground],
  )
  const refresh = useEffectEvent(async () => {
    if (busy || document.hidden) return
    const turn = ++revision.current
    try {
      const [next, session] = await Promise.all([sharing.list(), sharing.session()])
      if (turn !== revision.current) return
      if (session.role !== role) {
        setRole(session.role)
        setEdit(undefined)
      }
      if (!active) setPhotos(next)
    } catch (problem) {
      if (turn === revision.current) setError(message(problem))
    }
  })
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => void refresh(), 60000)
    const visible = () => void refresh()
    document.addEventListener('visibilitychange', visible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [])
  function run(work: () => Promise<void>) {
    if (busy) return
    ++revision.current
    setBusy(true)
    setError('')
    setNotice('')
    void work()
      .catch((problem) => setError(message(problem)))
      .finally(() => setBusy(false))
  }
  function choose(id?: string) {
    setLast(chosen?.id)
    setEdit(undefined)
    setModel(false)
    setLink('')
    setError('')
    setNotice('')
    setParams(id ? { view: 'photos', photo: id } : { view: 'photos' })
  }
  function change(next: HandDraft, named?: Answer['named']) {
    if (!chosen || busy) return
    setLink('')
    setNotice('')
    setEdit({ page, photo: active?.photo ?? chosen, draft: next, named })
  }
  // Hold the original version for the entire edit, including the time spent reviewing a link.
  function begin(photo: SharedPhoto, current?: HandDraft) {
    run(async () => {
      const details = canEdit ? await sharing.details(photo) : {}
      const next = current ?? draftOf(photo)
      setEdit({ page, photo, draft: { ...next, bearing: next.bearing ?? 0, pitch: next.pitch ?? 0, ...details } })
    })
  }
  function save(photo: SharedPhoto, next: HandDraft) {
    run(async () => {
      if (!canEdit) {
        const url = proposalLink(window.location.origin, next)
        setLink(url)
        try {
          await writeClipboardText(url)
          setNotice('Link copied. Send it to an editor for review.')
        } catch {
          setNotice('Copy the link below and send it to an editor for review.')
        }
        return
      }
      await sharing.save(photo, next)
      setPhotos(await sharing.list())
      choose(photo.id)
      setNotice('Changes saved.')
    })
  }
  const choosing = !!active && !busy
  const account = (
    <Access
      key={role}
      error={error}
      role={role}
      busy={busy}
      enter={(key) =>
        run(async () => {
          const session = await sharing.enter(key)
          if (chosen && draft)
            setEdit({ page, photo: active?.photo ?? chosen, draft: { ...draft, ...(await sharing.details(chosen)) } })
          setRole(session.role)
        })
      }
      leave={() =>
        run(async () => {
          await sharing.leave()
          setRole('viewer')
          setEdit(undefined)
          setLink('')
        })
      }
    />
  )
  const actions = canEdit && (
    <Upload
      busy={busy}
      upload={(file) =>
        run(async () => {
          const row = await sharing.upload(file)
          setPhotos(await sharing.list())
          setHere(undefined)
          choose(row.id)
          setNotice('Photo published. Edit it to add its position.')
        })
      }
    />
  )
  const sidebar = (
    <MapSidebarShell
      title="Campus photo map"
      icon={Images}
      className={MAP_SIDEBAR_CLASS}
      subtitle="UNBC · Where each photo was taken"
      back={
        chosen && (
          <Button variant="ghost" size="icon-xs" aria-label="Back to photos" onClick={() => choose()}>
            <ArrowLeft />
          </Button>
        )
      }
    >
      {error && <InlineAlert tone="warning">{error}</InlineAlert>}
      {notice && (
        <p role="status" className="px-3 py-2 text-sm">
          {notice}
        </p>
      )}
      {link && (
        <SidebarSection>
          <FormField label="Proposal link" htmlFor="proposal-link">
            <input
              id="proposal-link"
              className={FORM_INPUT_CLASS}
              readOnly
              value={link}
              onFocus={(event) => event.target.select()}
            />
          </FormField>
        </SidebarSection>
      )}
      {!photos ? (
        <p role="status" className="p-3">
          Reading the photos…
        </p>
      ) : chosen ? (
        <>
          <SidebarSection className="space-y-2">
            <div className="flex items-center gap-2 text-sm">
              <Button
                size="icon-xs"
                variant="outline"
                aria-label="Photo before"
                disabled={at <= 0 || busy}
                onClick={() => choose(listed[at - 1].id)}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon-xs"
                variant="outline"
                aria-label="Next photo"
                disabled={at < 0 || at === listed.length - 1 || busy}
                onClick={() => choose(listed[at + 1].id)}
              >
                <ChevronRight />
              </Button>
              {chosen.name}
              {chosen.pano ? ' · 360°' : ''}
              {chosen.level ? ' · ' + levelName(chosen.level) : ''}
            </div>
            <img className="max-h-60 w-full rounded-md object-contain" src={large(chosen.id)} alt={chosen.name} />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setModel(true)}>
                {chosen.pano ? 'Open panorama' : 'Photo and model'}
              </Button>
              {!active && (
                <Button size="sm" disabled={busy} onClick={() => begin(chosen, proposed)}>
                  {canEdit ? (proposed ? 'Review and edit' : 'Edit photo') : 'Suggest perspective'}
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const url = new URL('/dev/indoor-maps', window.location.origin)
                    url.search = new URLSearchParams({ view: 'photos', photo: chosen.id }).toString()
                    await writeClipboardText(url.href)
                    setNotice('Photo link copied.')
                  })
                }
              >
                Copy photo link
              </Button>
            </div>
            {hash && !proposed && (
              <InlineAlert tone="warning">This proposal is incomplete or outside the campus.</InlineAlert>
            )}
            {proposed && (
              <p className="text-sm">
                Review perspective · {proposed.bearing}° bearing, {proposed.pitch}° tilt
                {proposed.level ? ' · ' + levelName(proposed.level) : ''}. The map previews this suggestion. The saved
                photo is unchanged.
              </p>
            )}
            {proposed && !active && (
              <Button size="sm" variant="outline" onClick={() => choose(chosen.id)}>
                Show saved position
              </Button>
            )}
          </SidebarSection>
          {active && (
            <PlaceForm
              id="shared-position"
              photo={chosen}
              answer={active}
              showTitle={canEdit}
              allowUnplaced={canEdit}
              requireDirection
              goesOn={false}
              busy={busy}
              onDraft={change}
              onSave={() => save(active.photo, active.draft)}
              lead={
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberField
                      label="Bearing (°)"
                      value={active.draft.bearing ?? 0}
                      min={0}
                      max={360}
                      precision={2}
                      disabled={busy}
                      onValueChange={(bearing) => change({ ...active.draft, bearing }, active.named)}
                    />
                    <NumberField
                      label="Tilt (°)"
                      value={active.draft.pitch ?? 0}
                      min={-90}
                      max={90}
                      precision={2}
                      disabled={busy}
                      onValueChange={(pitch) => change({ ...active.draft, pitch }, active.named)}
                    />
                  </div>
                  {canEdit && (
                    <FormField label="Building" htmlFor="shared-building">
                      <input
                        id="shared-building"
                        className={FORM_INPUT_CLASS}
                        disabled={busy}
                        maxLength={240}
                        value={active.draft.building ?? ''}
                        onChange={(event) => change({ ...active.draft, building: event.target.value }, active.named)}
                      />
                    </FormField>
                  )}
                  {!canEdit && (
                    <p className="text-xs text-muted-foreground">
                      Send a link to an editor to review your suggestion. Only an editor can save it.
                    </p>
                  )}
                </>
              }
            >
              <Button size="sm" type="submit" disabled={busy || (!canEdit && !active.draft.at)}>
                {canEdit ? 'Save changes' : 'Copy proposal link'}
              </Button>
              <Button size="sm" type="button" variant="outline" disabled={busy} onClick={() => choose(chosen.id)}>
                Cancel
              </Button>
            </PlaceForm>
          )}
          {actions}
          {role === 'manager' && !active && (
            <SidebarSection>
              <ConfirmRemoveButton
                label="Remove photo"
                disabled={busy}
                question={'Remove ' + chosen.name + ' from the library?'}
                detail="It will disappear from the public map. A recovery copy stays on the private server."
                onConfirm={() =>
                  run(async () => {
                    await sharing.remove(chosen)
                    setPhotos(await sharing.list())
                    choose()
                    setNotice('Photo removed.')
                  })
                }
              >
                Remove photo
              </ConfirmRemoveButton>
            </SidebarSection>
          )}
        </>
      ) : (
        <>
          {params.has('photo') && <InlineAlert tone="warning">That photo is no longer available.</InlineAlert>}
          {actions}
          {!here && (
            <PhotoFilters
              photos={photos}
              walks={empty}
              walk=""
              filter={filter}
              colouring={colouring}
              colours={colours}
              counted={colouring === 'side' ? passed : onSides(passed, hidden)}
              hidden={hidden}
              onHidden={setHidden}
              onWalk={none}
              onFilter={setFilter}
              onColouring={setColouring}
            />
          )}
          <PhotoList
            shown={listed}
            here={!!here}
            urls={urls}
            colouring={colouring}
            colours={colours}
            last={last ?? ''}
            alike={() => false}
            onChoose={choose}
            onShowAll={() => {
              setHere(undefined)
              setFilter(noFilter)
              setHidden({})
            }}
          />
        </>
      )}
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      desktopSidebarWidth={340}
      sidebar={sidebar}
      mobilePeekTitle={chosen?.name ?? 'Campus photo map'}
      mobilePeekSubtitle={active ? 'Tap the map where it was taken' : listed.length.toLocaleString() + ' photos'}
      mobileInitialSheetState="collapsed"
      mobileSnapTo={model ? 'collapsed' : chosen || here ? 'half' : undefined}
      mobileSnapKey={[chosen?.id, here?.[0], active?.draft.at?.lat, active?.draft.at?.lng, model].join(' ')}
      onMobileSheetStateChange={(state) => setHalf(state === 'half')}
    >
      {account}
      <div className="absolute inset-0 flex flex-col">
        {model && preview && (
          <Suspense fallback={<p role="status">Opening the model…</p>}>
            <PhotoModel
              photos={photos ?? empty}
              ground={ground}
              beside={{
                photo: preview,
                sharedUrl: large(preview.id),
                url: urls.get(preview.id),
                urls,
                place: 'window',
                locked: !choosing,
                editing: choosing,
                correction,
                marking: { open: false },
                onMarking: none,
                around: empty,
                onOpen: choose,
                onHint: none,
                onStand: none,
                onClose: () => setModel(false),
                onTurn: ({ bearing, pitch }) => {
                  if (active) change({ ...active.draft, bearing, pitch: pitch ?? active.draft.pitch }, active.named)
                },
              }}
            />
          </Suspense>
        )}
        <div className="relative min-h-0 flex-1">
          <PhotoLibraryMap
            photos={active ? empty : shown}
            walks={empty}
            things={empty}
            urls={urls}
            colouring={colours}
            showSeen={false}
            chosen={preview}
            named={active?.named?.id}
            shots={empty}
            onShot={none}
            picking={choosing ? { what: 'photo' } : undefined}
            locked={!choosing}
            here={here?.[0]}
            half={half}
            onChoose={(ids) => {
              setHere(ids.length > 1 ? ids : undefined)
              choose(ids.length === 1 ? ids[0] : undefined)
            }}
            onChooseThing={none}
            onPlaceThing={none}
            onLine={none}
            onPlace={(point) => {
              if (active) change({ ...movedTo(active.draft, point, site), building: active.draft.building })
            }}
            onTurn={(bearing) => {
              if (active) change({ ...active.draft, bearing }, active.named)
            }}
          />
        </div>
      </div>
    </MapSectionLayout>
  )
}
