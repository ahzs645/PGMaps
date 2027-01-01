import { FolderOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { formatBytes, formatNumber } from '@/lib/format'
import type { RegionView } from '../state/web/regional'
import { blockAvailable } from './regional'

export function RegionalPanel({
  view,
  blocked,
  reading,
  error,
  active,
  onFolder,
  onPick,
  onStream,
  onFit,
  onCancel,
  onClear,
}: {
  view: RegionView | null
  blocked: boolean
  reading: boolean
  error?: string
  active?: string
  onFolder: (files: File[]) => void
  onPick: (key: string) => void
  onStream: () => void
  onFit: () => void
  onCancel: () => void
  onClear: () => void
}) {
  const region = view?.region
  const index = region?.index
  const selected = index?.files.find((b) => b.file === view?.selected)
  const available = region && 'files' in region.source ? region.source.files.size : undefined
  const missing = selected && region && !blockAvailable(region, selected)
  return (
    <SidebarSection title="Regional COPC" subtitle="PDAL or Rust block index">
      <div className="space-y-3 text-xs leading-5">
        <p className="text-muted-foreground">
          Choose the folder with index.json and its blocks, or connect an HTTPS index above. Pick a cell on the map or
          choose it below.
        </p>
        <div className="flex flex-wrap gap-2">
          <FileButton
            size="sm"
            variant="outline"
            label="Choose COPC folder"
            multiple
            disabled={blocked}
            inputProps={{ ...({ webkitdirectory: '' } as object) }}
            onFiles={onFolder}
          >
            <FolderOpen aria-hidden="true" />
            Choose COPC folder
          </FileButton>
          {reading && (
            <Button size="sm" variant="ghost" onClick={onCancel}>
              Cancel read
            </Button>
          )}
          {view && (
            <Button size="sm" variant="ghost" disabled={blocked} onClick={onClear}>
              Close index
            </Button>
          )}
        </div>
        {reading && <InlineAlert loading>Checking regional metadata…</InlineAlert>}
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        {region && index && selected && (
          <>
            <KeyValueRows
              rows={[
                { label: 'Indexed blocks', value: formatNumber(index.files.length) + ' · ' + index.blockSize + ' m' },
                { label: 'Indexed points', value: formatNumber(index.points) },
                { label: 'Source sheets', value: formatNumber(index.sources) },
                available !== undefined && {
                  label: 'Files present',
                  value: formatNumber(available) + ' of ' + formatNumber(index.files.length),
                },
              ]}
            />
            {available !== undefined && available < index.files.length && (
              <InlineAlert tone="warning">
                Grey cells have no local file. Reopen the complete folder to include them.
              </InlineAlert>
            )}
            <SelectField
              label="COPC block"
              value={selected.file}
              onChange={(e) => onPick(e.target.value)}
              disabled={blocked}
            >
              {index.files.map((b) => (
                <option key={b.file} value={b.file}>
                  {b.file}
                  {blockAvailable(region, b) ? '' : ' · missing'}
                </option>
              ))}
            </SelectField>
            <p className="tabular-nums">
              {formatNumber(selected.points)} points · {formatBytes(selected.bytes)} · EPSG:{selected.horizontalEpsg}
            </p>
            {missing && <InlineAlert tone="warning">This file is missing from the selected folder.</InlineAlert>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={blocked || missing} onClick={onStream}>
                Stream selected block
              </Button>
              <Button size="sm" variant="outline" onClick={onFit}>
                Fit index
              </Button>
            </div>
            {active && <p className="break-all">Current point source · {active}</p>}
            <p className="text-muted-foreground">
              The viewer streams one block at a time, up to 750,000 points in view. Opening a block checks its header
              and row field. Full checksums require a separate file check.
            </p>
          </>
        )}
      </div>
    </SidebarSection>
  )
}
