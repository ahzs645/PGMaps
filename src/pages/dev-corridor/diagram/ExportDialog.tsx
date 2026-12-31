import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownToLine, FileImage, RotateCcw, Share2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { DocumentTitleField } from '@/components/ui/document-title-field'
import { PicturePreview } from '@/components/ui/picture-preview'
import { PdfPages } from '@/components/ui/pdf-pages'
import { CopyImageButton } from '@/components/ui/copy-image-button'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { downloadBlob } from '@/lib/download'
import { useElementSize } from '@/hooks/useElementSize'
import { errorText, type Diagram } from './useDiagram'
import { Hint } from './Fields'
import { defaults, dimensions, formats, isGeometry, schedule, type Options } from './export/options'
import { Controls } from './export/Controls'
import { preview, produce, type Output } from './export/produce'

type Review = Output & { url?: string }
/** Web Share needs a fresh user gesture, even if rendering took several minutes. */
function shareable(output: Output | null) {
  if (!output || typeof navigator.canShare !== 'function' || typeof navigator.share !== 'function') return
  try {
    const file = new File([output.blob], output.name, { type: output.blob.type })
    if (navigator.canShare({ files: [file] })) return file
  } catch {
    // A browser may allow sharing links but reject files in this context.
  }
}

function review(file: Output): Review {
  const { type } = file.blob
  return type.startsWith('image/') || type.startsWith('video/')
    ? { ...file, url: URL.createObjectURL(file.blob) }
    : file
}
function Result({ result }: { result: Review }) {
  const { url } = result
  if (result.blob.type === 'application/pdf')
    return <PdfPages source={result.blob} title="Diagram PDF" className="sd-file-viewer" />
  if (url && result.blob.type.startsWith('image/'))
    return <PicturePreview src={url} open={result.blob} title="Site diagram" className="sd-file-viewer" />
  if (url && result.blob.type.startsWith('video/'))
    return <video src={url} aria-label="Site recording" controls muted playsInline />
  return <p>{result.info}</p>
}
export function ExportDialog({ d }: { d: Diagram }) {
  const mode = d.modal === 'board' ? 'board' : 'export'
  const [o, configure] = useState<Options>(() => defaults(d.p, mode))
  const [root, mount] = useState<HTMLDivElement | null>(null)
  const { width } = useElementSize(root)
  const [output, present] = useState<Review | null>(null)
  const [downloaded, markDownloaded] = useState(false)
  const shareFile = useMemo(() => shareable(output), [output])
  const [sample, picture] = useState<Review | null>(null)
  const [amount, progress] = useState<number | null>(null)
  const [error, fail] = useState('')
  const action = useRef<AbortController | null>(null)
  const [viewport] = useState(() => ({
    width: d.viewer.current?.width ?? 1200,
    height: d.viewer.current?.height ?? 800,
  }))
  const { p } = d
  const { width: w, height: h } = dimensions(o, viewport)
  const count = schedule(p, o).length
  const model = isGeometry(o.format)
  const prepareShare =
    !output && !model && typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
  const busy = amount !== null
  const usesSlots =
    o.layout === 'composite' ||
    o.layout === 'sequence' ||
    o.layout === 'seasons' ||
    (o.layout === 'frame' && o.batch && !model && o.format !== 'video')
  const invalid = !count
    ? 'Choose at least one month.'
    : model && !Object.values(o.layers).some(Boolean)
      ? 'Choose at least one visible layer.'
      : o.format === 'video' && o.cycle && o.start >= o.end
        ? 'Choose an end hour later than the start hour.'
        : usesSlots && new Set(o.times).size < o.times.length
          ? 'Choose distinct time slots.'
          : ''
  function clear() {
    present(null)
    markDownloaded(false)
    picture(null)
    fail('')
  }
  function settings(change: Partial<Options>) {
    clear()
    configure((old) => ({ ...old, ...change }))
  }
  useEffect(() => () => action.current?.abort(), [])
  async function build(mode: 'preview' | 'file' | 'copy') {
    if (mode !== 'preview' && output) return output
    const view = d.viewer.current
    if (!view || action.current) throw Error('A diagram render is already in progress.')
    const abort = new AbortController()
    action.current = abort
    progress(0)
    fail('')
    markDownloaded(false)
    const source = d.source.data.source
    try {
      if (mode === 'preview') {
        const blob = await preview(view, p, source, o, abort.signal)
        abort.signal.throwIfAborted()
        const file = { name: 'preview.png', blob, info: 'First sheet' }
        picture(review(file))
        present(null)
        return file
      }
      const file = await produce(view, p, source, o, abort.signal, progress)
      abort.signal.throwIfAborted()
      present(review(file))
      picture(null)
      return file
    } catch (error) {
      if (!abort.signal.aborted) fail(errorText(error))
      throw error
    } finally {
      action.current = null
      progress(null)
    }
  }
  async function share() {
    if (!shareFile) {
      const file = await build('file').catch(() => null)
      if (file && !shareable(file)) fail('This device cannot share that file. You can still download it.')
      return
    }
    fail('')
    try {
      await navigator.share({ files: [shareFile] })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        fail('The device could not share this file. Try again or use Download.')
    }
  }
  const shown = output ?? sample
  // The dialog creates the URL after a user action. A remount of the preview must not revoke it.
  const shownUrl = shown?.url
  useEffect(
    () => () => {
      // A large preview can still be starting its image request when a download closes the dialog.
      if (shownUrl) window.setTimeout(() => URL.revokeObjectURL(shownUrl), 2000)
    },
    [shownUrl],
  )
  function close() {
    if (busy) action.current?.abort()
    else d.dialog(null)
  }
  const footer = (
    <div className="sd-export-footer">
      <div>
        {busy ? (
          <span role="status">Rendering {Math.round((amount ?? 0) * 100)}%</span>
        ) : (
          <span role="status">
            {output
              ? output.info + ' · ' + (output.blob.size / 1048576).toFixed(2) + ' MB'
              : model
                ? 'Local coordinates'
                : count + ' ' + (count === 1 ? 'output' : 'outputs') + ' · ' + w + ' × ' + h + ' px'}
          </span>
        )}
        {(invalid || error) && <p role="alert">{invalid || error}</p>}
      </div>
      <div className="sd-buttons">
        {busy ? (
          <Button size="sm" variant="outline" onClick={close}>
            Cancel export
          </Button>
        ) : (
          <>
            {output && (
              <SaveAsButton
                size="sm"
                variant="outline"
                suggestedName={output.name}
                fileType={{
                  extension: output.name.split('.').at(-1)!,
                  mime: output.blob.type,
                  description: 'Site diagram',
                }}
                content={() => output.blob}
              />
            )}
            {!invalid && o.format === 'png' && count === 1 && (
              <CopyImageButton size="sm" variant="outline" png={async () => (await build('copy')).blob} />
            )}
            {!invalid && (prepareShare || shareFile) && (
              <Button size="sm" variant="outline" onClick={() => void share()}>
                <Share2 /> {shareFile ? 'Share file' : 'Prepare to share'}
              </Button>
            )}
            <Button
              size="sm"
              disabled={!!invalid}
              onClick={() =>
                void build('file')
                  .then((file) => {
                    downloadBlob(file.blob, file.name)
                    markDownloaded(true)
                  })
                  .catch(() => {})
              }
            >
              <ArrowDownToLine />
              {downloaded ? 'Download again' : 'Download ' + formats[o.format]}
            </Button>
          </>
        )}
      </div>
    </div>
  )
  return (
    <DialogShell
      title="Export diagram"
      size="xl"
      subtitle="Use the current camera for every frame."
      footer={footer}
      onClose={close}
    >
      <div ref={mount} className="sd-export-layout" data-split={width > 735}>
        <fieldset disabled={busy} className="sd-dialog sd-export-controls">
          {(o.layout !== 'frame' || o.format === 'pdf') && (
            <DocumentTitleField
              value={p.title}
              follows={p.name}
              printedOn="Presentation sheet heading and PDF title."
              onChange={(title) => {
                clear()
                d.patch({ title }, 'title')
              }}
            />
          )}
          <Controls d={d} o={o} set={settings} />
          <Button size="sm" variant="ghost" onClick={() => settings(defaults(p, mode))}>
            <RotateCcw /> Reset export settings
          </Button>
        </fieldset>
        <div className="sd-review">
          {shown ? (
            <Result result={shown} />
          ) : (
            <div className="sd-preview-empty">
              <FileImage size={32} strokeWidth={1.4} />
              <strong>{model ? '3D model' : 'First frame'}</strong>
              {model ? (
                <Hint>
                  The model uses the visible geometry of this study. Select layers and download to open in your
                  modelling software.
                </Hint>
              ) : (
                <Hint>Preview the current framing and annotations before rendering at full resolution.</Hint>
              )}
            </div>
          )}
          {!model && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !!invalid}
              onClick={() => void build('preview').catch(() => {})}
            >
              Build preview
            </Button>
          )}
        </div>
      </div>
    </DialogShell>
  )
}
