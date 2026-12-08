import { useState } from 'react'
import { Palette } from 'lucide-react'
import { ResultRow } from '@/components/ui/result-list'
import { BrandingDialog } from './BrandingDialog'
import { useBranding } from './useBranding'

/**
 * The brand the files are written in, as a row beside *Your details* in an export dialog: the brand chosen for
 * exports, whether its report look and its fonts are on, and a click that opens the Branding dialog to change them,
 * the same dialog the road design's ribbon opens. Every export reads the same saved choice (`store.ts`).
 */
export function BrandRow({
  accent = 'teal',
  portalContainer,
}: {
  accent?: 'teal' | 'theme'
  portalContainer?: HTMLElement | null
}) {
  const branding = useBranding()
  const [open, setOpen] = useState(false)
  const { settings } = branding
  const brand = branding.brands.find((b) => b.key === settings.selected)
  const summary =
    brand && settings.exports
      ? [
          brand.profile.name,
          settings.reportLook ? 'report look' : 'colours only',
          settings.pdfFonts ? 'brand fonts' : 'standard fonts',
        ].join(' · ')
      : brand
        ? `${brand.profile.name} · not used in files`
        : 'PGMaps’ own style'
  return (
    <>
      <ResultRow
        accent={accent}
        selected={open}
        title="Brand"
        subtitle={summary}
        leading={<Palette className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />}
        className="py-2"
        data-testid="brand-row"
        onClick={() => setOpen(true)}
      />
      {open && branding.ready && <BrandingDialog onClose={() => setOpen(false)} portalContainer={portalContainer} />}
    </>
  )
}
