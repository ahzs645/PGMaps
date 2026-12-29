/**
 * The workshop's map packages: other illustrated maps, each a ZIP (`mapPackage.ts`) imported from
 * the reader's own computer and kept in this browser only. The open one runs in a sealed frame.
 */
import { useEffect, useRef, useState } from 'react'
import { Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { MAP_PACKAGE_SANDBOX, mapPackageDocument, readMapPackage } from '@/lib/illustratedMap/mapPackage'
import {
  deleteMapPackage,
  listMapPackages,
  mapPackageHtml,
  saveMapPackage,
  type StoredMapPackage,
} from '@/lib/illustratedMap/mapPackageStore'

/** The packages in this browser and the open one, its page as a URL for the frame. */
export function useMapPackages(active: boolean) {
  const [packages, setPackages] = useState<StoredMapPackage[]>([])
  const [selected, setSelected] = useState('')
  const [page, setPage] = useState<{ id: string; url: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (!active) return
    let current = true
    listMapPackages().then(
      (found) => {
        if (!current) return
        setPackages(found)
        setSelected((id) => id || (found[0]?.id ?? ''))
      },
      () => current && setStatus({ kind: 'error', text: 'This browser does not let the page keep map packages.' }),
    )
    return () => {
      current = false
    }
  }, [active])

  useEffect(() => {
    if (!active || !selected) return
    let url = ''
    let current = true
    mapPackageHtml(selected).then(
      (html) => {
        if (!current) return
        if (!html) return setStatus({ kind: 'error', text: 'This package’s map is no longer in this browser.' })
        url = URL.createObjectURL(html)
        setPage({ id: selected, url })
      },
      () => current && setStatus({ kind: 'error', text: 'The map could not be read from this browser.' }),
    )
    return () => {
      current = false
      setPage(null)
      if (url) URL.revokeObjectURL(url)
    }
  }, [active, selected])

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setStatus(null)
    try {
      await work()
    } catch (error) {
      setStatus({ kind: 'error', text: (error as Error).message })
    } finally {
      setBusy(false)
    }
  }
  const importPackage = (file: File) =>
    run(async () => {
      const { info, html } = await readMapPackage(new Uint8Array(await file.arrayBuffer()))
      const id = info.sha256.slice(0, 16)
      await saveMapPackage(
        { id, name: info.name, info, savedAt: new Date().toISOString() },
        new Blob(mapPackageDocument(html), { type: 'text/html' }),
      )
      setPackages(await listMapPackages())
      setSelected(id)
      setStatus({ kind: 'info', text: `Imported ${info.name}. It is kept in this browser only.` })
    })
  const remove = () =>
    run(async () => {
      await deleteMapPackage(selected)
      const left = await listMapPackages()
      setPackages(left)
      setSelected(left[0]?.id ?? '')
    })
  return {
    packages,
    open: packages.find(({ id }) => id === selected),
    page: page?.id === selected ? page : null,
    busy,
    status,
    choose: setSelected,
    importPackage,
    remove,
  }
}
export type MapPackages = ReturnType<typeof useMapPackages>

function ImportButton({ packages }: { packages: MapPackages }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        aria-label="Map package ZIP"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void packages.importPackage(file)
        }}
      />
      <Button type="button" size="sm" variant="outline" disabled={packages.busy} onClick={() => input.current?.click()}>
        <Upload className="h-4 w-4" aria-hidden />
        {packages.busy ? 'Working…' : 'Import package'}
      </Button>
    </>
  )
}

export function MapPackageControls({ packages }: { packages: MapPackages }) {
  const { open, status } = packages
  return (
    <div className="space-y-4">
      <p className="text-xs leading-5 text-muted-foreground">
        Other illustrated maps, each a ZIP from your own computer. A package stays in this browser: nothing is uploaded,
        and nobody else sees it here. It runs sealed off from this site and the internet.
      </p>
      {packages.packages.length > 0 && (
        <SelectField
          label="Map package"
          value={open?.id ?? ''}
          disabled={packages.busy}
          onChange={(event) => packages.choose(event.target.value)}
        >
          {packages.packages.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SelectField>
      )}
      <div className="flex flex-wrap gap-2">
        <ImportButton packages={packages} />
        {open && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={packages.busy}
            onClick={() => void packages.remove()}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
            Remove
          </Button>
        )}
      </div>
      {status && (
        <p
          role={status.kind === 'error' ? 'alert' : 'status'}
          className={`text-xs ${status.kind === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {status.text}
        </p>
      )}
      {open?.info.description && <p className="text-xs leading-5">{open.info.description}</p>}
      {open?.info.credits && <p className="text-xs leading-5 text-muted-foreground">{open.info.credits}</p>}
    </div>
  )
}

export function MapPackageView({ packages }: { packages: MapPackages }) {
  const { open, page } = packages
  if (open && page)
    return (
      <iframe
        key={page.url}
        title={open.name}
        src={page.url}
        sandbox={MAP_PACKAGE_SANDBOX}
        referrerPolicy="no-referrer"
        className="block w-full border-0"
        // Clear of the phone's sheet: the map's own controls are often along its foot.
        style={{ height: 'calc(100% - min(65%, var(--map-mobile-sheet-visible-height, 0px)))' }}
      />
    )
  if (open)
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Opening {open.name}…
      </p>
    )
  return (
    <div className="grid h-full place-items-center p-6">
      <div className="max-w-sm space-y-3 text-center">
        <p className="text-sm text-muted-foreground">No map package in this browser yet. Import one to open it here.</p>
        <ImportButton packages={packages} />
      </div>
    </div>
  )
}
