import { ContractReview } from '@ahzs645/legalkit/contract-react'
import '@ahzs645/legalkit/contract.css'
import { FileText } from 'lucide-react'
import { useTheme } from 'next-themes'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { withBase } from '@/lib/dataUrl'

export default function DevContractReview() {
  useDocumentTitle('Contract review · PGMaps')
  const { resolvedTheme } = useTheme()
  return (
    <div className="mx-auto max-w-[1500px] space-y-6 px-4 pb-12 pt-24 sm:px-6 md:pt-10">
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
      />
    </div>
  )
}
