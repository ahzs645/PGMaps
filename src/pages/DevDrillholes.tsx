import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { FolderOpen, MapPin, ScanText, Trash2, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import type { PickedFile } from '@/components/ui/picked-files'
import { packageBytes, PackageError, readPackage, type DrillholePackage } from '@/lib/drillholes/package'
import { dropPackage, keepPackage, keptPackage } from '@/lib/drillholes/packageStore'
import { useSetUrlParams } from '@/hooks/useUrlState'
import { MOST_WELLS } from '@/lib/drillholes/publicWells'
import { readSites, type Site } from '@/lib/drillholes/sites'
import { Explorer } from './dev-drillholes/Explorer'
import { PackageGate } from './dev-drillholes/PackageGate'

const AreaDialog = lazy(() => import('./dev-drillholes/AreaDialog'))
const ScanDialog = lazy(() => import('./dev-drillholes/ScanDialog'))
const StreamedCatalog = lazy(() => import('./dev-drillholes/StreamedCatalog'))
const NativeTrackPreview = lazy(() => import('./dev-drillholes/NativeTrackPreview'))

interface Opened {
  version: number
  /** What it is, where it is not the person's own package. */
  made: string | null
  bytes: Uint8Array
  data: DrillholePackage
  sites: Site[]
}

const madeOn = new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium', timeZone: 'UTC' })
const madeLabel = (made: string | null) => {
  const time = made ? Date.parse(made) : NaN
  return Number.isNaN(time) ? 'Your data package' : `Data package of ${madeOn.format(time)}`
}
const reasonFor = (error: unknown) =>
  error instanceof PackageError ? error.message : 'The package could not be read. Try choosing it again.'

const open = (bytes: Uint8Array, version: number, made: string | null = null): Opened => {
  const data = readPackage(bytes)
  return { data, sites: readSites(data), bytes, version, made }
}

/** The BC drillhole explorer, on a data package the person opens (docs/drillhole-explorer.md). */
export default function DevDrillholes() {
  const [opened, setOpened] = useState<Opened | null>(null)
  const [status, setStatus] = useState<'checking' | 'idle' | 'reading'>('checking')
  const [problem, setProblem] = useState<string | null>(null)
  const [streamed, setStreamed] = useState(false)
  const [native, setNative] = useState(false)
  const setParams = useSetUrlParams()
  const [picking, setPicking] = useState<'area' | 'scan' | null>(null)
  /** The person's own package, to go back to from anything opened over it. */
  const [own, setOwn] = useState<Opened | null>(null)
  /** The newest request to open or remove; an older one that finishes late changes nothing. */
  const turn = useRef(0)

  useEffect(() => {
    const mine = ++turn.current
    const settle = (next: Opened | null, reason: string | null) => {
      if (turn.current !== mine) return
      setOpened(next)
      setOwn(next)
      setProblem(reason)
      setStatus('idle')
    }
    keptPackage().then(
      (bytes) => {
        try {
          settle(bytes && open(bytes, mine), null)
        } catch (error) {
          settle(null, reasonFor(error))
        }
      },
      // Storage is shut (a private window): the package is opened by hand.
      () => settle(null, null),
    )
  }, [])

  const load = useCallback(async (files: PickedFile[]) => {
    if (!files.length) return
    const mine = ++turn.current
    setStatus('reading')
    setProblem(null)
    try {
      const bytes = await packageBytes(files)
      const next = open(bytes, mine)
      if (turn.current !== mine) return
      setOpened(next)
      setOwn(next)
      setStatus('idle')
      await keepPackage(bytes).catch(() => {
        if (turn.current === mine)
          setProblem('This browser could not keep the package. Open it again on your next visit.')
      })
    } catch (error) {
      if (turn.current !== mine) return
      setProblem(reasonFor(error))
      setStatus('idle')
    }
  }, [])

  const remove = async () => {
    turn.current += 1
    try {
      await dropPackage()
      setOpened(null)
      setOwn(null)
      setProblem(null)
    } catch {
      setProblem('This browser could not remove the package. Clear it under the site’s storage settings.')
    }
  }

  // Not kept: it is read again in seconds, and must not take the place of the person's own package.
  const openMade = (bytes: Uint8Array, made: string) => {
    const mine = ++turn.current
    const next = open(bytes, mine, made)
    setOpened(next)
    // Straight to the ground: on the map they are one dot in BC.
    setParams({ view: null, check: null, hole: next.sites.find(({ view }) => view === 'holes')?.id ?? null })
    setPicking(null)
    setProblem(null)
    setStatus('idle')
  }
  const backToOwn = () => {
    setOpened(own)
    setParams({ hole: null })
  }
  const dialogs: ReactNode = picking && (
    <Suspense fallback={null}>
      {picking === 'area' ? (
        <AreaDialog
          onClose={() => setPicking(null)}
          onOpen={(bytes, wells) => openMade(bytes, `${Math.min(MOST_WELLS, wells)} public water wells`)}
        />
      ) : (
        <ScanDialog
          onClose={() => setPicking(null)}
          onOpen={(bytes, holes) => openMade(bytes, `${holes} scanned ${holes === 1 ? 'log' : 'logs'}`)}
        />
      )}
    </Suspense>
  )

  if (native)
    return (
      <Suspense fallback={<p className="p-6 text-sm">Opening native track preview…</p>}>
        <NativeTrackPreview onClose={() => setNative(false)} />
      </Suspense>
    )

  if (streamed)
    return (
      <Suspense fallback={<p className="p-6 text-sm">Opening streamed catalog preview…</p>}>
        <StreamedCatalog onClose={() => setStreamed(false)} />
      </Suspense>
    )

  if (!opened) {
    if (status === 'checking') return <p className="p-6 text-sm text-muted-foreground">Opening the drillhole data…</p>
    return (
      <>
        <PackageGate
          busy={status === 'reading'}
          error={problem}
          onFiles={(files) => void load(files)}
          onError={() => setProblem(reasonFor(null))}
          onArea={() => setPicking('area')}
          onScan={() => setPicking('scan')}
          onStreamed={() => setStreamed(true)}
          onNative={() => setNative(true)}
        />
        {dialogs}
      </>
    )
  }
  return (
    <>
      <Explorer
        key={opened.version}
        bytes={opened.bytes}
        data={opened.data}
        sites={opened.sites}
        aside={
          <>
            {problem ? (
              <p role="alert" className="text-xs text-danger">
                {problem}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">{opened.made ?? madeLabel(opened.data.made)}</p>
            )}
            <FileButton
              label="Drillhole data package file"
              accept=".zip,application/zip"
              size="xs"
              disabled={status === 'reading'}
              onFiles={(files) => void load(files.map((file) => ({ file, path: file.name })))}
            >
              <FolderOpen className="mr-1 size-3.5" aria-hidden />
              Open another
            </FileButton>
            <Button type="button" variant="outline" size="xs" onClick={() => setPicking('area')}>
              <MapPin className="mr-1 size-3.5" aria-hidden />
              Public wells
            </Button>
            <Button type="button" variant="outline" size="xs" onClick={() => setPicking('scan')}>
              <ScanText className="mr-1 size-3.5" aria-hidden />
              Scanned log
            </Button>
            {opened.made === null ? (
              <Button type="button" variant="ghost" size="xs" onClick={() => void remove()}>
                <Trash2 className="mr-1 size-3.5" aria-hidden />
                Remove
              </Button>
            ) : (
              <Button type="button" variant="ghost" size="xs" onClick={backToOwn}>
                <Undo2 className="mr-1 size-3.5" aria-hidden />
                {own ? 'Back to your package' : 'Close'}
              </Button>
            )}
          </>
        }
      />
      {dialogs}
    </>
  )
}
