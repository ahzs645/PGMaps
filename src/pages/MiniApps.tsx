import { useEffect, useState } from 'react'
import { Link, useHref, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Atom } from 'effect/reactivity'
import { ArrowRight, Map as MapIcon, PackageOpen, Route as RouteIcon } from 'lucide-react'
import { DefaultMapButton } from '@/components/map/mini-apps/DefaultMapButton'
import { useSavedMaps } from '@/components/map/mini-apps/savedMaps'
import { useImportReview } from '@/components/map/mini-apps/useImportReview'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { CopyButton } from '@/components/ui/copy-button'
import { Button, buttonVariants } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FileDropField } from '@/components/ui/file-drop-field'
import { FormField, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { formatBytes } from '@/lib/format'
import { miniMapLinkPrompt } from '@/lib/mapApps/miniMapImport'
import { MAX_MINI_APP_BYTES, validMiniMapId } from '@/lib/mapApps/miniApp'
import { driveNotice, isDriveLink, miniMapLink } from '@/lib/mapApps/miniMapDownload'
import { SHARE_FRAGMENT } from '@/lib/share/envelope'
import { SITE_CONFIG } from '@/lib/siteConfig'
import { failureText, lastRead } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { tripProgress } from '@/lib/trips/model'
import { isTripSiteAddress } from '@/lib/trips/site'
import { useTrips } from '@/lib/trips/web/useTrips'
import { PackageMap } from './mini-apps/PackageMap'
import { openAtom, removeAtom } from './mini-apps/state/web'

/** The fragment of a pasted share link (a trip or a list): it opens at `/s`, with nothing to download. */
function shareFragment(url: string) {
  const at = url.indexOf(SHARE_FRAGMENT)
  return at < 0 ? undefined : url.slice(at).trim()
}

function mapLink(url: string) {
  if (shareFragment(url) || isTripSiteAddress(url)) return undefined
  try {
    return new URL(miniMapLink(url, import.meta.env.DEV).url)
  } catch {
    return undefined
  }
}

function Library({ initial, packageId, savedKey }: { initial: string; packageId?: string; savedKey?: number }) {
  const navigate = useNavigate()
  const pagePath = useHref('/mini-maps')
  const sharedLink = mapLink(initial)
  const [url, setUrl] = useState('')
  const [fileError, setFileError] = useState(
    initial && !sharedLink ? 'Enter a direct HTTPS link to a mini map ZIP.' : '',
  )
  const { maps: saved, preferred, error: storageError } = useSavedMaps()
  const { trips } = useTrips()
  const { review, prompt } = useImportReview<number>(preferred)
  const [opened, open] = useOwnedRun(openAtom)
  const [removed, remove] = useOwnedRun(removeAtom)
  // Only a choice made in this browser can open a local saved copy. Never
  // interpret a link parameter as an id in another person's library.
  useEffect(() => {
    if (savedKey !== undefined) open({ key: savedKey })
  }, [open, savedKey])
  function cancel() {
    open(Atom.Reset)
    if (sharedLink || savedKey !== undefined) navigate('/mini-maps', { replace: true })
  }
  const { data: app, error: switchError } = lastRead(opened)
  if (app)
    return (
      <PackageMap
        key={app.key ?? 'temporary'}
        app={app}
        maps={saved}
        switching={opened.waiting}
        switchError={switchError}
        onSwitch={(key, view) => open({ key, view })}
        close={cancel}
      />
    )
  const error =
    fileError || failureText(opened, 'Could not open this ZIP.') || failureText(removed, 'Could not remove this copy.')
  const busy = opened.waiting || removed.waiting
  const matched = packageId && saved.find((entry) => entry.packageId === packageId)
  const shared = sharedLink && miniMapLinkPrompt(sharedLink, matched ? matched.title : undefined)
  const link = sharedLink ?? mapLink(url)
  const query = link
    ? '?url=' + encodeURIComponent(link.href) + (sharedLink && packageId ? '&id=' + packageId : '')
    : ''
  const fieldScheme = import.meta.env.DEV ? 'pgmaps-field-dev' : 'pgmaps-field'
  const shareButtons = link && (
    <div className="flex flex-wrap gap-2">
      <CopyButton
        key={query}
        className={buttonVariants({ size: 'sm', variant: 'outline' })}
        text={new URL(pagePath + query, window.location.origin).href}
      >
        Copy map link
      </CopyButton>
      <Button asChild variant="outline" size="sm">
        <a href={fieldScheme + '://mini-map' + query}>Open in Field</a>
      </Button>
    </div>
  )
  return (
    <section className="mx-auto max-w-2xl pgmaps-toolbar-inset pb-12 pt-[var(--pgmaps-toolbar-top)] md:pt-12">
      <div className="mb-6 flex items-center gap-3">
        <div className="rounded-xl bg-primary/10 p-3 text-primary">
          <PackageOpen aria-hidden />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Mini maps</h1>
          <p className="text-sm text-muted-foreground">Open a shared map with its layers and legend.</p>
        </div>
      </div>
      <div className="space-y-4 rounded-xl border bg-card p-4 shadow-sm sm:p-6">
        {shared && sharedLink ? (
          !busy && (
            <Dialog
              open
              onOpenChange={(next) => {
                if (!next) cancel()
              }}
            >
              <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>{shared.title}</DialogTitle>
                  <DialogDescription>{shared.description}</DialogDescription>
                </DialogHeader>
                <div className="flex min-w-0 items-center gap-3 rounded-lg bg-muted p-3">
                  <PackageOpen className="size-5 shrink-0 text-primary" aria-hidden />
                  <div className="min-w-0 break-all text-sm">
                    <p className="font-medium">{shared.filename}</p>
                    <p className="text-muted-foreground">{shared.host}</p>
                  </div>
                </div>
                {error && (
                  <p role="alert" className="text-sm text-danger">
                    {error}
                  </p>
                )}
                {shareButtons}
                <DialogFooter>
                  <Button variant="ghost" onClick={cancel}>
                    Cancel
                  </Button>
                  <Button onClick={() => open({ url: sharedLink.href, expectedId: packageId, review })}>
                    {shared.action}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )
        ) : (
          <>
            <FileDropField
              label="Mini map ZIP"
              filesLabel="Open ZIP"
              accept=".zip,application/zip"
              multiple={false}
              disabled={busy}
              dropHint="or drop a PGMaps ZIP here"
              className="justify-center bg-muted/30 py-5"
              onError={() => setFileError('Could not read this file. Use Open ZIP to choose it again.')}
              onFiles={(files) => {
                if (files.length !== 1) return setFileError('Choose one ZIP at a time.')
                setFileError('')
                open({ file: files[0].file, review })
              }}
            />
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                setFileError('')
                const share = shareFragment(url)
                if (share) return navigate({ pathname: SITE_CONFIG.sharePath, hash: share })
                if (isTripSiteAddress(url)) return navigate('/trips', { state: { tripSite: url } })
                open({ url, review })
              }}
            >
              <FormField className="min-w-36 flex-1" label="Package link">
                <input
                  className={FORM_INPUT_CLASS}
                  inputMode="url"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  disabled={busy}
                  placeholder="ZIP, Google Drive, trip or site link"
                />
              </FormField>
              {url.trim() && (
                <Button type="submit" size="field" disabled={busy}>
                  Open link <ArrowRight />
                </Button>
              )}
            </form>
            {link && (
              <div className="space-y-2">
                <p className="break-all text-sm">
                  {isDriveLink(link) ? (
                    driveNotice
                  ) : (
                    <>
                      Open link downloads the ZIP from <strong>{link.host}</strong>.
                    </>
                  )}
                </p>
                {shareButtons}
              </div>
            )}
          </>
        )}
        {prompt && (
          <Dialog
            open
            onOpenChange={(next) => {
              if (!next) cancel()
            }}
          >
            <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
              <DialogHeader>
                <DialogTitle>{prompt.title}</DialogTitle>
                <DialogDescription>{prompt.description}</DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                <div>
                  <p className="mb-1 text-xs text-muted-foreground">Importing</p>
                  <p className="break-words font-medium">{prompt.incoming}</p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">
                    {prompt.saved.length > 1 ? 'Choose the saved copy' : 'Saved in this browser'}
                  </p>
                  {prompt.saved.map((item) =>
                    prompt.saved.length === 1 ? (
                      <p key={item.key} className="break-words">
                        {item.label}
                      </p>
                    ) : (
                      <Button
                        key={item.key}
                        className="h-auto w-full justify-start whitespace-normal break-words text-left"
                        variant={item.selected ? 'secondary' : 'outline'}
                        aria-pressed={item.selected}
                        onClick={item.select}
                      >
                        {item.selected && '✓ '}
                        {item.label}
                      </Button>
                    ),
                  )}
                </div>
                {!!prompt.changes.length && (
                  <ul aria-label="Layer changes" className="space-y-1 rounded-lg bg-muted p-3">
                    {prompt.changes.map((change, index) => (
                      <li key={index} className="break-words">
                        {change}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <DialogFooter>
                <Button variant="ghost" onClick={cancel}>
                  Cancel
                </Button>
                {!prompt.identical && (
                  <Button variant="outline" onClick={prompt.keep}>
                    Keep both
                  </Button>
                )}
                <Button onClick={prompt.confirm}>{prompt.update ?? 'Open saved map'}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
        {opened.waiting && !prompt && (
          <div role="status" className="flex items-center justify-between text-sm">
            Opening map…{' '}
            <Button size="sm" variant="outline" onClick={cancel}>
              Cancel
            </Button>
          </div>
        )}
        {error && !shared && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          Up to {formatBytes(MAX_MINI_APP_BYTES, { digits: 0 })}. Maps are saved in this browser. Files you choose stay
          on your device. The basemap uses an internet connection.
        </p>
      </div>
      {storageError && (
        <p role="status" className="mt-4 text-sm">
          {storageError}
        </p>
      )}
      <div className="mb-2 mt-7 flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">Trips</h2>
        <Link to="/trips" className="text-sm font-medium text-primary hover:underline">
          Plan a trip
        </Link>
      </div>
      {trips?.length ? (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {trips.map((trip) => {
            const { stops, done } = tripProgress(trip)
            return (
              <li key={trip.id}>
                <Link
                  to={'/trips?trip=' + trip.id}
                  className="flex min-w-0 items-center gap-3 p-4 hover:bg-muted focus-visible:outline-offset-[-2px]"
                >
                  <RouteIcon aria-hidden className="size-5 shrink-0 text-primary" />
                  <span className="flex-1 truncate text-sm font-medium">{trip.name || 'Untitled trip'}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {done} of {stops} done
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Days and stops on a map, shared as a link others can add to.</p>
      )}
      {!!saved?.length && (
        <>
          <h2 className="mb-2 mt-7 text-base font-semibold">Saved in this browser</h2>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card">
            {saved.map((entry) => (
              <li key={entry.key} className="flex items-center gap-2 pr-3">
                <button
                  disabled={busy}
                  className="flex min-w-0 flex-1 items-center gap-3 p-4 text-left hover:bg-muted focus-visible:outline-offset-[-2px]"
                  onClick={() => {
                    setFileError('')
                    open({ key: entry.key })
                  }}
                >
                  <MapIcon aria-hidden className="size-5 shrink-0 text-primary" />
                  <span className="flex-1 truncate text-sm font-medium">{entry.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {entry.revision && 'Rev. ' + entry.revision + ' · '}
                    {formatBytes(entry.size)}
                  </span>
                </button>
                <DefaultMapButton choice={entry.key} title={entry.title} selected={preferred === entry.key} />
                <ConfirmRemoveButton
                  label={'Remove ' + entry.title}
                  question={'Remove ' + entry.title + '?'}
                  detail="Only this browser’s saved copy will be removed."
                  onConfirm={() => remove(entry.key)}
                  disabled={busy}
                />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

export default function MiniApps() {
  const location = useLocation()
  const [params] = useSearchParams()
  const initial = params.get('url') ?? ''
  const key = location.state?.savedMiniMap
  const savedKey = !params.has('url') && Number.isSafeInteger(key) && key > 0 ? key : undefined
  const id = params.get('id')
  // The optional package ID can suggest an update. Only the confirmed ZIP can prove a match.
  return (
    <ToolState key={location.key}>
      <Library initial={initial} packageId={validMiniMapId(id) ? id : undefined} savedKey={savedKey} />
    </ToolState>
  )
}
