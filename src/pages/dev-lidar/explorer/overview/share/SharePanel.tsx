import { useState } from 'react'
import { ArrowRight, Check, Copy, Download, Share2 } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { KeyValueRows } from '@/components/ui/map-panels'
import { downloadText } from '@/lib/download'
import { cn } from '@/lib/utils'
import { NAZKO, type Cloud } from '../../cloud'
import { SURFACES } from '../../sceneData'
import { TILE_METRICS } from '../../tileMetrics'
import type { SavedPanel } from '../../panelSession'
import { comparisons, comparisonProduct } from '../../viewChoices'
import type { SceneController } from '../../useScene'
import { num } from '../../viewState'
import { isRevelstoke } from '../related/surveys'
import { MAX_CODE, shareView, validateViewCode } from './shareView'

interface Props {
  c: SceneController
  link: () => string
  saved?: { name: SavedPanel; code: string }
  onClose: () => void
  canEmbed: boolean
  onNavigate: (hash: string) => void
}

function sourceRequirement(cloud: Cloud) {
  if (cloud.local?.potree) return 'To restore, open the same Potree folder and load the same points.'
  if (cloud.local)
    return 'To restore, open the same LAS or LAZ with the same import settings. A code cannot identify a local file.'
  if (cloud.id === NAZKO || isRevelstoke(cloud.id))
    return 'To restore, open this survey in PGMaps. Attach the matching .pgmaps file if needed.'
  return 'To restore, select this inventory core in the same PGMaps explorer.'
}

function Scope({ c, section }: Pick<Props, 'c'> & { section: boolean }) {
  const { cloud, s, picked, camera } = c
  const tiles = s.mode === 'tiles'
  const display = () => {
    if (tiles) return 'Tile ' + s.tile + ' · ' + TILE_METRICS.find((m) => m.key === s.metric)?.label
    if (s.mode === 'voxels') return s.cell + ' m voxels · Return count'
    if (s.mode === 'surface') {
      const name = SURFACES[s.surface]
      return (
        (s.flat || s.surface === 'count' ? 'Flat' : 'Relief') +
        ' · ' +
        (cloud.local && !cloud.local.normalized ? name.replace('height', 'Z above minimum') : name)
      )
    }
    return (section ? 'Cross-section' : 'Points') + ' · ' + c.channel.label
  }
  return (
    <KeyValueRows
      className="rounded-lg bg-muted px-3 py-2.5"
      valueMaxWidth="max-w-[67%]"
      rows={[
        { label: 'View', value: display() },
        !tiles && {
          label: 'Camera',
          value: (s.fit ? 'Fit to selection' : 'Plot extent') + ' · ' + num(camera.zoom, 3) + '×',
        },
        !tiles && { label: 'Filtered returns', value: num(c.selection.rows.length) + ' of ' + num(cloud.ids.length) },
        picked !== null && { label: 'Selected return', value: '#' + cloud.ids[picked] },
        s.filters.segment !== null && {
          label: 'Segment',
          value: '#' + s.filters.segment + (cloud.local ? '' : ' · ' + c.model.label),
        },
      ]}
    />
  )
}

function Restore({ c, onNavigate, onClose }: Pick<Props, 'c' | 'onNavigate' | 'onClose'>) {
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  return (
    <details className="border-t pt-3">
      <summary className="cursor-pointer py-1 text-sm font-medium">Open a view code</summary>
      <form
        className="mt-2 space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          const result = validateViewCode(c.cloud, input)
          if ('error' in result) return setError(result.error)
          onClose()
          onNavigate(result.hash)
        }}
      >
        <FormField label="Paste the code for this plot" error={error || undefined}>
          <textarea
            rows={3}
            placeholder="#v=1&plot=…"
            className={FORM_INPUT_CLASS + ' font-mono'}
            value={input}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            maxLength={MAX_CODE + 1}
            onChange={(e) => {
              setInput(e.currentTarget.value)
              setError('')
            }}
          />
        </FormField>
        <Button type="submit" size="sm" touchSize="default" disabled={!input.trim()}>
          Open view <ArrowRight aria-hidden />
        </Button>
      </form>
    </details>
  )
}

