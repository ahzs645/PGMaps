import { escapeHtml } from '@/lib/escapeHtml'
import { useState } from 'react'
import { useClipboardText } from '@/hooks/useClipboardText'
import { downloadBlob } from '@/lib/download'
import { Action, Choose, Color, Photo, Slider, Text, Toggle } from './fields'
import { designURL, downloadSharedDesign } from './storage'
import { type MapEditorController } from './use-map-editor'

type Device = [number, number] | null
const sizes: Record<string, Device> = { Desktop: null, Phone: [390, 844], Tablet: [768, 1024], Laptop: [1366, 768] }
const paper: Record<string, number[]> = {
  A0: [841, 1189],
  A1: [594, 841],
  A2: [420, 594],
  A3: [297, 420],
  A4: [210, 297],
}
export function Share({
  ed,
  copy,
  device,
  size,
  enter,
}: {
  ed: MapEditorController
  copy: () => void
  device: Device
  size: (v: Device) => void
  enter: () => void
}) {
  const clip = useClipboardText()
  const [qr, set] = useState<{ data: string; url: string }>()
  const [aspect, ratio] = useState('16 / 9')
  const [scale, scaleTo] = useState(100)
  const [saved, previous] = useState(false)
  const [format, saveAs] = useState('PNG')
  const [page, choose] = useState('Custom')
  const [dpi, dots] = useState('150')
  const [w, width] = useState(1600)
  const [h, height] = useState(1000)
  const [elements, include] = useState(true)
  const [busy, wait] = useState(false)
  const v = ed.doc.settings
  const doc = saved ? ed.saved : ed.doc
  const url = designURL(doc),
    embed = designURL(doc, 'embed', scale / 100)
  const html = embed
    ? '<iframe title="Interactive map" src="' +
      escapeHtml(embed) +
      '" style="border:0;width:100%;' +
      (aspect === 'Fill container' ? 'height:100%' : 'aspect-ratio:' + aspect) +
      '" loading="lazy" allowfullscreen></iframe>'
    : ''
  const [px, py] = page === 'Custom' ? [w, h] : paper[page].map((x) => Math.round((x * Number(dpi)) / 25.4))
  async function exportFile() {
    const node = ed.stageRef.current?.querySelector<HTMLElement>('.lab-map')
    if (!node) return
    if (px * py > 48000000) {
      ed.notify('This print size exceeds the browser export limit. Reduce the DPI or paper size.')
      return
    }
    wait(true)
    try {
      const { toCanvas } = await import('html-to-image')
      const map = ed.mapRef.current
      map?.triggerRepaint()
      await new Promise((done) => requestAnimationFrame(done))
      const s = Math.min(3, Math.max(px / node.clientWidth, py / node.clientHeight))
      const canvas = await toCanvas(node, {
        pixelRatio: s,
        skipFonts: true,
        filter: (el) =>
          !(
            el.classList?.contains('lab-note') ||
            el.classList?.contains('lab-no-export') ||
            el.classList?.contains('lab-instruction') ||
            el.closest?.('.maplibregl-ctrl-group') ||
            el.classList?.contains('maplibregl-control-container') ||
            el.closest?.('[data-map-control]') ||
            (!elements &&
              (el.hasAttribute?.('data-overlay') ||
                el.classList?.contains('maplibregl-marker') ||
                el.classList?.contains('lab-map-title')))
          ),
      })
      const out = document.createElement('canvas')
      out.width = px
      out.height = py
      const ctx = out.getContext('2d')!
      const factor = (Math.min(px / canvas.width, py / canvas.height) * scale) / 100
      ctx.fillStyle = ed.doc.theme.backgroundColor
      ctx.fillRect(0, 0, px, py)
      ctx.translate(px / 2, py / 2)
      ctx.scale(factor, factor)
      ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2)
      ctx.resetTransform()
      const font = Math.max(10, Math.round(px / 130))
      ctx.font = font + 'px sans-serif'
      ctx.fillStyle = '#ffffffde'
      ctx.fillRect(0, py - font * 1.6, px, font * 1.6)
      ctx.fillStyle = '#17263b'
      ctx.fillText('© OpenStreetMap contributors · © CARTO', font * 0.6, py - font * 0.42)
      if (format === 'PDF') {
        const { jsPDF } = await import('jspdf')
        const mw = (px / Number(dpi)) * 25.4,
          mh = (py / Number(dpi)) * 25.4
        const pdf = new jsPDF({ orientation: mw > mh ? 'landscape' : 'portrait', unit: 'mm', format: [mw, mh] })
        pdf.addImage(out.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, mw, mh)
        pdf.save('map.pdf')
      } else {
        const type = format.toLowerCase()
        const blob = await new Promise<Blob | null>((done) => out.toBlob(done, 'image/' + type, 0.96))
        if (!blob) throw Error()
        downloadBlob(blob, 'map.' + type)
      }
    } catch {
      ed.notify('Export failed. Check external image permissions or try a smaller size.')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="lab-stack">
      <h3>Preview</h3>
      <div className="lab-row">
        {Object.entries(sizes).map(([label, v]) => (
          <Action key={label} onClick={() => size(v)}>
            {label}
          </Action>
        ))}
      </div>
      <Slider
        label="Device width"
        min={280}
        max={2000}
        value={device?.[0] ?? 1280}
        set={(w) => size([w, device?.[1] ?? 800])}
      />
      <Slider
        label="Device height"
        min={300}
        max={2200}
        value={device?.[1] ?? 800}
        set={(h) => size([device?.[0] ?? 1280, h])}
      />
      <Action primary onClick={enter}>
        Preview device
      </Action>
      <Slider label="Content scale" unit="%" min={50} max={200} value={scale} set={scaleTo} />
      <h3>Share a snapshot</h3>
      <p className="lab-hint">
        Anyone with the link can access all included content and assets. Editing creates a separate copy. Local saves
        stay on this browser.
      </p>
      <Toggle label="Use last saved version" value={saved} set={previous} />
      {url ? (
        <>
          <input
            className="lab-select"
            readOnly
            value={url}
            aria-label="Share URL"
            onFocus={(e) => e.target.select()}
          />
          <div className="lab-row">
            <Action onClick={() => (saved ? void clip.copy(url) : copy())}>Copy link</Action>
            <Action
              onClick={async () => {
                try {
                  const qr = await import('qrcode')
                  set({ data: await qr.toDataURL(url, { width: 540, errorCorrectionLevel: 'L' }), url })
                } catch {
                  ed.notify('Too much data for a QR code. Use Copy link instead.')
                }
              }}
            >
              Create QR code
            </Action>
          </div>
          {qr?.url === url && (
            <a href={qr.data} download="pgmaps-qr.png">
              <img src={qr.data} alt="Download QR code" />
            </a>
          )}
          {embed ? (
            <>
              <Choose
                label="Embed shape"
                options={['16 / 9', '4 / 3', '1 / 1', '9 / 16', 'Fill container']}
                value={aspect}
                set={ratio}
              />

              <div className="lab-row">
                <Action onClick={() => clip.copy(html)}>Copy HTML</Action>
                <Action onClick={() => clip.copy(embed)}>Copy embed URL</Action>
              </div>
              <details className="lab-group">
                <summary>Preview embed</summary>
                <iframe
                  title="Map embed"
                  className="w-full"
                  loading="lazy"
                  style={{
                    aspectRatio: aspect === 'Fill container' ? undefined : aspect,
                    height: aspect === 'Fill container' ? 340 : undefined,
                  }}
                  src={embed}
                />
              </details>
            </>
          ) : (
            <p>The embed exceeds the link limit. Use the shorter map link above.</p>
          )}
          {clip.status === 'copied' && <span>Copied</span>}
        </>
      ) : (
        <>
          <p>This design exceeds the link size limit. Download a JSON copy to transfer it.</p>
          <Action onClick={() => downloadSharedDesign(doc)}>Download map JSON</Action>
        </>
      )}
      <details className="lab-group">
        <summary>Shared appearance</summary>
        <div className="lab-stack">
          <Text label="Shared title" value={v.shareTitle} set={(shareTitle) => ed.settings({ shareTitle })} />
          <Text label="Description" value={v.description} set={(description) => ed.settings({ description })} />
          <Photo ed={ed} label="App icon" value={v.icon} set={(icon) => ed.settings({ icon })} />
          <Photo ed={ed} label="Loading image" value={v.splash} set={(splash) => ed.settings({ splash })} />
          <Toggle label="Explore menu" value={v.menu} set={(menu) => ed.settings({ menu })} />
          <Color label="Menu text" value={v.shareColor} set={(shareColor) => ed.settings({ shareColor })} />
          <Color
            label="Menu background"
            value={v.shareBackground}
            set={(shareBackground) => ed.settings({ shareBackground })}
          />
        </div>
      </details>
      <h3>Map image or PDF</h3>
      {ed.doc.meta.template !== 'classic' ? (
        <Action onClick={() => ed.meta({ template: 'classic' })}>Switch to Classic for export</Action>
      ) : (
        <>
          <Choose label="Format" options={['PNG', 'JPEG', 'WebP', 'PDF']} value={format} set={saveAs} />
          <Choose label="Paper size" value={page} options={['Custom', ...Object.keys(paper)]} set={choose} />
          {page === 'Custom' && (
            <>
              <Slider label="Output width" value={w} min={300} max={7000} set={width} />
              <Slider label="Output height" value={h} min={300} max={7000} set={height} />
            </>
          )}
          <Choose label="DPI" value={dpi} options={['96', '150', '300']} set={dots} />
          <Toggle label="Include map elements" value={elements} set={include} />
          <Action primary disabled={busy} onClick={exportFile}>
            {busy ? 'Rendering…' : 'Export ' + format + ' · ' + px + ' × ' + py}
          </Action>
        </>
      )}
    </div>
  )
}
