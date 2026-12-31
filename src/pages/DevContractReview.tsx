import { ContractReview, type ContractSelectRenderer } from '@ahzs645/legalkit/contract-react'
import '@ahzs645/legalkit/contract.css'
import { FileText } from 'lucide-react'
import { useTheme } from '@/lib/theme/ThemeProvider'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { StyledSelect } from '@/components/ui/styled-select'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { withBase } from '@/lib/dataUrl'

/**
 * LegalKit's dropdowns drawn with the app's own select; LegalKit keeps the label that names each one.
 * The value is set at normal weight, as in every other field: the wrapping label is bold.
 */
const SELECT_CLASS = `${FORM_INPUT_CLASS} w-full font-normal`
const renderSelect: ContractSelectRenderer = ({ value, options, onChange }) => (
  <StyledSelect className={SELECT_CLASS} value={value} options={options} onValueChange={onChange} />
)

export default function DevContractReview() {
  useDocumentTitle('Contract review · PGMaps')
  const { resolvedTheme } = useTheme()
  return (
    <div className="mx-auto max-w-[1500px] space-y-6 pgmaps-toolbar-inset pb-12 pt-[var(--pgmaps-toolbar-top)] md:pt-10">
      <ToolPageHeader
        className="mb-0"
        back={<DevLibraryBackLink />}
        eyebrow="Dev library"
        eyebrowIcon={FileText}
        eyebrowClassName="text-muted-foreground"
        title="Contract review"
      />
      <ContractReview
        showHeading={false}
        theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
        redlineWasmBasePath={withBase('/legalkit/docxodus/')}
        renderSelect={renderSelect}
        sample
      />
    </div>
  )
}
