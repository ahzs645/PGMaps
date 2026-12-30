import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { DashboardFrame } from '@/components/ui/dashboard-workspace'
import { FileDropField } from '@/components/ui/file-drop-field'
import type { PickedFile } from '@/components/ui/picked-files'

/** What the page shows until a data package is open: the site itself has no drillhole data. */
export function PackageGate({
  busy,
  error,
  onFiles,
  onError,
  onArea,
  onScan,
  onStreamed,
  onNative,
}: {
  busy: boolean
  error: string | null
  onFiles: (files: PickedFile[]) => void
  onError: () => void
  /** Opens an area of public water wells in place of a package. */
  onArea: () => void
  /** Reads holes off scanned logs. */
  onScan: () => void
  onStreamed?: () => void
  onNative?: () => void
}) {
  const [params] = useSearchParams()
  return (
    <DashboardFrame className="items-center md:pt-16">
      <section aria-labelledby="drillhole-gate" className="w-full max-w-lg rounded-xl border bg-card p-6">
        <h1 id="drillhole-gate" className="text-lg font-semibold">
          BC drillhole explorer
        </h1>
        <p className="mt-2 text-sm">
          {params.get('check') === '1'
            ? 'Open your package to compare estimates at 25, 50 and 100 m against measured assays. The checks start automatically.'
            : 'Pick a hole on the map or in the table to open its 3D view and log. Use Interpolation checks to compare estimates across the package.'}
        </p>
        <p className="mt-2 text-sm">
          Choose <strong className="font-medium">bc-drillholes-package.zip</strong>, or its folder if your browser
          unzipped it.
        </p>
        <FileDropField
          label="Drillhole data package"
          accept=".zip,application/zip"
          multiple={false}
          filesLabel="Open data package"
          folderLabel="Open folder"
          dropHint={busy ? 'Reading the package…' : 'or drop it here'}
          disabled={busy}
          onFiles={onFiles}
          onError={onError}
          className="mt-4 p-4"
        />
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4 text-sm">
          <p>No package? Use the public water wells of any part of BC, or read typed logs from a scan.</p>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onArea}>
            Choose an area
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onScan}>
            Read a scanned log
          </Button>
          {onNative && (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onNative}>
              Preview native depth tracks
            </Button>
          )}
          {onStreamed && (
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onStreamed}>
              Preview a streamed catalog
            </Button>
          )}
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          The package is read on this device and kept in this browser for next time. Nothing is uploaded. PGMaps does
          not include the data, because the Province has not confirmed that it may be republished.
        </p>
      </section>
    </DashboardFrame>
  )
}
