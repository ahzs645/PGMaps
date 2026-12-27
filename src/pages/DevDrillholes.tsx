import { useCallback, useEffect, useRef, useState } from 'react'
import { FolderOpen, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import type { PickedFile } from '@/components/ui/picked-files'
import { packageBytes, PackageError, readPackage, type DrillholePackage } from '@/lib/drillholes/package'
import { dropPackage, keepPackage, keptPackage } from '@/lib/drillholes/packageStore'
import { readSites, type Site } from '@/lib/drillholes/sites'
import { Explorer } from './dev-drillholes/Explorer'
import { PackageGate } from './dev-drillholes/PackageGate'

interface Opened {
  version: number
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

const open = (bytes: Uint8Array, version: number): Opened => {
  const data = readPackage(bytes)
  return { data, sites: readSites(data), bytes, version }
}

/** The BC drillhole explorer, on a data package the person opens (docs/drillhole-explorer.md). */
export default function DevDrillholes() {
  const [opened, setOpened] = useState<Opened | null>(null)
  const [status, setStatus] = useState<'checking' | 'idle' | 'reading'>('checking')
  const [problem, setProblem] = useState<string | null>(null)
  /** The newest request to open or remove; an older one that finishes late changes nothing. */
  const turn = useRef(0)

  useEffect(() => {
    const mine = ++turn.current
    const settle = (next: Opened | null, reason: string | null) => {
      if (turn.current !== mine) return
      setOpened(next)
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
      setProblem(null)
    } catch {
      setProblem('This browser could not remove the package. Clear it under the site’s storage settings.')
    }
  }

  if (!opened) {
    if (status === 'checking') return <p className="p-6 text-sm text-muted-foreground">Opening the drillhole data…</p>
    return (
      <PackageGate
        busy={status === 'reading'}
        error={problem}
        onFiles={(files) => void load(files)}
        onError={() => setProblem(reasonFor(null))}
      />
    )
  }
  return (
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
            <p className="text-xs text-muted-foreground">{madeLabel(opened.data.made)}</p>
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
          <Button type="button" variant="ghost" size="xs" onClick={() => void remove()}>
            <Trash2 className="mr-1 size-3.5" aria-hidden />
            Remove
          </Button>
        </>
      }
    />
  )
}
