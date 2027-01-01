import { useMemo, useRef, useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { printSheetHtml, type PaperFormat } from '@pgmaps/geo-toolkit/export'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { downloadText } from '@/lib/download'
import { Scene } from './Scene'
import { Section } from './Section'
import { distance, number, type StreetProfile } from './profile'
import { papers, streetDrawing, streetSheet, type Orientation, type PrintableView } from './sheet'
import type { Piece } from './model'

const ink = '#193f53'

function Dimension({
  x,
  y,
  mm,
  label,
  vertical = false,
}: {
  x: number
  y: number
  mm: number
  label: string
  vertical?: boolean
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${vertical ? 90 : 0})`}>
      <path d={`M0 0H${mm} M0 -1.1V1.1 M${mm} -1.1V1.1`} fill="none" stroke={ink} strokeWidth=".22" />
      <text x={mm / 2} y={vertical ? -1.8 : 4} textAnchor="middle" fontSize="3">
        {label}
      </text>
    </g>
  )
}

interface SheetProps {
  view: PrintableView
  profile: StreetProfile
  model: Piece[]
  station: number
  people: boolean
  atCut: boolean
  onClose: () => void
}

export function PrintSheet({ view, profile, model, station, people, atCut, onClose }: SheetProps) {
  const svg = useRef<SVGSVGElement>(null)
  const printFrame = useRef<HTMLIFrameElement>(null)
  const drawing = useMemo(() => streetDrawing(view, profile, model), [view, profile, model])
  const [format, setFormat] = useState<PaperFormat>('A3')
  const [orientation, setOrientation] = useState<Orientation>(
    drawing.widthM > drawing.heightM ? 'landscape' : 'portrait',
  )
  const [requested, setRequested] = useState(0)
  const [error, setError] = useState('')
  const { page, scales, columns, labels, legendY, used } = streetSheet(profile, drawing, format, orientation)
  const best = scales.find((s) => s.fits)
  // A paper change must never silently substitute a different manual ratio.
  const scale = requested === 0 ? best : scales.find((s) => s.fits && s.denominator === requested)
  const { widthMm: width, heightMm: height } = page
  const title = view === 'plan' ? 'Street plan' : atCut ? 'Section at cut' : 'Typical section'
  const letters = Array.from(profile.name)
  const limit = Math.floor((width - 90) / 5)
  const name = letters.length > limit ? letters.slice(0, limit - 1).join('') + '…' : profile.name

  function output(action: 'save' | 'print') {
    if (!svg.current || !scale) return
    setError('')
    try {
      const source = new XMLSerializer().serializeToString(svg.current)
      const html = printSheetHtml(`${profile.name} · ${title} · 1:${scale.denominator}`, page, [source])
      if (action === 'save') {
        downloadText(html, `street-${view}-${format}-1-${scale.denominator}.html`, 'text/html;charset=utf-8')
        return
      }
      const frame = printFrame.current
      if (!frame) throw Error('Save the sheet and open it in your browser to print.')
      frame.onload = () => {
        try {
          if (!frame.contentWindow || !frame.contentDocument?.images[0]?.naturalWidth) throw Error()
          frame.contentWindow.print()
        } catch {
          setError('Printing is unavailable here. Save the sheet and open it in a browser to print.')
        }
      }
      frame.srcdoc = html
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the print sheet.')
    }
  }

  return (
    <DialogShell
      title="Print to scale"
      closeLabel="Close print preview"
      onClose={onClose}
      size="xl"
      bodyClassName="space-y-3"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" size="sm" disabled={!scale} onClick={() => output('save')}>
            <Download />
            Save HTML
          </Button>
          <Button size="sm" disabled={!scale} onClick={() => output('print')}>
            <Printer />
            Print or save PDF
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <SelectField label="Paper" value={format} onChange={(e) => setFormat(e.target.value as PaperFormat)}>
          {papers.map((size) => (
            <option key={size}>{size}</option>
          ))}
        </SelectField>
        <SelectField
          label="Orientation"
          value={orientation}
          onChange={(e) => setOrientation(e.target.value as Orientation)}
        >
          <option value="landscape">Landscape</option>
          <option value="portrait">Portrait</option>
        </SelectField>
        <SelectField
          label="Drawing scale"
          fieldClassName="col-span-2 sm:col-span-1"
          value={requested}
          onChange={(e) => setRequested(Number(e.target.value))}
        >
          <option value="0">{best ? `Largest that fits · 1:${best.denominator}` : 'No compatible scale'}</option>
          {scales.map(({ denominator, fits }) => (
            <option key={denominator} value={denominator} disabled={!fits}>
              1:{denominator}
              {!fits && ' · Too large'}
            </option>
          ))}
        </SelectField>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        Screen zoom does not set the print scale. Print the full colour drawing at 100% on {format} {orientation} paper
        ({width} × {height} mm). Turn off page fitting, margins, headers and footers. Check the scale bar before
        measuring.
      </p>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {!scale ? (
        <InlineAlert tone="warning">
          {requested > 0 && `The drawing at 1:${requested} is too large for this page. `}
          {best ? `Choose 1:${best.denominator} or a larger sheet.` : 'Choose a larger page or change orientation.'}
        </InlineAlert>
      ) : (
        <svg
          ref={svg}
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label={`${profile.name} · ${title} · 1:${scale.denominator}`}
          width="100%"
          viewBox={`0 0 ${width} ${height}`}
          fontFamily="Arial,sans-serif"
          fill={ink}
          data-street-sheet={view}
        >
          <rect width={width} height={height} fill="#fff" />
          <rect x="9" y="9" width={width - 18} height={height - 18} stroke={ink} strokeWidth=".35" fill="none" />
          <text x="14" y="16" fontSize="2.7" letterSpacing=".4" fontWeight="700">
            PGMAPS · URBAN STUDIO
          </text>
          <text x="14" y="23" fontSize="5.4" fontWeight="700">
            {name}
          </text>
          <text x="14" y="29" fontSize="2.8">
            {title} · {distance(used)} occupied · {distance(profile.width)} right-of-way · Cut at {distance(station)}
          </text>
          <g transform={`translate(${width - 14} 0)`} textAnchor="end">
            <text y="17" fontSize="4" fontWeight="700">
              {format} · 1:{scale.denominator}
            </text>
            <text y="23" fontSize="2.8">
              {scale.scaleBar.label} · {number(scale.scaleBar.widthMm)} mm on paper
            </text>
            <rect x={-scale.scaleBar.widthMm} y="25" width={scale.scaleBar.widthMm} height="2.2" fill={ink} />
            <rect
              x={-scale.scaleBar.widthMm / 2}
              y="25.3"
              width={scale.scaleBar.widthMm / 2 - 0.3}
              height="1.6"
              fill="white"
            />
          </g>
          <path d={`M9 32H${width - 9} M9 ${legendY}H${width - 9}`} stroke={ink} strokeWidth=".25" />
          <svg x={scale.x} y={scale.y} width={scale.widthMm} height={scale.heightMm} overflow="hidden">
            {view === 'section' ? (
              <Section profile={profile} model={model} selected={-1} station={station} people={people} atCut={atCut} />
            ) : (
              <Scene
                profile={profile}
                model={model}
                selected={-1}
                station={station}
                view="plan"
                projected={drawing.projected}
                corner={0}
                observer="pedestrian"
              />
            )}
          </svg>
          {view === 'plan' && (
            <>
              <Dimension
                x={scale.x - drawing.xMin * scale.mmPerMetre}
                y={scale.y + scale.heightMm + 2}
                mm={profile.length * scale.mmPerMetre}
                label={distance(profile.length)}
              />
              <Dimension
                x={scale.x + scale.widthMm + 2}
                y={scale.y - drawing.yMin * scale.mmPerMetre}
                mm={used * scale.mmPerMetre}
                label={distance(used)}
                vertical
              />
            </>
          )}
          <text x="14" y={legendY + 5} fontSize="2.7" fontWeight="700" letterSpacing=".3">
            {view === 'section' ? 'ZONES FROM LEFT TO RIGHT' : 'ZONES FROM TOP TO BOTTOM'}
            {profile.utilities.length > 0 && ' · UTILITIES'}
          </text>
          {labels.map((item, i) => (
            <g
              key={i}
              transform={`translate(${14 + ((i % columns) * (width - 28)) / columns} ${legendY + 9 + Math.floor(i / columns) * 6})`}
            >
              {i < profile.bands.length ? (
                <rect width="4" height="3" fill={item.color} stroke={ink} strokeWidth=".1" />
              ) : (
                <circle cx="2" cy="1.5" r="1.5" fill={item.color} />
              )}
              <text x="6" y="2.55" fontSize="2.75">
                {item.label}
              </text>
            </g>
          ))}
          <text x="14" y={height - 13} fontSize="2.55">
            Concept only · Dimensions in metres · Check the printed bar before measuring
          </text>
          <text x={width - 14} y={height - 13} fontSize="2.55" textAnchor="end">
            Print at 100% · No page fitting
          </text>
        </svg>
      )}
      <iframe
        title="Street print document"
        ref={printFrame}
        tabIndex={-1}
        aria-hidden="true"
        sandbox="allow-same-origin allow-modals"
        className="fixed -left-[12000px] top-0 size-px border-0"
      />
    </DialogShell>
  )
}
