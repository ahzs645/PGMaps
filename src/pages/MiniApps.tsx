import { useEffect, useState } from 'react'
import { useHref, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Atom } from 'effect/reactivity'
import { ArrowRight, Map as MapIcon, PackageOpen } from 'lucide-react'
import { DefaultMapButton } from '@/components/map/mini-apps/DefaultMapButton'
import { useSavedMaps } from '@/components/map/mini-apps/savedMaps'
import { CopyButton } from '@/components/ui/copy-button'
import { Button, buttonVariants } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FileDropField } from '@/components/ui/file-drop-field'
import { FormField, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { formatBytes } from '@/lib/format'
import { MAX_MINI_APP_BYTES, miniAppUrl } from '@/lib/mapApps/miniApp'
import { failureText, lastRead } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { PackageMap } from './mini-apps/PackageMap'
import { openAtom, removeAtom } from './mini-apps/state/web'

function mapLink(url: string) {
  try {
    return new URL(miniAppUrl(url, import.meta.env.DEV))
  } catch {
    return undefined
  }
}

function Library({ initial, savedKey }: { initial: string; savedKey?: number }) {
  const navigate = useNavigate()
  const pagePath = useHref('/mini-maps')
  const [url, setUrl] = useState(initial)
  const [fileError, setFileError] = useState('')
  const { maps: saved, preferred, error: storageError } = useSavedMaps()
  const [opened, open] = useOwnedRun(openAtom)
  const [removed, remove] = useOwnedRun(removeAtom)
  // Only a choice made in this browser can open a local saved copy. Never
  // interpret a link parameter as an id in another person's library.
  useEffect(() => {
    if (savedKey !== undefined) open({ key: savedKey })
  }, [open, savedKey])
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
        close={() => {
          if (savedKey !== undefined) navigate('/mini-maps', { replace: true })
          else open(Atom.Reset)
        }}
      />
    )
  const error =
    fileError || failureText(opened, 'Could not open this ZIP.') || failureText(removed, 'Could not remove this copy.')
  const busy = opened.waiting || removed.waiting
  const link = mapLink(url)
  const query = link ? '?url=' + encodeURIComponent(link.href) : ''
  const fieldScheme = import.meta.env.DEV ? 'pgmaps-field-dev' : 'pgmaps-field'
  return (
    <section className="mx-auto max-w-2xl px-4 pb-12 pt-[calc(env(safe-area-inset-top)+5rem)] md:pt-12">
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
            open({ file: files[0].file })
          }}
        />
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            setFileError('')
            open({ url })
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
              placeholder="https://…/map.pgmaps.zip"
            />
          </FormField>
          <Button type="submit" size="field" disabled={!url.trim() || busy}>
            Open link <ArrowRight />
          </Button>
        </form>
        {link && (
          <div className="space-y-2">
            <p className="break-all text-sm">
              Open link downloads the ZIP from <strong>{link.host}</strong>.
            </p>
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
          </div>
        )}
        {opened.waiting && (
          <div role="status" className="flex items-center justify-between text-sm">
            Opening map…{' '}
            <Button size="sm" variant="outline" onClick={() => open(Atom.Reset)}>
              Cancel
            </Button>
          </div>
        )}
        {error && (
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
                  <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(entry.size)}</span>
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
  // A link only prefills the form. Nothing is fetched until Open link is pressed.
  return (
    <ToolState key={location.key}>
      <Library initial={initial} savedKey={savedKey} />
    </ToolState>
  )
}
