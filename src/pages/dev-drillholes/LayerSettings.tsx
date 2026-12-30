import { FolderOpen } from 'lucide-react'
import { FileButton } from '@/components/ui/file-button'
import { InfoTip } from '@/components/ui/info-tip'
import { StyledSelect } from '@/components/ui/styled-select'
import { ToggleRow } from '@/components/ui/toggle-row'
import { DEEP_WELLS_URL } from '@/lib/drillholes/deepWells'
import { areDeepWells, type DeepWellsRead } from './useDeepWells'
import type { Naming } from './useStrata'

const SELECT = 'h-8 w-full rounded-md border bg-background px-2 text-xs'

export interface LayerChoices {
  naming: Naming
  onNaming: (naming: Naming) => void
  /** False where the holes are nowhere real, which has no map or deep wells. */
  located: boolean
  deep: DeepWellsRead
  onDeepFile: (file: File) => void
  reach: number
  reaches: readonly number[]
  onReach: (reach: number) => void
  /** Null where no faults are known. */
  faults: boolean | null
  onFaults: (step: boolean) => void
  /** Null without any. */
  sections: boolean | null
  onSections: (use: boolean) => void
  onSectionsFile: (file: File) => void
  sectionsProblem: string | null
  block: boolean
  onBlock: (on: boolean) => void
}

/** What the layers between holes are made from, and how they are drawn. */
export function LayerSettings({ choices }: { choices: LayerChoices }) {
  const { naming, located, deep, reach, reaches, faults, sections, sectionsProblem, block } = choices
  const far = (metres: number) => (metres >= 5000 ? `${metres / 1000} km` : `${metres.toLocaleString('en-CA')} m`)
  return (
    <>
      {located && (
        <StyledSelect
          aria-label="What the layers are"
          value={naming}
          onChange={(event) => choices.onNaming(event.target.value as Naming)}
          className={SELECT}
        >
          <option value="logs">Names in the logs</option>
          <option value="formations">Matched formations</option>
          <option value="deep">Deep oil and gas wells</option>
        </StyledSelect>
      )}
      {naming === 'deep' && !areDeepWells(deep) && (
        <div className="space-y-1.5 text-2xs text-muted-foreground">
          <p className="flex items-start justify-between gap-1">
            <span>
              Northeast BC only. Download{' '}
              <a href={DEEP_WELLS_URL} className="underline underline-offset-2">
                drill_csv.zip
              </a>{' '}
              (46 MB) from the BC Energy Regulator, then open it here.
            </span>
            <InfoTip label="About the deep wells">
              The regulator does not allow this file to be passed on, so PGMaps cannot include it. It is read on this
              device and the formation tops are kept in this browser. Nothing is uploaded.
            </InfoTip>
          </p>
          <FileButton
            label="Deep well data file"
            accept=".zip,application/zip"
            size="xs"
            disabled={deep === 'reading' || deep === 'looking'}
            onFiles={([file]) => file && choices.onDeepFile(file)}
          >
            <FolderOpen className="mr-1 size-3.5" aria-hidden />
            {deep === 'reading' ? 'Reading…' : 'Open drill_csv.zip'}
          </FileButton>
          {typeof deep === 'object' && (
            <p role="alert" className="text-danger">
              {deep.reason}
            </p>
          )}
        </div>
      )}
      <StyledSelect
        aria-label="How far layers reach from holes"
        value={String(reach)}
        onChange={(event) => choices.onReach(Number(event.target.value))}
        className={SELECT}
      >
        {reaches.map((metres) => (
          <option key={metres} value={String(metres)}>
            Within {far(metres)} of {naming === 'deep' ? 'wells' : 'holes'}
          </option>
        ))}
      </StyledSelect>
      {naming !== 'deep' && (
        <>
          {faults !== null && (
            <ToggleRow active={faults} label="Step beds at faults" onClick={() => choices.onFaults(!faults)} />
          )}
          {sections !== null ? (
            <ToggleRow active={sections} label="Use cross sections" onClick={() => choices.onSections(!sections)} />
          ) : (
            <div className="flex items-center justify-between gap-1">
              <FileButton
                label="Cross sections file"
                accept=".csv,text/csv"
                size="xs"
                onFiles={([file]) => file && choices.onSectionsFile(file)}
              >
                <FolderOpen className="mr-1 size-3.5" aria-hidden />
                Add cross sections
              </FileButton>
              <InfoTip label="About cross sections">
                A CSV of lines traced on a report’s own sections, one point in each row, in order along the line. Its
                columns are section, line, kind (top or fault), name, lon, lat and elev in metres. A top is where the
                named bed starts.
              </InfoTip>
            </div>
          )}
          {sectionsProblem && (
            <p role="alert" className="text-2xs text-danger">
              {sectionsProblem}
            </p>
          )}
        </>
      )}
      <ToggleRow active={block} label="Solid block" onClick={() => choices.onBlock(!block)} />
    </>
  )
}