function ShareText({
  title,
  text,
  action,
  hash,
  url,
}: {
  title: string
  text: string
  action: string
  hash?: string
  url?: string | null
}) {
  const [message, setMessage] = useState('')
  async function share() {
    if (!url) return
    try {
      setMessage('')
      await navigator.share({ title: 'PGMaps LiDAR explorer', url })
    } catch (e) {
      if (!(e instanceof Error && e.name === 'AbortError'))
        setMessage('Device sharing is unavailable. Copy the link instead.')
    }
  }
  return (
    <div className="space-y-2">
      <FormField label={title} labelClassName="font-medium text-foreground">
        <textarea
          readOnly
          value={text}
          rows={3}
          spellCheck={false}
          onFocus={(e) => e.currentTarget.select()}
          className={cn(FORM_INPUT_CLASS, 'select-all break-all font-mono text-xs leading-5 md:text-xs')}
        />
      </FormField>
      <div className="flex flex-wrap gap-2">
        <CopyButton
          text={text}
          className={cn(buttonVariants({ size: 'sm' }), 'bg-teal-700 text-white hover:bg-teal-800 touch:h-10')}
          copiedLabel={
            <>
              <Check aria-hidden /> Copied
            </>
          }
          onResult={({ copied }) => setMessage(copied ? '' : 'Select the text above and copy it manually.')}
        >
          <Copy aria-hidden /> {action}
        </CopyButton>
        {hash && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            touchSize="default"
            onClick={() => {
              try {
                downloadText(hash, 'pgmaps-view.txt')
                setMessage('To restore, paste the saved text under “Open a view code”.')
              } catch {
                setMessage('The file could not be saved. Copy the text above instead.')
              }
            }}
          >
            <Download aria-hidden /> Save code
          </Button>
        )}
        {url && typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
          <Button type="button" size="sm" variant="outline" touchSize="default" onClick={() => void share()}>
            <Share2 aria-hidden /> Share…
          </Button>
        )}
      </div>
      {message && (
        <p role="status" className="text-muted-foreground">
          {message}
        </p>
      )}
    </div>
  )
}

const coverage = {
  counts: 'The code keeps the source voxel display, count and height filters, sample overlay and camera.',
  rasters:
    'The code keeps native layers and their display settings. Imported files and cell inspections stay on this device.',
  dates: 'The code opens this comparison. Its camera, measurements and selections stay on this device.',
}

export function SharePanel({ c, link, canEmbed, onClose, onNavigate, saved }: Props) {
  const { cloud } = c
  const code = c.share() + (saved ? '&panel=' + saved.name + saved.code : '')
  const view = shareView(cloud, code, link, canEmbed)
  const boundary = !!c.boundary && c.s.mode !== 'tiles'
  const label = cloud.local
    ? cloud.local.potree
      ? 'Local Potree folder'
      : 'Local LAS or LAZ'
    : cloud.label + (isRevelstoke(cloud.id) ? ' · ' + cloud.id : '')
  return (
    <PanelDialog
      title="Share current view"
      subtitle={label + (cloud.detailTile ? ' · Tile ' + cloud.detailTile : '')}
      size="md"
      onClose={onClose}
      onOpenEffect={() => undefined}
      bodyClassName="space-y-4 text-xs leading-relaxed"
    >
      {saved ? (
        <KeyValueRows
          className="rounded-lg bg-muted px-3 py-2.5"
          valueMaxWidth="max-w-[67%]"
          rows={[
            {
              label: 'View',
              value:
                saved.name === 'dates' ? 'Compare dates' : saved.name === 'rasters' ? 'Raster layers' : 'Source voxels',
            },
            saved.name === 'rasters' && {
              label: 'Above them',
              value: c.shownKinds.length ? c.shownKinds.join(', ') : 'No other layers',
            },
            saved.name === 'dates' && { label: 'Product', value: comparisons[comparisonProduct(code)][0] },
          ]}
        />
      ) : (
        <Scope c={c} section={'hash' in view && view.hash.endsWith('&panel=section')} />
      )}
      {boundary ? (
        <p role="alert">
          Clear the local boundary before sharing or opening a view. To keep the current selection, export its filtered
          returns.
        </p>
      ) : 'error' in view ? (
        <p role="alert">This view cannot be saved. {view.error}</p>
      ) : (
        <>
          <p className="text-muted-foreground">
            {view.url
              ? saved
                ? 'Anyone with the link can open this inventory core.'
                : 'Anyone with this link can open the inventory core with your camera, colours, filters and selected return.'
              : sourceRequirement(cloud) +
                ' Choose Share view, then Open a view code.' +
                (saved
                  ? ''
                  : ' The code stores settings, filters and any selected return ID. Files and paths stay private.')}
            {saved && ' ' + coverage[saved.name]}
            {c.s.sheet === 'orthophoto' &&
              ' The local orthophoto stays on this device. The restored view shows the points. Attach the image again in Scene layers.'}
            {(c.ruler || c.selectedCell !== null) && ' Ruler marks and highlighted grid cells stay in this session.'}
          </p>
          <ShareText
            title={view.url ? 'View link' : 'Portable view code'}
            action={view.url ? 'Copy link' : 'Copy code'}
            text={view.url ?? view.hash}
            hash={view.hash}
            url={view.url}
          />
          {view.embed && (
            <details className="border-t pt-3">
              <summary className="cursor-pointer py-1 text-sm font-medium">Embed on a website</summary>
              <div className="mt-2">
                <ShareText title="HTML for an interactive view" text={view.embed} action="Copy embed code" />
              </div>
            </details>
          )}
        </>
      )}
      {!boundary && <Restore c={c} onNavigate={onNavigate} onClose={onClose} />}
    </PanelDialog>
  )
}
