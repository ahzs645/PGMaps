import { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Download, FileArchive, FileText, Smartphone } from 'lucide-react'
import { encode } from 'uqr'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadBlob, downloadText } from '@/lib/download'
import { useRead } from '@/lib/state/web/hooks'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { formats, filename, exportPlate, modelCredits, creditsText, modelPackage, type Format } from './export'
import type { Plate } from './model'
import { scaleText } from './catalogue'
import { placementAtom } from './state/web'
import { place } from './placement'

function CreditFile({ plate, format }: { plate: Plate; format: Format }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={() =>
        downloadText(creditsText(plate, format), filename(plate, format) + '.credits.txt', 'text/plain;charset=utf-8')
      }
    >
      <FileText /> Credits (TXT)
    </Button>
  )
}

export function ExportDialog({ plate, close }: { plate: Plate; close: () => void }) {
  const [format, choose] = useState<Format>('glb')
  const [pending, setPending] = useState<'model' | 'package' | null>(null)
  const [failed, setFailed] = useState(false)
  const name = filename(plate, format)
  async function take(action: 'model' | 'package') {
    setPending(action)
    setFailed(false)
    try {
      if (action === 'package') downloadBlob(await modelPackage(plate, format), name + '.zip')
      else downloadBlob(await exportPlate(plate, format), name)
    } catch {
      setFailed(true)
    } finally {
      setPending(null)
    }
  }
  return (
    <DialogShell title="Download tabletop model" subtitle={name} theme="dark" size="md" onClose={close}>
      <div className="tt-dialog">
        <SegmentedControl<Format>
          label="Model format"
          value={format}
          options={[
            { value: 'glb', label: 'GLB' },
            { value: 'usdz', label: 'USDZ' },
          ]}
          onChange={(choice) => {
            if (!pending) {
              choose(choice)
              setFailed(false)
            }
          }}
        />
        <p>
          {format === 'glb'
            ? 'Binary glTF for 3D tools and compatible phones. Source details travel in the model metadata.'
            : 'Apple Quick Look opens the USDZ file. Its credits are separate. Share the ZIP to keep both files together.'}
        </p>
        <p className="[overflow-wrap:anywhere]">
          {scaleText(plate.subject.id)} scale in metres ·{' '}
          {plate.vertical === 1 ? 'True height' : 'Height ×' + plate.vertical} · {modelCredits(plate).credit}
        </p>
        {plate.subject.kind === 'mine' && (
          <p>
            Downloads and AR include the base elevation model. Comparison surveys, imagery and map layers stay in this
            viewer.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => take('model')} disabled={!!pending}>
            <Download />
            {pending === 'model' ? 'Preparing…' : 'Download ' + format.toUpperCase()}
          </Button>
          <SaveAsButton
            key={format}
            size="sm"
            disabled={!!pending}
            suggestedName={name}
            fileType={formats[format]}
            content={() => exportPlate(plate, format)}
          />
          <Button size="sm" variant="outline" onClick={() => take('package')} disabled={!!pending}>
            <FileArchive /> {pending === 'package' ? 'Preparing ZIP…' : 'Model + credits (ZIP)'}
          </Button>
          <CreditFile plate={plate} format={format} />
        </div>
        {failed && <p role="alert">The model could not be exported. Try again or select the other format.</p>}
      </div>
    </DialogShell>
  )
}

export function modelLinkNote(url: string) {
  const host = new URL(url).hostname
  const local =
    /^127(?:\.\d+){3}$/.test(host) ||
    host.endsWith('.localhost') ||
    ['localhost', '[::1]', '0.0.0.0', '[::]'].includes(host)
  return local
    ? 'This QR code links to a local preview on this computer only.'
    : 'The QR code links to the selected model. Your phone needs access to this address.'
}

export function Code({ url }: { url: string }) {
  const qr = useMemo(() => encode(url, { border: 4, ecc: 'M' }), [url])
  const d = qr.data.map((row, y) => row.map((v, x) => (v ? 'M' + x + ' ' + y + 'h1v1h-1Z' : '')).join('')).join('')
  return (
    <svg
      role="img"
      aria-label="QR code for this model"
      viewBox={'0 0 ' + qr.size + ' ' + qr.size}
      shapeRendering="crispEdges"
    >
      <rect width="100%" height="100%" fill="white" />
      <path d={d} fill="#000" />
    </svg>
  )
}

export function Placement({ plate, url }: { plate: Plate; url: string }) {
  const { data } = useRead(placementAtom(null))
  const compact = useMediaQuery('(max-width: 760px)')
  const [asset, setAsset] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const overlay = useRef<HTMLDivElement>(null)
  const exit = useRef<(() => void) | null>(null)
  useEffect(() => {
    const node = overlay.current!
    const stopTap = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('button')) e.preventDefault()
    }
    node.addEventListener('beforexrselect', stopTap)
    return () => {
      node.removeEventListener('beforexrselect', stopTap)
      exit.current?.()
    }
  }, [])
  useEffect(
    () => () => {
      if (asset) URL.revokeObjectURL(asset)
    },
    [asset],
  )
  async function start() {
    setBusy(true)
    setFailed(false)
    try {
      if (data === 'quick-look') {
        const model = await exportPlate(plate, 'usdz')
        if (overlay.current) setAsset(URL.createObjectURL(model))
        setBusy(false)
      } else if (data === 'webxr') {
        exit.current = place(plate, overlay.current!, (bad) => {
          setBusy(false)
          setFailed(bad)
        })
      }
    } catch {
      setBusy(false)
      setFailed(true)
    }
  }
  const ready = data === 'webxr' || data === 'quick-look'
  return (
    <div className="tt-phone" data-available={ready}>
      <div ref={overlay} className="tt-overlay">
        <span role="status">Aim at a level surface and hold steady</span>
        <Button size="sm" onClick={() => exit.current?.()}>
          Exit AR
        </Button>
      </div>
      {!ready && !compact && <Code url={url} />}
      <div>
        {ready ? (
          <>
            {asset ? (
              <a
                rel="ar"
                aria-label="Open in Quick Look"
                className="tt-quicklook"
                href={asset + '#allowsContentScaling=0'}
              >
                <img
                  width="18"
                  height="18"
                  alt=""
                  src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 18 18'%3E%3Cpath d='M1 5 9 1 17 5V13L9 17 1 13ZM1 5 9 9 17 5M9 9V17' fill='none' stroke='%23aff5ff'/%3E%3C/svg%3E"
                />
              </a>
            ) : (
              <Button variant="outline" size="sm" disabled={busy} onClick={start}>
                <Box />
                {busy ? 'Starting…' : data === 'quick-look' ? 'Prepare for AR' : 'Place in AR'}
              </Button>
            )}
            <p>
              {data === 'webxr'
                ? 'Allow camera access. Aim at a level table and hold steady. Only the centre is detected. Check the outline fits, then tap to place or move.'
                : 'Open the model in Quick Look to place it on a flat surface.'}
            </p>
            {plate.subject.kind === 'mine' && <p>AR shows the elevation model without map layers or charts.</p>}
            {asset && <CreditFile plate={plate} format="usdz" />}
          </>
        ) : compact ? (
          <>
            <strong>
              <Smartphone size={15} /> AR is unavailable here
            </strong>
            <p>
              Placement needs Apple Quick Look or mobile WebXR with surface detection over HTTPS. You can still orbit
              and download the model.
            </p>
          </>
        ) : (
          <>
            <strong>
              <Smartphone size={15} /> Model link
            </strong>
            <p>{modelLinkNote(url)}</p>
            <p>AR needs mobile WebXR or Apple Quick Look.</p>
          </>
        )}
        {failed && (
          <p role="alert">AR could not start. Check camera permission and surface detection, or download the model.</p>
        )}
      </div>
    </div>
  )
}
