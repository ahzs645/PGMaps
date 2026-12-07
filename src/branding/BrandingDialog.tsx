import { useRef, useState } from 'react'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog'
import { StyledSelect } from '../components/ui/styled-select'
import { AppearanceDialog } from '../components/layout/AppearanceDialog'
import { logoDataUrl, pdfFontProblem, type BrandRecord, type BrandSettings } from './model'
import { coloursLook } from './reportLook'
import { lookCss } from './reportLookCss'
import { removeBrand, saveBrand, saveBrandSettings } from './store'
import { useBranding } from './useBranding'
import './branding.css'

export function BrandingDialog({
  onClose,
  portalContainer,
}: {
  onClose: () => void
  portalContainer?: HTMLElement | null
}) {
  const state = useBranding()
  const [draft, setDraft] = useState<BrandSettings>(() => ({ ...state.settings }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const brand = state.brands.find((brand) => brand.key === draft.selected)
  const problem = brand ? pdfFontProblem(brand) : null
  async function perform(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The brand could not be saved.')
    } finally {
      setBusy(false)
    }
  }
  const toggle = (
    key: 'workspace' | 'help' | 'exports' | 'typography' | 'pdfFonts' | 'reportLook',
    label: string,
    disabled = false,
  ) => (
    <label className="flex items-start gap-2 py-1.5">
      <input
        type="checkbox"
        checked={draft[key]}
        disabled={busy || disabled || !brand}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
      />
      <span>{label}</span>
    </label>
  )
  if (appearanceOpen)
    return <AppearanceDialog onClose={() => setAppearanceOpen(false)} portalContainer={portalContainer} />
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto" elevated portalContainer={portalContainer}>
        <DialogHeader>
          <DialogTitle>Branding</DialogTitle>
          <DialogDescription>
            Import a Brandkit pack or consumer profile, preview it, and choose where to use it. Your project name and
            organisation stay yours.
          </DialogDescription>
        </DialogHeader>
        {(!state.ready || busy) && <p role="status">{busy ? 'Preparing the brand…' : 'Loading saved brands…'}</p>}
        {(error || state.error) && (
          <p role="alert" className="text-danger">
            {error || state.error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        <input
          ref={picker}
          type="file"
          accept=".zip,.json"
          hidden
          aria-label="Import Brandkit file"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file)
              void perform(async () => {
                const { importBrand } = await import('./importBrand')
                const imported = await importBrand(file)
                await saveBrand(imported)
                setDraft({ ...draft, selected: imported.key, pdfFonts: false })
                setNotice('Brand imported. Review the preview and apply your choices.')
              })
          }}
        />
        <Button variant="outline" disabled={busy || !state.ready} onClick={() => picker.current?.click()}>
          Import Brandkit brand
        </Button>
        <label className="grid gap-1 text-sm">
          Brand
          <StyledSelect
            value={draft.selected ?? 'default'}
            disabled={busy}
            aria-label="Brand"
            onChange={(e) =>
              setDraft({ ...draft, selected: e.target.value === 'default' ? null : e.target.value, pdfFonts: false })
            }
          >
            <option value="default">DDC Access (default)</option>
            {state.brands.map((b) => (
              <option key={b.key} value={b.key}>
                {b.profile.name} · {b.profile.version}
              </option>
            ))}
          </StyledSelect>
        </label>
        {brand && (
          <>
            <div className="brand-preview" aria-label="Brand preview">
              <div>
                <img src={logoDataUrl(brand.profile.logos.primary)} alt={`${brand.profile.name} on light background`} />
              </div>
              <div>
                <img src={logoDataUrl(brand.profile.logos.reverse)} alt={`${brand.profile.name} on dark background`} />
              </div>
            </div>
            <p className="text-sm text-muted-foreground">{brand.profile.provenance.status}</p>
            {brand.profile.identity?.clearSpace && (
              <p className="text-xs text-muted-foreground">{brand.profile.identity.clearSpace}</p>
            )}
          </>
        )}
        <fieldset disabled={busy} className="text-sm">
          <legend className="font-medium">Apply this brand to</legend>
          {toggle('workspace', 'Workspace headers and interface colours')}
          {toggle('help', 'Help pages')}
          {toggle('exports', 'Project reports and drawings')}
          {toggle(
            'reportLook',
            'Report covers, running heads and sections in the brand’s report style',
            !draft.exports,
          )}
          {brand && draft.exports && draft.reportLook && (
            <p className="text-xs text-muted-foreground">
              {brand.look?.source === 'templates'
                ? 'From the brand’s own report cover and report page templates.'
                : brand.look?.source === 'publication'
                  ? 'From the brand’s publication style.'
                  : 'From the brand’s colours; import its pack again to read its report templates.'}
            </p>
          )}
          {brand && draft.exports && draft.reportLook && <TablePreview brand={brand} />}
          <p className="text-xs text-muted-foreground">
            A logo uploaded for a block map sheet takes precedence over the selected brand.
          </p>
        </fieldset>
        <fieldset disabled={busy} className="text-sm">
          <legend className="font-medium">Typography</legend>
          {toggle('typography', 'Use brand fonts on screen and in HTML')}
          {brand && !brand.fonts.length && (
            <p className="text-xs text-muted-foreground">
              This profile names fonts but contains no font files. Unavailable faces use the screen’s fallback font.
            </p>
          )}
          {toggle('pdfFonts', 'Use brand fonts in PDF and Word', !!problem)}
          <p className="text-xs text-muted-foreground">
            {problem ?? 'PDF brand fonts are optional. Standard PDF fonts remain available.'}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            With PDF brand fonts off, reports and drawings use standard PDF fonts; the logo keeps its original outlines.
          </p>
        </fieldset>
        <div className="flex flex-wrap justify-end gap-2">
          <Button className="mr-auto" variant="ghost" disabled={busy} onClick={() => setAppearanceOpen(true)}>
            Interface theme
          </Button>
          {brand && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  await removeBrand(brand.key)
                  setDraft({ ...draft, selected: null, pdfFonts: false })
                  setNotice('Brand removed from this browser.')
                })
              }
            >
              Remove brand
            </Button>
          )}
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy || !state.ready}
            onClick={() =>
              void perform(async () => {
                if (draft.pdfFonts && problem) throw Error(problem)
                await saveBrandSettings(draft)
                onClose()
              })
            }
          >
            Apply choices
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * A report table in the brand's document table design, as the PDF, Word and HTML files set it (`lookCss`), in a
 * sandboxed frame so its rules reach no table of the page.
 */
function TablePreview({ brand }: { brand: BrandRecord }) {
  const look = brand.look ?? coloursLook(brand.profile)
  const c = brand.profile.colours
  const rows = [
    ['Not visible', 'No alteration can be seen.'],
    ['Subordinate', 'Evident but not dominant.'],
    ['Dominant', 'Dominates the view.'],
  ]
  const html = `<!doctype html><html><head><style>body{margin:6px 8px;font:11px/1.4 system-ui,sans-serif;color:${c.ink};background:${c.paper}}h2{font-size:16px;margin:0 0 4px}table{width:100%}th,td{padding:3px 6px}</style><style>${lookCss(look)}</style></head><body><h2>Level of impact</h2><table><thead><tr><th>Term</th><th>Meaning</th></tr></thead><tbody>${rows.map(([t, m]) => `<tr><td>${t}</td><td>${m}</td></tr>`).join('')}</tbody></table></body></html>`
  return (
    <div className="mt-2">
      <p className="text-xs text-muted-foreground">
        Tables: {look.table?.style ?? 'PGMaps’ own'}, as reports print them in PDF, Word and HTML.
      </p>
      <iframe
        title="Report table preview"
        sandbox=""
        srcDoc={html}
        className="mt-1 h-36 w-full rounded border border-border"
        data-testid="brand-table-preview"
      />
    </div>
  )
}
